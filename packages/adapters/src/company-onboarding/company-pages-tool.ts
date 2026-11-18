import type { PrismaClient } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { ToolHandlers } from "../runs/tools/run-tool-gate.js";
import { readCompanyPages } from "./index.js";
import type { SitePage } from "./site-reader.js";

/**
 * Offered in every kind of run in the Space, channels and other members' runs included: the text
 * is a copy of public pages. With the server flag off nothing is read.
 */
export async function companyPagesOffered(
  deps: { prisma: PrismaClient; companyOnboardingEnabled?: boolean },
  spaceId: string,
): Promise<boolean> {
  if (deps.companyOnboardingEnabled !== true) return false;
  // A run starts without the tool when the pages cannot be read.
  const pages = await bestEffort("company pages offer", readCompanyPages(deps.prisma, spaceId));
  return (pages?.length ?? 0) > 0;
}

/** Lists the saved pages, or returns one page's text in the shape web_fetch gives a page. */
export function companyPagesResult(pages: readonly SitePage[], url: unknown) {
  const listed = pages.map(({ url, title }) => ({ url, title }));
  const wanted = typeof url === "string" ? url.trim() : "";
  if (!wanted) return { pages: listed };
  const page = pages.find((saved) => saved.url === wanted);
  if (!page) return { error: "No saved company page has that address.", pages: listed };
  return page;
}

export const companyPagesTools: ToolHandlers = {
  async company_pages(ctx, call) {
    // A call can outlive the offer: an earlier one may still be in the thread's history.
    const pages =
      ctx.deps.companyOnboardingEnabled === true
        ? await readCompanyPages(ctx.deps.prisma, ctx.run.spaceId)
        : [];
    return call.finish(companyPagesResult(pages, call.args.url));
  },
};
