import type { Composio } from "@composio/core";
import type { AdapterContext, ConnectedAdsProvider, ConnectedConnector } from "@rakazo/adapter-kit";
import { getLogger } from "@rakazo/logging";
import { googleAdsVersion, readGoogleAds } from "./marketing-google.js";
import { readMetaAds } from "./marketing-meta.js";

export function connectedAdsProvider(
  toolsForAccount: (
    connection: ConnectedConnector,
    id: string,
    context: AdapterContext,
  ) => Promise<Pick<Composio["tools"], "execute" | "proxyExecute"> | undefined>,
): ConnectedAdsProvider {
  const supports = (app: string) => ["metaads", "googleads"].includes(app.trim().toLowerCase());
  return {
    supports,
    async read(connection, range, context) {
      const connectedAccountId = connection.providerRef?.trim();
      if (!connectedAccountId || !supports(connection.externalId)) return undefined;
      try {
        const tools = await toolsForAccount(connection, connectedAccountId, context);
        if (!tools) return undefined;
        if (connection.externalId.trim().toLowerCase() === "googleads") {
          return await readGoogleAds(async (tool, args) => {
            context.signal.throwIfAborted();
            const result = await tools.execute(
              tool,
              {
                userId: context.userId,
                connectedAccountId,
                version: googleAdsVersion,
                arguments: args,
              },
              { signal: context.signal },
            );
            if (!result.successful || result.error) throw new Error("Ad report query failed");
            return result.data;
          }, range);
        }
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
