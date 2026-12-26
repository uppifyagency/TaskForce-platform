import type { AdapterContext, ConnectedConnector } from "@rakazo/adapter-kit";
import { describe, expect, it, vi } from "vitest";
import { connectedAdsProvider } from "./marketing.js";

const connection: ConnectedConnector = {
  connectorId: "composio",
  externalId: "metaads",
  displayName: "Ads",
  id: "local",
  providerRef: "account-ref",
};
const context: AdapterContext = {
  userId: "person",
  spaceId: "space",
  operationId: "figures",
  traceId: "trace",
  signal: new AbortController().signal,
};
const period = { from: "2026-02-01", to: "2026-02-28" };

describe("connected ad reports", () => {
  it("sends each request through the exact authorized account", async () => {
    const proxyExecute = vi.fn().mockResolvedValue({ status: 200, data: { data: [] } });
    const authorize = vi.fn().mockResolvedValue({ proxyExecute });
    const reader = connectedAdsProvider(authorize);
    expect(await reader.read(connection, period, context)).toEqual([]);
    expect(authorize).toHaveBeenCalledWith(connection, "account-ref", context);
    expect(proxyExecute).toHaveBeenCalledWith(
      expect.objectContaining({ connectedAccountId: "account-ref", method: "GET" }),
      { signal: context.signal },
    );
    authorize.mockResolvedValue(undefined);
    expect(await reader.read(connection, period, context)).toBeUndefined();
    expect(proxyExecute).toHaveBeenCalledTimes(1);
  });
  it("reads reports through the versioned action pinned to the authorized person and account", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({
        successful: true,
        error: null,
        data: {
          results: [{ customer: { id: "123", currencyCode: "EUR", timeZone: "Europe/Rome" } }],
        },
      })
      .mockResolvedValueOnce({ successful: true, error: null, data: { results: [] } });
    const authorize = vi.fn().mockResolvedValue({ execute });
    const google = { ...connection, externalId: "googleads" };
    const reader = connectedAdsProvider(authorize);
    expect(await reader.read(google, period, context)).toMatchObject([
      { accountId: "123", observations: [] },
    ]);
    expect(authorize).toHaveBeenCalledWith(google, "account-ref", context);
    for (const [tool, request, options] of execute.mock.calls) {
      expect(tool).toBe("GOOGLEADS_SEARCH_GAQL");
      expect(request).toMatchObject({
        connectedAccountId: "account-ref",
        userId: context.userId,
        version: "20261116_00",
      });
      expect(request.arguments).not.toHaveProperty("customer_id");
      expect(options.signal).toBe(context.signal);
    }
    execute.mockResolvedValue({ successful: false, error: "unavailable", data: { results: [] } });
    expect(await reader.read(google, period, context)).toBeUndefined();
  });
  it("requires an exact reference and a supported app before opening an account", async () => {
    const authorize = vi.fn();
    const reader = connectedAdsProvider(authorize);
    for (const invalid of [
      { ...connection, providerRef: undefined },
      { ...connection, externalId: "calendar" },
    ])
      expect(await reader.read(invalid, period, context)).toBeUndefined();
    expect(authorize).not.toHaveBeenCalled();
  });
});
