import { Trans } from "@lingui/react/macro";
import type { MarketingOffer, MarketingSource } from "@rakazo/contracts";
import { offersWhileConnecting } from "@rakazo/contracts";
import { appConnectCard } from "@rakazo/core";
import { SectionHeading } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSpaceQueries } from "../../../lib/query/query";
import { useEventListener } from "../../../lib/use-event-listener";
import { ConnectorIcon } from "../../plugins/parts";
import { AppConnectCard } from "../../shell/chat/message-cards";

/**
 * The person's marketing apps, and a card for each kind still to connect. The apps do not depend
 * on the month, so the read is not keyed by it.
 */
export function MarketingSources() {
  const queries = useSpaceQueries();
  const metricsQuery = useQuery(
    queries.marketing.metrics.queryOptions({ input: {}, refetchOnWindowFocus: "always" }),
  );
  // A popup can return focus without changing the visibility of this page.
  useEventListener(window, "focus", () => void metricsQuery.refetch({ cancelRefetch: false }));
  // A card stays while its connect runs, even if a read in between no longer offers it.
  const [connecting, setConnecting] = useState<MarketingOffer[]>([]);
  const metrics = metricsQuery.data;
  const offers = offersWhileConnecting(metrics?.offers ?? [], connecting);
  const sources = metrics?.sources ?? [];
  if (sources.length === 0 && offers.length === 0) return null;
  return (
    <section data-testid="marketing-sources" className="flex flex-col gap-2">
      {offers.map((offer) => (
        <AppConnectCard
          key={offer.capability}
          className="max-w-none"
          block={appConnectCard(offer.item)}
          onConnected={() => void metricsQuery.refetch()}
          onConnectingChange={(started) =>
            setConnecting((held) => [
              ...held.filter((item) => item.capability !== offer.capability),
              ...(started ? [offer] : []),
            ])
          }
        />
      ))}
      {sources.length > 0 ? (
        <>
          <SectionHeading as="h2">
            <Trans>Apps</Trans>
          </SectionHeading>
          <ul className="flex flex-col">
            {sources.map((source) => (
              <li
                key={source.connectionId}
                data-testid={`marketing-source-${source.connectionId}`}
                className="flex items-center gap-3 px-2 py-2"
              >
                <ConnectorIcon name={source.name} logo={source.logo} />
                <span className="min-w-0 flex-1 truncate">{source.name}</span>
                <span className="shrink-0 text-label text-muted-foreground">
                  <SourceState state={source.state} />
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

function SourceState({ state }: { state: MarketingSource["state"] }) {
  switch (state.reason) {
    case "never_read":
      return <Trans>Not read yet</Trans>;
  }
}
