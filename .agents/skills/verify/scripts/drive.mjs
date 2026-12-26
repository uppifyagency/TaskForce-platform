#!/usr/bin/env node
// Drives the running web app headlessly for one verification agent. Every agent gets its own
// browser context, account, and evidence directory, so several agents can run at once.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const { chromium, expect } = createRequire(path.join(repo, "apps/web/package.json"))(
  "@playwright/test",
);

const BASE = (process.env.VERIFY_BASE_URL ?? "http://127.0.0.1:5173").replace(/\/$/, "");
const API = (process.env.VERIFY_API_URL ?? "http://127.0.0.1:3100").replace(/\/$/, "");
const SUPERVISOR = (process.env.VERIFY_SUPERVISOR_URL ?? "http://127.0.0.1:7091").replace(
  /\/$/,
  "",
);
const ROOT = process.env.VERIFY_EVIDENCE_DIR ?? path.join(tmpdir(), "delera-verify");
// One lock per machine, not per evidence dir, so agents with different dirs still take turns.
const SHARED_LOCK = path.join(tmpdir(), "delera-verify-shared-account.lock");
const APPEARANCE_KEY = "rakazo.uiAppearance";

const USAGE = `usage: drive.mjs <command> [options]
  doctor                                    read-only check of the running stack
  login   --agent A [--shared | --no-onboard]  fresh onboarded account (default), shared model account,
                                            or a fresh account left on /onboarding/model
  shot    --agent A --url /app [--scheme light|dark|both] [--name N] [--viewport 1440x900]
  run     --agent A --script file.mjs [--scheme light|dark] [--viewport 1440x900]
  cleanup --agent A                         drop session state and locks, keep evidence`;

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    agent: { type: "string" },
    shared: { type: "boolean", default: false },
    "no-onboard": { type: "boolean", default: false },
    url: { type: "string", default: "/app" },
    scheme: { type: "string" },
    name: { type: "string" },
    script: { type: "string" },
    viewport: { type: "string", default: "1440x900" },
  },
});

const command = positionals[0];
if (!command) fail(USAGE);
if (command !== "doctor" && !/^[a-z0-9-]+$/.test(opts.agent ?? ""))
  fail("--agent is required: lowercase letters, digits and dashes");

const agentDir = opts.agent ? path.join(ROOT, opts.agent) : ROOT;
const statePath = path.join(agentDir, ".session", "state.json");
const accountPath = path.join(agentDir, ".session", "account.json");

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function viewport() {
  const [width, height] = opts.viewport.split("x").map(Number);
  if (!width || !height) fail(`bad --viewport ${opts.viewport}`);
  return { width, height };
}

async function launch() {
  try {
    return await chromium.launch({ headless: true });
  } catch (error) {
    if (!String(error).includes("Executable doesn't exist")) throw error;
    // The bundled browser for this Playwright version is not downloaded; installed Chrome works.
    return chromium.launch({ headless: true, channel: "chrome" });
  }
}

/** A fresh context per call: own cookies, own storage, own color scheme. */
async function openContext(browser, scheme) {
  const context = await browser.newContext({
    baseURL: BASE,
    viewport: viewport(),
    colorScheme: scheme === "dark" ? "dark" : "light",
    storageState: existsSync(statePath) ? statePath : undefined,
  });
  if (scheme) {
    await context.addInitScript(
      ([key, value]) => {
        try {
          localStorage.setItem(key, value);
        } catch {}
      },
      [APPEARANCE_KEY, scheme],
    );
  }
  return context;
}

