# Lists, artifacts, and pages

Lists hold records people and bots share, as a table or a board; an old ticket board became the "Board" list. Artifacts lists files bots created. Pages are web pages a bot built, listed in the bot panel's Pages tab and shareable at `/p/<slugToken>`.

## Sub-features

- `lists-open` opens Lists from the account menu; `/app/board` redirects there.
- `lists-create` creates a list and a record, and keeps both after reload.
- `artifacts-open` opens Artifacts with the "No artifacts yet" empty state.
- `artifacts-list` lists and previews files a bot attached (needs a working model).
- `pages-tab` shows a bot's Pages tab.
- `pages-view` opens a page a bot built (needs a working model).

## How to get to it (user POV)

- Account menu (`data-testid="user-menu-trigger"`), then "Lists", "Artifacts" or "Marketing" (`data-testid="account-menu-marketing"`).
- `/app/collections`, `/app/artifacts`, `/app/artifacts/<id>`, `/app/marketing`.
- Bot name pill in the chat header (`data-testid="bot-settings-trigger"`), then the "Pages" tab.

## Driving it with drive.mjs

Preconditions:

- A fresh account from `$DRIVE login --agent lists` for the lists and empty states.
- `artifacts-list` and `pages-view` need content made by a bot with a working model. Look at what the shared account already has, without creating anything, only while holding the shared lock; otherwise report them unverified.

- **Open lists.** Account menu, then "Lists". URL `/app/collections`. `/app/board` lands there too.
- **Create and persist.** Create a list and one record in it, reload, and check both are still there.
- **Artifacts empty.** Account menu, then "Artifacts". Heading "Artifacts", "No artifacts yet", a "Back" link.
- **Pages tab.** On `/app/<chiefId>`, click `getByTestId("bot-settings-trigger")`, then `getByTestId("bot-settings").getByRole("tab", { name: "Pages" })`. Recipe: `openBotPanelTab` in `apps/web/e2e/helpers.ts`.
- **Proof.** Shots of each screen in both schemes, plus the record after reload.

## Gotchas

- A fresh account's bots cannot run, so artifacts and pages stay empty there. Do not seed them through RPC calls; report those sub-features unverified instead.
- A list must fit the viewport without horizontal scroll at 1440 wide; check at `--viewport 390x844` too.
