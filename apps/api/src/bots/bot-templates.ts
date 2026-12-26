import { ORPCError } from "@orpc/server";
import type {
  Actor,
  AgentImportPlan,
  BotTemplate,
  BotTemplateListing,
  ConnectionCatalogItem,
  CreateRoutineInput as CreateRoutineInputType,
  MessageBlock,
} from "@rakazo/contracts";
import {
  BOT_TEMPLATE_CHANGED,
  BOT_TEMPLATE_IMPORT_KEY_PREFIX,
  BotTemplateSchema,
  CreateRoutineInput,
  isInlineTemplateSkill,
  SHARED_BOT_TEMPLATE_PREFIX,
} from "@rakazo/contracts";
import {
  appConnectCard,
  BOT_TEMPLATES,
  botTemplateApps,
  buildSkillMd,
  displayName,
  findBotTemplate,
  findSkillByName,
  renameSkillMd,
} from "@rakazo/core";
import type { RoleDefinition } from "@rakazo/core/company";
import { COMPANY_PROFILE_PATH, findRole, parseRoleId, ROLE_SKILLS } from "@rakazo/core/company";
import type { PrismaClient } from "@rakazo/db";
import { availableInSpace, Prisma, runAsSystemInTransaction } from "@rakazo/db";
import type { AgentImportServices, Built } from "./agent-import.js";
import { savedTimeZone, writeImportedBot } from "./agent-import.js";
import { requestDigest } from "./agent-import-digest.js";
import { roleTemplateFirstPrompt } from "./hidden-turns.prompt.js";

/** Whether a new bot can take its opening turn here, and how to start it once committed. */
export interface FirstTurnStarter {
  allowed: () => Promise<boolean>;
  wake: (runId: string) => Promise<void>;
}

import { approvedBotTemplates, findApprovedBotTemplate } from "./bot-template-shares.js";

/** One bot per template: creating it again returns the bot it made, until that bot is archived or deleted. */
function importKey(templateId: string): string {
  return `${BOT_TEMPLATE_IMPORT_KEY_PREFIX}${templateId}`;
}

export async function listBotTemplates(
  services: Pick<AgentImportServices, "prisma">,
  actor: Actor,
): Promise<BotTemplateListing[]> {
  const shared = await approvedBotTemplates(services.prisma);
  const templates = [...BOT_TEMPLATES, ...shared];
  const made = await services.prisma.agentImport.findMany({
    where: {
      spaceId: actor.spaceId,
      userId: actor.userId,
      importKey: { in: templates.map((template) => importKey(template.id)) },
      source: "template",
      bot: { archivedAt: null },
    },
    select: { importKey: true, botId: true },
  });
  const bots = new Map(made.map((row) => [row.importKey, row.botId]));
  const community = new Set(shared.map((template) => template.id));
  return templates.map((template) => ({
    ...template,
    botId: bots.get(importKey(template.id)) ?? null,
    community: community.has(template.id),
  }));
}

/** The same plan an agent import writes: instructions, skills, and routines that start paused. */
export function templatePlan(
  template: BotTemplate,
  timezone: string,
): Built & { reusedSkills: Map<string, string> } {
  const reusedSkills = new Map<string, string>();
  for (const skill of template.skills) {
    if (isInlineTemplateSkill(skill)) continue;
    const roleSkill = findSkillByName(ROLE_SKILLS, skill.name);
    if (!roleSkill) throw new Error(`Unknown role skill in bot template: ${skill.name}`);
    reusedSkills.set(skill.name, roleSkill.name);
  }
  const routineInputs = new Map<string, CreateRoutineInputType>();
  const routines = template.routines.map((routine, index) => {
    const id = `routine-${index}`;
    routineInputs.set(
      id,
      CreateRoutineInput.parse({
        // Replaced by the new bot's id when the routine is written.
        botId: "pending",
        name: routine.name,
        prompt: routine.prompt,
        crons: routine.crons,
        timezone,
        active: false,
      }),
    );
    return {
      id,
      title: routine.name,
      content: `${routine.crons.join(", ")} (${timezone})\n\n${routine.prompt}`,
      warnings: [],
      status: { kind: "needs_setup" as const, needs: [{ kind: "turn_on" as const }] },
    };
  });
  const plan: AgentImportPlan = {
    source: "template",
    suggestedName: template.name,
    suggestedDescription: template.description,
    instructions: [
      {
        id: "instructions",
        title: template.name,
        content: template.instructions,
        role: "working",
        stock: false,
        mentions: [],
      },
    ],
    memory: (template.publicKnowledge ?? []).map(({ slug, content }) => {
      const path = `template-${slug}.md`;
      return { id: slug, title: slug, content, path, spacePath: path, stock: false };
    }),
    skills: template.skills.filter(isInlineTemplateSkill).map((skill) => ({
      id: skill.name,
      title: skill.name,
      name: skill.name,
      description: skill.description,
      content: buildSkillMd(skill),
      warnings: [],
      status: { kind: "ready" },
    })),
    model: null,
    mcpServers: [],
    routines,
    apiKeys: [],
    leftovers: [],
    workspaceFiles: [],
    skipped: [],
  };
  return {
    plan,
    settings: null,
    routineInputs,
    reusedSkills,
    mcpConfigs: new Map(),
    connectedKeyIds: new Set(),
  };
}

