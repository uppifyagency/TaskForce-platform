# Chat with a bot

A user writes to a bot in the composer and sees their message, the bot's working state, and its reply. When the model fails, the composer shows the error and the user can dismiss it.

## Sub-features

- `chat-send` sends a message with Enter or the Send button.
- `chat-reply` shows a real reply from Chief (shared account only).
- `chat-working` shows "Working…" in the thread and the sidebar while a run is active, and Stop cancels it.
- `chat-run-failed` shows "Your model provider couldn't be reached." with Details and "Dismiss error" (fresh account).
- `chat-header` opens the bot panel from the bot name pill.
- `chat-history` keeps the conversation after a reload.

## How to get to it (user POV)

- Click a bot in the sidebar, or open `/app/<botId>`.
- `/app` opens the last bot.

## Driving it with drive.mjs

Preconditions:

- For `chat-reply`: `$DRIVE login --agent chat --shared` succeeded (env `VERIFY_SHARED_EMAIL` and `VERIFY_SHARED_PASSWORD` set). One agent at a time.
- For everything else: a fresh account from `$DRIVE login --agent chat-fresh`.

- **Send.** `const box = page.getByRole("combobox", { name: /^Message/ }); await box.fill("Reply with the single word: pong"); await page.keyboard.press("Enter");`. A `getByTestId("message-user-bubble")` with the text appears, the composer clears, "Working…" shows.
- **Reply (shared).** `await expect(page.getByTestId("message-bot-bubble").last()).toContainText(/pong/i, { timeout: 120_000 })`. Shot after the reply.
- **Failed run (fresh).** After sending, `await expect(page.getByRole("alert")).toContainText("couldn't be reached", { timeout: 60_000 })`. Click "Dismiss error"; the alert disappears.
- **Stop.** Send, then click `getByRole("button", { name: "Stop" })` while "Working…" shows. The working state ends.
- **History.** `await page.reload()`. The sent message and the reply are still there.
- **Bot panel.** Click `getByTestId("bot-settings-trigger")` (the "Chief" pill). The panel opens with tabs; see `board-artifacts-pages.md` for Pages.
- **Proof.** Shots of the filled composer, the working state, and the final reply or error, both schemes for at least the final state.

## Gotchas

- The shared account's model is a real subscription. Send few, short messages; never change its Models settings or providers.
- Each fresh account's Chief starts a greeting run right after onboarding. It fails after a few seconds; wait for the alert before testing a new send, or the screenshot shows the greeting's state.
- Bot replies are model output. Judge their meaning, not exact wording; assert only that a reply arrived and is relevant.
- `/app` redirects to the last bot; read the id from the URL rather than assuming one.
