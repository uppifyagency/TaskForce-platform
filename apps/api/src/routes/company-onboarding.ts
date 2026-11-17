import type { RouterContext } from "./context.js";

export function companyOnboardingRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  const company = deps.env.companyOnboardingEnabled ? deps.companyOnboarding : undefined;
  return {
    company: authed.onboarding.company.handler(({ context }) =>
      company ? company.read(context.actor) : { status: "not_offered" as const },
    ),
  };
}
