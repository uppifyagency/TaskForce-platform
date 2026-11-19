# Marketing

Marketing shows the marketing apps you connected and what your bots delivered in a month. Open it
from **Marketing**, next to Board and Artifacts: in the account menu on the web, and in Settings on
mobile.

## Apps

At the top, the section looks at the apps you connected in this Space for two kinds of marketing
work: ads and CRM.

- Each connected app of those kinds is listed with its state. For now every app reads **Not read
  yet**: figures from these apps come in a later release.
- For a kind with no app connected, the section shows a card to connect the usual app for it, the
  same card a bot shows in a chat. The list updates once the connection finishes.
- Without an app integration set up on the server, the part is left out.

Apps are yours: a teammate in the same Space sees their own apps here, not yours.

## Deliveries

Pick a month (this month first, up to a year back). For that month the section shows:

- **Totals**: pages saved, files delivered, tickets done and runs finished, each beside the month
  before. Tickets show only while the [board](./board.md) is on.
- **Bots**: each bot that delivered something, with the role it was made for, most active first.
  Open one to go to its chat. An archived bot is left out here; what it delivered still counts in
  the totals.
- **Recent**: the latest pages, files and tickets, each once at its latest delivery in the month.
  Open one to go to it.

A month with nothing delivered says so in one line.

What counts:

| Figure       | Counted when                                                               | Who sees it           |
| ------------ | -------------------------------------------------------------------------- | --------------------- |
| Pages        | A bot saves one of your [pages](./pages.md); each page counts once         | You                   |
| Files        | A bot attaches a file during a run; each file counts once, not per version | Everyone in the Space |
| Tickets done | A ticket assigned to a bot moves to **Done**                               | Everyone in the Space |
| Runs         | A run you started finishes without failing, as Activity lists it           | You                   |

Months follow the timezone in your account settings.

If a bot built you a marketing page (a page saved for Marketing), the section links to it at the
top.

The section re-reads when a run starts or finishes, so deliveries appear without reloading. A
ticket you move to **Done** yourself shows the next time you open the section.
