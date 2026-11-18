import { randomUUID } from "node:crypto";
import type {
  AgentRunRequest,
  AgentRuntime,
  BackgroundJobAttempt,
  JobPublisher,
  MemoryStore,
} from "@rakazo/adapter-kit";
import {
  companyOnboardingJob,
  companyOnboardingJobKey,
  RetryJobLaterError,
} from "@rakazo/adapter-kit";
import type {
  Actor,
  CompanyInput,
  CompanyOnboarding,
  ConfirmCompanyInput,
} from "@rakazo/contracts";
import { CompanyDraftSchema } from "@rakazo/contracts";
import { ClientError, deadlineSignal, displayName } from "@rakazo/core";
import { ROLE_CATALOG, readyDraft } from "@rakazo/core/company";
import type { PrismaClient, ThreadEvents } from "@rakazo/db";
import {
  appendEventInTransaction,
  createThreadMessageInTransaction,
  isUniqueViolation,
  LeaseHeldError,
  Prisma,
  readJsonColumn,
  THREAD_LOCK_TRANSACTION_OPTIONS,
  withLease,
} from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import * as z from "zod";
import { UnavailableModelForAuthError } from "../models/model-selection.js";
import { wakeRun } from "../runs/wakeups/wake-run.js";
import { teamReadyPrompt } from "./company-team.prompt.js";
import type { MaterializeDeps, MaterializedTeam } from "./materialize.js";
import { materializeTeam } from "./materialize.js";
import type { ProposalOutcome } from "./proposal.js";
import { proposeCompany } from "./proposal.js";
import type { SitePage } from "./site-reader.js";
import { normalizeWebsiteUrl, readCompanySite } from "./site-reader.js";

/**
 * The only writer of `company_onboardings`. The row is a state machine:
 *
 *   (none) -analyze-> reading -settle-> proposed -confirm-> confirming -settle-> confirmed
 *                       |  ^               |                  |    ^
 *                       |  +----analyze----+                  |    +---confirm---+
 *                       |  (a new analysisId;                 +-settle-> confirm_failed
 *                       |   older work settles nothing)
 *                       +-settle-> failed -analyze-> reading
 *
 * The draft confirm accepts is final: a failed confirm keeps it, and confirming again makes it.
 *
 * Every move is one conditional update on the status it leaves, so two actors on one move
 * change the row once.
 */
const CompanyOnboardingStatus = z.enum([
  "reading",
  "failed",
  "proposed",
  "confirming",
  "confirm_failed",
  "confirmed",
]);

/** Pages, the model call and a margin. An estimate, not measured on a small host. */
const ANALYZE_TIMEOUT_MS = 150_000;
/** A handful of short transactions and no model call. */
const MATERIALIZE_TIMEOUT_MS = 60_000;
const BACKUP_MARGIN_MS = 30_000;
const RETRY_DELAY_MS = 15_000;
const LEASE_TTL_MS = 30_000;
/** Longer than any live attempt runs, so a job locked this long ago lost its worker. */
const ABANDONED_LOCK_MS = ANALYZE_TIMEOUT_MS + BACKUP_MARGIN_MS;

export interface CompanyOnboardingDeps {
  prisma: PrismaClient;
  jobs: Pick<JobPublisher, "enqueue" | "enqueueIn" | "cancelIn">;
  events: Pick<ThreadEvents, "publishSpaceChange" | "publishRosterChange" | "notify">;
  runtime: AgentRuntime;
  memory: Pick<MemoryStore, "commit">;
  appCatalog?: MaterializeDeps["appCatalog"];
  resolveModel: (scope: { userId: string; spaceId: string }) => Promise<AgentRunRequest["model"]>;
  /** Tests read fixtures; production reads the web. */
  readSite?: (websiteUrl: string, signal: AbortSignal) => Promise<SitePage[]>;
}

