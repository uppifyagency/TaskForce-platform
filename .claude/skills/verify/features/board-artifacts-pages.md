# Board, artifacts, and pages

The Board is a ticket board with six status columns. Artifacts lists files bots created. Pages are web pages a bot built, listed in the bot panel's Pages tab and shareable at `/p/<slugToken>`.

## Sub-features

- `board-open` opens the board with columns To do, In progress, In review, Blocked, Done, Won't do.
- `board-create` creates a ticket with title, description, and owner, and opens its detail.
- `board-move` changes a ticket's status and keeps it after reload.
- `artifacts-open` opens Artifacts with the "No artifacts yet" empty state.
- `artifacts-list` lists and previews files a bot attached (needs a working model).
- `pages-tab` shows a bot's Pages tab.
- `pages-view` opens a page a bot built (needs a working model).

## How to get to it (user POV)

- Account menu (`data-testid="user-menu-trigger"`), then "Board", "Artifacts" or "Marketing" (`data-testid="account-menu-marketing"`, right after Board, or after Artifacts when the board is off).
- `/app/board`, `/app/artifacts`, `/app/artifacts/<id>`, `/app/marketing`.
- Bot name pill in the chat header (`data-testid="bot-settings-trigger"`), then the "Pages" tab.

## Driving it with drive.mjs

Preconditions:

- A fresh account from `$DRIVE login --agent board` for the board and empty states.
- `artifacts-list` and `pages-view` need content made by a bot with a working model. Look at what the shared account already has, without creating anything, only while holding the shared lock; otherwise report them unverified.

- **Open board.** `await page.getByTestId("user-menu-trigger").click(); await page.getByRole("button", { name: "Board", exact: true }).click();`. URL `/app/board`, `getByTestId("board-columns")` visible, six column headings, "No tickets yet", a "Back" link to `/app`.
- **New ticket.** Click "New ticket"; in dialog "New ticket" fill Title and Description, choose an Owner (native select), click "Create". The card appears in To do. Recipe: `apps/web/e2e/board.spec.ts`.
- **Ticket detail.** Click the card. Dialog named after the title shows Title, `ticket-description`, `ticket-comments`.
- **Persist.** Reload `/app/board`. The ticket is still there with its status.
- **Artifacts empty.** Account menu, then "Artifacts". Heading "Artifacts", "No artifacts yet", a "Back" link.
- **Pages tab.** On `/app/<chiefId>`, click `getByTestId("bot-settings-trigger")`, then `getByTestId("bot-settings").getByRole("tab", { name: "Pages" })`. Recipe: `openBotPanelTab` in `apps/web/e2e/helpers.ts`.
- **Proof.** Shots of each screen in both schemes, plus the ticket after reload.

## Gotchas

- The board route exists only when the deployment enables the ticket board. If `/app/board` shows "Page not found" and the menu has no "Board", report that as the deployment state, not a crash.
- A fresh account's bots cannot run, so artifacts and pages stay empty there. Do not seed them through RPC calls; report those sub-features unverified instead.
- The board must fit the viewport without horizontal scroll at 1440 wide; check at `--viewport 390x844` too.
