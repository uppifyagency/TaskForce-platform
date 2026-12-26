// @vitest-environment jsdom

import type {
  AdRow,
  ConnectionCatalogItem,
  MarketingFigures,
  MarketingMetrics,
  MarketingSummary,
} from "@rakazo/contracts";
import { deferred } from "@rakazo/core/test-async";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({
  figures: vi.fn(),
  summary: vi.fn(),
  metrics: vi.fn(),
  begin: vi.fn(async () => ({
    connectionId: "connection",
    authorizationUrl: null as string | null,
  })),
  complete: vi.fn(async () => ({ status: "connected" })),
  appConnected: vi.fn(),
}));
vi.mock("../../../lib/query/rpc", () => {
  const rpc = {
    marketing: { figures: calls.figures, summary: calls.summary, metrics: calls.metrics },
    connections: { begin: calls.begin, complete: calls.complete, list: async () => [] },
    onboarding: { appConnected: calls.appConnected },
    mcp: { servers: { list: async () => [] } },
  };
  return { rpc, rpcForSpace: () => rpc, createSpaceRpc: () => rpc, selectedSpaceId: () => null };
});
vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) =>
      parts.reduce((text, part, index) => text + (index ? values[index - 1] : "") + part, ""),
    i18n: { locale: "en" },
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
// The chart library needs a real layout engine; the blocks around it are what this test reads.
vi.mock("./DailyChart", () => ({
  DailyChart: ({ label }: { label: string }) => <figure aria-label={label} />,
}));

import { queryClient } from "../../../lib/query/query";
import { MarketingPage } from "./Marketing";

const ADS: ConnectionCatalogItem = {
  connectorId: "apps",
  slug: "metaads",
  name: "Ads One",
  logo: null,
  connected: false,
  noAuth: false,
};

const TOTALS = {
  currency: "EUR",
  spend: 123_456,
  impressions: 200_000,
  clicks: 3_000,
  results: 120,
  daysMeasured: 19,
  daysInRange: 19,
};

function row(id: string, name: string): AdRow {
  return {
    ...TOTALS,
    connectionId: "example",
    app: "metaads",
    accountId: "a",
    id,
    name,
    status: null,
  };
}

const ADS_SOURCE: MarketingMetrics["sources"][number] = {
  connectionId: "c-ads",
  connectorId: "apps",
  app: "metaads",
  name: "Ads One",
  logo: null,
  domains: [],
  state: { kind: "not_measured", reason: "never_read" },
};

const SUMMARY: MarketingSummary = {
  month: "2026-11",
  currentMonth: "2026-11",
  deliveries: {
    totals: [{ kind: "page", count: 0, previous: 0 }],
    bots: [],
    recent: [],
  },
  page: null,
};

