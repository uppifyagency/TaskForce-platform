import { createRouterClient } from "@orpc/server";
import type { ConnectionCatalogItem } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { describe, expect, it } from "vitest";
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
  const provider = { describe: () => ({ id: "apps" }), catalog: async () => catalog };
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
  return { client, reads };
}

describe("marketing.metrics", () => {
  it("is empty without a connector provider", async () => {
    const { client, reads } = metricsClient({ providers: false });

    const metrics = await client.marketing.metrics({});

    expect(metrics.sources).toEqual([]);
    expect(metrics.offers).toEqual([]);
    expect(reads).toEqual([]);
    expect(metrics.example).toBe(true);
    expect(metrics.apps).toEqual([]);
  });

  it("marks the figures as an example and names their apps from the catalog", async () => {
    const { client } = metricsClient({});

    const metrics = await client.marketing.metrics({ month: "2026-03" });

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
    expect(metrics.apps).toEqual([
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
        name: "Ads Two",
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

  it("does not offer an app the provider already reports connected", async () => {
    const { client } = metricsClient({
      catalog: [app("metaads", "Ads One", true), app("hubspot", "CRM One")],
    });

    const metrics = await client.marketing.metrics({});

    expect(metrics.offers.map((offer) => offer.capability)).toEqual(["crm"]);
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
