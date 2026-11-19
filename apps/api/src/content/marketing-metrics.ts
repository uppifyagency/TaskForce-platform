import type { ConnectorRegistry } from "@rakazo/adapters";
import type {
  Actor,
  ConnectionCatalogItem,
  MarketingMetrics,
  MarketingOffer,
  MarketingSource,
} from "@rakazo/contracts";
import { matchAppCatalog, matchConnectedAppCatalog } from "@rakazo/core";
import { APP_CAPABILITY_SLUGS, appMatchesSlug } from "@rakazo/core/company";
import type { PrismaClient } from "@rakazo/db";
import { managedAppCatalog } from "../account/onboarding.js";
import { pickedMonth } from "./marketing.js";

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
  const { month, currentMonth } = await pickedMonth(deps.prisma, actor, input);
  const connectorIds = deps.connectors.managedProviders().map((provider) => provider.describe().id);
  if (connectorIds.length === 0) return { month, currentMonth, sources: [], offers: [] };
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
  return { month, currentMonth, sources, offers };
}

/** The best catalog app for a kind, unless the provider already reports one of them connected. */
function offeredApp(
  catalog: ConnectionCatalogItem[],
  slugs: readonly string[],
): ConnectionCatalogItem | undefined {
  const entries = slugs.flatMap((slug) => matchConnectedAppCatalog(catalog, slug) ?? []);
  return entries.some((entry) => entry.connected) ? undefined : entries[0];
}
