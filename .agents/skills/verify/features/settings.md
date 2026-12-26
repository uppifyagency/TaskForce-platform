# Settings

The settings dialog groups account preferences, models, approvals, vault, memory, voice, usage, and organization. The URL holds the open section, so reloads and links keep it.

## Sub-features

- `settings-open` opens from the account menu and from `?settings=<section>`.
- `settings-nav` switches sections from the "Settings" navigation.
- `settings-general` shows account name and email, Edit, Change password, Appearance, Bot style, Sidebar density, Language, Timezone.
- `settings-models` lists Main, Approval, and Computer-use models and connected Providers.
- `settings-sections` renders Approvals, Vault, Memory, Voice, Usage, Organization without errors.
- `settings-close` closes with the close button or Escape and clears the URL parameter.

## How to get to it (user POV)

- Account menu (`data-testid="user-menu-trigger"`), then "Settings".
- `/app?settings=general`, `models`, `confirmations` (Approvals), `vault`, `memory`, `voice`, `usage`, `organization`. Sections the deployment does not offer (`messaging`, `wallet`, `computer`, `billing`, `updates`) are hidden locally.

## Driving it with drive.mjs

Preconditions:

- A fresh account from `$DRIVE login --agent settings`. Its Main model is `verify-placeholder` (OpenAI-compatible); changing it is allowed on this account.

- **Open from menu.** `await page.getByTestId("user-menu-trigger").click(); await page.getByRole("button", { name: "Settings", exact: true }).click();`. `getByTestId("user-settings")` is visible; dialog "General"; URL has `?settings=general`.
- **Navigate.** `await page.getByRole("navigation", { name: "Settings" }).getByRole("button", { name: "Models" }).click()`. Dialog "Models", heading "Models", headings "Main model", "Approval model", "Computer-use model", "Providers".
- **Every section.** For each nav button, click it and `shot` it. Each shows its heading and no `events.jsonl` errors.
- **Reload keeps section.** `await page.reload()`. The same section is open.
- **Edit name.** In General, click "Edit", change the name, save. The account menu's name ("Account menu for <name>") updates after reload.
- **Close.** Click the section's close button ("Close user settings", "Close model settings") or press Escape. The `settings` URL parameter is gone.
- **Proof.** `$DRIVE shot --agent settings --url "/app?settings=<section>" --scheme both --name <section>` for each section.

## Gotchas

- On the shared account, settings are look-only: never open a model picker, "Add provider", "Add fallback", or a provider row there.
- The Approval model shows an instance default ("Claude Haiku 5.5" through OpenRouter) on a fresh account. It is probably a deployment default rather than something the account chose (inferred, not traced in code).
- The Timezone field is a native select (`selectOption`); Language and model pickers are Base UI comboboxes (click the combobox, then `getByRole("option", { name, exact: true })`).
- `?settings=account` is not a section; account details live in General.
