import { Trans, useLingui } from "@lingui/react/macro";
import type {
  AdRow,
  AdTotals,
  MarketingApp,
  MarketingFigures,
  MarketingSource,
} from "@rakazo/contracts";
import {
  costPerResult,
  formatCount,
  formatMoney,
  majorUnits,
  marketingAdAttribution,
} from "@rakazo/contracts";
import { useMemo } from "react";
import type { DailyPoint } from "./DailyChart";
import { DailyChart } from "./DailyChart";
import {
  AppName,
  FigureTable,
  MarketingBlock,
  MonthBefore,
  NotMeasured,
  Tile,
  TileGrid,
} from "./marketing-parts";

/** What a cost per result reads when nothing resulted: there is no cost to show. */
const NO_RESULTS = "–";

/** Ad spend and what it bought this month, per channel and per campaign. */
export function MarketingCampaigns({
  ads,
  apps,
  sources,
  example,
}: {
  ads: NonNullable<MarketingFigures["ads"]>;
  apps: MarketingApp[];
  example: boolean;
  sources: MarketingSource[];
}) {
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "en";
  const attribution = useMemo(
    () => marketingAdAttribution(ads.channels, sources),
    [ads.channels, sources],
  );
  const daily = useMemo(() => {
    const currencies = new Map<string, DailyPoint[]>();
    for (const { currency, day, spend } of ads.days) {
      const points = currencies.get(currency) ?? [];
      points.push({ day, value: spend === null ? null : majorUnits(spend, currency) });
      currencies.set(currency, points);
    }
    return currencies;
  }, [ads.days]);
  const money = (minor: number | null, currency: string) =>
    minor === null ? null : formatMoney(minor, currency, locale, { whole: true });
  return (
    <MarketingBlock id="campaigns" title={<Trans>Campaigns</Trans>} example={example}>
      {ads.totals.map((totals) => {
        const previous = ads.previous.find((row) => row.currency === totals.currency);
        const before = (pick: (row: AdTotals) => string | null) => {
          const value = previous ? pick(previous) : null;
          return value === null ? undefined : <MonthBefore value={value} />;
        };
        const count = (key: "impressions" | "clicks" | "results") => (row: AdTotals) => {
          const value = row[key];
          return value === null ? null : formatCount(value, locale);
        };
        const cost = (row: AdTotals) => {
          if (row.results === null) return null;
          const value = costPerResult(row);
          return value === null ? NO_RESULTS : formatMoney(value, row.currency, locale);
        };
        return (
          <div key={totals.currency} className="flex flex-col gap-2">
            {ads.totals.length > 1 ? <h3 className="font-medium">{totals.currency}</h3> : null}
            <TileGrid>
              <Tile
                id="spend"
                label={<Trans>Spend</Trans>}
                value={money(totals.spend, totals.currency)}
                detail={before((row) => money(row.spend, row.currency))}
              />
              <Tile
                id="impressions"
                label={<Trans>Impressions</Trans>}
                value={count("impressions")(totals)}
                detail={before(count("impressions"))}
              />
              <Tile
                id="clicks"
                label={<Trans>Clicks</Trans>}
                value={count("clicks")(totals)}
                detail={before(count("clicks"))}
              />
              <Tile
                id="results"
                label={<Trans>Results</Trans>}
                value={count("results")(totals)}
                detail={before(count("results"))}
              />
              <Tile
                id="cost-per-result"
                label={<Trans>Cost per result</Trans>}
                value={cost(totals)}
                detail={before(cost)}
              />
            </TileGrid>
            {totals.daysMeasured < totals.daysInRange ? (
              <p className="text-label text-muted-foreground">
                <Trans>
                  {totals.daysMeasured} of {totals.daysInRange} days measured
                </Trans>
              </p>
            ) : null}
          </div>
        );
      })}
      {Array.from(daily, ([currency, points]) => (
        <DailyChart
          key={currency}
          points={points}
          label={daily.size > 1 ? t`Spend per day (${currency})` : t`Spend per day`}
        />
      ))}
      <AdTable
        rows={ads.channels}
        apps={apps}
        attribution={example ? undefined : (row) => attribution(row, "channel")}
        label={t`Channels`}
        locale={locale}
      />
      <AdTable
        rows={ads.campaigns}
        apps={apps}
        attribution={example ? undefined : (row) => attribution(row, "campaign")}
        label={t`Each campaign`}
        locale={locale}
      />
    </MarketingBlock>
  );
}

function AdTable({
  rows,
  apps,
  label,
  attribution,
  locale,
}: {
  rows: AdRow[];
  apps: MarketingApp[];
  label: string;
  attribution?: (row: AdRow) => string[];
  locale: string;
}) {
  if (rows.length === 0) return null;
  const head = "px-3 py-2 text-end text-label font-normal text-muted-foreground";
  const cell = "px-3 py-2 text-end";
  return (
    <FigureTable label={label}>
      <thead>
        <tr className="border-b">
          <th scope="col" className={`${head} text-start`}>
            {label}
          </th>
          <th scope="col" className={head}>
            <Trans>Spend</Trans>
          </th>
          <th scope="col" className={head}>
            <Trans>Clicks</Trans>
          </th>
          <th scope="col" className={head}>
            <Trans>Results</Trans>
          </th>
          <th scope="col" className={head}>
            <Trans>Cost per result</Trans>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const cost = costPerResult(row);
          const source = attribution?.(row);
          return (
            <tr
              key={`${row.connectionId}:${row.accountId}:${row.id}`}
              className="border-b last:border-b-0"
            >
              <th scope="row" className="max-w-56 px-3 py-2 text-start font-normal">
                <span className="block truncate">{row.name}</span>
                {source?.length ? (
                  source.map((label) => (
                    <span key={label} className="block text-label text-muted-foreground">
                      {label}
                    </span>
                  ))
                ) : (
                  <AppName app={row.app} apps={apps} />
                )}
              </th>
              <td className={cell}>
                {formatMoney(row.spend, row.currency, locale, { whole: true })}
              </td>
              <td className={cell}>{formatCount(row.clicks, locale)}</td>
              <td className={cell}>
                {row.results === null ? <NotMeasured /> : formatCount(row.results, locale)}
              </td>
              <td className={cell}>
                {row.results === null ? (
                  <NotMeasured />
                ) : cost === null ? (
                  NO_RESULTS
                ) : (
                  formatMoney(cost, row.currency, locale)
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </FigureTable>
  );
}
