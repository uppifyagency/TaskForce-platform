// @vitest-environment jsdom

import type { CompanyOnboarding } from "@rakazo/contracts";
import { notifyManager } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CompanyScreen from "../../app/company";
import { queryClient } from "../query/query";

const { rpc, router, signals } = vi.hoisted(() => ({
  rpc: vi.fn(),
  router: { back: vi.fn(), replace: vi.fn(), push: vi.fn() },
  signals: new Set<() => unknown>(),
}));
vi.mock("../api/api", () => ({
  rpc,
  currentApiBase: () => "http://api.test",
  selectedSpaceId: () => "space-1",
  captureApiRequestContext: async () => ({
    apiBase: "http://api.test",
    sessionGeneration: 1,
    headers: { "x-rakazo-space-id": "space-1" },
  }),
}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../api/roster-signals", () => ({
  useSpaceChanges: (kind: string, onChange: () => unknown) => {
    if (kind === "company") signals.add(onChange);
  },
}));
vi.mock("../platform/app-foreground", () => ({ useAppForeground: () => true }));
vi.mock("../navigation/screen-header", () => ({ useScreenHeader: () => undefined }));
vi.mock("../i18n/i18n", () => ({ getActiveUiLocale: () => "en" }));
vi.mock("../native/native", () => ({
  native: {},
  useMobileTokens: () => ({}),
  useThemedStyles: <T,>(factory: () => T) => factory(),
}));
vi.mock("../appearance/appearance", () => ({ mobileTokens: () => ({}) }));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return {
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
    useIsFocused: () => true,
    useRouter: () => router,
  };
});
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    ActivityIndicator: () => <progress />,
    BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
    KeyboardAvoidingView: View,
    Platform: { OS: "ios" },
    ScrollView: View,
    StyleSheet: { create: (styles: unknown) => styles },
    Text: ({ children }: { children?: ReactNode }) => <p>{children}</p>,
    TextInput: ({ value }: { value: string }) => <input readOnly value={value} />,
    View,
  };
});
vi.mock("../../components/native/native-action-button", () => ({
  NativeActionButton: ({
    label,
    onPress,
    disabled,
    busy,
  }: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
    busy?: boolean;
  }) => (
    <button type="button" onClick={onPress} disabled={disabled || busy}>
      {label}
    </button>
  ),
}));
vi.mock("../../components/settings/settings-group", () => ({
  SettingsGroup: ({ children }: { children?: ReactNode }) => <section>{children}</section>,
  SettingsRow: ({ title }: { title: string }) => <div>{title}</div>,
}));
vi.mock("../../components/ui/menu-picker", () => ({ MenuPicker: () => null }));
// Cache updates reach the screen inside act instead of on a later timer.
notifyManager.setScheduler((callback) => callback());

const proposed = (analysisId: string, name: string): CompanyOnboarding => ({
  status: "proposed",
  websiteUrl: "https://example.test/",
  description: "A small bakery that sells bread every morning.",
  analysisId,
  draft: {
    profile: { name: "Example Bakery", summary: "A small bakery that sells bread every morning." },
    team: [{ id: "member01", roleId: "designer", name, personality: "" }],
  },
  roles: [{ id: "designer", title: "Designer", summary: "Visuals" }],
});

let root: Root;
let container: HTMLDivElement;
let view: CompanyOnboarding;
beforeEach(() => {
  vi.clearAllMocks();
  queryClient.clear();
  signals.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  root = createRoot(container);
  view = { status: "reading", websiteUrl: "https://example.test/", description: "Bread" };
  rpc.mockImplementation(async (procedure: string) => {
    if (procedure === "onboarding/company") return view;
    throw new Error(`Unexpected ${procedure}`);
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
const button = (label: string) =>
  [...container.querySelectorAll("button")].find((item) => item.textContent === label);
const signal = () =>
  act(async () => {
    for (const listener of signals) await listener();
  });

it("skips with the hand-over call and opens the Chief it returns", async () => {
  await act(async () => root.render(<CompanyScreen />));
  rpc.mockImplementation(async (procedure: string) =>
    procedure === "onboarding/firstBot" ? { botId: "chief-1" } : view,
  );
  await act(async () => button("Skip")!.click());
  expect(rpc).toHaveBeenCalledWith(
    "onboarding/firstBot",
    { afterCompanyStep: true },
    expect.anything(),
  );
  expect(router.replace).toHaveBeenCalledWith({
    pathname: "/thread",
    params: { botId: "chief-1" },
  });
});

it("shows the team on the company signal and opens the Chief once it is made", async () => {
  await act(async () => root.render(<CompanyScreen />));
  expect(container.textContent).toContain("Reading your website");
  view = proposed("analysis-1", "Marco");
  await signal();
  expect(container.querySelector("input")!.value).toBe("Marco");
  rpc.mockImplementation(async (procedure: string) => {
    if (procedure !== "onboarding/confirmCompany") return view;
    view = { status: "confirmed", chiefBotId: "chief-1", groupId: "group-1" };
    return view;
  });
  await act(async () => button("Create team")!.click());
  expect(rpc).toHaveBeenCalledWith(
    "onboarding/confirmCompany",
    expect.objectContaining({ analysisId: "analysis-1" }),
    expect.anything(),
  );
  expect(router.replace).toHaveBeenCalledWith({
    pathname: "/thread",
    params: { botId: "chief-1" },
  });
});

it("shows the proposal on record when the one confirmed was replaced", async () => {
  view = proposed("analysis-1", "Marco");
  await act(async () => root.render(<CompanyScreen />));
  rpc.mockImplementation(async (procedure: string) => {
    if (procedure !== "onboarding/confirmCompany") return view;
    view = proposed("analysis-2", "Giulia");
    throw Object.assign(new Error("This team changed. Review it again."), { status: 409 });
  });
  await act(async () => button("Create team")!.click());
  expect(container.querySelector("input")!.value).toBe("Giulia");
  expect(router.replace).not.toHaveBeenCalled();
});
