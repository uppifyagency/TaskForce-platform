// @vitest-environment jsdom
import type { CompanyOnboarding } from "@rakazo/contracts";
import { deferred } from "@rakazo/core/test-async";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { queryClient } from "../../lib/query/query";
import { CompanyStep } from "./company-step";

vi.mock("@lingui/react/macro", () => {
  const t = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((text, part, index) => text + part + (values[index] ?? ""), "");
  return {
    useLingui: () => ({ t, i18n: { locale: "it" } }),
    Trans: ({ children }: { children: ReactNode }) => children,
  };
});
const { onboarding, frames } = vi.hoisted(() => ({
  onboarding: { company: vi.fn(), analyzeCompany: vi.fn(), confirmCompany: vi.fn() },
  frames: { push: (_frame: { type: string }) => {} },
}));
vi.mock("../../lib/query/rpc", async () => {
  const { deferred: next } = await import("@rakazo/core/test-async");
  const rpc = {
    onboarding,
    notifications: {
      subscribe: async (_input: unknown, { signal }: { signal: AbortSignal }) =>
        (async function* () {
          while (!signal.aborted) {
            const frame = next<{ type: string }>();
            frames.push = frame.resolve;
            yield await frame.promise;
          }
        })(),
    },
  };
  return { rpc, rpcForSpace: () => rpc, createSpaceRpc: () => rpc, selectedSpaceId: () => null };
});

const PROPOSED: CompanyOnboarding = {
  status: "proposed",
  websiteUrl: "https://acme.example/",
  description: "A family bakery in the old town, open since 1952.",
  analysisId: "analysis-1",
  draft: {
    profile: {
      name: "Forno Acme",
      summary: "A family bakery in the old town that bakes bread every morning.",
    },
    team: [{ id: "member01", roleId: "designer", name: "Marco", personality: "" }],
  },
  roles: [
    { id: "social-media", title: "Social media", summary: "Posts" },
    { id: "designer", title: "Designer", summary: "Visuals" },
  ],
};

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onSkip = vi.fn();
const onConfirmed = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  queryClient.clear();
  window.sessionStorage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const render = () =>
  act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <CompanyStep accountMenu={null} onSkip={onSkip} onConfirmed={onConfirmed} />
      </QueryClientProvider>,
    ),
  );

async function type(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = Object.getPrototypeOf(element) as object;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const button = (text: string) =>
  [...host.querySelectorAll("button")].find((item) => item.textContent === text);
const names = () =>
  [...host.querySelectorAll<HTMLInputElement>('input[aria-label="Name"]')].map(
    (input) => input.value,
  );

it("sends the company, waits for the signal and shows the proposed team", async () => {
  const read = deferred<CompanyOnboarding>();
  onboarding.company.mockReturnValueOnce(read.promise);
  await render();
  expect(host.querySelector("[data-rakazo-surface]")).toBeNull();
  await act(async () => read.resolve({ status: "empty" }));
  await vi.waitFor(() => expect(host.querySelector("[data-rakazo-surface]")).not.toBeNull());

  await type(host.querySelector("input")!, "acme.example");
  await type(host.querySelector("textarea")!, PROPOSED.description);
  const reading = {
    status: "reading",
    websiteUrl: "https://acme.example/",
    description: PROPOSED.description,
  };
  onboarding.analyzeCompany.mockResolvedValue(reading);
  onboarding.company.mockResolvedValue(reading);
  await act(async () => host.querySelector("form")!.requestSubmit());
  expect(onboarding.analyzeCompany).toHaveBeenCalledWith({
    websiteUrl: "acme.example",
    description: PROPOSED.description,
    language: "it",
  });
  await vi.waitFor(() => expect(host.textContent).toContain("Reading your website"));

  onboarding.company.mockResolvedValue(PROPOSED);
  await act(async () => frames.push({ type: "company" }));
  await vi.waitFor(() => expect(names()).toEqual(["Marco"]));
  expect(host.textContent).toContain("Forno Acme");
});

it("edits the team within the group limit and confirms the edited draft", async () => {
  onboarding.company.mockResolvedValue(PROPOSED);
  await render();
  await vi.waitFor(() => expect(names()).toEqual(["Marco"]));
  expect(host.querySelector('[aria-label="Remove Marco"]')).toBeNull();

  await type(host.querySelector<HTMLInputElement>('input[aria-label="Name"]')!, "Marco Bianchi");
  for (let i = 0; i < 12; i += 1) await act(async () => button("Add teammate")?.click());
  expect(names()).toHaveLength(9);
  expect(names()[1]).toBe("Social media");
  expect(button("Add teammate")).toBeUndefined();
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Remove Social media"]')!.click(),
  );
  expect(names()).toHaveLength(8);

  onboarding.confirmCompany.mockResolvedValue({ status: "confirming" });
  await act(async () => host.querySelector("form")!.requestSubmit());
  const sent = onboarding.confirmCompany.mock.calls[0]![0];
  expect(sent.analysisId).toBe("analysis-1");
  expect(sent.draft.team[0]).toMatchObject({ id: "member01", name: "Marco Bianchi" });
  expect(sent.draft.team).toHaveLength(8);

  onboarding.company.mockResolvedValue({
    status: "confirmed",
    chiefBotId: "chief",
    groupId: "group",
  });
  await act(async () => frames.push({ type: "company" }));
  await vi.waitFor(() => expect(onConfirmed).toHaveBeenCalledWith("chief"));
});

