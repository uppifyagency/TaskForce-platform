import { randomUUID } from "node:crypto";
import type {
  AgentRunRequest,
  AgentRuntime,
  BackgroundJobAttempt,
  JobPublisher,
} from "@rakazo/adapter-kit";
import {
  companyOnboardingJob,
  companyOnboardingJobKey,
  RetryJobLaterError,
  TransientModelError,
} from "@rakazo/adapter-kit";
import type { Actor, CompanyInput, CompanyOnboarding } from "@rakazo/contracts";
import { CompanyDraftSchema } from "@rakazo/contracts";
import { ClientError, deadlineSignal, ROLE_CATALOG } from "@rakazo/core";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import { isUniqueViolation, Prisma, readJsonColumn } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { ProposalOutcome } from "./proposal.js";
import { proposeCompany } from "./proposal.js";
import type { SitePage } from "./site-reader.js";
import { normalizeWebsiteUrl, readCompanySite } from "./site-reader.js";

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

/** Pages, the model call and a margin. An estimate, not measured on a small host. */
export const ANALYZE_TIMEOUT_MS = 150_000;
const BACKUP_MARGIN_MS = 30_000;
const RETRY_DELAY_MS = 15_000;

export interface CompanyOnboardingDeps {
  prisma: PrismaClient;
  jobs: Pick<JobPublisher, "enqueue" | "enqueueIn" | "cancelIn">;
  events: Pick<ThreadEvents, "publishSpaceChange">;
  runtime: AgentRuntime;
  resolveModel: (scope: { userId: string; spaceId: string }) => Promise<AgentRunRequest["model"]>;
  /** Tests read fixtures; production reads the web. */
  readSite?: (websiteUrl: string, signal: AbortSignal) => Promise<SitePage[]>;
}

export interface CompanyOnboardingService {
  read(actor: Actor): Promise<CompanyOnboarding>;
  /** Records the submission and starts reading in this process without waiting for it. */
  analyze(actor: Actor, input: CompanyInput): Promise<CompanyOnboarding>;
  /**
   * Brings one onboarding to its next resting state from whatever state it is in. The single
   * entry for the in-process start and for the backup job, so both run the same code.
   */
  advance(onboardingId: string, attempt?: BackgroundJobAttempt): Promise<void>;
}

/** A request the row's state rules out. The page reads the onboarding again on either code. */
export class CompanyOnboardingConflictError extends ClientError {
  constructor(code: "company_onboarding_stale" | "company_onboarding_settled") {
    super(
      "CONFLICT",
      code === "company_onboarding_stale"
        ? "This proposal was replaced. Reload to see the new one."
        : "This Space already has its team.",
      code,
    );
  }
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

type AnalysisRow = {
  id: string;
  spaceId: string;
  userId: string;
  analysisId: string;
  websiteUrl: string;
  description: string;
  language: string;
};

export function createCompanyOnboarding(deps: CompanyOnboardingDeps): CompanyOnboardingService {
  const { prisma } = deps;
  const readSite = deps.readSite ?? readCompanySite;

  const spaceHasBots = async (spaceId: string) =>
    Boolean(
      await prisma.bot.findFirst({ where: { spaceId, archivedAt: null }, select: { id: true } }),
    );

  async function settleAnalysis(
    row: AnalysisRow,
    outcome: ProposalOutcome,
    pages: readonly SitePage[],
  ) {
    const moved = await prisma.$transaction(async (tx) => {
      const { count } = await tx.companyOnboarding.updateMany({
        where: { id: row.id, status: "reading", analysisId: row.analysisId },
        data:
          outcome.kind === "proposed"
            ? { status: "proposed", draft: outcome.draft, pages: [...pages] }
            : { status: "failed", pages: [...pages] },
      });
      if (count === 1) await deps.jobs.cancelIn(tx, companyOnboardingJobKey(row.id));
      return count === 1;
    });
    if (moved) await deps.events.publishSpaceChange?.(row.spaceId, "company");
  }

  async function analyzeRow(row: AnalysisRow, attempt: BackgroundJobAttempt | undefined) {
    const signal = deadlineSignal(ANALYZE_TIMEOUT_MS);
    try {
      const pages = await readSite(row.websiteUrl, signal);
      await settleAnalysis(row, await proposeCompany(deps, row, pages, signal), pages);
    } catch (error) {
      if (!(error instanceof TransientModelError) && !signal.aborted) throw error;
      if (!attempt) {
        // The queue's retries take over from here.
        await deps.jobs.enqueue(companyOnboardingJob(row.id, new Date()));
      } else if (attempt.number < attempt.max) {
        throw new RetryJobLaterError(RETRY_DELAY_MS, { cause: error });
      } else {
        await settleAnalysis(row, { kind: "failed" }, []);
      }
    }
  }

  const service: CompanyOnboardingService = {
    async read(actor) {
      const row = await prisma.companyOnboarding.findUnique({
        where: { spaceId: actor.spaceId },
        select: VIEW_COLUMNS,
      });
      if (row) return view(row);
      return (await spaceHasBots(actor.spaceId)) ? { status: "not_offered" } : { status: "empty" };
    },

    async analyze(actor, input) {
      const websiteUrl = normalizeWebsiteUrl(input.websiteUrl);
      if (!websiteUrl)
        throw new ClientError(
          "BAD_REQUEST",
          "Enter the company's website address.",
          "company_website_invalid",
        );
      const existing = await prisma.companyOnboarding.findUnique({
        where: { spaceId: actor.spaceId },
        select: VIEW_COLUMNS,
      });
      if (
        existing?.status === "reading" &&
        existing.websiteUrl === websiteUrl &&
        existing.description === input.description
      )
        return view(existing);
      if (!existing && (await spaceHasBots(actor.spaceId)))
        throw new CompanyOnboardingConflictError("company_onboarding_settled");
      const submission = {
        userId: actor.userId,
        status: "reading",
        analysisId: randomUUID(),
        websiteUrl,
        description: input.description,
        language: input.language,
      };
      let id: string;
      try {
        id = await prisma.$transaction(async (tx) => {
          let rowId = existing?.id;
          if (rowId) {
            const { count } = await tx.companyOnboarding.updateMany({
              where: { id: rowId, status: { in: ["reading", "failed", "proposed"] } },
              data: { ...submission, draft: Prisma.DbNull, pages: [] },
            });
            if (count === 0) throw new CompanyOnboardingConflictError("company_onboarding_settled");
          } else {
            rowId = (
              await tx.companyOnboarding.create({
                data: { spaceId: actor.spaceId, ...submission },
                select: { id: true },
              })
            ).id;
          }
          await deps.jobs.enqueueIn(
            tx,
            companyOnboardingJob(
              rowId,
              new Date(Date.now() + ANALYZE_TIMEOUT_MS + BACKUP_MARGIN_MS),
            ),
          );
          return rowId;
        });
      } catch (error) {
        // Another tab created the row first; its submission is the one on record.
        if (!existing && isUniqueViolation(error)) return service.read(actor);
        throw error;
      }
      await deps.events.publishSpaceChange?.(actor.spaceId, "company");
      void bestEffort("company onboarding analysis", service.advance(id));
      return { status: "reading", websiteUrl, description: input.description };
    },

    async advance(onboardingId, attempt) {
      const row = await prisma.companyOnboarding.findUnique({
        where: { id: onboardingId },
        select: {
          id: true,
          spaceId: true,
          userId: true,
          status: true,
          analysisId: true,
          websiteUrl: true,
          description: true,
          language: true,
        },
      });
      if (row?.status === "reading") await analyzeRow(row, attempt);
    },
  };
  return service;
}
