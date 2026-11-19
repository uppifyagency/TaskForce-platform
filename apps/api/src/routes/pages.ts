import { marketingSummary } from "../content/marketing.js";
import { marketingFigures, marketingMetrics } from "../content/marketing-metrics.js";
import {
  getPage,
  listPages,
  pinPage,
  removePage,
  renamePage,
  setPageVisibility,
  slotPage,
} from "../content/pages.js";
import type { RouterContext } from "./context.js";

export function pagesRoutes(ctx: RouterContext) {
  const { deps, authed, hasBoard } = ctx;
  const pageDeps = () => ({
    prisma: deps.prisma,
    secrets: deps.secrets,
    webOrigin: deps.env.webOrigin,
  });
  return {
    marketing: {
      summary: authed.marketing.summary.handler(({ context, input }) =>
        marketingSummary(
          { prisma: deps.prisma, boardEnabled: () => hasBoard(context.actor.userId) },
          context.actor,
          input,
        ),
      ),
      figures: authed.marketing.figures.handler(({ context, input }) =>
        marketingFigures(deps.prisma, context.actor, input),
      ),
      metrics: authed.marketing.metrics.handler(({ context, input }) =>
        marketingMetrics(
          { prisma: deps.prisma, connectors: deps.connectors },
          context.actor,
          input,
          context.signal,
        ),
      ),
    },
    pages: {
      list: authed.pages.list.handler(({ context, input }) =>
        listPages(deps.prisma, context.actor, input),
      ),
      slot: authed.pages.slot.handler(({ context, input }) =>
        slotPage(deps.prisma, context.actor, input.slot),
      ),
      get: authed.pages.get.handler(({ context, input }) =>
        getPage(pageDeps(), context.actor, input),
      ),
      rename: authed.pages.rename.handler(({ context, input }) =>
        renamePage(deps.prisma, context.actor, input.pageId, input.title),
      ),
      setVisibility: authed.pages.setVisibility.handler(({ context, input }) =>
        setPageVisibility(
          pageDeps(),
          context.actor,
          input,
          context.signal ?? new AbortController().signal,
        ),
      ),
      pin: authed.pages.pin.handler(({ context, input }) =>
        pinPage(deps.prisma, context.actor, input.pageId, input.pinned),
      ),
      remove: authed.pages.remove.handler(({ context, input }) =>
        removePage(pageDeps(), context.actor, input.pageId),
      ),
    },
  };
}
