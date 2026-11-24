// @vitest-environment jsdom

import { deferred, flush } from "@rakazo/core/test-async";
import { act, useEffect } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import { setCompanyStepShown } from "../onboarding/company-step";
import { useInbox } from "./use-inbox";

const nav = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock("@lingui/react/macro", () => ({ useLingui: () => ({ t: String.raw }) }));
vi.mock("react-native", () => ({ Linking: {} }));
vi.mock("expo-router", () => ({ useRouter: () => nav }));
vi.mock("../api/api", () => ({
  currentApiBase: () => "",
  rpc: vi.fn(),
  selectedSpaceId: () => "space-a",
}));
vi.mock("../api/api-server", () => ({ selectInitialSpace: async () => true }));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../api/user-error", () => ({
  errorText: (_error: unknown, fallback: string) => fallback,
  loadFailureKind: () => "network",
}));
vi.mock("../billing/referral", () => ({ forgetReferrals: vi.fn(), rememberReferral: vi.fn() }));
vi.mock("../i18n/device-timezone", () => ({ checkDeviceTimezone: async () => {} }));
vi.mock("../i18n/i18n", () => ({ getActiveUiLocale: () => "en" }));
vi.mock("../notifications/app-badge", () => ({ appBadgeGeneration: () => 1 }));
vi.mock("../spaces/organizations", () => ({ ensureOrganizations: async () => {} }));
vi.mock("./saved-chats", () => ({ saveInbox: vi.fn() }));

const newAccount = {
  current: { id: "space-a", bots: [], groups: [], botSections: [] },
  spaces: [{ id: "space-a", hasContent: false }],
};
const me = { userId: "user-a", spaceId: "space-a", name: "A", billingEnabled: true };

let root: Root | undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  nav.push.mockReset();
  setCompanyStepShown(false);
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.unstubAllGlobals();
});

async function loadInbox() {
  let load: (() => Promise<unknown>) | undefined;
  function Probe() {
    const inbox = useInbox({ current: { busy: false, recoveryId: null } });
    useEffect(() => {
      load = inbox.loadBots;
    }, [inbox.loadBots]);
    return null;
  }
  root = createRoot(document.createElement("div"));
  act(() => root?.render(<Probe />));
  await act(async () => {
    await load?.();
  });
}

function serve(billing: Promise<{ funding: string; access: boolean; referral: null }>) {
  vi.mocked(rpc).mockImplementation((async (procedure: string) => {
    if (procedure === "spaces/list") return newAccount;
    if (procedure === "me") return me;
    if (procedure === "billing/status") return billing;
    if (procedure === "onboarding/company") return { status: "open" };
    throw new Error(`unexpected ${procedure}`);
  }) as typeof rpc);
}

it("shows a new account without a plan the paywall alone, not the company step over it", async () => {
  const billing = deferred<{ funding: string; access: boolean; referral: null }>();
  serve(billing.promise);

  await loadInbox();
  await act(flush);
  expect(nav.push).not.toHaveBeenCalled();

  await act(async () => {
    billing.resolve({ funding: "byok", access: false, referral: null });
    await flush();
  });
  expect(nav.push.mock.calls).toEqual([["/paywall"]]);
});

it("opens the company step once billing grants access", async () => {
  serve(Promise.resolve({ funding: "byok", access: true, referral: null }));

  await loadInbox();
  await act(flush);
  expect(nav.push.mock.calls).toEqual([["/company"]]);
});
