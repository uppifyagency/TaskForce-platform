---
name: verify
description: Drive the Delera (Rakazo fork) web app headlessly the way a user does and capture screenshot, accessibility-tree, and console evidence. Use to prove a web UI change works, to reproduce a web bug, or when several parallel agents each test one area of the web app and report defects. Web only; never the Electron desktop suite.
---

# Verify the Delera web app

Delera is the user-facing rebrand of Rakazo on branch `delera`. The surface this skill drives is the web app (Vite dev server). The Electron desktop app hosts the same UI; its Playwright suite steals focus on macOS and must not run locally (AGENTS.md). Mobile (Expo) is out of scope here.

Every command below runs from the repo root. The repo path contains spaces, so quote it.

```sh
cd "/path/to/rakazo"                      # the checkout on branch delera
DRIVE=.claude/skills/verify/scripts/drive.mjs   # executable; a bare path also works in zsh, which does not split "node ..."
```

`drive.mjs` uses the repo's own `@playwright/test` (from `apps/web`). Each call launches its own headless browser and context, so parallel agents never share cookies, storage, or a window.

## Fences

- AGENTS.md at the repo root is binding: public repo, no secrets or personal data in tracked files, no Prettier, no desktop e2e.
- Never stop, restart, or kill the dev stack, and never kill processes by name. Kill only processes you started.
- The shared model account (env `VERIFY_SHARED_EMAIL` and `VERIFY_SHARED_PASSWORD`, given to you by the orchestrator, never written to a file in the repo) is the only account with a working model. Never open its Models settings, providers, or any sign-in or OAuth flow with it, and never create or delete its bots, groups, spaces, or integrations. The helper lets one agent at a time hold it.
- Do not use the chrome-devtools MCP as the parallel harness: it is one shared browser. It is acceptable only as a single-driver fallback when no other agent is running.
- Do not start device sign-in or OAuth flows on any account (ChatGPT or Claude subscription, Gmail, GitHub, and so on). They open real third-party tabs.
- Write journeys, screenshots, and notes outside the repo, under the evidence dir.

## Launch

The normal case is that the stack is already running; check with Doctor before launching anything.

To start it yourself: `pnpm dev` from the repo root (`scripts/dev.mjs`). It reads `.env` (which sets `RAKAZO_THEME` to the Delera theme in `branding/delera/theme/theme.json`), reuses `.env`'s `DATABASE_URL` or starts the `rakazo-dev-postgres` Docker container on 127.0.0.1:54318, applies migrations, then starts API, worker, web, and sandbox supervisor. Ports are the first free block from web 5173, API 3100, supervisor 7091, stepping by 10; a second checkout gets 5183/3110/7101. Ready means Doctor passes, not that a port answers. Teardown: Ctrl-C the `pnpm dev` you started. Leave the Postgres container running; other checkouts share it.

If your instance is on other ports, set `VERIFY_BASE_URL`, `VERIFY_API_URL`, and `VERIFY_SUPERVISOR_URL`.

## Doctor

```sh
$DRIVE doctor
```

Read-only. It checks that the web page answers with `<title>Delera</title>`, that the process listening on the web port runs from this checkout, that `/instance-theme.css` serves the Delera primary color from `theme.json` and the `branding/delera/theme/delera.css` rules, API `/health`, the API through the web proxy (`/api/auth/capabilities`), the supervisor, the Postgres container, and that a headless browser launches. It prints the branch, whether shared-account env is set, who holds the shared-account lock, and the evidence root. Exit code 1 names the failing checks. Run it first, and again whenever anything looks off.

## Drive

Each agent picks a unique `--agent` name (lowercase, digits, dashes, such as `settings` or `theme-dark`). All of its state and evidence lives in `$VERIFY_EVIDENCE_DIR/<agent>/`.

```sh
export VERIFY_EVIDENCE_DIR="${TMPDIR:-/tmp}/delera-verify/<run-id>"   # one dir per test round, shared by its agents
$DRIVE login   --agent settings                       # fresh account, onboarded, lands in /app/<chief-id>
$DRIVE login   --agent auth --no-onboard              # fresh account left on /onboarding/model
$DRIVE login   --agent chat --shared                  # shared model account; refused if another agent holds it
$DRIVE shot    --agent settings --url "/app?settings=general" --scheme both --name general
$DRIVE run     --agent settings --script "$VERIFY_EVIDENCE_DIR/settings/journeys/appearance.mjs" --scheme dark
$DRIVE cleanup --agent settings
```

