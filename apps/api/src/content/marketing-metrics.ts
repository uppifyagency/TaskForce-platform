import type { ConnectorRegistry } from "@rakazo/adapters";
import type {
  Actor,
  ConnectionCatalogItem,
  MarketingApp,
  MarketingMetrics,
  MarketingOffer,
  MarketingSource,
} from "@rakazo/contracts";
import { matchAppCatalog, matchConnectedAppCatalog, wallClock } from "@rakazo/core";
import { APP_CAPABILITY_SLUGS, appMatchesSlug } from "@rakazo/core/company";
import type { PrismaClient } from "@rakazo/db";
import { managedAppCatalog } from "../account/onboarding.js";
import { pickedMonth } from "./marketing.js";
import type { ExampleInput } from "./marketing-example.js";
import { exampleAds, exampleContacts, exampleDeals } from "./marketing-example.js";

const CAPABILITIES = ["ads", "crm"] as const satisfies readonly MarketingOffer["capability"][];

/**
 * The marketing apps the caller connected in this Space, and for each kind with none, the app to
 * connect. Connections are the caller's own, so a teammate's apps are never sources here.
 */
export async function marketingMetrics(
  deps: { prisma: PrismaClient; connectors: ConnectorRegistry },
  actor: Actor,
  input: { month?: string },
): Promise<MarketingMetrics> {
  const { month, currentMonth, timezone } = await pickedMonth(deps.prisma, actor, input);
  const figures = exampleFigures({ month, today: wallClock(new Date(), timezone).slice(0, 10) });
  const connectorIds = deps.connectors.managedProviders().map((provider) => provider.describe().id);
  if (connectorIds.length === 0)
    return { month, currentMonth, sources: [], offers: [], apps: [], ...figures };
  const [rows, catalog] = await Promise.all([
    deps.prisma.connection.findMany({
      where: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        connectorId: { in: connectorIds },
        status: "connected",
      },
      select: { id: true, connectorId: true, provider: true, displayName: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    managedAppCatalog(deps.connectors, actor, "marketing.metrics"),
  ]);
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
        name: entry?.name ?? row.displayName,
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
    apps: namedApps(catalog, sources, figures),
    ...figures,
  };
}

/**
 * Nothing reads a connected app yet, so every domain shows example figures. A reader replaces its
 * domain's example once a connected app has measured it.
 */
function exampleFigures(
  when: Pick<ExampleInput, "month" | "today">,
): Pick<MarketingMetrics, "example" | "ads" | "contacts" | "deals"> {
  const [firstAds = "", secondAds = firstAds] = APP_CAPABILITY_SLUGS.ads;
  const input: ExampleInput = {
    ...when,
    adApps: [firstAds, secondAds],
    crmApp: APP_CAPABILITY_SLUGS.crm[0] ?? "",
  };
  return {
    example: true,
    ads: exampleAds(input),
    contacts: exampleContacts(input),
    deals: exampleDeals(input),
  };
}

/** The catalog name and logo of every app the figures name, the connected ones first. */
function namedApps(
  catalog: ConnectionCatalogItem[],
  sources: MarketingSource[],
  figures: Pick<MarketingMetrics, "ads" | "contacts">,
): MarketingApp[] {
  const apps = new Map<string, MarketingApp>();
  for (const source of sources)
    apps.set(source.app, { app: source.app, name: source.name, logo: source.logo });
  const named = [
    ...(figures.ads?.channels ?? []).map((row) => row.app),
    ...(figures.contacts?.sources ?? []).flatMap((row) => row.app ?? []),
  ];
  for (const app of named) {
    if (apps.has(app)) continue;
    const entry = matchConnectedAppCatalog(catalog, app);
    if (entry) apps.set(app, { app, name: entry.name, logo: entry.logo });
  }
  return [...apps.values()];
}

/** The best catalog app for a kind, unless the provider already reports one of them connected. */
function offeredApp(
  catalog: ConnectionCatalogItem[],
  slugs: readonly string[],
): ConnectionCatalogItem | undefined {
  const entries = slugs.flatMap((slug) => matchConnectedAppCatalog(catalog, slug) ?? []);
  return entries.some((entry) => entry.connected) ? undefined : entries[0];
}
