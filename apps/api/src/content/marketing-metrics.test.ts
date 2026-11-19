import { createRouterClient } from "@orpc/server";
import type { ConnectionCatalogItem } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router-test-support.js";

const ACTOR = {
  spaceId: "space-1",
  userId: "user-1",
  email: "user@rakazo.test",
  isDeploymentOwner: false,
};

type Row = { id: string; connectorId: string; provider: string; displayName: string };

function app(slug: string, name: string, connected = false): ConnectionCatalogItem {
  return {
    connectorId: "apps",
    slug,
    name,
    logo: `https://logos.example.test/${slug}.png`,
    connected,
    noAuth: false,
  };
}

const CATALOG = [
  app("gmail", "Mail"),
  app("metaads", "Ads One"),
  app("googleads", "Ads Two"),
  app("hubspot", "CRM One"),
  app("pipedrive", "CRM Two"),
];

function metricsClient({
  providers = true,
  catalog = CATALOG,
  rows = [],
}: {
  providers?: boolean;
  catalog?: ConnectionCatalogItem[];
  rows?: Row[];
}) {
  const reads: unknown[] = [];
  const provider = {
    describe: () => ({ id: "apps" }),
    catalog: vi.fn(async () => catalog),
    listReconnectRefs: vi.fn(async () => []),
  };
  const prisma = {
    user: { findUnique: async () => ({ timezone: "UTC" }) },
    connection: {
      findMany: async (query: unknown) => {
        reads.push(query);
        return rows;
      },
    },
  };
  const client = createRouterClient(
    createRouter({
      prisma: prisma as unknown as PrismaClient,
      connectors: { managedProviders: () => (providers ? [provider] : []) },
      env: {
        defaultProvider: "fake",
        defaultModel: "fake-model",
        webOrigin: "http://127.0.0.1:5173",
        screenProxySecret: "fake-test-secret",
        sandboxProvider: "fake",
      },
    } as unknown as RouterDeps),
    { context: { actor: ACTOR } as never },
  );
  return { client, reads, provider };
}

describe("marketing.metrics", () => {
  it("is empty without a connector provider", async () => {
    const { client, reads } = metricsClient({ providers: false });

    const metrics = await client.marketing.metrics({});

    expect(metrics.sources).toEqual([]);
    expect(metrics.offers).toEqual([]);
    expect(reads).toEqual([]);

    expect(metrics.apps).toEqual([]);
  });

  it("marks the figures as an example and names their apps from the catalog", async () => {
    const { client, provider } = metricsClient({});
    const catalog = await client.marketing.metrics({});
    const metrics = await client.marketing.figures({ month: "2026-03" });
    const february = await client.marketing.figures({ month: "2026-02" });
    expect(february.ads?.days).toHaveLength(28);
    expect(february.ads?.totals).not.toEqual(metrics.ads?.totals);
    expect(provider.catalog).toHaveBeenCalledTimes(1);
    expect(provider.listReconnectRefs).toHaveBeenCalledTimes(1);

    expect(metrics.example).toBe(true);
    expect(metrics.ads?.channels.map((row) => row.app)).toEqual(["metaads", "googleads"]);
    expect(metrics.ads?.days).toHaveLength(31);
    expect(metrics.contacts?.days).toHaveLength(31);
    expect(metrics.deals?.stages.map((stage) => stage.kind)).toEqual([
      "open",
      "open",
      "open",
      "open",
      "open",
      "won",
      "lost",
    ]);
    expect(catalog.apps).toEqual([
      { app: "metaads", name: "Ads One", logo: "https://logos.example.test/metaads.png" },
      { app: "googleads", name: "Ads Two", logo: "https://logos.example.test/googleads.png" },
      { app: "hubspot", name: "CRM One", logo: "https://logos.example.test/hubspot.png" },
    ]);
  });

  it("offers the best app of each kind when none is connected", async () => {
    const { client, reads } = metricsClient({});

    const metrics = await client.marketing.metrics({});

    expect(metrics.sources).toEqual([]);
    expect(metrics.offers.map((offer) => [offer.capability, offer.item.slug])).toEqual([
      ["ads", "metaads"],
      ["crm", "hubspot"],
    ]);
    expect(reads).toEqual([
      expect.objectContaining({
        where: expect.objectContaining({
          spaceId: "space-1",
          userId: "user-1",
          status: "connected",
        }),
      }),
    ]);
  });

  it("lists a connected ads app as a source and still offers a CRM", async () => {
    const { client } = metricsClient({
      rows: [
        { id: "c-mail", connectorId: "apps", provider: "gmail", displayName: "Mail" },
        { id: "c-ads", connectorId: "apps", provider: "googleads", displayName: "Work ads" },
      ],
    });

    const metrics = await client.marketing.metrics({});

    expect(metrics.sources).toEqual([
      {
        connectionId: "c-ads",
        connectorId: "apps",
        app: "googleads",
        name: "Work ads",
        logo: "https://logos.example.test/googleads.png",
        domains: [],
        state: { kind: "not_measured", reason: "never_read" },
      },
    ]);
    expect(metrics.offers.map((offer) => offer.capability)).toEqual(["crm"]);
  });

  it("offers nothing once both kinds are connected", async () => {
    const { client } = metricsClient({
      rows: [
        { id: "c-crm", connectorId: "apps", provider: "pipedrive", displayName: "Pipeline" },
        { id: "c-ads", connectorId: "apps", provider: "metaads", displayName: "Ads" },
      ],
    });

    const metrics = await client.marketing.metrics({});

    expect(metrics.sources.map((source) => source.connectionId)).toEqual(["c-ads", "c-crm"]);
    expect(metrics.offers).toEqual([]);
  });

  it("offers an app the provider has connected for the person in another Space", async () => {
    const { client } = metricsClient({
      catalog: [app("metaads", "Ads One", true), app("hubspot", "CRM One")],
    });

    const metrics = await client.marketing.metrics({});

    expect(metrics.sources).toEqual([]);
    expect(metrics.offers.map((offer) => [offer.capability, offer.item.connected])).toEqual([
      ["ads", false],
      ["crm", false],
    ]);
  });

  it("tells two accounts of one app apart by their own names", async () => {
    const { client } = metricsClient({
      rows: [
        { id: "c-1", connectorId: "apps", provider: "hubspot", displayName: "Shop CRM" },
        { id: "c-2", connectorId: "apps", provider: "hubspot", displayName: "Agency CRM" },
      ],
    });

    const metrics = await client.marketing.metrics({});

    expect(metrics.sources.map((source) => [source.name, source.logo])).toEqual([
      ["Shop CRM", "https://logos.example.test/hubspot.png"],
      ["Agency CRM", "https://logos.example.test/hubspot.png"],
    ]);
  });

  it("keeps a source the catalog no longer lists, under its own name", async () => {
    const { client } = metricsClient({
      catalog: [],
      rows: [{ id: "c-crm", connectorId: "apps", provider: "hubspot", displayName: "My CRM" }],
    });

    const metrics = await client.marketing.metrics({});

    expect(metrics.sources).toEqual([
      expect.objectContaining({ connectionId: "c-crm", name: "My CRM", logo: null }),
    ]);
  });

  it("reads a month still to come as the current one", async () => {
    const { client } = metricsClient({});

    const metrics = await client.marketing.metrics({ month: "2999-01" });

    expect(metrics.month).toBe(metrics.currentMonth);
  });
});