- `login` (default) signs up `verify-<agent>-<stamp>@example.test` through the auth API and then completes onboarding through the real "Connect a model" form with an OpenAI-compatible connection to a closed local port (`http://127.0.0.1:9/v1`, model `verify-placeholder`). The account reaches `/app` with Chief, but every bot run fails with "Your model provider couldn't be reached." Use it for everything that does not need a real reply.
- `shot` opens `--url`, waits for the app to settle (`data-rakazo-app-state="ready"` or a `data-rakazo-surface`, network idle, fonts), and saves `<name>-<scheme>.png` (full page) and `<name>-<scheme>.aria.txt` (URL plus accessibility tree). `--scheme both` takes light and dark.
- `run` imports a journey module and calls its default export with `{ page, context, expect, shot, settle, account, base }`. `shot(name)` saves `<name>.png` and `<name>.aria.txt`. `expect` is Playwright's. `account` is the agent's account file (fresh accounts include the password, so a journey can sign in again through the form). On a thrown error it saves `failure.png`, prints `{ ok: false, error }`, and exits 1. Without a prior `login` the context is signed out, which is what auth journeys need.
- `--scheme light|dark` emulates `prefers-color-scheme` and pins the `rakazo.uiAppearance` local-storage key, so the app renders that scheme regardless of the account preference. Omit it when the journey tests the Appearance setting itself; the context then emulates light with no pin.
- `--viewport WxH` (default `1440x900`). Use `390x844` for phone width.

A journey is plain ESM:

```js
export default async ({ page, expect, shot }) => {
  await page.goto("/app?settings=general");
  const dialog = page.getByRole("dialog", { name: "General" });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("group", { name: "Appearance" })
    .getByRole("button", { name: "Dark" })
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await shot("appearance-dark");
};
```

Selectors. Prefer roles and accessible names (read them from any `.aria.txt`), then `data-testid` handles the e2e suite already uses (`user-menu-trigger`, `create-menu-trigger`, `bot-settings-trigger`, `user-settings`, `settings-nav-<section>`, `create-bot-dialog`), then `data-rakazo-surface` (`auth`, `onboarding`, `not-found`) and `data-rakazo-app-state`. `apps/web/e2e/*.spec.ts` and `apps/web/e2e/helpers.ts` hold tested recipes for most features; read the spec for your area before writing a journey.

Base UI selects (Provider, Language, model pickers) are not native selects. Open with `getByRole("combobox", { name })`, then `page.getByRole("option", { name, exact: true }).click()`. Playwright's click works; the chrome-devtools MCP accessibility click often reports these options as not interactive. The Timezone field is a native select, so use `selectOption`.

Routes: `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, `/onboarding/model`, `/app` (redirects to the last bot), `/app/:botId`, `/app/g/:groupId`, `/app/collections` (`/app/board` redirects there), `/app/artifacts`, `/app/artifacts/:id`, `/p/:slugToken` (shared page), `/admin/access`, `/admin/plugins`. Overlays live in the URL: `?settings=<section>` with `general`, `organization`, `space`, `models`, `memory`, `voice`, `confirmations` (shown as Approvals), `vault`, `messaging`, `wallet`, `usage`, `computer`, `billing`, `updates` (sections the deployment lacks are hidden), plus `?integrations`, `?skills`, `?templates`, `?mcp`.

## Evidence

Everything lands in `$VERIFY_EVIDENCE_DIR/<agent>/` (default root `$TMPDIR/delera-verify`, outside the repo):

- `<name>.png` and `<name>.aria.txt` for each shot. The aria file starts with the URL.
- `events.jsonl`: console errors, page errors, failed requests, and HTTP 5xx responses seen during `shot` and `run`. Read it after every journey; a clean screenshot with a page error is still a defect.
- `failure.png` when a journey throws.

Proof standards:

- Drive the real user path (clicks, forms, URLs a user can reach). No internal setters, no RPC shortcuts to create state the journey claims to test, no route mocks.
- Capture the action and the resulting state, not only the final screen: a shot before and after each step that matters.
- Confirm side effects from a second view: reload, or reopen from another entry point, and check the value persisted.
- Branding and theme claims need both schemes.
- Before reporting a UI defect as clutter or copy, review the screenshot with `.agents/skills/ux-declutter/SKILL.md`.
- A defect report names the feature file and sub-feature ID, the agent and account kind, the exact steps, expected versus observed, and the evidence paths.
- If a journey cannot reach its precondition, report it as unverified with the reason. Never weaken the journey to make it pass.

## Cleanup

```sh
$DRIVE cleanup --agent <agent>
```

It deletes `<agent>/.session/` (cookies and account file) and releases the shared-account lock if this agent holds it. Screenshots, aria files, `events.jsonl`, and journeys stay. A crashed agent can leave the lock at `$TMPDIR/delera-verify-shared-account.lock`; `cleanup --agent <owner>` clears it, and `doctor` shows the owner.

Fresh `verify-*@example.test` accounts stay in the dev database. They are fake and local; nothing else reads them.

## Feature map

`features/README.md` indexes one file per feature with sub-feature IDs, entry points, journeys, and gotchas. Start there.
