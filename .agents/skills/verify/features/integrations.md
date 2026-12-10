# Integrations

"Connect apps" opens the Integrations catalog: search, category filters, featured and recommended apps, templates, and custom sources. Adding an app hands off to that app's own sign-in, which this skill does not drive.

## Sub-features

- `integrations-open` opens the dialog from the sidebar's "Connect apps" button and from `?integrations`.
- `integrations-search` filters apps by the "Search apps" textbox, with an empty state for no match.
- `integrations-filter` filters by category (All, Productivity, Communication, Sales & CRM, Marketing, Finance, Recruiting & HR, More).
- `integrations-detail` opens an app's detail from its name.
- `integrations-custom` opens the "Add custom" menu.
- `integrations-templates` opens Templates.
- `integrations-close` closes with "Close integrations" or Escape.

## How to get to it (user POV)

- Sidebar button "Connect apps" (bottom left).
- `/app?integrations`.

## Driving it with drive.mjs

Preconditions:

- A fresh account from `$DRIVE login --agent integrations`. Never the shared account.

- **Open.** `await page.getByRole("button", { name: "Connect apps" }).click()`. Dialog "Integrations", heading "Integrations", URL gains `?integrations`.
- **Search.** `await page.getByRole("textbox", { name: "Search apps" }).fill("notion")`. Notion stays, others leave. Then `fill("zzzz")`: an empty state appears.
- **Filter.** Click `getByRole("button", { name: "Finance" })`. It becomes pressed and the list changes.
- **Detail.** Click an app's name button (for example `getByRole("button", { name: "Stripe" })`). A detail view opens; shot it and go back.
- **Add custom.** Click "Add custom". A menu lists the custom sources (`openIntegrationsAdd` in `apps/web/e2e/helpers.ts`); press Escape.
- **Templates.** Click "Templates" and shot it.
- **Proof.** Shots of the catalog, a search result, an empty search, a detail, and the custom menu, both schemes for the catalog.

## Gotchas

- Do not complete any "Add" that leads to a third-party sign-in (Gmail, Google Calendar, Slack, Notion, GitHub, and so on). Shot the first in-app step, then cancel.
- Long descriptions are part of some buttons' accessible names (for example Cal.com). Match by `name: /^Calcom/` rather than the full text.
- The catalog is large; `shot` saves a full-page image of the page, not of the dialog's inner scroll. Scroll the dialog in a journey for lower sections.
