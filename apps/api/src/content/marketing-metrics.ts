import type { ConnectorRegistry } from "@rakazo/adapters";
import type {
  Actor,
  ConnectionCatalogItem,
  MarketingApp,
  MarketingFigures,
  MarketingMetrics,
  MarketingOffer,
  MarketingSource,
} from "@rakazo/contracts";
import { shiftMonth } from "@rakazo/contracts";
import { deadlineSignal, matchAppCatalog, matchConnectedAppCatalog, wallClock } from "@rakazo/core";
import { APP_CAPABILITY_SLUGS, appMatchesSlug } from "@rakazo/core/company";
import type { PrismaClient } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import { connectionContext } from "../integrations/connection-flows.js";
import { pickedMonth } from "./marketing.js";
import { campaignReport } from "./marketing-ad-report.js";
import type { ExampleInput } from "./marketing-example.js";
import { exampleAds, exampleContacts, exampleDeals, monthDays } from "./marketing-example.js";

const CAPABILITIES = ["ads", "crm"] as const satisfies readonly MarketingOffer["capability"][];

/**
 * The marketing apps the caller connected in this Space, and for each kind with none, the app to
 * connect. Only a completed connection in this Space is a source.
 * The catalog supplies app metadata and can report connections from the person's other Spaces.
 */
