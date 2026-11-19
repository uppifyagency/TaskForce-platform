import { Trans, useLingui } from "@lingui/react/macro";
import type { AdRow, AdTotals, MarketingApp, MarketingFigures } from "@rakazo/contracts";
import { costPerResult, formatCount, formatMoney, majorUnits } from "@rakazo/contracts";
import { useMemo } from "react";
import { DailyChart } from "./DailyChart";
import {
  AppName,
  FigureTable,
  MarketingBlock,
  MonthBefore,
  Tile,
  TileGrid,
} from "./marketing-parts";

/** What a cost per result reads when nothing resulted: there is no cost to show. */
const NO_RESULTS = "–";

/** Ad spend and what it bought this month, per channel and per campaign. */
export function MarketingCampaigns({
  ads,
  apps,
  example,
}: {
  ads: NonNullable<MarketingFigures["ads"]>;
  apps: MarketingApp[];
  example: boolean;
}) {
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "en";
  const points = useMemo(
    () =>
      ads.days.map((day) => ({
        day: day.day,
        value: day.spend === null ? null : majorUnits(day.spend, day.currency),
      })),
    [ads.days],
  );
  const money = (minor: number | null, currency: string) =>
    minor === null ? null : formatMoney(minor, currency, locale, { whole: true });
  return (
    <MarketingBlock id="campaigns" title={<Trans>Campaigns</Trans>} example={example}>
      {ads.totals.map((totals) => {
        const previous = ads.previous.find((row) => row.currency === totals.currency);
        const before = (pick: (row: AdTotals) => string | null) => (
          <MonthBefore value={previous ? pick(previous) : null} />
        );
        const count = (key: "impressions" | "clicks" | "results") => (row: AdTotals) =>
          formatCount(row[key], locale);
        const cost = (row: AdTotals) => {
          const value = costPerResult(row);
          return value === null ? NO_RESULTS : formatMoney(value, row.currency, locale);
        };
        return (
          <TileGrid key={totals.currency}>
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
        );
      })}
      {points.length > 0 ? <DailyChart points={points} label={t`Spend per day`} /> : null}
      <AdTable rows={ads.channels} apps={apps} label={t`Channels`} locale={locale} />
      <AdTable rows={ads.campaigns} apps={apps} label={t`Each campaign`} locale={locale} />
    </MarketingBlock>
  );
}

function AdTable({
  rows,
  apps,
  label,
  locale,
}: {
  rows: AdRow[];
  apps: MarketingApp[];
  label: string;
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
          return (
            <tr key={`${row.connectionId}:${row.id}`} className="border-b last:border-b-0">
              <th scope="row" className="max-w-56 px-3 py-2 text-start font-normal">
                <span className="block truncate">{row.name}</span>
                <AppName app={row.app} apps={apps} />
              </th>
              <td className={cell}>
                {formatMoney(row.spend, row.currency, locale, { whole: true })}
              </td>
              <td className={cell}>{formatCount(row.clicks, locale)}</td>
              <td className={cell}>{formatCount(row.results, locale)}</td>
              <td className={cell}>
                {cost === null ? NO_RESULTS : formatMoney(cost, row.currency, locale)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </FigureTable>
  );
}
