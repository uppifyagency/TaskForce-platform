// @vitest-environment jsdom

import type { MarketingMetrics } from "@rakazo/contracts";
import { deferred } from "@rakazo/core/test-async";
import { notifyManager } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act, useEffect, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MarketingScreen from "../../app/marketing";
import { queryClient } from "../../lib/query/query";
import { MarketingSources } from "./marketing-sources";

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
  useRouter: () => ({}),
  useIsFocused: () => true,
  useFocusEffect: (effect: () => (() => void) | undefined) => useEffect(effect, [effect]),
}));
vi.mock("../../lib/native/native", () => ({
  native: {},
  useThemedStyles: () => ({}),
  useMobileTokens: () => ({}),
}));
vi.mock("react-native", () => ({
  ActivityIndicator: () => null,
  ScrollView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Linking: { openURL: vi.fn() },
  StyleSheet: { create: <T,>(styles: T) => styles },
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
vi.mock("../integrations/connector-icon", () => ({ ConnectorIcon: () => null }));
vi.mock("../settings/settings-group", () => ({
  SettingsGroup: ({ label, children }: { label?: string; children: ReactNode }) => (
    <section aria-label={label}>{children}</section>
  ),
  SettingsRow: ({ title, value }: { title: string; value?: string }) => (
    <p>
      {title}: {value}
    </p>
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
vi.mock("../ui/load-failure", () => ({ LoadFailure: () => null }));
vi.mock("../../lib/api/roster-signals", () => ({ useSpaceChanges: () => {} }));
vi.mock("../../lib/i18n/i18n", () => ({ dateLocaleForUi: () => "en", useUiLocale: () => "en" }));
vi.mock("../../lib/appearance/appearance", () => ({ mobileTokens: () => ({}) }));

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

function metrics(parts: Partial<MarketingMetrics>): MarketingMetrics {
  return { month: "2026-11", currentMonth: "2026-11", sources: [], offers: [], ...parts };
}

let root: Root;
let container: HTMLDivElement;
let answers: MarketingMetrics[];
beforeEach(() => {
  vi.clearAllMocks();
  queryClient.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  root = createRoot(container);
  answers = [];
  app.set(true);
  rpc.mockImplementation(async (procedure: string) => {
    switch (procedure) {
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
  await act(async () => root.render(<MarketingSources />));
  await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
}

it("shows nothing when no app is connected or offered", async () => {
  answers = [metrics({})];

  await show();

  expect(container.textContent).toBe("");
});

it("connects an offered app outside a chat and then lists it", async () => {
  answers = [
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

  await show();
  const connect = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Connect",
  );
  await act(async () => connect?.click());

  await vi.waitFor(() => expect(container.textContent).toBe("Ads One: Not read yet"));
  expect(rpc).toHaveBeenCalledWith(
    "connections/begin",
    { connectorId: "apps", provider: "metaads", displayName: "Ads One" },
    expect.anything(),
  );
  expect(rpc.mock.calls.some(([procedure]) => procedure === "onboarding/appConnected")).toBe(false);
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
  await vi.waitFor(() => expect(container.textContent).toContain("Ads One: Not read yet"));

  expect(container.textContent).toContain("Waiting…");
  expect(completeSignal?.aborted).toBe(false);
  await act(async () => connected.resolve({ status: "connected" }));
  await vi.waitFor(() => expect(container.textContent).toBe("Ads One: Not read yet"));
});

it("keeps the apps mounted while an uncached month loads", async () => {
  const nextMonth = deferred<unknown>();
  const summary = {
    month: "2026-11",
    currentMonth: "2026-11",
    page: null,
    deliveries: { totals: [], bots: [], recent: [] },
  };
  rpc.mockImplementation(async (procedure, input) => {
    if (procedure === "marketing/summary") return input.month ? nextMonth.promise : summary;
    if (procedure === "marketing/metrics") return metrics({ sources: [ADS_SOURCE] });
    throw new Error(procedure);
  });
  await act(async () => root.render(<MarketingScreen />));
  await vi.waitFor(() => expect(container.textContent).toContain("Ads One"));
  const picker = container.querySelector("button");
  if (!picker) throw new Error("Month picker missing");
  await act(async () => picker.click());
  expect(container.textContent).toContain("Ads One");
  await act(async () => nextMonth.resolve({ ...summary, month: "2026-10" }));
  await vi.waitFor(() => expect(container.textContent).toContain("October"));
  expect(rpc.mock.calls.filter(([procedure]) => procedure === "marketing/metrics")).toHaveLength(1);
});
