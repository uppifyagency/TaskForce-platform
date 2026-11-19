import type {
  AdapterContext,
  ConnectorCatalogItem,
  ManagedConnectorProvider,
} from "@rakazo/adapter-kit";
import { planLiveConnectionSync } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { Prisma, PrismaClient } from "@rakazo/db";
import { recordSecurityEvent } from "@rakazo/db";
import { bestEffort, getLogger } from "@rakazo/logging";
import { connectionCreatedEvent } from "../auth/security-audit.js";

type CatalogProcedure = "connections.catalog" | "marketing.metrics";

async function reconcileConnections(
  prisma: PrismaClient,
  procedure: CatalogProcedure,
  owner: Pick<Actor, "spaceId" | "userId">,
  connectorId: string,
  connectedProviders: string[],
  reconnectRefs: string[],
): Promise<void> {
  const connectedProviderKeys = new Set(
    connectedProviders.map((provider) => provider.trim().toLowerCase()),
  );
  const rows = (
    await prisma.connection.findMany({
      where: {
        spaceId: owner.spaceId,
        userId: owner.userId,
        connectorId,
        status: { in: ["pending", "connected"] },
      },
      select: { id: true, provider: true, displayName: true, status: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    })
  ).filter((row: { provider: string }) =>
    connectedProviderKeys.has(row.provider.trim().toLowerCase()),
  );
  const sync = planLiveConnectionSync(rows, connectedProviders);
  // One update per row so the credential event goes only to rows this call actually connected.
  const connectedIds: string[] = [];
  const updates = [
    ...sync.connectIds.map((id) => async (tx: Prisma.TransactionClient) => {
      const updated = await tx.connection.updateMany({
        where: { id, spaceId: owner.spaceId, userId: owner.userId, status: "pending" },
        data: { status: "connected" },
      });
      if (updated.count > 0) connectedIds.push(id);
    }),
    ...(sync.revokeIds.length > 0
      ? [
          (tx: Prisma.TransactionClient) =>
            tx.connection.updateMany({
              where: {
                id: { in: sync.revokeIds },
                spaceId: owner.spaceId,
                userId: owner.userId,
                status: "pending",
              },
              data: { status: "revoked" },
            }),
        ]
      : []),
    // The provider reports these accounts dead, so the app offers to connect them again.
    ...(reconnectRefs.length > 0
      ? [
          (tx: Prisma.TransactionClient) =>
            tx.connection.updateMany({
              where: {
                spaceId: owner.spaceId,
                userId: owner.userId,
                connectorId,
                status: "connected",
                providerRef: { in: reconnectRefs },
              },
              data: { status: "error" },
            }),
        ]
      : []),
  ];
  // Interactive rather than a batch: a batch cannot carry the request's database context.
  if (updates.length > 0)
    await prisma.$transaction(async (tx) => {
      for (const update of updates) await update(tx);
    });
  for (const id of connectedIds) {
    await recordSecurityEvent(connectionCreatedEvent(procedure, id, owner));
  }
}

/**
 * One provider's catalog for the caller, after bringing the caller's connection rows in this Space
 * in line with it: a pending row the provider now reports connected becomes connected, and an
 * account the provider reports dead asks to be connected again. A provider that fails lists nothing.
 */
export async function reconciledCatalog(
  prisma: PrismaClient,
  procedure: CatalogProcedure,
  actor: Pick<Actor, "spaceId" | "userId">,
  provider: ManagedConnectorProvider,
  context: AdapterContext,
  query?: string,
): Promise<ConnectorCatalogItem[]> {
  try {
    const [items, reconnectRefs] = await Promise.all([
      provider.catalog(context, query),
      bestEffort(
        `${provider.describe().id} reconnect lookup`,
        provider.listReconnectRefs?.(context),
      ).then((refs) => refs ?? []),
    ]);
    const nowConnected = items.filter((item) => item.connected).map((item) => item.slug);
    if (nowConnected.length > 0 || reconnectRefs.length > 0) {
      await reconcileConnections(
        prisma,
        procedure,
        actor,
        provider.describe().id,
        nowConnected,
        reconnectRefs,
      ).catch((error) => {
        getLogger().error(`${provider.describe().id} connection reconciliation failed`, error);
      });
    }
    return items;
  } catch {
    return [];
  }
}
