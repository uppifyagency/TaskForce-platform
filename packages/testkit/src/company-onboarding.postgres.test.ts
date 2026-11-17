import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CompanyOnboarding } from "@rakazo/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionCookieHeader } from "./index.js";

type App = { request: (input: string, init?: RequestInit) => Response | Promise<Response> };

const hasDb = process.env.VERIFY_DATABASE === "1" && Boolean(process.env.DATABASE_URL);
const describeIntegration = hasDb ? describe : describe.skip;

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

  it("is not offered while the server has it off", async () => {
    const cookie = await signup(off, `company-off-${stamp}@rakazo.test`);
    expect(await rpc<CompanyOnboarding>(off, cookie, "onboarding/company")).toEqual({
      status: "not_offered",
    });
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

async function rpc<T>(app: App, cookie: string, proc: string, body: unknown = {}): Promise<T> {
  const response = await app.request(`/rpc/${proc}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: "http://127.0.0.1:5173" },
    body: JSON.stringify({ json: body }),
  });
  const text = await response.text();
  const parsed = JSON.parse(text) as { json?: T; error?: { message?: string } };
  if (response.status >= 400 || parsed.error) {
    throw new Error(`${proc} ${response.status}: ${parsed.error?.message ?? text}`);
  }
  return parsed.json as T;
}
