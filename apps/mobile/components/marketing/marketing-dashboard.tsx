import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { AdRow, AdTotals } from "@rakazo/contracts";
import {
  costPerResult,
  formatCount,
  formatMoney,
  marketingAdAttribution,
  monthLabel,
} from "@rakazo/contracts";
import { fontWeight, typeScale } from "@rakazo/ui-tokens";
import { StyleSheet, Text, View } from "react-native";
import { errorText } from "../../lib/api/user-error";
import { mobileTokens } from "../../lib/appearance/appearance";
import { withAlpha } from "../../lib/appearance/ripple";
import { sourceKindLabel } from "../../lib/marketing/marketing";
import { native, useThemedStyles } from "../../lib/native/native";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { SettingsGroup, SettingsRow } from "../settings/settings-group";
import { LoadFailure } from "../ui/load-failure";
import { MarketingSources } from "./marketing-sources";

/**
 * The person's marketing figures for a month, as native lists. Days are left out here: a list of
 * thirty rows reads worse than the month's totals, and the web shows them as a chart.
 */
export function MarketingDashboard({ month, locale }: { month?: string; locale: string }) {
  const { t } = useLingui();
  const query = useScreenQuery(rpcQuery("marketing/figures", month ? { month } : {}));
  const catalog = useScreenQuery(rpcQuery("marketing/metrics", {}));
  const styles = useThemedStyles(createStyles);
  const metrics = query.data;
  const { example = false, examples } = metrics ?? {};
  const ads = metrics?.measuredAds ?? metrics?.ads;
  const contacts = examples?.contacts ?? metrics?.contacts;
  const deals = examples?.deals ?? metrics?.deals;
  const appName = (app: string | null) =>
    catalog.data?.apps.find((entry) => entry.app === app)?.name;
  const notMeasured = t`Not measured`;
  const money = (value: number | null, currency: string | null) =>
    value === null || currency === null
      ? notMeasured
      : formatMoney(value, currency, locale, { whole: true });
  const count = (value: number | null) =>
    value === null ? notMeasured : formatCount(value, locale);
  const before = (value: string | null) =>
    value === null ? notMeasured : t`${value} the month before`;
  const mark = example ? <ExampleMark /> : undefined;
  const adSources = metrics?.adSources;
  const contactsMark = example || examples?.contacts ? <ExampleMark /> : undefined;
  const dealsMark = example || examples?.deals ? <ExampleMark /> : undefined;
  const sources = (
    <MarketingSources
      metrics={catalog.data}
      adSources={adSources}
      onConnected={() => {
        void catalog.refetch();
        void query.refetch();
      }}
    />
  );
  const attribution = marketingAdAttribution(ads?.channels ?? [], catalog.data?.sources ?? []);
  const channelRow = (row: AdRow) => (
    <SettingsRow
      key={`${row.connectionId}:${row.accountId}:${row.id}`}
      title={row.name}
      detail={(!example && attribution(row, "channel")[0]) || appName(row.app)}
      value={money(row.spend, row.currency)}
    />
  );
  const campaignRow = (row: AdRow) => {
    const results =
      row.results === null
        ? t`Results not measured`
        : plural(row.results, { one: "# result", other: "# results" });
    const source = example ? [] : attribution(row, "campaign");
    return (
      <SettingsRow
        key={`${row.connectionId}:${row.accountId}:${row.id}`}
        title={row.name}
        detail={[...source, results].join("\n")}
        value={money(row.spend, row.currency)}
      />
    );
  };
  return (
    <>
      <View
        testID={example ? "marketing-example" : undefined}
        style={example ? styles.example : undefined}
      >
        {example ? (
          <>
            <ExampleMark />
            <Text style={styles.exampleTitle}>{t`These are example figures, not your data`}</Text>
            <Text style={styles.exampleText}>{t`Connect your apps to see your own.`}</Text>
          </>
        ) : null}
        {sources}
      </View>
      {query.isError ? (
        <LoadFailure
          message={errorText(query.error, t`Try again.`)}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {ads && ads.totals.length > 0 ? (
        ads.totals.map((totals) => {
          const previous = ads.previous.find((row) => row.currency === totals.currency);
          const cost = (row: AdTotals) => {
            if (row.results === null) return null;
            const value = costPerResult(row);
            return value === null ? "–" : formatMoney(value, row.currency, locale);
          };
          const compared = (value: string | null) => (value === null ? undefined : before(value));
          const figure = (key: "impressions" | "clicks" | "results") => ({
            value: count(totals[key]),
            detail: compared(
              previous && previous[key] !== null ? formatCount(previous[key], locale) : null,
            ),
          });
          return (
            <SettingsGroup
              key={totals.currency}
              label={ads.totals.length > 1 ? t`Campaigns (${totals.currency})` : t`Campaigns`}
              labelLeading={mark}
              footer={
                totals.daysMeasured < totals.daysInRange
                  ? t`${totals.daysMeasured} of ${totals.daysInRange} days measured`
                  : undefined
              }
            >
              <SettingsRow
                title={t`Spend`}
                value={money(totals.spend, totals.currency)}
                detail={compared(previous ? money(previous.spend, previous.currency) : null)}
              />
              <SettingsRow title={t`Impressions`} {...figure("impressions")} />
              <SettingsRow title={t`Clicks`} {...figure("clicks")} />
              <SettingsRow title={t`Results`} {...figure("results")} />
              <SettingsRow
                title={t`Cost per result`}
                value={cost(totals) ?? notMeasured}
                detail={compared(previous ? cost(previous) : null)}
              />
            </SettingsGroup>
          );
        })
      ) : adSources?.length ? (
        <SettingsGroup label={t`Campaigns`}>
          <SettingsRow title={notMeasured} />
        </SettingsGroup>
      ) : null}
      {ads && (example || ads.channels.length > 0) ? (
        <SettingsGroup label={t`Channels`} labelLeading={mark}>
          {ads.channels.map(channelRow)}
        </SettingsGroup>
      ) : null}
      {ads && (example || ads.campaigns.length > 0) ? (
        <SettingsGroup label={t`Each campaign`} labelLeading={mark}>
          {ads.campaigns.map(campaignRow)}
        </SettingsGroup>
      ) : null}
      {contacts ? (
        <SettingsGroup label={t`Leads`} labelLeading={contactsMark}>
          <SettingsRow
            title={t`New contacts`}
            value={count(contacts.added)}
            detail={before(contacts.previousAdded === null ? null : count(contacts.previousAdded))}
          />
          {[...contacts.sources]
            .sort((a, b) => b.contacts - a.contacts)
            .map((row) => (
              <SettingsRow
                key={`${row.kind}:${row.app ?? ""}:${row.campaign ?? ""}`}
                title={row.campaign ?? sourceKindLabel(row.kind)}
                detail={appName(row.app) ?? (row.campaign ? sourceKindLabel(row.kind) : undefined)}
                value={formatCount(row.contacts, locale)}
              />
            ))}
        </SettingsGroup>
      ) : null}
      {contacts && metrics ? (
        <SettingsGroup label={t`CRM`} labelLeading={contactsMark}>
          <SettingsRow
            title={t`Contacts`}
            value={count(contacts.total)}
            detail={
              contacts.added === null
                ? notMeasured
                : t`${formatCount(contacts.added, locale)} added in ${monthLabel(metrics.month, locale)}`
            }
          />
        </SettingsGroup>
      ) : null}
      {deals ? (
        <SettingsGroup label={t`Pipeline`} labelLeading={dealsMark}>
          {deals.period.map((row) => (
            <SettingsRow
              key={row.outcome}
              title={{ created: t`Created`, won: t`Won`, lost: t`Lost` }[row.outcome]}
              value={formatCount(row.deals, locale)}
              detail={money(row.value, row.currency)}
            />
          ))}
          {[...deals.stages]
            .sort((a, b) => a.position - b.position)
            .map((stage) => (
              <SettingsRow
                key={stage.stageId}
                title={stage.stage}
                detail={plural(stage.deals, { one: "# deal", other: "# deals" })}
                value={money(stage.value, stage.currency)}
              />
            ))}
        </SettingsGroup>
      ) : null}
    </>
  );
}

/** The mark every list carries while its figures are an example. */
function ExampleMark() {
  const { t } = useLingui();
  const styles = useThemedStyles(createStyles);
  return (
    <Text testID="marketing-example-mark" style={styles.mark}>
      {t`Example`}
    </Text>
  );
}

function createStyles() {
  const warning = mobileTokens().warning;
  return StyleSheet.create({
    example: {
      gap: 6,
      padding: 16,
      borderRadius: 16,
      borderWidth: 1,
      borderStyle: "dashed",
      borderColor: warning,
    },
    exampleTitle: { color: native.label, ...typeScale.body, fontWeight: fontWeight.semibold },
    exampleText: { color: native.secondaryLabel, ...typeScale.body },
    mark: {
      alignSelf: "flex-start",
      overflow: "hidden",
      borderRadius: 8,
      paddingHorizontal: 6,
      paddingVertical: 1,
      color: warning,
      backgroundColor: withAlpha(warning, 0.15),
      ...typeScale.caption,
      fontWeight: fontWeight.semibold,
    },
  });
}
