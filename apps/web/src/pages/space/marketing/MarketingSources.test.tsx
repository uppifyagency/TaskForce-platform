// @vitest-environment jsdom

import type { ConnectionCatalogItem, MarketingMetrics } from "@rakazo/contracts";
import { deferred } from "@rakazo/core/test-async";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({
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
    marketing: { metrics: calls.metrics },
    connections: { begin: calls.begin, complete: calls.complete },
    onboarding: { appConnected: calls.appConnected },
  };
  return { rpc, rpcForSpace: () => rpc, createSpaceRpc: () => rpc, selectedSpaceId: () => null };
});
vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) =>
      parts.reduce((text, part, index) => text + (index ? values[index - 1] : "") + part, ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

import { queryClient } from "../../../lib/query/query";
import { MarketingSources } from "./MarketingSources";

const ADS: ConnectionCatalogItem = {
  connectorId: "apps",
  slug: "metaads",
  name: "Ads One",
  logo: null,
  connected: false,
  noAuth: false,
};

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

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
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
        <MarketingSources />
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(() => expect(calls.metrics).toHaveBeenCalled());
  return client;
}

it("shows nothing when no app is connected or offered", async () => {
  calls.metrics.mockResolvedValue(metrics({}));

  const client = await show();
  await vi.waitFor(() => expect(client.isFetching()).toBe(0));

  expect(host.textContent).toBe("");
});

it("offers the missing kind and connects it without a chat, then reads again", async () => {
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
  expect(host.querySelector('[data-testid="marketing-source-c-ads"]')?.textContent).toBe(
    "AAds OneNot read yet",
  );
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
  const card = () => host.querySelector('[role="group"]');
  try {
    await show();
    await vi.waitFor(() => expect(card()).not.toBeNull());
    await act(async () => card()?.querySelector("button")?.click());
    await vi.waitFor(() => expect(calls.complete).toHaveBeenCalled());

    // Back from the sign-in popup: the page regains focus and reads again before the app reports.
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await vi.waitFor(() =>
      expect(host.querySelector('[data-testid="marketing-source-c-ads"]')).not.toBeNull(),
    );

    expect(card()?.querySelector("button")?.textContent).toBe("Waiting…");
    const [, options] = calls.complete.mock.calls[0] as unknown as [
      unknown,
      { signal: AbortSignal },
    ];
    expect(options.signal.aborted).toBe(false);
    await act(async () => connected.resolve({ status: "connected" }));
    await vi.waitFor(() => expect(card()).toBeNull());
  } finally {
    focusManager.setFocused(undefined);
  }
});
