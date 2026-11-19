import type { AdTotals } from "./marketing-metrics.js";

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
  return results > 0 ? Math.round(spend / results) : null;
}
