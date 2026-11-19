# Marketing

Marketing is your marketing dashboard for a month: ad campaigns, new leads, your CRM and your sales
pipeline, then what your bots delivered. Open it from **Marketing**, next to Board and Artifacts: in
the account menu on the web, and in Settings on mobile.

Pick a month at the top (this month first, up to a year back). The current month runs up to today.

## Example figures

Figures from connected apps come in a later release. Until an app has measured them, the dashboard
fills every block with example figures so you can see how it reads:

- A notice at the top says **These are example figures, not your data**, with a card to connect
  the usual app for each kind of marketing work you have not connected yet (ads and CRM).
- Every block carries an **Example** mark beside its heading, so a screenshot of one block still
  shows it is an example.
- The example is the same every time you open the same month, and different from month to month.
  It names real apps from the catalog, but none of its numbers come from them.

Under **Apps**, each ads or CRM account connected in this Space appears with its connection name and state. Changing the month updates the figures without refreshing these connections. For now every
app reads **Not read yet**. Without an app integration set up on the server, the connect cards and
the list are left out, and the example figures still show.

Apps are yours: a teammate in the same Space sees their own apps here, not yours.

## Blocks

| Block     | What it shows                                                                                                             |
| --------- | ------------------------------------------------------------------------------------------------------------------------- |
| Campaigns | Spend, impressions, clicks, results and cost per result beside the month before; spend per day; each channel and campaign |
| Leads     | New contacts beside the month before, per day, and where they came from                                                   |
| CRM       | All your contacts, and how many the month added                                                                           |
| Pipeline  | Deals created, won and lost in the month, then the deals and their value in each stage                                    |

Money shows in your language's format and in the currency the figures came in. A figure no app
measured reads **Not measured**, never zero. A cost per result with no results reads **–**.

On mobile the blocks are lists and the per-day charts are left out.

## Bot deliveries

Below the dashboard, under **Bot deliveries**, the section shows for the month:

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