function metrics(
  parts: Partial<MarketingMetrics & MarketingFigures> = {},
): MarketingMetrics & MarketingFigures {
  return {
    month: "2026-11",
    currentMonth: "2026-11",
    sources: [],
    offers: [],
    example: true,
    apps: [{ app: "metaads", name: "Ads One", logo: null }],
    ads: {
      totals: [TOTALS],
      previous: [{ ...TOTALS, spend: 100_000, results: 0 }],
      channels: [row("channel", "Main account")],
      campaigns: [row("campaign", "Spring promo")],
      days: [{ day: "2026-11-01", currency: "EUR", spend: 6_000 }],
    },
    contacts: {
      total: 1_500,
      added: 80,
      previousAdded: 64,
      sources: [{ kind: "organic_search", app: null, campaign: null, contacts: 80 }],
      days: [{ day: "2026-11-01", contacts: 4 }],
    },
    deals: {
      stages: [
        {
          pipelineId: "p",
          pipeline: "Sales",
          stageId: "new",
          stage: "New",
          position: 0,
          kind: "open",
          deals: 3,
          value: 450_000,
          currency: "EUR",
        },
      ],
      period: [{ outcome: "won", deals: 2, value: 300_000, currency: "EUR" }],
    },
    ...parts,
  };
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  calls.figures.mockResolvedValue(metrics());
  calls.summary.mockResolvedValue(SUMMARY);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

async function show() {
  const client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/app/marketing"]}>
          <MarketingPage />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(() =>
    expect(host.querySelector('[data-testid="marketing-deliveries"]')).not.toBeNull(),
  );
}

const find = (id: string) => host.querySelector(`[data-testid="${id}"]`);
const text = (id: string) => find(id)?.textContent ?? "";

it("marks example figures above the blocks and on every block", async () => {
  calls.metrics.mockResolvedValue(metrics({ offers: [{ capability: "ads", item: ADS }] }));

  await show();
  await vi.waitFor(() => expect(find("marketing-example")).not.toBeNull());

  expect(text("marketing-example")).toContain("These are example figures, not your data");
  expect(find("marketing-example")?.querySelector('[role="group"]')).not.toBeNull();
  for (const block of ["campaigns", "leads", "crm", "pipeline"]) {
    expect(
      find(`marketing-${block}`)?.querySelector('[data-testid="marketing-example-badge"]'),
    ).not.toBeNull();
  }
  const order = [...host.querySelectorAll("main section[data-testid]")].map((node) =>
    node.getAttribute("data-testid"),
  );
  expect(order).toEqual([
    "marketing-example",
    "marketing-sources",
    "marketing-campaigns",
    "marketing-leads",
    "marketing-crm",
    "marketing-pipeline",
    "marketing-deliveries",
  ]);
});

it("shows the figures in the person's locale and the row's currency", async () => {
  calls.metrics.mockResolvedValue(metrics());

  await show();
  await vi.waitFor(() => expect(find("marketing-campaigns")).not.toBeNull());

  expect(text("marketing-tile-spend")).toBe("Spend€1,235€1,000 the month before");
  expect(text("marketing-tile-cost-per-result")).toBe("Cost per result€10.29– the month before");
  expect(text("marketing-tile-new-contacts")).toBe("New contacts8064 the month before");
  expect(text("marketing-tile-contacts")).toBe("Contacts1,50080 added in November 2026");
  expect(text("marketing-stage-new")).toBe("New3 deals€4,500");
  expect(
    find("marketing-campaigns")?.querySelector('table[aria-label="Each campaign"]')?.textContent,
  ).toContain("Spring promoAds One");
});

it("shows a figure nobody measured as not measured, never as zero", async () => {
  calls.figures.mockResolvedValue(
    metrics({
      contacts: { total: null, added: null, previousAdded: null, sources: [], days: [] },
      deals: {
        stages: [],
        period: [{ outcome: "lost", deals: 1, value: null, currency: null }],
      },
    }),
  );

  await show();
  await vi.waitFor(() => expect(find("marketing-crm")).not.toBeNull());

  expect(text("marketing-tile-new-contacts")).toBe("New contactsNot measuredNot measured");
  expect(text("marketing-tile-contacts")).toBe("ContactsNot measuredNot measured");
  expect(text("marketing-tile-deals-lost")).toBe("Lost1Not measured");
});

it("drops the example mark once the figures are the person's own", async () => {
  calls.figures.mockResolvedValue(metrics({ example: false }));

  await show();
  await vi.waitFor(() => expect(find("marketing-campaigns")).not.toBeNull());

  expect(find("marketing-example")).toBeNull();
  expect(find("marketing-example-badge")).toBeNull();
});

function mixed() {
  const { contacts, deals, ads } = metrics({});
  if (!contacts || !deals) throw new Error("Missing example fixture");
  return {
    example: false,
    ads: null,
    measuredAds: ads,
    contacts: null,
    deals: null,
    examples: { contacts, deals },
  };
}

it("keeps CRM examples marked beside measured campaigns and charts each currency separately", async () => {
  const ads = metrics().ads;
  if (!ads) throw new Error("Missing campaign fixture");
  calls.metrics.mockResolvedValue(metrics({ sources: [ADS_SOURCE] }));
  calls.figures.mockResolvedValue(
    metrics({
      ...mixed(),
      adSources: [{ connectionId: ADS_SOURCE.connectionId, state: "measured" }],
      measuredAds: {
        ...ads,
        totals: [
          { ...TOTALS, results: null },
          { ...TOTALS, currency: "USD", results: 1.5 },
        ],
        days: [...ads.days, { day: "2026-11-01", currency: "USD", spend: 100 }],
      },
    }),
  );
  await show();
  await vi.waitFor(() => expect(text("marketing-source-c-ads")).toContain("Measured"));
  expect(find("marketing-example")).toBeNull();
  expect(
    find("marketing-campaigns")?.querySelector('[data-testid="marketing-example-badge"]'),
  ).toBeNull();
  for (const block of ["leads", "crm", "pipeline"])
    expect(text(`marketing-${block}`)).toContain("Example");
  expect(text("marketing-tile-results")).toContain("Not measured");
  expect(text("marketing-tile-cost-per-result")).toContain("Not measured");
  expect(text("marketing-campaigns")).toContain("1.5");
  for (const currency of ["EUR", "USD"])
    expect(host.querySelector(`figure[aria-label="Spend per day (${currency})"]`)).not.toBeNull();
});

it("shows missing campaigns and the affected account without substituting examples", async () => {
  calls.metrics.mockResolvedValue(metrics({ sources: [ADS_SOURCE] }));
  calls.figures.mockResolvedValue(
    metrics({
      ...mixed(),
      measuredAds: null,
      adSources: [{ connectionId: ADS_SOURCE.connectionId, state: "unavailable" }],
    }),
  );
  await show();
  await vi.waitFor(() => expect(text("marketing-source-c-ads")).toContain("Not measured"));
  expect(text("marketing-campaigns")).toBe("CampaignsNot measured");
  expect(find("marketing-tile-spend")).toBeNull();
  expect(text("marketing-crm")).toContain("Example");
});

it("attributes same-named campaigns to the correct connected account and ad account", async () => {
  const accounts = [
    { ...ADS_SOURCE, connectionId: "first", name: "First connection" },
    { ...ADS_SOURCE, connectionId: "second", name: "Second connection" },
  ];
  calls.metrics.mockResolvedValue(metrics({ sources: accounts }));
  const channels = accounts.map(({ connectionId }, index) => ({
    ...row("shared-id", `Ad account ${index + 1}`),
    connectionId,
  }));
  calls.figures.mockResolvedValue(
    metrics({
      ...mixed(),
      adSources: accounts.map(({ connectionId }) => ({ connectionId, state: "measured" })),
      measuredAds: {
        totals: [TOTALS],
        previous: [],
        days: [],
        channels,
        campaigns: channels.map((channel) => ({ ...channel, id: "same", name: "Same campaign" })),
      },
    }),
  );
  await show();
  const rows = await vi.waitFor(() => {
    const found = host.querySelectorAll('table[aria-label="Each campaign"] tbody tr');
    expect(found).toHaveLength(2);
    return found;
  });
  for (const [index, source] of accounts.entries()) {
    const lines = Array.from(
      rows[index]?.querySelectorAll("th > span") ?? [],
      (node) => node.textContent,
    );
    expect(lines).toEqual(["Same campaign", source.name, `Ad account ${index + 1}`]);
  }
});

it("re-reads the month's figures once on focus and clears revoked account figures", async () => {
  const refreshed = deferred<MarketingFigures>();
  calls.metrics
    .mockResolvedValueOnce(metrics({ sources: [ADS_SOURCE] }))
    .mockResolvedValue(metrics());
  calls.figures
    .mockResolvedValueOnce(
      metrics({
        ...mixed(),
        adSources: [{ connectionId: ADS_SOURCE.connectionId, state: "measured" }],
      }),
    )
    .mockReturnValue(refreshed.promise);
  await show();
  await vi.waitFor(() => expect(text("marketing-source-c-ads")).toContain("Measured"));
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("focus"));
  });
  expect(calls.figures).toHaveBeenCalledTimes(2);
  await act(async () => refreshed.resolve(metrics()));
  await vi.waitFor(() => expect(find("marketing-example")).not.toBeNull());
  expect(find("marketing-source-c-ads")).toBeNull();
});

