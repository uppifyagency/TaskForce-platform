import type { AdapterContext, ConnectedConnector } from "../types.js";

/** One campaign's reported figures on a calendar date in its ad account. */
export type MarketingAdObservation = {
  campaignId: string;
  campaignName: string;
  status: string | null;
  day: string;
  impressions: number;
  clicks: number;
  results: number | null;
  /** Identifies the result and attribution settings when they vary within an app. */
  resultMetric?: string;
} & ({ spend: number; spendMicros?: never } | { spendMicros: bigint; spend?: never });

export interface MarketingAdAccount {
  accountId: string;
  accountName: string;
  currency: string;
  /** Through this inclusive account-local date, an omitted row means all its metrics were zero. */
  zeroThrough?: string;
  observations: MarketingAdObservation[];
}

export interface ConnectedAdsProvider {
  supports(app: string): boolean;
  /** Both dates are inclusive. Only return a report once all its pages were read. */
  read(
    connection: ConnectedConnector,
    range: { from: string; to: string },
    context: AdapterContext,
  ): Promise<MarketingAdAccount[] | undefined>;
}
