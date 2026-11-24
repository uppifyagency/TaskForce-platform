import type {
  AdRow,
  AdTotals,
  ContactSourceRow,
  DealStage,
  MarketingAds,
  MarketingContacts,
  MarketingDeals,
} from "@rakazo/contracts";
import { shiftMonth } from "@rakazo/contracts";

/**
 * Example figures for a month, shown while no connected app has measured a domain. The same month
 * and day always give the same figures. Each domain has its own builder so a real reader can
 * replace one domain at a time.
 */
export interface ExampleInput {
  month: string;
  /** Today in the person's timezone; the current month runs up to it. */
  today: string;
  /** Catalog slugs of the two ad apps the example names. */
  adApps: readonly [string, string];
  /** Catalog slug of the CRM app the example names. */
  crmApp: string;
}

const CURRENCY = "EUR";
const CONNECTION = "example";

const CAMPAIGNS: { channel: 0 | 1; name: string; daily: number; status: string }[] = [
  { channel: 0, name: "Spring promo", daily: 2400, status: "active" },
  { channel: 0, name: "Retargeting", daily: 1300, status: "active" },
  { channel: 0, name: "Lead form", daily: 1800, status: "active" },
  { channel: 0, name: "Brand video", daily: 700, status: "paused" },
  { channel: 1, name: "Brand search", daily: 1100, status: "active" },
  { channel: 1, name: "Services search", daily: 2100, status: "active" },
  { channel: 1, name: "Display remarketing", daily: 600, status: "active" },
];
const CHANNELS = ["Main account", "Search account"] as const;

export function exampleAds(input: ExampleInput): MarketingAds {
  const days = monthDays(input.month, input.today);
  const current = adDays(input, days);
  const previous = adDays(input, monthDays(shiftMonth(input.month, -1), input.today));
  const campaigns: AdRow[] = CAMPAIGNS.map((campaign, index) => ({
    ...sum(
      current.map((day) => day[index] ?? zero()),
      days.length,
    ),
    connectionId: CONNECTION,
    app: input.adApps[campaign.channel],
    accountId: `example-${campaign.channel + 1}`,
    id: `example-campaign-${index + 1}`,
    name: campaign.name,
    status: campaign.status,
  }));
  const channels: AdRow[] = CHANNELS.map((name, channel) => ({
    ...sum(
      campaigns.filter((row) => row.accountId === `example-${channel + 1}`),
      days.length,
    ),
    connectionId: CONNECTION,
    app: input.adApps[channel as 0 | 1],
    accountId: `example-${channel + 1}`,
    id: `example-${channel + 1}`,
    name,
    status: "active",
  }));
  return {
    totals: [sum(campaigns, days.length)],
    previous: [sum(previous.flat(), previous.length)],
    channels,
    campaigns,
    days: days.map((day, index) => ({
      day,
      currency: CURRENCY,
      spend: (current[index] ?? []).reduce((total, row) => total + row.spend, 0),
    })),
  };
}

export function exampleContacts(input: ExampleInput): MarketingContacts {
  const perDay = (month: string) =>
    monthDays(month, input.today).map((day) => {
      const random = seeded(`contacts:${day}`);
      return { day, contacts: Math.round((weekend(day) ? 2 : 5) + random() * 6) };
    });
  const days = perDay(input.month);
  const added = days.reduce((total, day) => total + day.contacts, 0);
  const previousAdded = perDay(shiftMonth(input.month, -1)).reduce(
    (total, day) => total + day.contacts,
    0,
  );
  return {
    total: 1480 + added,
    added,
    previousAdded,
    sources: contactSources(input, added),
    days,
  };
}