it("connects a missing app from the mark without a chat, then reads again", async () => {
  calls.metrics.mockResolvedValueOnce(metrics({ offers: [{ capability: "ads", item: ADS }] }));
  calls.metrics.mockResolvedValueOnce(
    metrics({
      sources: [
        {
          connectionId: "c-ads",
          connectorId: "apps",
          app: "metaads",
          name: "Ads One",
          logo: null,
          domains: [],
          state: { kind: "not_measured", reason: "never_read" },
        },
      ],
    }),
  );

  await show();
  const card = await vi.waitFor(() => {
    const found = host.querySelector('[role="group"]');
    if (!found) throw new Error("no card yet");
    return found;
  });
  expect(card.getAttribute("aria-label")).toBe("Ads One connection");
  await act(async () => card.querySelector("button")?.click());

  expect(calls.begin).toHaveBeenCalledWith({
    connectorId: "apps",
    provider: "metaads",
    displayName: "Ads One",
  });
  expect(calls.appConnected).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(host.querySelector('[role="group"]')).toBeNull());
  expect(text("marketing-source-c-ads")).toBe("AAds OneNot read yet");
});

it("leaves the apps list out when nothing is connected or offered", async () => {
  calls.metrics.mockResolvedValue(metrics());

  await show();
  await vi.waitFor(() => expect(find("marketing-example")).not.toBeNull());

  expect(find("marketing-sources")).toBeNull();
});

