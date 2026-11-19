// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { MarketingNavLink } from "./MarketingNavLink";

vi.mock("@lingui/react/macro", () => ({ useLingui: () => ({ t: String.raw }) }));

let location = "";
function Location() {
  const current = useLocation();
  location = current.pathname;
  return null;
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("leaves settings and opens the marketing section", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.body.appendChild(document.createElement("div"));
  const leave = vi.fn((next: () => void) => next());
  await act(async () => {
    createRoot(container).render(
      <MemoryRouter initialEntries={["/app/bot-1?settings=general"]}>
        <MarketingNavLink disabled={false} leave={leave} />
        <Location />
      </MemoryRouter>,
    );
  });
  const link = container.querySelector<HTMLButtonElement>('[data-testid="settings-nav-marketing"]');
  expect(link?.textContent).toBe("Marketing");
  await act(async () => link?.click());
  expect(leave).toHaveBeenCalledOnce();
  expect(location).toBe("/app/marketing");
});
