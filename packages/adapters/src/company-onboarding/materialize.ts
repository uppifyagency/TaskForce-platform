import type { AdapterContext, MemoryStore } from "@rakazo/adapter-kit";
import { MemoryRevisionConflictError } from "@rakazo/adapter-kit";
import type { Actor, CompanyDraft, ConnectionCatalogItem, MessageBlock } from "@rakazo/contracts";
import { GROUP_NAME_MAX_LENGTH } from "@rakazo/contracts";
import { appConnectCard, deadlineSignal, matchConnectedAppCatalog } from "@rakazo/core";
import type { RoleDefinition } from "@rakazo/core/company";
import {
  APP_CAPABILITY_SLUGS,
  chiefInstructions,
  findRole,
  parseRoleId,
  specialistInstructions,
  teamAppCapabilities,
} from "@rakazo/core/company";
import type { PrismaClient } from "@rakazo/db";
import { createGroupRepos, createRepos } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { destroyBot } from "../child-bots.js";
import type { ConnectorRegistry } from "../connector-registry.js";
import { COMPANY_PROFILE_PATH, companyProfileDocument } from "./company-team.prompt.js";

/** Today's web flow gives the first bot this key, so a Space never gets two Chiefs. */
export const CHIEF_SPAWN_KEY = "onboarding:first";
const CHIEF_NAME = "Chief";
const CATALOG_TIMEOUT_MS = 5_000;

export const specialistSpawnKey = (onboardingId: string, memberId: string) =>
  `company:${onboardingId}:${memberId}`;

export interface MaterializeDeps {
  prisma: PrismaClient;
  memory: Pick<MemoryStore, "commit">;
  connectors?: Pick<ConnectorRegistry, "managedProviders">;
  /** What removing a bot needs. */
  lifecycle: Parameters<typeof destroyBot>[0];
}

export interface MaterializedTeam {
  chief: { id: string; threadId: string };
  groupId: string;
  /** `app_connect` cards for apps the team works with and the person has not connected. */
  appCards: MessageBlock[];
}

/**
 * Makes the team a confirmed draft describes. Safe to run again after a crash at any line: each
 * step finds its result by a key the database enforces, or by a fact true only once the step is
 * done, and creates it only when absent. Each bot is its own transaction, so no transaction holds
 * a team. A specialist an earlier try made for a member no longer in the draft is removed. The
 * caller holds a lease, because the group and the profile have no key a second concurrent run
 * would trip on.
 */
export async function materializeTeam(
  deps: MaterializeDeps,
  row: { id: string; spaceId: string; userId: string; websiteUrl: string },
  draft: CompanyDraft,
  signal: AbortSignal,
): Promise<MaterializedTeam> {
  const actor: Actor = {
    userId: row.userId,
    spaceId: row.spaceId,
    email: "",
    isDeploymentOwner: false,
  };
  const repos = createRepos(deps.prisma);
  const members = draft.team.map((member) => {
    const roleId = parseRoleId(member.roleId);
    if (!roleId) throw new Error(`Company onboarding ${row.id} names an unknown role`);
    return { ...member, role: findRole(roleId) };
  });
  const context: AdapterContext = {
    operationId: `company-onboarding:${row.id}`,
    traceId: `company-onboarding:${row.id}`,
    spaceId: row.spaceId,
    userId: row.userId,
    signal,
  };

  const removed = await deps.prisma.bot.findMany({
    where: {
      spaceId: row.spaceId,
      spawnKey: {
        startsWith: specialistSpawnKey(row.id, ""),
        notIn: members.map((member) => specialistSpawnKey(row.id, member.id)),
      },
    },
  });
  for (const bot of removed) {
    signal.throwIfAborted();
    await destroyBot(deps.lifecycle, bot, context, { deleteMemories: true });
  }

  const instructions = chiefInstructions({ team: members });
  const chief = await repos.createBot(actor, {
    name: CHIEF_NAME,
    description: "",
    instructions,
    notifyOnFinish: true,
    spawnKey: CHIEF_SPAWN_KEY,
  });
  if (!chief.threadId) throw new Error(`Chief ${chief.id} has no thread`);
  // A Chief the person already had keeps any instructions they wrote.
  await deps.prisma.bot.updateMany({
    where: { id: chief.id, instructions: "" },
    data: { instructions },
  });

  const botIds = [chief.id];
  for (const member of members) {
    signal.throwIfAborted();
    const bot = await repos.createBot(actor, {
      name: member.name,
      description: member.role.title,
      instructions: specialistInstructions({
        role: member.role,
        personality: member.personality,
        chiefName: chief.name,
      }),
      notifyOnFinish: true,
      spawnKey: specialistSpawnKey(row.id, member.id),
    });
    botIds.push(bot.id);
  }

  signal.throwIfAborted();
  const groups = createGroupRepos(deps.prisma);
  const existing = (await groups.listGroups(actor)).find((group) =>
    botIds.every((id) => group.members.some((member) => member.botId === id)),
  );
  const group =
    existing ??
    (await groups.createGroup(actor, {
      name: draft.profile.name.slice(0, GROUP_NAME_MAX_LENGTH).trim(),
      botIds,
    }));

  signal.throwIfAborted();
  try {
    await deps.memory.commit(
      {
        scope: "user",
        path: COMPANY_PROFILE_PATH,
        content: companyProfileDocument({ profile: draft.profile, websiteUrl: row.websiteUrl }),
        expectedRevision: 0,
      },
      context,
    );
  } catch (error) {
    // The profile exists: an earlier run wrote it, or someone has since edited it.
    if (!(error instanceof MemoryRevisionConflictError)) throw error;
  }

  const appCards = await appConnectCards(
    deps,
    context,
    members.map((member) => member.role),
  );
  return { chief: { id: chief.id, threadId: chief.threadId }, groupId: group.id, appCards };
}

/** One card per app capability the team needs, for the best catalog app not yet connected. */
async function appConnectCards(
  deps: MaterializeDeps,
  context: AdapterContext,
  roles: readonly RoleDefinition[],
): Promise<MessageBlock[]> {
  const providers = deps.connectors?.managedProviders() ?? [];
  if (!providers.length) return [];
  const signal = deadlineSignal(CATALOG_TIMEOUT_MS, context.signal);
  const catalogs = await Promise.all(
    providers.map(
      async (provider) =>
        (await bestEffort("company app catalog", provider.catalog({ ...context, signal }))) ?? [],
    ),
  );
  const catalog: ConnectionCatalogItem[] = catalogs.flat();
  const cards: MessageBlock[] = [];
  for (const { capability } of teamAppCapabilities(roles)) {
    const entries = APP_CAPABILITY_SLUGS[capability].flatMap(
      (slug) => matchConnectedAppCatalog(catalog, slug) ?? [],
    );
    const entry = entries[0];
    if (!entry || entries.some((item) => item.connected)) continue;
    if (cards.some((card) => card.kind === "app_connect" && card.provider === entry.slug)) continue;
    cards.push(appConnectCard(entry));
  }
  return cards;
}
