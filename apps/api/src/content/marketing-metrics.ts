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
import { matchAppCatalog, matchConnectedAppCatalog, wallClock } from "@rakazo/core";
import { APP_CAPABILITY_SLUGS, appMatchesSlug } from "@rakazo/core/company";
import type { PrismaClient } from "@rakazo/db";
import { reconciledCatalog } from "../integrations/connection-catalog.js";
import { connectionContext } from "../integrations/connection-flows.js";
import { pickedMonth } from "./marketing.js";
import type { ExampleInput } from "./marketing-example.js";
import { exampleAds, exampleContacts, exampleDeals } from "./marketing-example.js";

const CAPABILITIES = ["ads", "crm"] as const satisfies readonly MarketingOffer["capability"][];

/**
 * The marketing apps the caller connected in this Space, and for each kind with none, the app to
 * connect. Both come from the caller's connection rows here, read after the catalog brought them in
 * line with the provider, never from the catalog's own flag: that one is per person, not per
 * Space. Connections are the caller's own, so a teammate's apps are never sources here.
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
      providers.map((provider) =>
        reconciledCatalog(deps.prisma, "marketing.metrics", actor, provider, context),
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

/**
 * Nothing reads a connected app yet, so every domain shows example figures. A reader replaces its
 * domain's example once a connected app has measured it.
 */
export async function marketingFigures(
  prisma: PrismaClient,
  actor: Actor,
  selection: { month?: string },
): Promise<MarketingFigures> {
  const { month, currentMonth, timezone } = await pickedMonth(prisma, actor, selection);
  const input: ExampleInput = {
    ...exampleApps,
    month,
    today: wallClock(new Date(), timezone).slice(0, 10),
  };
  return {
    month,
    currentMonth,
    example: true,
    ads: exampleAds(input),
    contacts: exampleContacts(input),
    deals: exampleDeals(input),
  };
}

/** The catalog name and logo of every app the figures name, the connected ones first. */
function namedApps(catalog: ConnectionCatalogItem[], sources: MarketingSource[]): MarketingApp[] {
  const apps = new Map<string, MarketingApp>();
  for (const source of sources)
    apps.set(source.app, { app: source.app, name: source.name, logo: source.logo });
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
