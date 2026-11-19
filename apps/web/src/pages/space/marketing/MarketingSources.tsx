import { Trans } from "@lingui/react/macro";
import type { MarketingSource } from "@rakazo/contracts";
import { appConnectCard } from "@rakazo/core";
import { SectionHeading } from "@rakazo/ui-web";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../../../lib/query/query";
import { ConnectorIcon } from "../../plugins/parts";
import { AppConnectCard } from "../../shell/chat/message-cards";

/** The person's marketing apps, and a card for each kind still to connect. */
export function MarketingSources({ month }: { month?: string }) {
  const queries = useSpaceQueries();
  const metricsQuery = useQuery({
    ...queries.marketing.metrics.queryOptions({ input: month ? { month } : {} }),
    placeholderData: keepPreviousData,
  });
  const metrics = metricsQuery.data;
  if (!metrics || (metrics.sources.length === 0 && metrics.offers.length === 0)) return null;
  return (
    <section data-testid="marketing-sources" className="flex flex-col gap-2">
      <SectionHeading as="h2">
        <Trans>Apps</Trans>
      </SectionHeading>
      {metrics.offers.map((offer) => (
        <AppConnectCard
          key={offer.capability}
          block={appConnectCard(offer.item)}
          onConnected={() => void metricsQuery.refetch()}
        />
      ))}
      {metrics.sources.length > 0 ? (
        <ul className="flex flex-col">
          {metrics.sources.map((source) => (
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
