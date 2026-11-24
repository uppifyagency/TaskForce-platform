import type { CompanyDraft, CompanyOnboarding } from "@rakazo/contracts";

export type ProposedCompany = Extract<CompanyOnboarding, { status: "proposed" }>;

/** What a company step screen shows for the server's view of it. */
export type CompanyStep =
  /** No answer yet, or the team is being made. */
  | { kind: "wait" }
  /** Not offered, or the read was refused: the first bot step takes over. */
  | { kind: "handOver" }
  /** `submitted` is present only after a failed reading, so the form shows the error. */
  | { kind: "form"; submitted?: { websiteUrl: string; description: string } }
  | { kind: "reading" }
  | { kind: "review"; proposed: ProposedCompany }
  /** The accepted draft is final: the only way on is to make it again. */
  | { kind: "retryTeam"; analysisId: string; draft: CompanyDraft }
  | { kind: "done"; chiefBotId: string };

export function companyStep(view: CompanyOnboarding | undefined, refused: boolean): CompanyStep {
  if (refused) return { kind: "handOver" };
  if (!view) return { kind: "wait" };
  switch (view.status) {
    case "not_offered":
      return { kind: "handOver" };
    case "empty":
      return { kind: "form" };
    case "failed":
      return {
        kind: "form",
        submitted: { websiteUrl: view.websiteUrl, description: view.description },
      };
    case "reading":
      return { kind: "reading" };
    case "proposed":
      return { kind: "review", proposed: view };
    case "confirming":
      return { kind: "wait" };
    case "confirm_failed":
      return { kind: "retryTeam", analysisId: view.analysisId, draft: view.draft };
    case "confirmed":
      return { kind: "done", chiefBotId: view.chiefBotId };
    default:
      return view satisfies never;
  }
}
