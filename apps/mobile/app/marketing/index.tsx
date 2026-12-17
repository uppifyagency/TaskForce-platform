import { useLingui } from "@lingui/react/macro";
import type { DeliveryKind } from "@rakazo/contracts";
import { monthLabel, pickableMonths } from "@rakazo/contracts";
import { useIsFocused, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MarketingDashboard } from "../../components/marketing/marketing-dashboard";
import { SettingsGroup, SettingsRow } from "../../components/settings/settings-group";
import { LoadFailure } from "../../components/ui/load-failure";
import { MenuPicker } from "../../components/ui/menu-picker";
import { useSpaceChanges } from "../../lib/api/roster-signals";
import { errorText } from "../../lib/api/user-error";
import { mobileTokens } from "../../lib/appearance/appearance";
import { dateLocaleForUi, useUiLocale } from "../../lib/i18n/i18n";
import { formatActivityRelativeTime } from "../../lib/inbox/activity";
import { useSideInsets } from "../../lib/layout/side-insets";
import { botCountParts, recentDestination } from "../../lib/marketing/marketing";
import { native, useThemedStyles } from "../../lib/native/native";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { useBackToSettings } from "../../lib/settings/back-to-settings";
import { createSettingsPageStyles } from "../../lib/settings/settings-page-styles";

/** The person's marketing apps and what the Space's bots delivered in a month. */
export default function MarketingScreen() {
  useBackToSettings();
  const { t } = useLingui();
  const router = useRouter();
  const sideInsets = useSideInsets();
  const styles = useThemedStyles(createSettingsPageStyles);
  const local = useThemedStyles(createStyles);
  const locale = dateLocaleForUi(useUiLocale());
  const [month, setMonth] = useState<string>();
  const query = useScreenQuery(rpcQuery("marketing/summary", month ? { month } : {}));
  useSpaceChanges("runs", query.refetch, useIsFocused());
  const summary = query.data;
  const monthName = summary && monthLabel(summary.month, locale);
  const botNames = new Map(summary?.deliveries.bots.map((bot) => [bot.botId, bot.name]));
  const kinds: Record<DeliveryKind, string> = {
    page: t`Pages`,
    file: t`Files`,
    ticket: t`Tickets done`,
    run: t`Runs`,
  };

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <ScrollView
        style={sideInsets}
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
      >
        {summary ? (
          <SettingsGroup>
            <MenuPicker
              label={t`Month`}
              choices={pickableMonths(summary.currentMonth).map((key) => ({
                key,
                label: monthLabel(key, locale),
              }))}
              value={summary.month}
              onChange={setMonth}
            />
            {summary.page ? (
              <SettingsRow
                accessibilityRole="button"
                chevron="right"
                title={summary.page.title}
                onPress={() =>
                  router.push({ pathname: "/page", params: { pageId: summary.page?.id ?? "" } })
                }
              />
            ) : null}
          </SettingsGroup>
        ) : (
          <View style={[local.centered, sideInsets]}>
            {query.isError ? (
              <LoadFailure
                message={errorText(query.error, t`Try again.`)}
                onRetry={() => void query.refetch()}
              />
            ) : (
              <ActivityIndicator color={native.secondaryLabel} />
            )}
          </View>
        )}
        {query.isRefetchError ? (
          <Text accessibilityRole="alert" style={local.error}>
            {errorText(query.error, t`Try again.`)}
          </Text>
        ) : null}
        <MarketingDashboard month={month} locale={locale} />
        {summary &&
          (summary.deliveries.totals.every((total) => total.count === 0) ? (
            <SettingsGroup label={t`Bot deliveries`}>
              <SettingsRow title={t`Nothing delivered in ${monthName}`} />
            </SettingsGroup>
          ) : (
            <>
              <SettingsGroup label={t`Bot deliveries`}>
                {summary.deliveries.totals.map((total) => {
                  const previous = total.previous;
                  return (
                    <SettingsRow
                      key={total.kind}
                      title={kinds[total.kind]}
                      detail={t`${previous} the month before`}
                      value={String(total.count)}
                    />
                  );
                })}
              </SettingsGroup>
              <SettingsGroup label={t`Bots`}>
                {summary.deliveries.bots.map((bot) => (
                  <SettingsRow
                    key={bot.botId}
                    accessibilityRole="button"
                    chevron="right"
                    title={bot.name}
                    detail={bot.role ?? undefined}
                    trailing={
                      <View style={local.counts}>
                        {botCountParts(bot).map((part) => (
                          <Text key={part} style={local.count}>
                            {part}
                          </Text>
                        ))}
                      </View>
                    }
                    onPress={() =>
                      router.push({
                        pathname: "/thread",
                        params: { botId: bot.botId, name: bot.name },
                      })
                    }
                  />
                ))}
              </SettingsGroup>
              {summary.deliveries.recent.length > 0 ? (
                <SettingsGroup label={t`Recent`}>
                  {summary.deliveries.recent.map((item) => (
                    <SettingsRow
                      key={`${item.kind}:${item.id}:${item.at}`}
                      accessibilityRole="button"
                      chevron="right"
                      title={item.title}
                      detail={botNames.get(item.botId)}
                      value={formatActivityRelativeTime(item.at)}
                      onPress={() => router.push(recentDestination(item))}
                    />
                  ))}
                </SettingsGroup>
              ) : null}
            </>
          ))}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles() {
  return StyleSheet.create({
    centered: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 32,
      backgroundColor: native.groupedPage,
    },
    error: { color: mobileTokens().destructive, fontSize: 15 },
    counts: { flexDirection: "row", gap: 8 },
    count: { color: native.secondaryLabel, fontSize: 15 },
  });
}
