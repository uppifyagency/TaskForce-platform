import { BOT_TEMPLATE_IMPORT_KEY_PREFIX, CompanyDraftSchema } from "@rakazo/contracts";
import type { RoleDefinition } from "@rakazo/core/company";
import { findRole, parseRoleId } from "@rakazo/core/company";
import type { PrismaClient } from "@rakazo/db";
import { readJsonColumn } from "@rakazo/db";
import { specialistOfSpawnKey } from "../company-onboarding/materialize.js";

/**
 * The catalog role a bot was made for, read from the key that made it: a role template's import,
 * or the company onboarding member it was spawned for. Undefined for every other bot.
 */
export async function loadBotRole(
  prisma: PrismaClient,
  bot: { id: string; spaceId: string; spawnKey: string | null },
): Promise<RoleDefinition | undefined> {
  const specialist = bot.spawnKey ? specialistOfSpawnKey(bot.spawnKey) : undefined;
  const roleId = specialist
    ? await onboardingRoleId(prisma, bot.spaceId, specialist)
    : await templateRoleId(prisma, bot);
  const role = roleId ? parseRoleId(roleId) : undefined;
  return role ? findRole(role) : undefined;
}

async function templateRoleId(prisma: PrismaClient, bot: { id: string; spaceId: string }) {
  const made = await prisma.agentImport.findFirst({
    where: {
      botId: bot.id,
      spaceId: bot.spaceId,
      source: "template",
      importKey: { startsWith: BOT_TEMPLATE_IMPORT_KEY_PREFIX },
    },
    select: { importKey: true },
  });
  return made?.importKey?.slice(BOT_TEMPLATE_IMPORT_KEY_PREFIX.length);
}

async function onboardingRoleId(
  prisma: PrismaClient,
  spaceId: string,
  specialist: { onboardingId: string; memberId: string },
) {
  const row = await prisma.companyOnboarding.findFirst({
    where: { id: specialist.onboardingId, spaceId },
    select: { id: true, draft: true },
  });
  if (!row) return undefined;
  const draft = readJsonColumn(
    CompanyDraftSchema.nullable(),
    row.draft,
    { table: "company_onboardings", column: "draft", id: row.id },
    { fallback: null },
  );
  return draft?.team.find((member) => member.id === specialist.memberId)?.roleId;
}
