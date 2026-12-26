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

/** A calendar day as "YYYY-MM-DD". */
const DaySchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
const Count = z.number().int().nonnegative();
/** An amount in integer minor units of its currency, such as cents. */
const Minor = z.number().int().nonnegative();
/** An ISO 4217 code such as "EUR". */
const Currency = z.string().regex(/^[A-Z]{3}$/);

/** Ad figures for one currency over a range of days. */
export const AdTotalsSchema = z.strictObject({
  currency: Currency,
  spend: Minor,
  impressions: Count,
  clicks: Count,
  results: z.number().nonnegative().nullable(),
  /** Days with figures; fewer than `daysInRange` means some days were not measured. */
  daysMeasured: Count,
  daysInRange: Count,
});
export type AdTotals = z.infer<typeof AdTotalsSchema>;

/** An ad account (a channel) or one of its campaigns. */
export const AdRowSchema = AdTotalsSchema.extend({
  connectionId: z.string(),
  /** The app's catalog slug; opaque outside adapters. */
  app: z.string(),
  accountId: z.string(),
  id: z.string(),
  name: z.string(),
  status: z.string().nullable(),
});
export type AdRow = z.infer<typeof AdRowSchema>;

export const CONTACT_SOURCE_KINDS = [
  "paid",
  "organic_search",
  "organic_social",
  "email",
  "referral",
  "direct",
  "other",
  "manual",
  "integration",
  "unknown",
] as const;
export const ContactSourceKindSchema = z.enum(CONTACT_SOURCE_KINDS);
export type ContactSourceKind = z.infer<typeof ContactSourceKindSchema>;

/** Where new contacts came from. */
export const ContactSourceRowSchema = z.strictObject({
  kind: ContactSourceKindSchema,
  app: z.string().nullable(),
  campaign: z.string().nullable(),
  contacts: Count,
});
export type ContactSourceRow = z.infer<typeof ContactSourceRowSchema>;

/** Deals sitting in one stage of a pipeline. */
export const DealStageSchema = z.strictObject({
  pipelineId: z.string(),
  pipeline: z.string(),
  stageId: z.string(),
  stage: z.string(),
  position: Count,
  kind: z.enum(["open", "won", "lost"]),
  deals: Count,
  value: Minor.nullable(),
  currency: Currency.nullable(),
});
export type DealStage = z.infer<typeof DealStageSchema>;

export const MarketingAdsSchema = z.strictObject({
  /** One per currency. */
  totals: z.array(AdTotalsSchema),
  previous: z.array(AdTotalsSchema),
  channels: z.array(AdRowSchema),
  campaigns: z.array(AdRowSchema),
  /** A null spend is a day not measured, never a day with nothing spent. */
  days: z.array(z.strictObject({ day: DaySchema, currency: Currency, spend: Minor.nullable() })),
});
export type MarketingAds = z.infer<typeof MarketingAdsSchema>;

export const MarketingContactsSchema = z.strictObject({
  total: Count.nullable(),
  added: Count.nullable(),
  previousAdded: Count.nullable(),
  sources: z.array(ContactSourceRowSchema),
  days: z.array(z.strictObject({ day: DaySchema, contacts: Count.nullable() })),
});
export type MarketingContacts = z.infer<typeof MarketingContactsSchema>;

export const MarketingDealsSchema = z.strictObject({
  stages: z.array(DealStageSchema),
  period: z.array(
    z.strictObject({
      outcome: z.enum(["created", "won", "lost"]),
      deals: Count,
      value: Minor.nullable(),
      currency: Currency.nullable(),
    }),
  ),
});
export type MarketingDeals = z.infer<typeof MarketingDealsSchema>;

/** The name and logo of an app the figures name, from the catalog. */
export const MarketingAppSchema = z.strictObject({
  app: z.string(),
  name: z.string(),
  logo: z.string().nullable(),
});
export type MarketingApp = z.infer<typeof MarketingAppSchema>;

/** The person's own marketing apps in this Space. */
export const MarketingMetricsSchema = z.object({
  month: MonthSchema,
  currentMonth: MonthSchema,
  sources: z.array(MarketingSourceSchema),
  offers: z.array(MarketingOfferSchema),
  /** Names and logos for the apps the figures name; an app missing here shows without one. */
  apps: z.array(MarketingAppSchema),
});
export type MarketingMetrics = z.infer<typeof MarketingMetricsSchema>;

export const MarketingFiguresSchema = z.object({
  month: MonthSchema,
  currentMonth: MonthSchema,
  /** The figures are an example, not the person's data: no connected app measured them. */
  example: z.boolean(),
  /** Mixed reports keep examples out of the actual figures consumed by older clients. */
  examples: z
    .strictObject({ contacts: MarketingContactsSchema, deals: MarketingDealsSchema })
    .optional(),
  measuredAds: MarketingAdsSchema.nullable().optional(),
  adSources: z
    .array(z.strictObject({ connectionId: Id, state: z.enum(["measured", "unavailable"]) }))
    .optional(),
  ads: MarketingAdsSchema.nullable(),
  contacts: MarketingContactsSchema.nullable(),
  deals: MarketingDealsSchema.nullable(),
});
export type MarketingFigures = z.infer<typeof MarketingFiguresSchema>;

/**
 * The offers to show: those read, plus any whose connect is still running though a later read no
 * longer offers it, so its card stays until the connect ends.
 */
function offersWhileConnecting(
  read: MarketingOffer[],
  connecting: MarketingOffer[],
): MarketingOffer[] {
  return [
    ...read,
    ...connecting.filter((held) => !read.some((offer) => offer.capability === held.capability)),
  ];
}

export interface MarketingSourcesProps {
  metrics: MarketingMetrics | undefined;
  adSources?: MarketingFigures["adSources"];
  onConnected: () => void;
}

/** What the apps section shows: the cards still to connect, the apps, and each one's month. */
export function marketingSourcesView(
  { metrics, adSources }: Pick<MarketingSourcesProps, "metrics" | "adSources">,
  connecting: MarketingOffer[],
) {
  return {
    offers: offersWhileConnecting(metrics?.offers ?? [], connecting),
    monthly: new Map(adSources?.map((source) => [source.connectionId, source.state])),
    sources: metrics?.sources ?? [],
  };
}
