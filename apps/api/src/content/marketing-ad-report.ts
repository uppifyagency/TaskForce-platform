import type { MarketingAdAccount, MarketingAdObservation } from "@rakazo/adapter-kit";
import type { AdRow, AdTotals, MarketingAds } from "@rakazo/contracts";
import { monthDays } from "./marketing-example.js";

type Source = { connectionId: string; app: string; accounts: MarketingAdAccount[] };

type Account = Omit<MarketingAdAccount, "observations"> & {
  app: string;
  connectionId: string;
  rows: Map<string, MarketingAdObservation>;
};

/** Merge overlapping grants to the same account at campaign-day granularity. */
function accountsByApp(sources: Source[]) {
  const accounts = new Map<string, Account>();
  for (const { app, connectionId, accounts: accessible } of sources) {
    for (const { accountId, accountName, currency, observations, zeroThrough } of accessible) {
      const key = JSON.stringify([app.toLowerCase(), accountId, currency]);
      const account: Account = accounts.get(key) ?? {
        app,
        connectionId,
        accountId,
        accountName,
        currency,
        rows: new Map<string, MarketingAdObservation>(),
      };
      if (zeroThrough && (!account.zeroThrough || account.zeroThrough < zeroThrough)) {
        account.zeroThrough = zeroThrough;
      }
      accounts.set(key, account);
      for (const row of observations) {
        const rowKey = JSON.stringify([row.campaignId, row.day]);
        if (!account.rows.has(rowKey)) account.rows.set(rowKey, row);
      }
    }
  }
  return accounts.values();
}

type Sum = {
  micros: bigint;
  impressions: number;
  clicks: number;
  results: number | null;
  resultMetric?: string;
};

function zero(): Sum {
  return { micros: 0n, impressions: 0, clicks: 0, results: 0 };
}

function add(target: Sum, row: MarketingAdObservation, micros: bigint, metric: string) {
  target.micros += micros;
  target.impressions += row.impressions;
  target.clicks += row.clicks;
  target.results =
    target.results === null ||
    row.results === null ||
    (target.resultMetric !== undefined && target.resultMetric !== metric)
      ? null
      : target.results + row.results;
  target.resultMetric = metric;
}

function roundedMinor(micros: bigint, microsPerMinor: bigint) {
  const value = Number((micros + microsPerMinor / 2n) / microsPerMinor);
  if (!Number.isSafeInteger(value)) throw new Error("Advertising spend exceeds currency precision");
  return value;
}

/** Build the period total, chart and optional campaign table in the same units. */
function periodReport(accounts: Account[], days: string[], includeRows: boolean) {
  const inPeriod = new Set(days);
  const totals: AdTotals[] = [];
  const channels: AdRow[] = [];
  const campaigns: AdRow[] = [];
  const daily: MarketingAds["days"] = [];
  const byCurrency = new Map<string, Account[]>();
  for (const account of accounts) {
    const group = byCurrency.get(account.currency) ?? [];
    group.push(account);
    byCurrency.set(account.currency, group);
  }
  for (const [currency, group] of byCurrency) {
    const digits =
      new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
        .maximumFractionDigits ?? 2;
    const microsPerMinor = 10n ** BigInt(6 - digits);
    const dailySpend = new Map<string, bigint>();
    const covered = new Set(days);
    let measured = false;
    const total = zero();
    const figures = (sum: Sum, daysMeasured: number): AdTotals => ({
      currency,
      spend: roundedMinor(sum.micros, microsPerMinor),
      impressions: sum.impressions,
      clicks: sum.clicks,
      results: sum.results,
      daysMeasured,
      daysInRange: days.length,
    });
    for (const account of group) {
      const zeroDays = days.filter((day) => account.zeroThrough && day <= account.zeroThrough);
      const dates = new Set(zeroDays);
      const channel = zero();
      const campaignTotals = new Map<
        string,
        { name: string; status: string | null; dates: Set<string>; sum: Sum }
      >();
      for (const row of account.rows.values()) {
        if (!inPeriod.has(row.day)) continue;
        const micros = row.spendMicros ?? BigInt(row.spend) * microsPerMinor;
        const metric = JSON.stringify([account.app.toLowerCase(), row.resultMetric]);
        dates.add(row.day);
        add(total, row, micros, metric);
        if (!includeRows) continue;
        add(channel, row, micros, metric);
        dailySpend.set(row.day, (dailySpend.get(row.day) ?? 0n) + micros);
        const campaign = campaignTotals.get(row.campaignId) ?? {
          name: row.campaignName,
          status: row.status,
          dates: new Set(zeroDays),
          sum: zero(),
        };
        campaign.dates.add(row.day);
        add(campaign.sum, row, micros, metric);
        campaignTotals.set(row.campaignId, campaign);
      }
      for (const day of covered) if (!dates.has(day)) covered.delete(day);
      if (!dates.size) continue;
      measured = true;
      if (!includeRows) continue;
      const { app, connectionId, accountId } = account;
      const shared = { app, connectionId, accountId };
      channels.push({
        ...shared,
        ...figures(channel, dates.size),
        id: accountId,
        name: account.accountName,
        status: null,
      });
      for (const [id, { name, status, dates, sum }] of campaignTotals) {
        campaigns.push({ ...shared, ...figures(sum, dates.size), id, name, status });
      }
    }
    if (!measured) continue;
    totals.push(figures(total, covered.size));
    if (includeRows) {
      for (const day of days)
        daily.push({
          day,
          currency,
          spend: covered.has(day) ? roundedMinor(dailySpend.get(day) ?? 0n, microsPerMinor) : null,
        });
    }
  }
  return { totals, channels, campaigns, days: daily };
}

export function campaignReport(
  sources: Source[],
  month: string,
  previousMonth: string,
  today: string,
): MarketingAds {
  const accounts = [...accountsByApp(sources)];
  const current = periodReport(accounts, monthDays(month, today), true);
  const previous = periodReport(accounts, monthDays(previousMonth, today), false);
  return { ...current, previous: previous.totals };
}