/** Cards for the template's apps that aren't connected yet; apps this server lacks are skipped. */
export function templateAppCards(
  template: BotTemplate,
  catalog: ConnectionCatalogItem[],
): MessageBlock[] {
  return botTemplateApps(template, catalog)
    .filter((entry) => !entry.connected)
    .map(appConnectCard);
}

async function roleFirstTurn(prisma: PrismaClient, actor: Actor, role: RoleDefinition) {
  const [user, profile] = await Promise.all([
    prisma.user.findUnique({ where: { id: actor.userId }, select: { name: true } }),
    prisma.memoryDocument.findFirst({
      where: { spaceId: actor.spaceId, scope: "user", path: COMPANY_PROFILE_PATH },
      select: { id: true },
    }),
  ]);
  return roleTemplateFirstPrompt({
    userName: displayName(user?.name, ""),
    role,
    hasCompanyProfile: Boolean(profile),
  });
}

/**
 * Creates the template's bot like an agent import: one transaction, paused routines, a setup
 * checklist, and cards for missing apps. Nothing is connected or run for the user, except that
 * a role's bot opens its chat with one question, recorded with the bot so it is asked once.
 */
export async function createBotFromTemplate<PreparedKey>(
  services: AgentImportServices<PreparedKey>,
  appCatalog: () => Promise<ConnectionCatalogItem[]>,
  firstTurn: FirstTurnStarter,
  actor: Actor,
  input: { templateId: string; version: number; name?: string },
  signal?: AbortSignal,
) {
  const entry =
    findBotTemplate(input.templateId) ??
    (await findApprovedBotTemplate(services.prisma, input.templateId));
  if (!entry) throw new ORPCError("NOT_FOUND", { message: "No template has that id." });
  const template = BotTemplateSchema.parse(entry);
  const skills = template.skills.filter(isInlineTemplateSkill);
  // Skills the plan reuses instead of adding, checked again when the bot is written.
  let reusedRows: { id: string; name: string; content: string }[] = [];
  const request: Parameters<typeof writeImportedBot>[2] = {
    importKey: importKey(template.id),
    // The same for every version, so an existing bot is returned whatever changed since.
    digest: requestDigest({ templateId: template.id }),
    name: input.name ?? template.name,
    description: template.description,
    selection: {
      instructions: ["instructions"],
      memory: (template.publicKnowledge ?? []).map(({ slug }) => ({
        id: slug,
        destination: "bot",
      })),
      skills: skills.map((skill) => skill.name),
      model: false,
      mcpServers: [],
      routines: template.routines.map((_, index) => `routine-${index}`),
      apiKeys: [],
      leftovers: [],
      workspaceFiles: [],
    },
    build: async () => {
      if (template.version !== input.version) {
        throw new ORPCError("PRECONDITION_FAILED", {
          message: "This template changed. Look at it again before creating the bot.",
          data: { reason: BOT_TEMPLATE_CHANGED },
        });
      }
      request.cards = templateAppCards(template, template.apps.length ? await appCatalog() : []);
      const roleId = parseRoleId(template.id);
      request.firstTurn =
        roleId && (await firstTurn.allowed())
          ? await roleFirstTurn(services.prisma, actor, findRole(roleId))
          : undefined;
      const built = templatePlan(template, await savedTimeZone(services.prisma, actor));
      // A skill an earlier copy of this bot added, still unchanged (perhaps renamed on a clash),
      // is reused rather than added again; the routines' mentions are pointed at it.
      const kept = await services.prisma.agentSkill.findMany({
        where: {
          // A plugin can be disabled or uninstalled independently of this bot.
          source: "user",
          AND: [
            availableInSpace(actor),
            {
              OR: skills.map((skill) => ({
                name: { startsWith: skill.name, mode: "insensitive" as const },
              })),
            },
          ],
        },
        select: { id: true, name: true, content: true },
        orderBy: { createdAt: "asc" },
      });
      const reused = built.reusedSkills;
      const claimed = new Set<string>();
      reusedRows = [];
      for (const skill of skills) {
        const copy = new RegExp(`^${escapeRegExp(skill.name)}(?:-\\d+)?$`, "i");
        const row = kept.find(
          (item) =>
            !claimed.has(item.id) &&
            copy.test(item.name) &&
            item.content === renameSkillMd(buildSkillMd(skill), item.name),
        );
        if (row) {
          claimed.add(row.id);
          reused.set(skill.name, row.name);
          reusedRows.push(row);
        }
      }
      built.plan.skills = built.plan.skills.filter((skill) => !reused.has(skill.id));
      request.selection.skills = built.plan.skills.map((skill) => skill.id);
      // Renamed in the write, in one pass with every other name, so `@garden tools` is never
      // read as a reused `@garden`.
      return built;
    },
    // An archived bot no longer counts as the template's bot: its record makes way for the new
    // one, in the same transaction, so a failed create leaves the archived bot's record in place.
    beforeWrite: async (tx) => {
      if (template.id.startsWith(SHARED_BOT_TEMPLATE_PREFIX)) {
        const stillListed = await runAsSystemInTransaction(
          tx,
          "verify shared bot template before creating bot",
          async () => {
            // The bot first, then the request, as reviewing and withdrawing take them, so none wait on each other.
            await tx.$executeRaw`
              SELECT b.id FROM bots b
              WHERE b."archivedAt" IS NULL
                AND b.id IN (
                  SELECT s."botId" FROM bot_template_shares s
                  WHERE s."templateId" = ${template.id} AND s.status = 'approved'
                )
              FOR SHARE OF b`;
            return tx.$queryRaw<Array<{ version: number | null }>>`
              SELECT s.version FROM bot_template_shares s
              JOIN bots b ON b.id = s."botId"
              WHERE s."templateId" = ${template.id}
                AND s.status = 'approved'
                AND b."archivedAt" IS NULL
              FOR SHARE OF s`;
          },
        );
        if (stillListed[0]?.version !== input.version) {
          throw new ORPCError("PRECONDITION_FAILED", {
            message: "This template changed. Look at it again before creating the bot.",
            data: { reason: BOT_TEMPLATE_CHANGED },
          });
        }
      }
      // A reused skill stays as planned until the bot is written: deleting or editing it waits.
      if (reusedRows.length) {
        const locked = await tx.$queryRaw<{ id: string; name: string; content: string }[]>`
          SELECT id, name, content FROM agent_skills
          WHERE id IN (${Prisma.join(reusedRows.map((row) => row.id))}) FOR SHARE`;
        const unchanged = reusedRows.every((row) =>
          locked.some(
            (item) => item.id === row.id && item.name === row.name && item.content === row.content,
          ),
        );
        if (!unchanged) {
          throw new ORPCError("CONFLICT", {
            message: "A skill this bot uses just changed. Try again.",
            data: { reason: "skill_changed" },
          });
        }
      }
      await tx.agentImport.deleteMany({
        where: {
          spaceId: actor.spaceId,
          userId: actor.userId,
          importKey: importKey(template.id),
          bot: { archivedAt: { not: null } },
        },
      });
    },
  };
  const { firstRunId, ...result } = await writeImportedBot(services, actor, request, signal);
  if (firstRunId) await firstTurn.wake(firstRunId);
  return result;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
