import type { MarketingAdAccount, MarketingAdObservation } from "@rakazo/adapter-kit";
import type { AdRow, AdTotals, MarketingAds } from "@rakazo/contracts";
import { monthDays } from "./marketing-example.js";

type Source = { connectionId: string; app: string; accounts: MarketingAdAccount[] };

function totals(currency: string, daysInRange: number): AdTotals {
  return {
    currency,
    spend: 0,
    impressions: 0,
    clicks: 0,
    results: 0,
    daysMeasured: 0,
    daysInRange,
  };
}

/** Merge overlapping grants to the same account at campaign-day granularity. */
function accountsByApp(sources: Source[]) {
  type Account = Omit<MarketingAdAccount, "observations"> & {
    app: string;
    connectionId: string;
    rows: Map<string, MarketingAdObservation>;
  };
  const accounts = new Map<string, Account>();
  for (const { app, connectionId, accounts: accessible } of sources) {
    for (const { accountId, accountName, currency, observations } of accessible) {
      const key = JSON.stringify([app.toLowerCase(), accountId, currency]);
      const account = accounts.get(key) ?? {
        app,
        connectionId,
        accountId,
        accountName,
        currency,
        rows: new Map<string, MarketingAdObservation>(),
      };
      accounts.set(key, account);
      for (const row of observations) {
        const rowKey = JSON.stringify([row.campaignId, row.day]);
        if (!account.rows.has(rowKey)) account.rows.set(rowKey, row);
      }
    }
  }
  return accounts.values();
}

/** Keep currencies and account-scoped campaign ids separate across connected apps. */
export function campaignReport(
  sources: Source[],
  month: string,
  previousMonth: string,
  today: string,
): MarketingAds {
  const days = monthDays(month, today);
  const previousDays = monthDays(previousMonth, today);
  const currentDates = new Set(days);
  const previousDates = new Set(previousDays);
  const current = new Map<string, AdTotals>();
  const prior = new Map<string, AdTotals>();
  const coverage = new Map<AdTotals, Set<string>>();
  const spend = new Map<string, Map<string, number>>();
  const resultMetrics = new Map<AdTotals, string>();
  const channels: AdRow[] = [];
  const campaigns: AdRow[] = [];

  function record(target: AdTotals, row: MarketingAdObservation, metric: string) {
    target.spend += row.spend;
    target.impressions += row.impressions;
    target.clicks += row.clicks;
    const known = resultMetrics.get(target);
    target.results =
      target.results === null || row.results === null || (known !== undefined && known !== metric)
        ? null
        : target.results + row.results;
    resultMetrics.set(target, metric);
    const dates = coverage.get(target) ?? new Set<string>();
    dates.add(row.day);
    coverage.set(target, dates);
    target.daysMeasured = dates.size;
  }
  for (const { app, connectionId, accountId, accountName, currency, rows } of accountsByApp(
    sources,
  )) {
    const channel: AdRow = {
      ...totals(currency, days.length),
      app,
      connectionId,
      accountId,
      id: accountId,
      name: accountName,
      status: null,
    };
    const inAccount = new Map<string, AdRow>();
    for (const row of rows.values()) {
      const metric = JSON.stringify([app.toLowerCase(), row.resultMetric]);
      const isCurrent = currentDates.has(row.day);
      if (!isCurrent && !previousDates.has(row.day)) continue;
      const period = isCurrent ? current : prior;
      const sum =
        period.get(currency) ?? totals(currency, isCurrent ? days.length : previousDays.length);
      period.set(currency, sum);
      record(sum, row, metric);
      if (!isCurrent) continue;
      const perDay = spend.get(currency) ?? new Map<string, number>();
      spend.set(currency, perDay);
      perDay.set(row.day, (perDay.get(row.day) ?? 0) + row.spend);
      record(channel, row, metric);
      const campaign = inAccount.get(row.campaignId) ?? {
        ...totals(currency, days.length),
        app,
        connectionId,
        accountId,
        id: row.campaignId,
        name: row.campaignName,
        status: row.status,
      };
      record(campaign, row, metric);
      inAccount.set(row.campaignId, campaign);
    }
    if (channel.daysMeasured) channels.push(channel);
    campaigns.push(...inAccount.values());
  }
  return {
    totals: [...current.values()],
    previous: [...prior.values()],
    channels,
    campaigns,
    days: [...spend].flatMap(([currency, values]) =>
      days.map((day) => ({ day, currency, spend: values.get(day) ?? null })),
    ),
  };
}
