// @vitest-environment jsdom

import type { MarketingFigures, MarketingMetrics } from "@rakazo/contracts";
import { deferred } from "@rakazo/core/test-async";
import { notifyManager } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act, useEffect, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
vi.mock("expo-router", () => ({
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

it("keeps a card whose connect is running when the read on return from the browser no longer offers it", async () => {
  const connected = deferred<{ status: string }>();
  let completeSignal: AbortSignal | undefined;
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
  rpc.mockImplementation(
    async (procedure: string, _input: unknown, options?: { signal?: AbortSignal }) => {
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
          completeSignal = options?.signal;
          return connected.promise;
        default:
          throw new Error(`unexpected ${procedure}`);
      }
    },
  );

  await show();
  const connect = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Connect",
  );
  await act(async () => connect?.click());
  await vi.waitFor(() => expect(completeSignal).toBeDefined());

  // Back from the browser before the app reports: the screen reads again in the foreground.
  await act(async () => app.set(true));
  await vi.waitFor(() => expect(container.textContent).toContain("Ads One | Not read yet"));

  expect(container.querySelector('[data-testid="marketing-example"]')?.textContent).toContain(
    "Waiting…",
  );
  expect(completeSignal?.aborted).toBe(false);
  await act(async () => connected.resolve({ status: "connected" }));
  await vi.waitFor(() => expect(container.textContent).not.toContain("Waiting…"));
});

it("reads the selected month's figures without reading the apps again", async () => {
  answers = [metrics({})];
  await show();
  answers = [metrics({ month: "2026-10" })];
  await act(async () => root.render(<MarketingDashboard month="2026-10" locale="en" />));
  await vi.waitFor(() => expect(container.textContent).toContain("80 added in October 2026"));
  expect(rpc.mock.calls.filter(([procedure]) => procedure === "marketing/metrics")).toHaveLength(1);
});
