// @vitest-environment jsdom

import type { MarketingFigures, MarketingMetrics } from "@rakazo/contracts";
import { deferred } from "@rakazo/core/test-async";
import { notifyManager } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act, useEffect, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MarketingScreen from "../../app/marketing";
import { queryClient } from "../../lib/query/query";
import { MarketingDashboard } from "./marketing-dashboard";

const { rpc, app } = vi.hoisted(() => {
  // Whether the app is in front; it leaves while the person signs in in the browser.
  let foreground = true;
  const listeners = new Set<() => void>();
  return {
    rpc: vi.fn(),
    app: {
      foreground: () => foreground,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      set(next: boolean) {
        foreground = next;
        for (const listener of listeners) listener();
      },
    },
  };
});

vi.mock("../../lib/api/api", () => ({
  rpc,
  currentApiBase: () => "http://api.test",
  selectedSpaceId: () => "space-1",
  captureApiRequestContext: async () => ({
    apiBase: "http://api.test",
    sessionGeneration: 1,
    headers: { "x-rakazo-space-id": "space-1" },
  }),
}));
vi.mock("../../lib/api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../../lib/platform/app-foreground", () => ({
  useAppForeground: () => useSyncExternalStore(app.subscribe, app.foreground),
}));
vi.mock("../../lib/settings/back-to-settings", () => ({ useBackToSettings: () => {} }));
vi.mock("expo-router", () => ({
  useRouter: () => ({}),
  useIsFocused: () => true,
  useFocusEffect: (effect: () => (() => void) | undefined) => useEffect(effect, [effect]),
}));
vi.mock("../../lib/native/native", () => ({
  native: {},
  useMobileTokens: () => ({}),
  useThemedStyles: () => ({}),
}));
vi.mock("../../lib/appearance/appearance", () => ({
  mobileTokens: () => ({ warning: "#000000" }),
}));
vi.mock("react-native", () => ({
  ActivityIndicator: () => null,
  ScrollView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Linking: { openURL: vi.fn() },
  StyleSheet: { create: <T,>(styles: T) => styles },
  View: ({ children, testID }: { children?: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
  Text: ({ children, testID }: { children?: ReactNode; testID?: string }) => (
    <span data-testid={testID}>{children}</span>
  ),
}));
vi.mock("../integrations/connector-icon", () => ({ ConnectorIcon: () => null }));
vi.mock("../integrations/plugin-icon", () => ({ PluginIcon: () => null }));
vi.mock("../integrations/mcp-oauth-client-setup", () => ({ McpOAuthClientSetup: () => null }));
vi.mock("../cards/ThreadCard", () => ({
  ThreadCard: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("expo-clipboard", () => ({ setStringAsync: vi.fn() }));
vi.mock("../../lib/integrations/mcp-oauth", () => ({ finishMcpSignIn: vi.fn() }));
vi.mock("../../lib/platform/open-url", () => ({ openExternalUrl: vi.fn() }));
vi.mock("../settings/settings-group", () => ({
  SettingsGroup: ({
    label,
    labelLeading,
    children,
  }: {
    label?: string;
    labelLeading?: ReactNode;
    children: ReactNode;
  }) => (
    <section aria-label={label}>
      {labelLeading}
      {children}
    </section>
  ),
  SettingsRow: ({ title, value, detail }: { title: string; value?: string; detail?: string }) => (
    <p>{[title, value, detail].filter(Boolean).join(" | ")}</p>
  ),
}));
vi.mock("../native/native-action-button", () => ({
  NativeActionButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../ui/menu-picker", () => ({
  MenuPicker: ({ onChange }: { onChange: (value: string) => void }) => (
    <button type="button" onClick={() => onChange("2026-10")}>
      October
    </button>
  ),
}));
vi.mock("../../lib/api/roster-signals", () => ({ useSpaceChanges: () => {} }));
vi.mock("../../lib/i18n/i18n", () => ({ dateLocaleForUi: () => "en", useUiLocale: () => "en" }));

vi.mock("../../lib/layout/side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("../../lib/settings/settings-page-styles", () => ({
  createSettingsPageStyles: () => ({}),
}));
// Cache updates reach the screen inside act instead of on a later timer.
notifyManager.setScheduler((callback) => callback());

const ADS_SOURCE: MarketingMetrics["sources"][number] = {
  connectionId: "c-ads",
  connectorId: "apps",
  app: "metaads",
  name: "Ads One",
  logo: null,
  domains: [],
  state: { kind: "not_measured", reason: "never_read" },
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

function metrics(
  parts: Partial<MarketingMetrics & MarketingFigures>,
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
      previous: [{ ...TOTALS, spend: 100_000 }],
      channels: [
        {
          ...TOTALS,
          connectionId: "x",
          app: "metaads",
          accountId: "a",
          id: "a",
          name: "Main account",
          status: null,
        },
      ],
      campaigns: [],
      days: [],
    },
    contacts: {
      total: 1_500,
      added: 80,
      previousAdded: 64,
      sources: [{ kind: "organic_search", app: null, campaign: null, contacts: 80 }],
      days: [],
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
          value: null,
          currency: null,
        },
      ],
      period: [{ outcome: "won", deals: 2, value: 300_000, currency: "EUR" }],
    },
    ...parts,
  };
}