/** Records console errors, page crashes, and failed or 5xx requests next to the screenshots. */
function recordEvents(page) {
  const file = path.join(agentDir, "events.jsonl");
  const write = (event) =>
    writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`, {
      flag: "a",
    });
  page.on("console", (message) => {
    if (message.type() === "error")
      write({ kind: "console", url: page.url(), text: message.text() });
  });
  page.on("pageerror", (error) =>
    write({ kind: "pageerror", url: page.url(), text: error.message }),
  );
  page.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText ?? "";
    if (reason !== "net::ERR_ABORTED")
      write({ kind: "requestfailed", url: request.url(), text: reason });
  });
  page.on("response", (response) => {
    if (response.status() >= 500)
      write({ kind: "http", url: response.url(), text: String(response.status()) });
  });
}

async function settle(page) {
  await page
    .locator('[data-rakazo-app-state="ready"], [data-rakazo-surface]')
    .first()
    .waitFor({ timeout: 20_000 })
    .catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
}

async function capture(page, name) {
  const base = path.join(agentDir, name);
  await page.screenshot({
    path: `${base}.png`,
    fullPage: true,
    animations: "disabled",
    caret: "hide",
  });
  const aria = await page
    .locator("body")
    .ariaSnapshot()
    .catch((error) => `aria failed: ${error}`);
  writeFileSync(`${base}.aria.txt`, `url: ${page.url()}\n${aria}\n`);
  return `${base}.png`;
}

async function authPost(context, route, data) {
  const response = await context.request.post(`/api/auth/${route}`, {
    data,
    // Better Auth checks the origin of credential requests that carry cookies.
    headers: { origin: new URL(BASE).origin },
  });
  if (!response.ok()) fail(`${route} ${response.status()}: ${await response.text()}`);
}

function takeSharedLock() {
  try {
    const fd = openSync(SHARED_LOCK, "wx");
    writeFileSync(fd, opts.agent);
    closeSync(fd);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    const owner = readFileSync(SHARED_LOCK, "utf8");
    if (owner !== opts.agent)
      fail(`the shared account is held by agent "${owner}"; use a fresh account instead`);
  }
}

async function login() {
  mkdirSync(path.dirname(statePath), { recursive: true });
  let account;
  if (opts.shared) {
    const email = process.env.VERIFY_SHARED_EMAIL;
    const password = process.env.VERIFY_SHARED_PASSWORD;
    if (!email || !password) fail("--shared needs VERIFY_SHARED_EMAIL and VERIFY_SHARED_PASSWORD");
    takeSharedLock();
    account = { kind: "shared", email, password };
  } else {
    const stamp = `${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
    account = {
      kind: "fresh",
      name: `Verify ${opts.agent}`,
      email: `verify-${opts.agent}-${stamp}@example.test`,
      password: `Verify-${randomBytes(9).toString("base64url")}`,
    };
  }
  rmSync(statePath, { force: true });
  const browser = await launch();
  const context = await openContext(browser);
  if (account.kind === "fresh") await authPost(context, "sign-up/email", account);
  else await authPost(context, "sign-in/email", account);
  const session = await (await context.request.get("/api/auth/get-session")).json();
  if (session?.user?.email !== account.email) fail(`no session for ${account.email}`);
  // Fresh accounts keep their password so a journey can sign in again through the form.
  const stored = account.kind === "fresh" ? account : { ...account, password: undefined };
  writeFileSync(accountPath, JSON.stringify(stored, null, 2), { mode: 0o600 });
  const page = await context.newPage();
  await page.goto("/app");
  await settle(page);
  if (account.kind === "fresh" && !opts["no-onboard"]) await onboardWithPlaceholderModel(page);
  await context.storageState({ path: statePath });
  print({ agent: opts.agent, account: account.kind, email: account.email, landsOn: page.url() });
  await browser.close();
}

/**
 * A fresh account must connect a model before /app opens. An OpenAI-compatible connection to a
 * closed local port passes onboarding through the real form; every bot run then fails.
 */
async function onboardWithPlaceholderModel(page) {
  if (!page.url().includes("/onboarding/model"))
    fail(`expected /onboarding/model, got ${page.url()}`);
  await page.getByRole("button", { name: "More providers", exact: true }).click();
  await page.getByRole("combobox", { name: "Provider" }).click();
  await page.getByRole("option", { name: "OpenAI-compatible", exact: true }).click();
  await page.getByLabel("OpenAI-compatible server URL").fill("http://127.0.0.1:9/v1");
  await page.getByLabel("Model id").fill("verify-placeholder");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForURL(/\/app\/[^/]+$/, { timeout: 30_000 });
  await settle(page);
}

async function shot() {
  const schemes = opts.scheme === "both" ? ["light", "dark"] : [opts.scheme ?? "light"];
  const name = opts.name ?? (opts.url.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "root");
  mkdirSync(agentDir, { recursive: true });
  const browser = await launch();
  const saved = [];
  for (const scheme of schemes) {
    const context = await openContext(browser, scheme);
    const page = await context.newPage();
    recordEvents(page);
    await page.goto(opts.url);
    await settle(page);
    saved.push({ scheme, url: page.url(), file: await capture(page, `${name}-${scheme}`) });
    await context.close();
  }
  await browser.close();
  print(saved);
}

