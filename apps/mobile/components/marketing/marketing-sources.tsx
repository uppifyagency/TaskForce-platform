import { useLingui } from "@lingui/react/macro";
import type { MarketingSource } from "@rakazo/contracts";
import { appConnectCard } from "@rakazo/core";
import { StyleSheet, View } from "react-native";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { AppConnectCard } from "../cards/AppConnectCard";
import { ConnectorIcon } from "../integrations/connector-icon";
import { SettingsGroup, SettingsRow } from "../settings/settings-group";

/** The person's marketing apps, and a card for each kind still to connect. */
export function MarketingSources({ month }: { month?: string }) {
  const { t } = useLingui();
  const query = useScreenQuery(rpcQuery("marketing/metrics", month ? { month } : {}));
  const metrics = query.data;
  if (!metrics || (metrics.sources.length === 0 && metrics.offers.length === 0)) return null;
  const states: Record<MarketingSource["state"]["reason"], string> = {
    never_read: t`Not read yet`,
  };
  return (
    <>
      {metrics.offers.length > 0 ? (
        <View style={styles.offers}>
          {metrics.offers.map((offer) => (
            <AppConnectCard
              key={offer.capability}
              block={appConnectCard(offer.item)}
              onConnected={() => void query.refetch()}
            />
          ))}
        </View>
      ) : null}
      {metrics.sources.length > 0 ? (
        <SettingsGroup label={t`Apps`}>
          {metrics.sources.map((source) => (
            <SettingsRow
              key={source.connectionId}
              title={source.name}
              leading={<ConnectorIcon name={source.name} logo={source.logo} size={30} />}
              value={states[source.state.reason]}
            />
          ))}
        </SettingsGroup>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({ offers: { gap: 8 } });