const NO_FIGURES = { example: false, ads: null, contacts: null, deals: null };

let root: Root;
let container: HTMLDivElement;
let answers: (MarketingMetrics & MarketingFigures)[];
beforeEach(() => {
  vi.clearAllMocks();
  queryClient.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  root = createRoot(container);
  answers = [];
  rpc.mockImplementation(async (procedure: string) => {
    switch (procedure) {
      case "marketing/figures":
        return answers[0];
      case "marketing/metrics":
        return answers.length > 1 ? answers.shift() : answers[0];
      case "connections/begin":
        return { connectionId: "connection", authorizationUrl: null };
      case "connections/complete":
        return { status: "connected" };
      default:
        throw new Error(`unexpected ${procedure}`);
    }
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function show() {
  await act(async () => root.render(<MarketingDashboard locale="en" />));
  await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
}

it("shows nothing without figures, apps or offers", async () => {
  answers = [metrics(NO_FIGURES)];

  await show();

  expect(container.textContent).toBe("");
});

it("connects an offered app outside a chat and then lists it", async () => {
  answers = [
    metrics({
      ...NO_FIGURES,
      offers: [
        {
          capability: "ads",
          item: {
            connectorId: "apps",
            slug: "metaads",
            name: "Ads One",
            logo: null,
            connected: false,
            noAuth: false,
          },
        },
      ],
    }),
    metrics({ ...NO_FIGURES, sources: [ADS_SOURCE] }),
  ];

  await show();
  const connect = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Connect",
  );
  await act(async () => connect?.click());

  await vi.waitFor(() => expect(container.textContent).toBe("Ads One | Not read yet"));
  expect(rpc).toHaveBeenCalledWith(
    "connections/begin",
    { connectorId: "apps", provider: "metaads", displayName: "Ads One" },
    expect.anything(),
  );
  expect(rpc.mock.calls.some(([procedure]) => procedure === "onboarding/appConnected")).toBe(false);
});

it("marks example figures above the lists and on every list", async () => {
  answers = [metrics({})];

  await show();

  const notice = container.querySelector('[data-testid="marketing-example"]');
  expect(notice?.textContent).toContain("These are example figures, not your data");
  const lists = [...container.querySelectorAll("section")];
  expect(lists.map((list) => list.getAttribute("aria-label"))).toEqual([
    "Campaigns",
    "Channels",
    "Each campaign",
    "Leads",
    "CRM",
    "Pipeline",
  ]);
  for (const list of lists) {
    expect(list.querySelector('[data-testid="marketing-example-mark"]')?.textContent).toBe(
      "Example",
    );
  }
});

it("formats money in the locale and shows what nobody measured as not measured", async () => {
  answers = [
    metrics({
      example: false,
      contacts: { total: null, added: null, previousAdded: null, sources: [], days: [] },
    }),
  ];

  await show();

  const text = container.textContent ?? "";
  expect(container.querySelector('[data-testid="marketing-example-mark"]')).toBeNull();
  expect(text).toContain("Spend | €1,235 | €1,000 the month before");
  expect(text).toContain("Main account | €1,235 | Ads One");
  expect(text).toContain("New contacts | Not measured | Not measured");
  expect(text).toContain("Contacts | Not measured | Not measured");
  expect(text).toContain("New | Not measured | 3 deals");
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

it("marks only demonstration lists and reports missing measurements on connected ads", async () => {
  const ads = metrics({}).ads;
  if (!ads) throw new Error("Missing campaign fixture");
  const channel = ads.channels[0];
  if (!channel) throw new Error("Missing account fixture");
  answers = [
    metrics({
      ...mixed(),
      sources: [ADS_SOURCE],
      adSources: [{ connectionId: ADS_SOURCE.connectionId, state: "measured" }],
      measuredAds: {
        ...ads,
        channels: [{ ...channel, connectionId: ADS_SOURCE.connectionId }],
        campaigns: [
          { ...channel, connectionId: ADS_SOURCE.connectionId, name: "Campaign", results: null },
        ],
        totals: [
          { ...TOTALS, results: null },
          { ...TOTALS, currency: "USD", results: 1.5 },
        ],
      },
    }),
  ];
  await show();
  const group = (label: string) => container.querySelector(`section[aria-label="${label}"]`);
  expect(group("Apps")?.textContent).toContain("Measured");
  expect(group("Campaigns (EUR)")?.textContent).toContain("Results | Not measured");
  expect(group("Campaigns (USD)")?.textContent).toContain("Results | 1.5");
  expect(group("Channels")?.textContent).not.toContain("Example");
  expect(group("Each campaign")?.textContent).toContain(
    "Ads One\nMain account\nResults not measured",
  );
  for (const block of ["Leads", "CRM", "Pipeline"])
    expect(group(block)?.textContent).toContain("Example");
});

it("shows unavailable campaigns instead of displaying simulated spend", async () => {
  answers = [
    metrics({
      ...mixed(),
      sources: [ADS_SOURCE],
      measuredAds: null,
      adSources: [{ connectionId: ADS_SOURCE.connectionId, state: "unavailable" }],
    }),
  ];
  await show();
  expect(container.querySelector('section[aria-label="Apps"]')?.textContent).toContain(
    "Not measured",
  );
  const campaigns = container.querySelector('section[aria-label="Campaigns"]');
  expect(campaigns?.textContent).toContain("Not measured");
  expect(campaigns?.textContent).not.toContain("Spend");
});

it("keeps a card whose connect is running when the read on return from the browser no longer offers it", async () => {
  const connected = deferred<{ status: string }>();
  let completing = false;
  const reads = [
    metrics({
      offers: [
        {
          capability: "ads",
          item: {
            connectorId: "apps",
            slug: "metaads",
            name: "Ads One",
            logo: null,
            connected: false,
            noAuth: false,
          },
        },
      ],
    }),
    metrics({ sources: [ADS_SOURCE] }),
  ];
  rpc.mockImplementation(async (procedure: string) => {
    switch (procedure) {
      case "marketing/figures":
        return metrics({});
      case "marketing/metrics":
        return reads.length > 1 ? reads.shift() : reads[0];
      case "connections/begin":
        // Signing in happens in the browser, so the app goes to the background.
        app.set(false);
        return {
          connectionId: "connection",
          authorizationUrl: "https://apps.example.test/authorize",
        };
      case "connections/complete":
        completing = true;
        return connected.promise;
      default:
        throw new Error(`unexpected ${procedure}`);
    }
  });

  await show();
  const connect = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Connect",
  );
  await act(async () => connect?.click());
  await vi.waitFor(() => expect(completing).toBe(true));

  // Back from the browser before the app reports: the screen reads again in the foreground.
  await act(async () => app.set(true));
  await vi.waitFor(() => expect(container.textContent).toContain("Ads One | Not read yet"));

  expect(container.querySelector('[data-testid="marketing-example"]')?.textContent).toContain(
    "Waiting…",
  );
  await act(async () => connected.resolve({ status: "connected" }));
  await vi.waitFor(() => expect(container.textContent).not.toContain("Waiting…"));
});

it("keeps the apps mounted while an uncached month loads", async () => {
  const nextMonth = deferred<unknown>();
  const nextFigures = deferred<MarketingFigures>();
  const summary = {
    month: "2026-11",
    currentMonth: "2026-11",
    page: null,
    deliveries: { totals: [], bots: [], recent: [] },
  };
  rpc.mockImplementation(async (procedure, input) => {
    if (procedure === "marketing/figures") return input.month ? nextFigures.promise : metrics({});
    if (procedure === "marketing/summary") return input.month ? nextMonth.promise : summary;
    if (procedure === "marketing/metrics") return metrics({ sources: [ADS_SOURCE] });
    throw new Error(procedure);
  });
  await act(async () => root.render(<MarketingScreen />));
  await vi.waitFor(() => expect(container.textContent).toContain("Ads One"));
  const notice = container.querySelector('[data-testid="marketing-example"]');
  const source = [...container.querySelectorAll("p")].find(
    (row) => row.textContent === "Ads One | Not read yet",
  );
  if (!source) throw new Error("Connected source missing");
  expect(notice?.contains(source)).toBe(true);
  const picker = container.querySelector("button");
  if (!picker) throw new Error("Month picker missing");
  await act(async () => picker.click());
  for (const procedure of ["marketing/summary", "marketing/figures"]) {
    await vi.waitFor(() =>
      expect(rpc).toHaveBeenCalledWith(procedure, { month: "2026-10" }, expect.anything()),
    );
  }
  expect(container.contains(source)).toBe(true);
  await act(async () => nextMonth.resolve({ ...summary, month: "2026-10" }));
  await vi.waitFor(() =>
    expect(container.textContent).toContain("Nothing delivered in October 2026"),
  );
  expect(container.contains(source)).toBe(true);
  expect(container.textContent).not.toContain("added in November");
  expect(container.querySelector('[aria-label="Campaigns"]')).toBeNull();
  const october = metrics({ month: "2026-10" });
  if (!october.contacts) throw new Error("Missing example contacts");
  october.contacts.added = 73;
  await act(async () => nextFigures.resolve(october));
  await vi.waitFor(() => expect(container.textContent).toContain("73 added in October 2026"));
  expect(container.contains(source)).toBe(true);
  expect(rpc.mock.calls.filter(([procedure]) => procedure === "marketing/metrics")).toHaveLength(1);
});

it("lets the person retry a failed first read of the figures", async () => {
  let available = false;
  rpc.mockImplementation(async (procedure) => {
    if (procedure === "marketing/metrics") return metrics({});
    if (procedure === "marketing/figures" && available) return metrics({});
    throw new Error("Figures unavailable");
  });
  await show();
  const retry = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Retry",
  );
  if (!retry) throw new Error("Missing retry action");
  available = true;
  await act(async () => retry.click());
  await vi.waitFor(() => expect(container.textContent).toContain("added in November"));
  expect(container.contains(retry)).toBe(false);
  expect(rpc.mock.calls.filter(([procedure]) => procedure === "marketing/metrics")).toHaveLength(1);
});
