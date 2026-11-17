import type { AgentRunRequest, AgentRuntime, AgentRuntimeEvent } from "@rakazo/adapter-kit";
import { ModelAccountError, ModelOutputError } from "@rakazo/adapter-kit";
import type { CompanyDraft, CompanyTeamMember } from "@rakazo/contracts";
import {
  BOT_NAME_MAX_LENGTH,
  COMPANY_MEMBER_NAME_MIN,
  COMPANY_NAME_MAX,
  COMPANY_PERSONALITY_MAX,
  COMPANY_SUMMARY_MAX,
  COMPANY_SUMMARY_MIN,
} from "@rakazo/contracts";
import type { RoleDefinition } from "@rakazo/core/company";
import { findRole, newCompanyMemberId, parseRoleId, ROLE_CATALOG } from "@rakazo/core/company";
import type { PrismaClient } from "@rakazo/db";
import { recordUsage } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import * as z from "zod";
import { parseModelJson } from "../model-json.js";
import { UnavailableModelForAuthError } from "../model-selection.js";
import {
  companyProposalInstructions,
  companyProposalPrompt,
  companyProposalRetryNote,
  PROPOSED_SPECIALISTS_MAX,
} from "./company-proposal.prompt.js";
import type { SitePage } from "./site-reader.js";

export type ProposalOutcome =
  | { kind: "proposed"; draft: CompanyDraft }
  /** The model account refused the call; another try will not help until it is fixed. */
  | { kind: "failed" };

/** Loose on purpose: one bad field costs that field, not the whole answer. */
export const ModelProposalSchema = z.object({
  companyName: z.string().default(""),
  summary: z.string().default(""),
  industry: z.string().default(""),
  audience: z.string().default(""),
  tone: z.string().default(""),
  uncertainties: z.array(z.string()).default([]),
  colleagues: z
    .array(
      z.object({
        roleId: z.string(),
        name: z.string().default(""),
        personality: z.string().default(""),
      }),
    )
    .default([]),
});
export type ModelProposal = z.infer<typeof ModelProposalSchema>;

export interface ProposalDeps {
  prisma: PrismaClient;
  runtime: AgentRuntime;
  resolveModel: (scope: { userId: string; spaceId: string }) => Promise<AgentRunRequest["model"]>;
}

export interface ProposalSubject {
  id: string;
  spaceId: string;
  userId: string;
  websiteUrl: string;
  description: string;
  language: string;
}

type UsageEvent = Extract<AgentRuntimeEvent, { type: "usage" }>;
const FAILED_TEXT = /^(?:I hit a problem:|Unknown model )/i;

/**
 * One call with no tools and no history. With no model to ask, or an answer that cannot be used
 * twice, the person still gets a draft built from the catalog. Throws `TransientModelError` for
 * the caller to retry.
 */
