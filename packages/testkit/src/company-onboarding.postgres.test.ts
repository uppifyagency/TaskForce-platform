import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CompanyOnboarding } from "@rakazo/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sessionCookieHeader } from "./index.js";

type App = { request: (input: string, init?: RequestInit) => Response | Promise<Response> };

const hasDb = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const describeIntegration = hasDb ? describe : describe.skip;
// Refused before any lookup, so nothing leaves the machine.
const SUBMISSION = {
  websiteUrl: "acme.internal",
  description: "A family bakery in the old town, open since 1952.",
  language: "en",
};

describeIntegration("company onboarding routes", () => {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const dataDir = mkdtempSync(path.join(tmpdir(), "rakazo-company-onboarding-"));
  let on: App;
  let off: App;
  const stops: Array<() => Promise<void>> = [];

  beforeAll(async () => {
    const { createApp } = await import("@rakazo/api/app");
    const base = {
      databaseUrl: process.env.DATABASE_URL!,
      dataDir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
    } as const;
    const enabled = await createApp({ ...base, companyOnboardingEnabled: true });
    const disabled = await createApp({ ...base, companyOnboardingEnabled: false });
    on = enabled.app;
    off = disabled.app;
    stops.push(enabled.stop, disabled.stop);
  });

  afterAll(async () => {
    for (const stop of stops) await stop();
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("is not offered while the server has it off, and its writes do not exist", async () => {
    const cookie = await signup(off, `company-off-${stamp}@rakazo.test`);
    expect(await rpc<CompanyOnboarding>(off, cookie, "onboarding/company")).toEqual({
      status: "not_offered",
    });
    const response = await raw(off, cookie, "onboarding/analyzeCompany", SUBMISSION);
    expect(response.status).toBe(404);
    const confirm = await raw(off, cookie, "onboarding/confirmCompany", {});
    expect([400, 404]).toContain(confirm.status);
  });

  it("proposes a team without a model or a readable site, and makes it on confirm", async () => {
    const cookie = await signup(on, `company-analyze-${stamp}@rakazo.test`);
    expect(
      await rpc<CompanyOnboarding>(on, cookie, "onboarding/analyzeCompany", SUBMISSION),
    ).toEqual({
      status: "reading",
      websiteUrl: "https://acme.internal/",
      description: SUBMISSION.description,
    });
    const proposed = await vi.waitFor(async () => {
      const view = await rpc<CompanyOnboarding>(on, cookie, "onboarding/company");
      expect(view.status).toBe("proposed");
      return view as Extract<CompanyOnboarding, { status: "proposed" }>;
    });
    expect(proposed.draft.profile.summary).toBe(SUBMISSION.description);

    const confirmed = await rpc<CompanyOnboarding>(on, cookie, "onboarding/confirmCompany", {
      analysisId: proposed.analysisId,
      draft: proposed.draft,
    });
    expect(confirmed.status).toBe("confirmed");
    const bots = await rpc<Array<{ id: string; name: string }>>(on, cookie, "bots/list");
    expect(bots.map((bot) => bot.name)).toEqual([
      "Chief",
      ...proposed.draft.team.map((member) => member.name),
    ]);
    expect(await rpc<CompanyOnboarding>(on, cookie, "onboarding/company")).toEqual(confirmed);
  });

  it("makes no plain first bot while the company step is open, until the step hands over", async () => {
    const cookie = await signup(on, `company-first-bot-${stamp}@rakazo.test`);
    await rpc(on, cookie, "onboarding/analyzeCompany", SUBMISSION);
    await vi.waitFor(async () => {
      const view = await rpc<CompanyOnboarding>(on, cookie, "onboarding/company");
      expect(view.status).toBe("proposed");
    });

    // A client without the company step, such as mobile, asks for its first bot.
    expect(await rpc(on, cookie, "onboarding/firstBot")).toEqual({ botId: null });
    expect(await rpc<unknown[]>(on, cookie, "bots/list")).toEqual([]);

    // The person skips the step on web.
    const skipped = await rpc<{ botId: string | null }>(on, cookie, "onboarding/firstBot", {
      afterCompanyStep: true,
    });
    expect(skipped.botId).not.toBeNull();
  });

  it("is offered to a Space with no bots, and not once a bot exists", async () => {
    const cookie = await signup(on, `company-on-${stamp}@rakazo.test`);
    expect(await rpc<CompanyOnboarding>(on, cookie, "onboarding/company")).toEqual({
      status: "empty",
    });
    await rpc(on, cookie, "bots/create", { name: "Chief", spawnKey: "onboarding:first" });
    expect(await rpc<CompanyOnboarding>(on, cookie, "onboarding/company")).toEqual({
      status: "not_offered",
    });
  });
});

async function signup(app: App, email: string) {
  const response = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://127.0.0.1:5173" },
    body: JSON.stringify({ email, password: "test-password-123", name: "Company User" }),
  });
  expect(response.status).toBeLessThan(400);
  return sessionCookieHeader(response);
}

function raw(app: App, cookie: string, proc: string, body: unknown) {
  return app.request(`/rpc/${proc}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: "http://127.0.0.1:5173" },
    body: JSON.stringify({ json: body }),
  });
}

async function rpc<T>(app: App, cookie: string, proc: string, body: unknown = {}): Promise<T> {
  const response = await raw(app, cookie, proc, body);
  const text = await response.text();
  const parsed = JSON.parse(text) as { json?: T; error?: { message?: string } };
  if (response.status >= 400 || parsed.error) {
    throw new Error(`${proc} ${response.status}: ${parsed.error?.message ?? text}`);
  }
  return parsed.json as T;
}
