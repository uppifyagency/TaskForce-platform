import type { BackgroundJob } from "../background-jobs.js";

export function companyOnboardingJobKey(onboardingId: string): string {
  return `company.onboarding:${onboardingId}`;
}

/** Backup for a company onboarding's analysis or team, due once its own attempt has timed out. */
export function companyOnboardingJob(onboardingId: string, availableAt: Date): BackgroundJob {
  return {
    name: "company.onboarding",
    payload: { onboardingId },
    availableAt,
    replaceKey: companyOnboardingJobKey(onboardingId),
    maxAttempts: 3,
  };
}
