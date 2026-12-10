# Create bots, groups, and spaces

The sidebar's Create button opens a picker to start a new bot, a group chat, or a private space, or to jump to an existing bot.

## Sub-features

- `create-menu` opens the picker with "New bot", "New group chat", "New private space", and existing bots.
- `create-bot` creates a named bot and opens its chat.
- `create-group` starts a group chat (`/app/g/<groupId>`).
- `create-space` creates a private space with its own bots and groups.

## How to get to it (user POV)

- Sidebar button "Create" (`data-testid="create-menu-trigger"`).

## Driving it with drive.mjs

Preconditions:

- A fresh account from `$DRIVE login --agent create`. Never use the shared account here.

- **Open picker.** `await page.getByTestId("create-menu-trigger").click()`. A dialog with a "Search" textbox and listbox "Suggestions" shows the three create options and "Chief".
- **New bot.** Click `getByTestId("create-new-bot")`, fill `getByTestId("create-bot-dialog").getByPlaceholder("Name your Bot")`, click "Create". URL becomes `/app/<newId>`, the bot appears in the sidebar. Recipe: `createBotFromPicker` in `apps/web/e2e/helpers.ts`.
- **New group.** Click `getByTestId("create-new-group")` after opening the picker, follow the dialog. URL becomes `/app/g/<groupId>`.
- **New space.** Click `getByTestId("create-new-space")`. The new space appears as its own sidebar section.
- **Proof.** Shot the picker, the filled dialog, and the result after a reload.

## Gotchas

- New bots on a fresh account also fail their runs (placeholder model). Test creation and navigation, not replies.
- "New bot" is the selected option when the picker opens, so Enter in the search box probably creates a bot (inferred from the aria tree, not driven). Check before relying on it.
