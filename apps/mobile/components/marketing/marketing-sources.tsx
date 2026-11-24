import { useLingui } from "@lingui/react/macro";
import type {
  MarketingFigures,
  MarketingMetrics,
  MarketingOffer,
  MarketingSource,
} from "@rakazo/contracts";
import { offersWhileConnecting } from "@rakazo/contracts";
import { appConnectCard } from "@rakazo/core";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { AppConnectCard } from "../cards/AppConnectCard";
import { ConnectorIcon } from "../integrations/connector-icon";
import { SettingsGroup, SettingsRow } from "../settings/settings-group";

/**
 * The person's marketing apps, and a card for each kind still to connect. The apps do not depend
 * on the month, so the read is not keyed by it.
 */
export function MarketingSources({
  metrics,
  adSources,
  onConnected,
}: {
  adSources?: MarketingFigures["adSources"];
  metrics: MarketingMetrics | undefined;
  onConnected: () => void;
}) {
  const { t } = useLingui();
  // A card stays while its connect runs, even if the read on return from the browser no longer
  // offers it: unmounting would abort the connect before it reports back.
  const [connecting, setConnecting] = useState<MarketingOffer[]>([]);
  const offers = offersWhileConnecting(metrics?.offers ?? [], connecting);
  const monthly = new Map(adSources?.map((source) => [source.connectionId, source.state]));
  const sources = metrics?.sources ?? [];
  if (sources.length === 0 && offers.length === 0) return null;
  const states: Record<
    | MarketingSource["state"]["reason"]
    | NonNullable<MarketingFigures["adSources"]>[number]["state"],
    string
  > = {
    measured: t`Measured`,
    unavailable: t`Not measured`,
    never_read: t`Not read yet`,
  };
  return (
    <>
      {offers.length > 0 ? (
        <View style={styles.offers}>
          {offers.map((offer) => (
            <AppConnectCard
              key={offer.capability}
              block={appConnectCard(offer.item)}
              onConnected={onConnected}
              onConnectingChange={(started) =>
                setConnecting((held) => [
                  ...held.filter((item) => item.capability !== offer.capability),
                  ...(started ? [offer] : []),
                ])
              }
            />
          ))}
        </View>
      ) : null}
      {sources.length > 0 ? (
        <SettingsGroup label={t`Apps`}>
          {sources.map((source) => (
            <SettingsRow
              key={source.connectionId}
              title={source.name}
              leading={<ConnectorIcon name={source.name} logo={source.logo} size={30} />}
              value={states[monthly.get(source.connectionId) ?? source.state.reason]}
            />
          ))}
        </SettingsGroup>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({ offers: { gap: 8 } });