export interface CompanyOnboardingService {
  /** Also the recovery for lost work: the page reads again on reconnect and on focus. */
  read(actor: Actor): Promise<CompanyOnboarding>;
  /** Records the submission and starts reading in this process without waiting for it. */
  analyze(actor: Actor, input: CompanyInput): Promise<CompanyOnboarding>;
  /**
   * Accepts the edited draft once and makes the team. Safe to send twice: the first accepted
   * draft wins. Answers `confirming` while the work runs elsewhere; the signal follows.
   */
  confirm(actor: Actor, input: ConfirmCompanyInput): Promise<CompanyOnboarding>;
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

const storedDraft = (row: { id: string; draft: unknown }) =>
  readJsonColumn(
    CompanyDraftSchema,
    row.draft,
    { table: "company_onboardings", column: "draft", id: row.id },
    "reject",
  );

function view(row: ViewRow): CompanyOnboarding {
  const submitted = { websiteUrl: row.websiteUrl, description: row.description };
  const status = CompanyOnboardingStatus.parse(row.status);
  switch (status) {
    case "reading":
    case "failed":
      return { status, ...submitted };
    case "proposed":
      return {
        status,
        ...submitted,
        analysisId: row.analysisId,
        draft: storedDraft(row),
        roles: ROLE_LISTINGS,
      };
    case "confirming":
      return { status };
    case "confirm_failed":
      return { status, analysisId: row.analysisId, draft: storedDraft(row) };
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

type TeamRow = {
  id: string;
  spaceId: string;
  userId: string;
  websiteUrl: string;
  draft: unknown;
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

  /**
   * After a failed try: the queue takes over from the in-process start, a job with tries left
   * runs again later, and the last try settles the row so the page always has a way on. The
   * error still propagates, so every failure is logged.
   */
  async function handOff(
    id: string,
    attempt: BackgroundJobAttempt | undefined,
    error: unknown,
    settle: () => Promise<void>,
  ): Promise<never> {
    if (!attempt) await deps.jobs.enqueue(companyOnboardingJob(id, new Date()));
    else if (attempt.number < attempt.max)
      throw new RetryJobLaterError(RETRY_DELAY_MS, { cause: error });
    else await settle();
    throw error;
  }

  async function analyzeRow(row: AnalysisRow, attempt: BackgroundJobAttempt | undefined) {
    const signal = deadlineSignal(ANALYZE_TIMEOUT_MS);
    try {
      const pages = await readSite(row.websiteUrl, signal);
      await settleAnalysis(row, await proposeCompany(deps, row, pages, signal), pages);
    } catch (error) {
      // Failed, whatever went wrong: the person can submit again.
      await handOff(row.id, attempt, error, () => settleAnalysis(row, { kind: "failed" }, []));
    }
  }

  /** Under the same conditions as a new bot's intro: never scripted, never without a model. */
  async function canStartChiefTurn(row: TeamRow) {
    if (deps.runtime.describe().capabilities.scripted) return false;
    try {
      await deps.resolveModel({ userId: row.userId, spaceId: row.spaceId });
      return true;
    } catch (error) {
      if (error instanceof UnavailableModelForAuthError) return false;
      throw error;
    }
  }

  async function chiefTurnPrompt(row: TeamRow, made: MaterializedTeam) {
    const user = await prisma.user.findUnique({
      where: { id: row.userId },
      select: { name: true },
    });
    return teamReadyPrompt({ userName: displayName(user?.name, ""), team: made.members });
  }

  /** One transaction ends it: confirmed, the app cards, the Chief's first turn, no backup. */
  async function settleTeam(row: TeamRow, made: MaterializedTeam) {
    const prompt = (await canStartChiefTurn(row)) ? await chiefTurnPrompt(row, made) : undefined;
    const target = { spaceId: row.spaceId, botId: made.chief.id, threadId: made.chief.threadId };
    const committed = await prisma.$transaction(async (tx) => {
      const { count } = await tx.companyOnboarding.updateMany({
        where: { id: row.id, status: "confirming" },
        data: { status: "confirmed", chiefBotId: made.chief.id, groupId: made.groupId },
      });
      if (count !== 1) return undefined;
      let seq: number | undefined;
      if (made.appCards.length) {
        const message = await createThreadMessageInTransaction(tx, {
          threadId: target.threadId,
          role: "bot",
          blocks: made.appCards,
        });
        seq = (
          await appendEventInTransaction(tx, {
            ...target,
            type: "thread.message.created",
            payload: { messageId: message.id, role: "bot", blocks: made.appCards },
          })
        ).seq;
      }
      await deps.jobs.cancelIn(tx, companyOnboardingJobKey(row.id));
      // A Chief the person already had may have had its first turn, and a bot gets only one.
      await tx.$queryRaw`SELECT id FROM threads WHERE id = ${target.threadId} FOR UPDATE`;
      if (
        !prompt ||
        (await tx.run.findFirst({ where: { botId: target.botId }, select: { id: true } }))
      )
        return { seq };
      const task = await tx.task.create({
        data: { ...target, userId: row.userId, prompt, status: "queued" },
      });
      const run = await tx.run.create({
        data: {
          ...target,
          taskId: task.id,
          userId: row.userId,
          status: "queued",
          trigger: "created",
        },
        select: { id: true },
      });
      return { runId: run.id, seq };
    }, THREAD_LOCK_TRANSACTION_OPTIONS);
    if (!committed) return;
    if (committed.seq !== undefined) await deps.events.notify(target.threadId, committed.seq);
    if (committed.runId) await wakeRun(deps.jobs, committed.runId);
    await deps.events.publishRosterChange?.({ spaceIds: [row.spaceId] });
    await deps.events.publishSpaceChange?.(row.spaceId, "company");
  }

  async function materializeRow(row: TeamRow, attempt: BackgroundJobAttempt | undefined) {
    const draft = readyDraft(storedDraft(row));
    if (!draft) throw new Error(`Company onboarding ${row.id} holds a draft confirm cannot build`);
    try {
      await withLease(
        prisma,
        companyOnboardingJobKey(row.id),
        { ttlMs: LEASE_TTL_MS },
        async (lease) => {
          const signal = deadlineSignal(MATERIALIZE_TIMEOUT_MS, lease.signal);
          await settleTeam(row, await materializeTeam(deps, row, draft, signal));
        },
      );
    } catch (error) {
      if (error instanceof LeaseHeldError) {
        // The holder settles and signals. The job looks again once a holder that died has lost
        // its lease, so the row cannot stay confirming.
        if (attempt) throw new RetryJobLaterError(LEASE_TTL_MS, { cause: error });
        return;
      }
      // Confirming again finishes the same draft and reuses what this try made.
      await handOff(row.id, attempt, error, async () => {
        const { count } = await prisma.companyOnboarding.updateMany({
          where: { id: row.id, status: "confirming" },
          data: { status: "confirm_failed" },
        });
        if (count === 1) await deps.events.publishSpaceChange?.(row.spaceId, "company");
      });
    }
  }

  const service: CompanyOnboardingService = {
    async read(actor) {
      const row = await prisma.companyOnboarding.findUnique({
        where: { spaceId: actor.spaceId },
        select: VIEW_COLUMNS,
      });
      if (row?.status === "reading" || row?.status === "confirming")
        // A backup job that ran out of tries, or vanished with a dead worker, would leave the
        // spinner up for good. A live one is left alone.
        await bestEffort(
          "company onboarding backup",
          deps.jobs.enqueue({
            ...companyOnboardingJob(row.id, new Date()),
            keepExisting: true,
            replaceLockedBefore: new Date(Date.now() - ABANDONED_LOCK_MS),
          }),
        );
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

    async confirm(actor, input) {
      const draft = readyDraft(input.draft);
      if (!draft)
        throw new ClientError("BAD_REQUEST", "This team cannot be made.", "company_draft_invalid");
      const row = await prisma.companyOnboarding.findUnique({
        where: { spaceId: actor.spaceId },
        select: { id: true, status: true, analysisId: true },
      });
      if (!row) throw new CompanyOnboardingConflictError("company_onboarding_stale");
      if (row.status === "proposed" || row.status === "confirm_failed") {
        if (row.analysisId !== input.analysisId)
          throw new CompanyOnboardingConflictError("company_onboarding_stale");
        // The first accepted draft wins, so a retry after a failed confirm makes the stored one.
        // Whoever retries makes it, in case the person who confirmed first has left the Space.
        const accepted = {
          userId: actor.userId,
          ...(row.status === "proposed" ? { draft } : {}),
        };
        const moved = await prisma.$transaction(async (tx) => {
          const { count } = await tx.companyOnboarding.updateMany({
            where: { id: row.id, status: row.status, analysisId: input.analysisId },
            data: { status: "confirming", ...accepted },
          });
          if (count === 1)
            await deps.jobs.enqueueIn(
              tx,
              companyOnboardingJob(
                row.id,
                new Date(Date.now() + MATERIALIZE_TIMEOUT_MS + BACKUP_MARGIN_MS),
              ),
            );
          return count === 1;
        });
        if (moved) await deps.events.publishSpaceChange?.(actor.spaceId, "company");
      } else if (row.status !== "confirming" && row.status !== "confirmed") {
        throw new CompanyOnboardingConflictError("company_onboarding_stale");
      }
      // A failure is logged and handed to the queue; the page waits for the signal.
      await bestEffort("company onboarding team", service.advance(row.id));
      return service.read(actor);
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
          draft: true,
        },
      });
      if (row?.status === "reading") await analyzeRow(row, attempt);
      if (row?.status === "confirming") await materializeRow(row, attempt);
    },
  };
  return service;
}

const SitePagesSchema = z.array(z.object({ url: z.string(), title: z.string(), text: z.string() }));

/** The pages a confirmed onboarding kept for this Space; none in any other state. */
export async function readCompanyPages(prisma: PrismaClient, spaceId: string): Promise<SitePage[]> {
  const row = await prisma.companyOnboarding.findFirst({
    where: { spaceId, status: "confirmed" },
    select: { id: true, pages: true },
  });
  if (!row) return [];
  return readJsonColumn(
    SitePagesSchema,
    row.pages,
    { table: "company_onboardings", column: "pages", id: row.id },
    { fallback: [] },
  );
}