it("keeps a card whose connect is running when the read on return no longer offers it", async () => {
  const connected = deferred<{ status: string }>();
  calls.begin.mockResolvedValueOnce({
    connectionId: "connection",
    authorizationUrl: "https://apps.example.test/authorize",
  });
  calls.complete.mockImplementationOnce(() => connected.promise);
  vi.spyOn(window, "open").mockReturnValue(null);
  calls.metrics.mockResolvedValueOnce(metrics({ offers: [{ capability: "ads", item: ADS }] }));
  calls.metrics.mockResolvedValue(metrics({ sources: [ADS_SOURCE] }));
  const card = () => find("marketing-example")?.querySelector('[role="group"]') ?? null;
  await show();
  await vi.waitFor(() => expect(card()).not.toBeNull());
  await act(async () => card()?.querySelector("button")?.click());
  await vi.waitFor(() => expect(calls.complete).toHaveBeenCalled());

  expect(calls.metrics).toHaveBeenCalledTimes(1);
  // Back from the sign-in popup: the page regains focus and reads again before the app reports.
  await act(async () => {
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("focus"));
  });
  await vi.waitFor(() =>
    expect(host.querySelector('[data-testid="marketing-source-c-ads"]')).not.toBeNull(),
  );

  expect(calls.metrics).toHaveBeenCalledTimes(2);
  expect(card()?.querySelector("button")?.textContent).toBe("Waiting…");
  const [, options] = calls.complete.mock.calls[0] as unknown as [unknown, { signal: AbortSignal }];
  expect(options.signal.aborted).toBe(false);
  await act(async () => connected.resolve({ status: "connected" }));
  await vi.waitFor(() => expect(card()).toBeNull());
});

it("keeps the source mounted without showing old KPIs while the selected month loads", async () => {
  const next = deferred<MarketingFigures>();
  calls.metrics.mockResolvedValue(metrics({ sources: [ADS_SOURCE] }));
  calls.summary.mockImplementation(async (input) => ({
    ...SUMMARY,
    month: input.month ?? SUMMARY.month,
  }));
  calls.figures.mockImplementation(async (input) => (input.month ? next.promise : metrics()));
  await show();
  const source = await vi.waitFor(() => {
    const row = find("marketing-source-c-ads");
    if (!row) throw new Error("Missing source");
    return row;
  });
  expect(text("marketing-crm")).toContain("November");
  await act(async () => host.querySelector<HTMLElement>('[role="combobox"]')?.click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (item) => item.textContent === "October 2026",
  );
  if (!option) throw new Error("October missing from month picker");
  await act(async () => option.click());
  await vi.waitFor(() => expect(text("marketing-month")).toContain("October"));
  expect(find("marketing-campaigns")).toBeNull();
  expect(find("marketing-crm")).toBeNull();
  expect(find("marketing-source-c-ads")).toBe(source);
  await act(async () => next.resolve(metrics({ month: "2026-10" })));
  await vi.waitFor(() => expect(text("marketing-crm")).toContain("October"));
  expect(find("marketing-source-c-ads")).toBe(source);
  expect(calls.metrics).toHaveBeenCalledTimes(1);
});