export async function proposeCompany(
  deps: ProposalDeps,
  subject: ProposalSubject,
  pages: readonly SitePage[],
  signal: AbortSignal,
): Promise<ProposalOutcome> {
  const context = { description: subject.description, websiteUrl: subject.websiteUrl, pages };
  const scope = { userId: subject.userId, spaceId: subject.spaceId };
  let model: AgentRunRequest["model"];
  try {
    model = await deps.resolveModel(scope);
  } catch (error) {
    if (!(error instanceof UnavailableModelForAuthError)) throw error;
    return { kind: "proposed", draft: defaultDraft(context) };
  }
  if (!deps.runtime.describe().capabilities.compaction || model.provider === "scripted") {
    return { kind: "proposed", draft: defaultDraft(context) };
  }
  const id = `company-onboarding:${subject.id}`;
  const record = async (event: UsageEvent) => {
    await recordUsage(deps.prisma, event, { ...scope, operationId: id, operationKind: "setup" });
  };
  const ask = async (prompt: string) => {
    let text = "";
    for await (const event of deps.runtime.run(
      {
        botId: id,
        threadId: id,
        runId: id,
        usageOperationKind: "setup",
        onUsage: record,
        prompt,
        instructions: companyProposalInstructions({
          roles: ROLE_CATALOG,
          language: subject.language,
        }),
        history: [],
        tools: [],
        model: { ...model, thinkingLevel: "off" },
        allowSilentEmpty: true,
      },
      { operationId: id, traceId: id, ...scope, signal },
    )) {
      if (event.type === "usage" && !event.accounted) await record(event);
      if (event.type === "done" && event.text) text = event.text.trim();
    }
    return FAILED_TEXT.test(text) ? undefined : parseModelJson(text, ModelProposalSchema);
  };
  const prompt = companyProposalPrompt(context);
  try {
    const proposal =
      (await ask(prompt)) ??
      (await ask(
        prompt +
          companyProposalRetryNote(
            "it was not one JSON object with companyName, summary and colleagues",
          ),
      ));
    if (proposal) return { kind: "proposed", draft: normalizeProposal(proposal, context) };
  } catch (error) {
    if (error instanceof ModelAccountError) return { kind: "failed" };
    if (!(error instanceof ModelOutputError)) throw error;
  }
  getLogger().warn("company proposal unusable; using the default team", {
    onboardingId: subject.id,
  });
  return { kind: "proposed", draft: defaultDraft(context) };
}

interface DraftContext {
  description: string;
  websiteUrl: string;
  pages: readonly SitePage[];
}

const clip = (value: string, max: number) => value.trim().slice(0, max).trim();

function companyName(context: DraftContext): string {
  const title = clip(context.pages[0]?.title ?? "", COMPANY_NAME_MAX);
  if (title) return title;
  return URL.canParse(context.websiteUrl)
    ? new URL(context.websiteUrl).hostname.replace(/^www\./, "")
    : clip(context.websiteUrl, COMPANY_NAME_MAX);
}

function member(role: RoleDefinition, name = "", personality = ""): CompanyTeamMember {
  const trimmed = clip(name, BOT_NAME_MAX_LENGTH);
  return {
    id: newCompanyMemberId(),
    roleId: role.id,
    name: trimmed.length >= COMPANY_MEMBER_NAME_MIN ? trimmed : role.title,
    personality: clip(personality, COMPANY_PERSONALITY_MAX),
  };
}

const defaultTeam = () =>
  ROLE_CATALOG.filter((role) => role.inDefaultTeam).map((role) => member(role));

/** A draft with no model: the catalog's default team and no claims beyond the description. */
export function defaultDraft(context: DraftContext): CompanyDraft {
  return {
    profile: {
      name: companyName(context),
      summary: clip(context.description, COMPANY_SUMMARY_MAX),
      industry: "",
      audience: "",
      tone: "",
      uncertainties: [],
    },
    team: defaultTeam(),
  };
}

/** The only place model text becomes a draft. Always returns one confirm accepts. */
export function normalizeProposal(proposal: ModelProposal, context: DraftContext): CompanyDraft {
  const seen = new Set<string>();
  const team: CompanyTeamMember[] = [];
  for (const colleague of proposal.colleagues) {
    const roleId = parseRoleId(colleague.roleId.trim());
    if (!roleId || seen.has(roleId) || team.length >= PROPOSED_SPECIALISTS_MAX) continue;
    seen.add(roleId);
    team.push(member(findRole(roleId), colleague.name, colleague.personality));
  }
  const summary = clip(proposal.summary, COMPANY_SUMMARY_MAX);
  return {
    profile: {
      name: clip(proposal.companyName, COMPANY_NAME_MAX) || companyName(context),
      summary:
        summary.length >= COMPANY_SUMMARY_MIN
          ? summary
          : clip(context.description, COMPANY_SUMMARY_MAX),
      industry: clip(proposal.industry, 200),
      audience: clip(proposal.audience, 500),
      tone: clip(proposal.tone, 300),
      uncertainties: proposal.uncertainties
        .map((item) => clip(item, 300))
        .filter(Boolean)
        .slice(0, 8),
    },
    team: team.length ? team : defaultTeam(),
  };
}
