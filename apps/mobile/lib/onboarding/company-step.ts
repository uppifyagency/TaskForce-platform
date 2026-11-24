import type { CompanyOnboarding } from "@rakazo/contracts";
import { isRetryableError } from "@rakazo/core";

/** Where a new account's empty inbox goes next. */
export type FirstRun = "company" | "firstBot" | "done" | "later";

/**
 * Reads the company step once. A retryable failure answers "later" (the next inbox load asks
 * again); a refusal, `not_offered`, or an account that still needs a model answers "firstBot".
 */
export async function firstRunPath(
  readCompany: () => Promise<CompanyOnboarding>,
  needsModel: boolean,
): Promise<FirstRun> {
  // The reading needs a connected model, which this app does not ask for before the step.
  if (needsModel) return "firstBot";
  try {
    const { status } = await readCompany();
    if (status === "not_offered") return "firstBot";
    return status === "confirmed" ? "done" : "company";
  } catch (error) {
    // An older server lacks the procedure: today's first bot.
    return isRetryableError(error) ? "later" : "firstBot";
  }
}

let shown = false;

/**
 * Opens the step unless it is already showing. The inbox reloads on every roster signal, so
 * without this each reload would push another copy; the screen clears it when it unmounts.
 */
export function openCompanyStep(router: { push(href: "/company"): void }): void {
  if (shown) return;
  shown = true;
  router.push("/company");
}

export function setCompanyStepShown(value: boolean): void {
  shown = value;
}

export function isCompanyStepShown(): boolean {
  return shown;
}
