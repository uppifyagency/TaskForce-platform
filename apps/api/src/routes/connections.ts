import { availableChatApps, isAvailableChatApp } from "@rakazo/core";
import { IsolationError } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { reconciledCatalog } from "../integrations/connection-catalog.js";
import {
  beginConnection,
  completeConnection,
  connectionContext,
  revokeConnection,
} from "../integrations/connection-flows.js";
import type { RouterContext } from "./context.js";

/** Serialize begin/revoke for one user+provider so slug-wide remote deletes cannot race a new connect. */

export function connectionsRoutes(ctx: RouterContext) {
  const { deps, authed } = ctx;
  return {
    connections: {
      catalog: authed.connections.catalog.handler(async ({ context, input }) => {
        const adapterContext = connectionContext(
          context.actor,
          "connections.catalog",
          context.signal,
        );
        const providers = input.connectorId
          ? [deps.connectors.managed(input.connectorId)].filter(
              (provider): provider is NonNullable<typeof provider> => Boolean(provider),
            )
          : deps.connectors.managedProviders();
        const catalogs = await Promise.all(
          providers.map((provider) =>
            reconciledCatalog(
              deps.prisma,
              "connections.catalog",
              context.actor,
              provider,
              adapterContext,
              input.query,
            ),
          ),
        );
        const chatApps = deps.messaging?.enabled
          ? availableChatApps(deps.messaging.providers, Boolean(deps.messagingInstallations))
          : [];
        return catalogs
          .flat()
          .map((item) => (isAvailableChatApp(item, chatApps) ? { ...item, chatApp: true } : item));
      }),
      list: authed.connections.list.handler(async ({ context }) => {
        const rows = await deps.prisma.connection.findMany({
          where: { spaceId: context.actor.spaceId, userId: context.actor.userId },
        });
        return rows.map((row) => ({
          id: row.id,
          connectorId: row.connectorId,
          provider: row.provider,
          displayName: row.displayName,
          status: row.status as "pending" | "connected" | "revoked" | "error",
          capabilities: [],
          createdAt: row.createdAt.toISOString(),
        }));
      }),
      begin: authed.connections.begin.handler(({ context, input }) =>
        beginConnection(deps, context, input),
      ),
      complete: authed.connections.complete.handler(({ context, input }) =>
        completeConnection(deps, context, input),
      ),
      rename: authed.connections.rename.handler(async ({ context, input }) => {
        const existing = await deps.prisma.connection.findFirst({
          where: {
            id: input.connectionId,
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
          },
        });
        if (!existing) throw new IsolationError();
        const row = await deps.prisma.connection.update({
          where: { id: existing.id },
          data: { displayName: input.displayName },
        });
        return {
          id: row.id,
          connectorId: row.connectorId,
          provider: row.provider,
          displayName: row.displayName,
          status: row.status as "pending" | "connected" | "revoked" | "error",
          capabilities: [],
          createdAt: row.createdAt.toISOString(),
        };
      }),
      revoke: authed.connections.revoke.handler(({ context, input }) =>
        revokeConnection(deps, context, input),
      ),
      tools: authed.connections.tools.handler(async ({ context, input }) => {
        const connector = deps.connectors.managed(input.connectorId);
        if (!connector) return [];
        const row = await deps.prisma.connection.findFirst({
          where: {
            spaceId: context.actor.spaceId,
            userId: context.actor.userId,
            connectorId: input.connectorId,
            provider: input.provider,
            status: "connected",
          },
        });
        if (!row) return [];
        try {
          const adapterContext = {
            ...connectionContext(context.actor, "connections.tools", context.signal),
            connectedConnections: [
              {
                id: row.id,
                connectorId: input.connectorId,
                externalId: input.provider,
                displayName: row.displayName,
                providerRef: row.providerRef ?? undefined,
              },
            ],
            connectedProviders: [input.provider],
          };
          const tools = connector.listAppTools
            ? await connector.listAppTools(adapterContext, input.provider)
            : await connector.discoverTools(adapterContext);
          return tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
          }));
        } catch (error) {
          getLogger().error("connections.tools failed", error, {
            connectorId: input.connectorId,
            provider: input.provider,
          });
          return [];
        }
      }),
    },
  };
}
