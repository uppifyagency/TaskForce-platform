// @vitest-environment jsdom
import type { PageSummary } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { MarketingNavLink } from "./MarketingNavLink";

const slotPage = vi.hoisted(() => ({ current: null as PageSummary | null }));
vi.mock("@lingui/react/macro", () => ({ useLingui: () => ({ t: String.raw }) }));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    pages: {
      slot: {
        queryOptions: ({ input }: { input: { slot: string } }) => ({
          queryKey: ["pages", "slot", input.slot],
          queryFn: async () => slotPage.current,
        }),
      },
    },
  }),
}));

const page = (owner: { botId?: string; groupId?: string }): PageSummary => ({
  id: "page-1",
  title: "Marketing",
  botId: owner.botId ?? null,
  groupId: owner.groupId ?? null,
  visibility: "private",
  currentVersion: 1,
  pinned: false,
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
});

let location = "";
function Location() {
  const current = useLocation();
  location = `${current.pathname}${current.search}`;
  return null;
}

async function render() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const leave = vi.fn((next: () => void) => next());
  const client = new QueryClient();
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/app/bot-1?settings=general"]}>
          <MarketingNavLink disabled={false} leave={leave} />
          <Location />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await vi.waitUntil(() => client.isFetching() === 0);
  return { container, leave };
}

afterEach(() => {
  slotPage.current = null;
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("is absent while the Space has no marketing page", async () => {
  const { container } = await render();
  expect(container.querySelector('[data-testid="settings-nav-marketing"]')).toBeNull();
});

it("is absent when the page's chat is gone", async () => {
  slotPage.current = page({});
  const { container } = await render();
  expect(container.querySelector('[data-testid="settings-nav-marketing"]')).toBeNull();
});

it("leaves settings and opens the marketing page over its chat", async () => {
  slotPage.current = page({ groupId: "group-1" });
  const { container, leave } = await render();
  const link = await vi.waitUntil(() =>
    container.querySelector<HTMLButtonElement>('[data-testid="settings-nav-marketing"]'),
  );
  expect(link.textContent).toBe("Marketing");
  await act(async () => link.click());
  expect(leave).toHaveBeenCalledOnce();
  expect(location).toBe("/app/g/group-1?page=page-1");
});