export function exampleDeals(input: ExampleInput): MarketingDeals {
  const random = seeded(`deals:${input.month}`);
  const open = ["New", "Qualified", "Proposal", "Negotiation", "Contract sent"];
  const stage = (
    name: string,
    position: number,
    kind: DealStage["kind"],
    deals: number,
  ): DealStage => ({
    pipelineId: "example-pipeline",
    pipeline: "Sales",
    stageId: `example-stage-${position + 1}`,
    stage: name,
    position,
    kind,
    deals,
    value: deals * (180_000 + Math.round(random() * 60_000)),
    currency: CURRENCY,
  });
  const openDeals = open.map((_, position) =>
    Math.max(2, Math.round((26 - position * 5) * (0.8 + random() * 0.4))),
  );
  const won = 4 + Math.round(random() * 5);
  const lost = 3 + Math.round(random() * 4);
  // A closed stage holds every deal ever won or lost, so it holds more than this month's.
  const stages = [
    ...open.map((name, position) => stage(name, position, "open", openDeals[position] ?? 0)),
    stage("Won", open.length, "won", won + 38),
    stage("Lost", open.length + 1, "lost", lost + 21),
  ];
  const average = (stages[0]?.value ?? 0) / Math.max(1, openDeals[0] ?? 1);
  const period = (deals: number) => Math.round(deals * average);
  return {
    stages,
    period: [
      {
        outcome: "created",
        deals: (openDeals[0] ?? 0) + won,
        value: period((openDeals[0] ?? 0) + won),
        currency: CURRENCY,
      },
      { outcome: "won", deals: won, value: period(won), currency: CURRENCY },
      { outcome: "lost", deals: lost, value: period(lost), currency: CURRENCY },
    ],
  };
}

function contactSources(input: ExampleInput, added: number): ContactSourceRow[] {
  const shares: [Omit<ContactSourceRow, "contacts">, number][] = [
    [{ kind: "paid", app: input.adApps[0], campaign: "Lead form" }, 0.3],
    [{ kind: "paid", app: input.adApps[1], campaign: "Services search" }, 0.18],
    [{ kind: "organic_search", app: null, campaign: null }, 0.17],
    [{ kind: "organic_social", app: null, campaign: null }, 0.1],
    [{ kind: "email", app: null, campaign: null }, 0.09],
    [{ kind: "referral", app: null, campaign: null }, 0.06],
    [{ kind: "integration", app: input.crmApp, campaign: null }, 0.05],
  ];
  const rows = shares.map(([row, share]) => ({ ...row, contacts: Math.floor(added * share) }));
  // Whatever rounding left over arrived directly, so the sources add up to the month.
  const rest = added - rows.reduce((total, row) => total + row.contacts, 0);
  return [...rows, { kind: "direct", app: null, campaign: null, contacts: rest }];
}

type AdDay = Omit<AdTotals, "currency" | "daysMeasured" | "daysInRange">;

/** One row per day, one entry per campaign. */
function adDays(input: ExampleInput, days: string[]): AdDay[][] {
  return days.map((day) =>
    CAMPAIGNS.map((campaign, index) => {
      if (campaign.status === "paused" && day.slice(8) > "14") return zero();
      const random = seeded(`ads:${input.adApps[campaign.channel]}:${index}:${day}`);
      const spend = Math.round(campaign.daily * (weekend(day) ? 0.6 : 1) * (0.75 + random() * 0.5));
      // Search costs more per view and turns more clicks into results than social.
      const search = campaign.channel === 1;
      const impressions = Math.round((spend / (search ? 900 : 450)) * 1000);
      const clicks = Math.round(impressions * (search ? 0.045 : 0.012) * (0.8 + random() * 0.4));
      const results = Math.round(clicks * (search ? 0.08 : 0.06) * (0.6 + random() * 0.8));
      return { spend, impressions, clicks, results };
    }),
  );
}

function sum(rows: AdDay[], daysInRange: number): AdTotals {
  const total = (key: keyof AdDay) => rows.reduce((value, row) => value + (row[key] ?? 0), 0);
  return {
    currency: CURRENCY,
    spend: total("spend"),
    impressions: total("impressions"),
    clicks: total("clicks"),
    results: total("results"),
    daysMeasured: daysInRange,
    daysInRange,
  };
}

function zero(): AdDay {
  return { spend: 0, impressions: 0, clicks: 0, results: 0 };
}

/** The month's days as "YYYY-MM-DD", up to `today` when the month is the current one. */
export function monthDays(month: string, today: string): string[] {
  const [year = 0, index = 1] = month.split("-").map(Number);
  const length = new Date(Date.UTC(year, index, 0)).getUTCDate();
  const last = today.startsWith(month) ? Number(today.slice(8, 10)) : length;
  return Array.from({ length: last }, (_, day) => `${month}-${String(day + 1).padStart(2, "0")}`);
}

function weekend(day: string): boolean {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/** A small seeded generator (mulberry32 over a string hash), so figures repeat for a key. */
function seeded(key: string): () => number {
  let state = 2166136261;
  for (const char of key) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
