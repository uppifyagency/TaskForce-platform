import type { Actor, CompanyOnboarding } from "@rakazo/contracts";
import { CompanyDraftSchema } from "@rakazo/contracts";
import { ROLE_CATALOG } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { readJsonColumn } from "@rakazo/db";

/**
 * The only writer of `company_onboardings`. The row is a state machine:
 *
 *   (none) -analyze-> reading -settle-> proposed -confirm-> confirming -settle-> confirmed
 *                       |  ^               |
 *                       |  +----analyze----+  (a new analysisId; older work settles nothing)
 *                       +-settle-> failed -analyze-> reading
 *
 * Every move is one conditional update on the status it leaves, so two actors on one move
 * change the row once.
 */
export type CompanyOnboardingStatus =
  | "reading"
  | "failed"
  | "proposed"
  | "confirming"
  | "confirmed";

export interface CompanyOnboardingDeps {
  prisma: PrismaClient;
}

export interface CompanyOnboardingService {
  read(actor: Actor): Promise<CompanyOnboarding>;
}

const VIEW_COLUMNS = {
  id: true,
  status: true,
  analysisId: true,
  websiteUrl: true,
  description: true,
  draft: true,
  chiefBotId: true,
  groupId: true,
} as const;

type ViewRow = {
  id: string;
  status: string;
  analysisId: string;
  websiteUrl: string;
  description: string;
  draft: unknown;
  chiefBotId: string | null;
  groupId: string | null;
};

const ROLE_LISTINGS = ROLE_CATALOG.map(({ id, title, summary }) => ({ id, title, summary }));

function view(row: ViewRow): CompanyOnboarding {
  const submitted = { websiteUrl: row.websiteUrl, description: row.description };
  const status = row.status as CompanyOnboardingStatus;
  switch (status) {
    case "reading":
    case "failed":
      return { status, ...submitted };
    case "proposed":
      return {
        status,
        ...submitted,
        analysisId: row.analysisId,
        draft: readJsonColumn(
          CompanyDraftSchema,
          row.draft,
          { table: "company_onboardings", column: "draft", id: row.id },
          "reject",
        ),
        roles: ROLE_LISTINGS,
      };
    case "confirming":
      return { status };
    case "confirmed":
      if (!row.chiefBotId || !row.groupId)
        throw new Error(`Confirmed company onboarding ${row.id} has no team`);
      return { status, chiefBotId: row.chiefBotId, groupId: row.groupId };
  }
}

export function createCompanyOnboarding(deps: CompanyOnboardingDeps): CompanyOnboardingService {
  const { prisma } = deps;
  return {
    async read(actor) {
      const row = await prisma.companyOnboarding.findUnique({
        where: { spaceId: actor.spaceId },
        select: VIEW_COLUMNS,
      });
      if (row) return view(row);
      const bot = await prisma.bot.findFirst({
        where: { spaceId: actor.spaceId, archivedAt: null },
        select: { id: true },
      });
      return bot ? { status: "not_offered" } : { status: "empty" };
    },
  };
}