export async function marketingMetrics(
  deps: { prisma: PrismaClient; connectors: ConnectorRegistry },
  actor: Actor,
  input: { month?: string },
  signal?: AbortSignal,
): Promise<MarketingMetrics> {
  const { month, currentMonth } = await pickedMonth(deps.prisma, actor, input);
  const providers = deps.connectors.managedProviders();
  if (providers.length === 0) return { month, currentMonth, sources: [], offers: [], apps: [] };
  const context = connectionContext(actor, "marketing.metrics", signal);
  const catalog = (
    await Promise.all(
      providers.map(
        async (provider) =>
          (await bestEffort("marketing app catalog", provider.catalog(context))) ?? [],
      ),
    )
  ).flat();
  const connectorIds = providers.map((provider) => provider.describe().id);
  const rows = await deps.prisma.connection.findMany({
    where: {
      spaceId: actor.spaceId,
      userId: actor.userId,
      connectorId: { in: connectorIds },
      status: "connected",
    },
    select: { id: true, connectorId: true, provider: true, displayName: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const sources: MarketingSource[] = [];
  const offers: MarketingOffer[] = [];
  for (const capability of CAPABILITIES) {
    const slugs = APP_CAPABILITY_SLUGS[capability];
    const connected = rows.filter((row) =>
      slugs.some((slug) => appMatchesSlug(row.provider, slug)),
    );
    for (const row of connected) {
      const entry = matchAppCatalog(
        catalog.filter((item) => item.connectorId === row.connectorId),
        row.provider,
      );
      sources.push({
        connectionId: row.id,
        connectorId: row.connectorId,
        app: row.provider,
        // Its own name tells two accounts of one app apart.
        name: row.displayName.trim() || entry?.name || row.provider,
        logo: entry?.logo ?? null,
        domains: [],
        state: { kind: "not_measured", reason: "never_read" },
      });
    }
    const offer = connected.length === 0 ? offeredApp(catalog, slugs) : undefined;
    if (offer) offers.push({ capability, item: offer });
  }
  return {
    month,
    currentMonth,
    sources,
    offers,
    apps: namedApps(catalog, sources),
  };
}

const [firstAds = "", secondAds = firstAds] = APP_CAPABILITY_SLUGS.ads;
const exampleApps = {
  adApps: [firstAds, secondAds],
  crmApp: APP_CAPABILITY_SLUGS.crm[0] ?? "",
} as const;

/** Read only the caller's completed connections. Monthly reports do not need the app catalog. */
export async function marketingFigures(
  deps: { prisma: PrismaClient; connectors: ConnectorRegistry },
  actor: Actor,
  selection: { month?: string },
  signal?: AbortSignal,
): Promise<MarketingFigures> {
  const { month, currentMonth, timezone } = await pickedMonth(deps.prisma, actor, selection);
  const today = wallClock(new Date(), timezone).slice(0, 10);
  const input: ExampleInput = { ...exampleApps, month, today };
  const figures = {
    month,
    currentMonth,
    contacts: exampleContacts(input),
    deals: exampleDeals(input),
  };
  const readers = new Map(
    deps.connectors
      .managedProviders()
      .flatMap((provider) =>
        provider.adsProvider ? [[provider.describe().id, provider.adsProvider] as const] : [],
      ),
  );
  const rows = readers.size
    ? await deps.prisma.connection.findMany({
        where: {
          spaceId: actor.spaceId,
          userId: actor.userId,
          status: "connected",
          connectorId: { in: [...readers.keys()] },
        },
        select: {
          id: true,
          connectorId: true,
          provider: true,
          displayName: true,
          providerRef: true,
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      })
    : [];
  const previousMonth = shiftMonth(month, -1);
  const to = monthDays(month, today).at(-1)!;
  const context = connectionContext(actor, "marketing.figures", deadlineSignal(45000, signal));
  const reads = rows.map(async (row) => {
    const reader = readers.get(row.connectorId);
    if (!reader?.supports(row.provider)) return undefined;
    const connection = {
      id: row.id,
      connectorId: row.connectorId,
      externalId: row.provider,
      displayName: row.displayName,
      providerRef: row.providerRef ?? undefined,
    };
    const accounts = connection.providerRef
      ? await reader.read(connection, { from: `${previousMonth}-01`, to }, context)
      : undefined;
    return { connectionId: row.id, app: row.provider, accounts: accounts ?? [] };
  });
  const reports = (await Promise.all(reads)).filter((row) => row !== undefined);
  signal?.throwIfAborted();
  if (!reports.length) return { ...figures, example: true, ads: exampleAds(input) };
  const ads = campaignReport(reports, month, previousMonth, today);
  return {
    month,
    currentMonth,
    contacts: null,
    deals: null,
    examples: { contacts: figures.contacts, deals: figures.deals },
    example: false,
    ads: null,
    measuredAds: ads.totals.length ? ads : null,
    adSources: reports.map(({ connectionId, accounts }) => ({
      connectionId,
      state: accounts.some(
        (account) =>
          (account.zeroThrough !== undefined && account.zeroThrough >= `${month}-01`) ||
          account.observations.some((row) => row.day.startsWith(month)),
      )
        ? "measured"
        : "unavailable",
    })),
  };
}

/** The catalog name and logo of every app the figures name, the connected ones first. */
function namedApps(catalog: ConnectionCatalogItem[], sources: MarketingSource[]): MarketingApp[] {
  const apps = new Map<string, MarketingApp>();
  for (const source of sources) {
    const entry = matchAppCatalog(
      catalog.filter((item) => item.connectorId === source.connectorId),
      source.app,
    );
    if (entry) apps.set(source.app, { app: source.app, name: entry.name, logo: entry.logo });
  }
  const named = [...exampleApps.adApps, exampleApps.crmApp];
  for (const app of named) {
    if (apps.has(app)) continue;
    const entry = matchConnectedAppCatalog(catalog, app);
    if (entry) apps.set(app, { app, name: entry.name, logo: entry.logo });
  }
  return [...apps.values()];
}

/**
 * The best catalog app for a kind. Nothing of that kind is connected in this Space, so the card
 * offers to connect it here even when the provider has it connected for the person elsewhere.
 */
function offeredApp(
  catalog: ConnectionCatalogItem[],
  slugs: readonly string[],
): ConnectionCatalogItem | undefined {
  const entry = slugs.flatMap((slug) => matchConnectedAppCatalog(catalog, slug) ?? [])[0];
  return entry && { ...entry, connected: false };
}
