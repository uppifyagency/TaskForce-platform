import * as z from "zod";
import { Id } from "../ids.js";
import { ConnectionCatalogItemSchema } from "../integrations/connections.js";
import { MonthSchema } from "./marketing.js";

/** What the section reads from a connected app. */
export const MARKETING_DOMAINS = ["ads", "contacts", "deals"] as const;
export const MarketingDomainSchema = z.enum(MARKETING_DOMAINS);
export type MarketingDomain = z.infer<typeof MarketingDomainSchema>;

/** Why a source has no figures. */
export const NOT_MEASURED_REASONS = ["never_read"] as const;
export const NotMeasuredReasonSchema = z.enum(NOT_MEASURED_REASONS);
export type NotMeasuredReason = z.infer<typeof NotMeasuredReasonSchema>;

export const MarketingSourceStateSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("not_measured"), reason: NotMeasuredReasonSchema }),
]);
export type MarketingSourceState = z.infer<typeof MarketingSourceStateSchema>;

/** A marketing app the person connected in this Space. */
export const MarketingSourceSchema = z.strictObject({
  connectionId: Id,
  connectorId: z.string(),
  /** The app's catalog slug; opaque outside adapters. */
  app: z.string(),
  name: z.string(),
  logo: z.string().nullable(),
  /** What the section reads from it; empty while nothing does. */
  domains: z.array(MarketingDomainSchema),
  state: MarketingSourceStateSchema,
});
export type MarketingSource = z.infer<typeof MarketingSourceSchema>;

/** A kind of marketing app the person has not connected, with the app to connect for it. */
export const MarketingOfferSchema = z.strictObject({
  capability: z.enum(["ads", "crm"]),
  item: ConnectionCatalogItemSchema,
});
export type MarketingOffer = z.infer<typeof MarketingOfferSchema>;

/** The person's own marketing apps; a teammate sees theirs, not these. */
export const MarketingMetricsSchema = z.object({
  month: MonthSchema,
  currentMonth: MonthSchema,
  sources: z.array(MarketingSourceSchema),
  offers: z.array(MarketingOfferSchema),
});
export type MarketingMetrics = z.infer<typeof MarketingMetricsSchema>;

/**
 * The offers to show: those read, plus any whose connect is still running though a later read no
 * longer offers it, so its card stays until the connect ends.
 */
export function offersWhileConnecting(
  read: MarketingOffer[],
  connecting: MarketingOffer[],
): MarketingOffer[] {
  return [
    ...read,
    ...connecting.filter((held) => !read.some((offer) => offer.capability === held.capability)),
  ];
}