it("keeps unsent edits across a reload, and works without storage", async () => {
  onboarding.company.mockResolvedValue(PROPOSED);
  await render();
  await vi.waitFor(() => expect(names()).toEqual(["Marco"]));
  await type(host.querySelector<HTMLInputElement>('input[aria-label="Name"]')!, "Mia");
  act(() => root.unmount());

  root = createRoot(host);
  await render();
  await vi.waitFor(() => expect(names()).toEqual(["Mia"]));
  act(() => root.unmount());

  vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
    throw new Error("blocked");
  });
  root = createRoot(host);
  await render();
  await vi.waitFor(() => expect(names()).toEqual(["Marco"]));
  await type(host.querySelector<HTMLInputElement>('input[aria-label="Name"]')!, "Mia");
  expect(names()).toEqual(["Mia"]);
});

it("refuses a draft confirm cannot build", async () => {
  onboarding.company.mockResolvedValue(PROPOSED);
  await render();
  await vi.waitFor(() => expect(names()).toEqual(["Marco"]));
  await type(host.querySelector<HTMLInputElement>('input[aria-label="Name"]')!, "M");
  expect(button("Create team")?.disabled).toBe(true);
});

it("lets the person skip from the proposed team", async () => {
  onboarding.company.mockResolvedValue(PROPOSED);
  await render();
  await vi.waitFor(() => expect(names()).toEqual(["Marco"]));
  await act(async () => button("Skip")!.click());
  expect(onSkip).toHaveBeenCalledOnce();
  expect(onboarding.confirmCompany).not.toHaveBeenCalled();
});

it("says the reading failed, and keeps today's path when not offered", async () => {
  onboarding.company.mockResolvedValue({
    status: "failed",
    websiteUrl: "https://acme.example/",
    description: PROPOSED.description,
  });
  await render();
  await vi.waitFor(() =>
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "Could not read your company. Try again.",
    ),
  );
  expect(host.querySelector("input")!.value).toBe("https://acme.example/");
  await act(async () => button("Skip")!.click());
  expect(onSkip).toHaveBeenCalledOnce();
  act(() => root.unmount());

  onSkip.mockClear();
  queryClient.clear();
  onboarding.company.mockResolvedValue({ status: "not_offered" });
  root = createRoot(host);
  await render();
  await vi.waitFor(() => expect(onSkip).toHaveBeenCalledOnce());
});

it("offers only a retry of the same team after confirm failed", async () => {
  onboarding.company.mockResolvedValue({
    status: "confirm_failed",
    analysisId: "analysis-1",
    draft: PROPOSED.draft,
  });
  await render();
  await vi.waitFor(() =>
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not create your team."),
  );
  expect(names()).toEqual([]);
  expect(button("Skip")).toBeUndefined();

  onboarding.confirmCompany.mockResolvedValue({ status: "confirming" });
  await act(async () => button("Try again")!.click());
  expect(onboarding.confirmCompany).toHaveBeenCalledWith({
    analysisId: "analysis-1",
    draft: PROPOSED.draft,
  });
});