async function run() {
  if (!opts.script) fail("run needs --script");
  mkdirSync(agentDir, { recursive: true });
  const { default: journey } = await import(pathToFileURL(path.resolve(opts.script)).href);
  const browser = await launch();
  const context = await openContext(browser, opts.scheme);
  const page = await context.newPage();
  recordEvents(page);
  const saved = [];
  const shot = async (name) => {
    await settle(page);
    const file = await capture(page, name);
    saved.push(file);
    return file;
  };
  const account = existsSync(accountPath) ? JSON.parse(readFileSync(accountPath, "utf8")) : null;
  try {
    await journey({ page, context, expect, shot, settle: () => settle(page), account, base: BASE });
  } catch (error) {
    saved.push(await capture(page, "failure").catch(() => "failure screenshot failed"));
    print({ ok: false, error: String(error?.message ?? error), url: page.url(), saved });
    await browser.close();
    process.exit(1);
  }
  // A journey may sign in again or change preferences; later commands start from that state.
  if (existsSync(path.dirname(statePath))) await context.storageState({ path: statePath });
  await browser.close();
  print({ ok: true, url: page.url(), saved });
}

function cleanup() {
  rmSync(path.join(agentDir, ".session"), { recursive: true, force: true });
  if (existsSync(SHARED_LOCK) && readFileSync(SHARED_LOCK, "utf8") === opts.agent)
    rmSync(SHARED_LOCK);
  print({ agent: opts.agent, evidence: agentDir });
}

async function probe(url, check) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    const body = await response.text();
    return { ok: response.ok && check(body), status: response.status };
  } catch (error) {
    return { ok: false, error: String(error.cause?.code ?? error) };
  }
}

function listenerCwd(port) {
  try {
    const pid = execFileSync("lsof", ["-nP", "-t", `-iTCP:${port}`, "-sTCP:LISTEN"], {
      encoding: "utf8",
    }).trim();
    const cwd = execFileSync("lsof", ["-a", "-p", pid.split("\n")[0], "-d", "cwd", "-Fn"], {
      encoding: "utf8",
    });
    return cwd.match(/^n(.*)$/m)?.[1] ?? "unknown";
  } catch {
    return null;
  }
}

async function doctor() {
  const theme = JSON.parse(
    readFileSync(path.join(repo, "branding/delera/theme/theme.json"), "utf8"),
  );
  const port = (url) => new URL(url).port;
  const checks = {
    web: await probe(BASE, (body) => body.includes("<title>Delera</title>")),
    webProcessInRepo: listenerCwd(port(BASE))?.startsWith(repo) ?? false,
    theme: await probe(
      `${BASE}/instance-theme.css`,
      (body) =>
        body.toLowerCase().includes(`--primary: ${theme.light.primary}`.toLowerCase()) &&
        body.includes("--delera-cta"),
    ),
    api: await probe(`${API}/health`, (body) => body.includes('"ok":true')),
    apiThroughWeb: await probe(`${BASE}/api/auth/capabilities`, (body) =>
      body.includes("passwordAuth"),
    ),
    supervisor: await probe(`${SUPERVISOR}/health`, () => true),
  };
  try {
    const status = execFileSync(
      "docker",
      ["inspect", "-f", "{{.State.Status}}", "rakazo-dev-postgres"],
      { encoding: "utf8" },
    ).trim();
    checks.postgres = { ok: status === "running", status };
  } catch {
    checks.postgres = {
      ok: false,
      error: "container missing, or .env DATABASE_URL points elsewhere",
    };
  }
  try {
    const browser = await launch();
    checks.browser = { ok: true, version: browser.version() };
    await browser.close();
  } catch (error) {
    checks.browser = { ok: false, error: String(error).split("\n")[0] };
  }
  checks.branch = execFileSync("git", ["-C", repo, "branch", "--show-current"], {
    encoding: "utf8",
  }).trim();
  checks.sharedAccountEnv = Boolean(
    process.env.VERIFY_SHARED_EMAIL && process.env.VERIFY_SHARED_PASSWORD,
  );
  checks.sharedAccountHeldBy = existsSync(SHARED_LOCK) ? readFileSync(SHARED_LOCK, "utf8") : null;
  checks.evidenceRoot = ROOT;
  print(checks);
  const required = ["web", "theme", "api", "apiThroughWeb", "supervisor", "postgres", "browser"];
  const broken = required.filter((key) => !checks[key].ok);
  if (!checks.webProcessInRepo) broken.push("webProcessInRepo");
  if (broken.length) fail(`doctor: not worth driving, failing ${broken.join(", ")}`);
}

const commands = { doctor, login, shot, run, cleanup };
if (!commands[command]) fail(USAGE);
await commands[command]();
