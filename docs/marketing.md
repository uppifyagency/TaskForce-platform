# Marketing

Marketing is your marketing dashboard for a month: ad campaigns, new leads, your CRM and your sales
pipeline, then what your bots delivered. Open it from **Marketing**, next to Board and Artifacts: in
the account menu on the web, and in Settings on mobile.

Pick a month at the top (this month first, up to a year back). The current month runs up to today.

## Connected apps and examples

With a Facebook Ads or Google Ads connection in this Space, Campaigns reads account and campaign figures for
the selected month and the month before. Spend stays in each account's currency. The same account
connected twice counts once. Dates in the report follow the advertising account's reporting days.
A missing result count or an unreadable report appears as **Not measured**. The dashboard keeps
the campaign figures available from other connections. Google Ads reads the customer selected
when connecting. A manager account needs a connection to the advertising customer.

Under **Apps**, the source status applies to the selected month. Changing the month reads the
report again without refreshing the app catalog. Only completed connections belonging to you in
this Space can supply figures.

Without a supported ads connection you see a monthly example. Leads, CRM and Pipeline still use
examples and carry an **Example** mark even when Campaigns shows your figures. An example stays
the same each time you open the same month. The cards offer apps you can connect when a connector
is configured.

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
  before. Tickets show only in a Space whose ticket board moved to
  **Lists**.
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
| Tickets done | A ticket assigned to a bot is **Done**, in the month it last changed       | Everyone in the Space |
| Runs         | A run you started finishes without failing, as Activity lists it           | You                   |

The board keeps a bot by its name, so tickets assigned under an older name are not counted.

Months follow the timezone in your account settings.

If a bot built you a marketing page (a page saved for Marketing), the section links to it at the
top.

The section re-reads when a run starts or finishes, so deliveries appear without reloading. A
ticket you move to **Done** yourself shows the next time you open the section.
