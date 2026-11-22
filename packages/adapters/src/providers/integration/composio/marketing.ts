import type { Composio } from "@composio/core";
import type { AdapterContext, ConnectedAdsProvider, ConnectedConnector } from "@rakazo/adapter-kit";
import { getLogger } from "@rakazo/logging";
import { readMetaAds } from "./marketing-meta.js";

export function connectedAdsProvider(
  toolsForAccount: (
    connection: ConnectedConnector,
    id: string,
    context: AdapterContext,
  ) => Promise<Pick<Composio["tools"], "proxyExecute"> | undefined>,
): ConnectedAdsProvider {
  const supports = (app: string) => app.trim().toLowerCase() === "metaads";
  return {
    supports,
    async read(connection, range, context) {
      const connectedAccountId = connection.providerRef?.trim();
      if (!connectedAccountId || !supports(connection.externalId)) return undefined;
      try {
        const tools = await toolsForAccount(connection, connectedAccountId, context);
        if (!tools) return undefined;
        return await readMetaAds(
          (request) =>
            tools.proxyExecute({ ...request, connectedAccountId }, { signal: context.signal }),
          range,
        );
      } catch {
        // Provider errors may contain credentials or private campaign data.
        getLogger().warn("Could not read a connected advertising report");
        return undefined;
      }
    },
  };
}
