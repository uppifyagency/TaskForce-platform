import { ClientError } from "@rakazo/core";
import type { RouterDeps } from "../router.js";
import type { RouterContext } from "./context.js";

class CompanyOnboardingNotOfferedError extends ClientError {
  constructor() {
    super("NOT_FOUND", "Not Found");
  }
}

/** The service while the server offers the company step; undefined while it has it off. */
export function offeredCompanyOnboarding(deps: RouterDeps) {
  return deps.env?.companyOnboardingEnabled ? deps.companyOnboarding : undefined;
}

export function companyOnboardingRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  const company = offeredCompanyOnboarding(deps);
  // A write on a server that has it off does not exist, like the calls procedures.
  const offered = () => {
    if (!company) throw new CompanyOnboardingNotOfferedError();
    return company;
  };
  return {
    company: authed.onboarding.company.handler(({ context }) =>
      company ? company.read(context.actor) : { status: "not_offered" as const },
    ),
    analyzeCompany: authed.onboarding.analyzeCompany.handler(({ context, input }) =>
      offered().analyze(context.actor, input),
    ),
    // Not in ROSTER_PROCEDURES: the team is also finished by the worker, so the service signals.
    confirmCompany: authed.onboarding.confirmCompany.handler(({ context, input }) =>
      offered().confirm(context.actor, input),
    ),
  };
}
