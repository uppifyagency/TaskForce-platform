import type { AdRow, AdTotals, MarketingSource } from "./marketing-metrics.js";

function moneyFormat(currency: string, locale: string, whole: boolean): Intl.NumberFormat {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    ...(whole ? { maximumFractionDigits: 0, minimumFractionDigits: 0 } : {}),
  });
}

/** An amount in minor units of `currency` in its major unit, such as 1234 EUR cents as 12.34. */
export function majorUnits(minor: number, currency: string): number {
  const digits = moneyFormat(currency, "en", false).resolvedOptions().maximumFractionDigits ?? 2;
  return minor / 10 ** digits;
}

/** "€1,234.56" in `locale`; `whole` drops the cents for large totals. */
export function formatMoney(
  minor: number,
  currency: string,
  locale: string,
  { whole = false }: { whole?: boolean } = {},
): string {
  return moneyFormat(currency, locale, whole).format(majorUnits(minor, currency));
}

export function formatCount(value: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(value);
}

/** Spend per result in minor units, or null when nothing resulted. */
export function costPerResult({ spend, results }: Pick<AdTotals, "spend" | "results">) {
  return results !== null && results > 0 ? Math.round(spend / results) : null;
}

/** Account labels for live rows. Campaign identifiers and names are scoped to an ad account. */
export function marketingAdAttribution(channels: AdRow[], sources: MarketingSource[]) {
  const connections = new Map(sources.map((source) => [source.connectionId, source.name]));
  const accountKey = (row: AdRow) => JSON.stringify([row.connectionId, row.accountId]);
  const accounts = new Map(channels.map((row) => [accountKey(row), row.name]));
  return (row: AdRow, kind: "channel" | "campaign") => {
    const labels = [
      connections.get(row.connectionId),
      kind === "campaign" ? accounts.get(accountKey(row)) : undefined,
    ];
    return [...new Set(labels.filter((label): label is string => !!label && label !== row.name))];
  };
}
