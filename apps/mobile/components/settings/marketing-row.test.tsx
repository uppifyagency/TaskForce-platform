// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { queryClient } from "../../lib/query/query";
import { MarketingRow } from "./marketing-row";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), open: vi.fn() }));
vi.mock("../../lib/api/api", () => ({
  rpc: mocks.rpc,
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "space-1",
  subscribeSpaceSelection: () => () => undefined,
  captureApiRequestContext: async () => ({
    apiBase: "https://app.example.test",
    sessionGeneration: 1,
    headers: { "x-rakazo-space-id": "space-1" },
  }),
}));
vi.mock("../../lib/api/session", () => ({
  currentSessionGeneration: () => 1,
  subscribeSessionGeneration: () => () => {},
}));
vi.mock("../../lib/platform/app-foreground", () => ({ useAppForeground: () => true }));
vi.mock("@lingui/react/macro", () => ({ useLingui: () => ({ t: String.raw }) }));
vi.mock("expo-router", () => ({
  useRouter: () => ({}),
  useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
}));
vi.mock("../../lib/settings/settings-sheet", () => ({ openFromSettingsSheet: mocks.open }));
vi.mock("./settings-group", () => ({
  SettingsRow: ({ title, onPress }: { title: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {title}
    </button>
  ),
}));

async function render() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () => root.render(<MarketingRow />));
  await vi.waitUntil(() => queryClient.isFetching() === 0);
  return { container, unmount: () => act(async () => root.unmount()) };
}

afterEach(() => {
  queryClient.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("is absent while the Space has no marketing page", async () => {
  mocks.rpc.mockResolvedValue(null);
  const { container, unmount } = await render();
  expect(mocks.rpc).toHaveBeenCalledWith("pages/slot", { slot: "marketing" }, expect.anything());
  expect(container.querySelector("button")).toBeNull();
  await unmount();
});

it("opens the marketing page over settings", async () => {
  mocks.rpc.mockResolvedValue({ id: "page-1", title: "Marketing" });
  const { container, unmount } = await render();
  const row = await vi.waitUntil(() => container.querySelector("button"));
  expect(row.textContent).toBe("Marketing");
  await act(async () => row.click());
  expect(mocks.open).toHaveBeenCalledWith(expect.anything(), {
    pathname: "/page",
    params: { pageId: "page-1" },
  });
  await unmount();
});
