import * as z from "zod";
import { BotAvatarSetSchema } from "../bots/bot-avatar.js";
import { Id, IsoDate } from "../ids.js";
import { PageSummarySchema } from "./pages.js";

/** A calendar month as "YYYY-MM", read in the person's timezone. */
export const MonthSchema = z.string().regex(/^(19|2\d)\d{2}-(0[1-9]|1[0-2])$/);

/** "2026-11" shifted by whole months. */
export function shiftMonth(month: string, by: number): string {
  const [year = 0, index = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1 + by, 1)).toISOString().slice(0, 7);
}

/** The months a person can pick, newest first, ending at `currentMonth`. */
export function pickableMonths(currentMonth: string, count = 12): string[] {
  return Array.from({ length: count }, (_, back) => shiftMonth(currentMonth, -back));
}

/** What the marketing section counts as a bot's delivery. */
export const DELIVERY_KINDS = ["page", "file", "ticket", "run"] as const;
export const DeliveryKindSchema = z.enum(DELIVERY_KINDS);
export type DeliveryKind = z.infer<typeof DeliveryKindSchema>;

const Count = z.number().int().nonnegative();

export const MarketingMonthInput = z.strictObject({
  /** Defaults to the current month. */
  month: MonthSchema.optional(),
});

export const DeliveryTotalSchema = z.strictObject({
  kind: DeliveryKindSchema,
  count: Count,
  /** The same count for the month before. */
  previous: Count,
});
export type DeliveryTotal = z.infer<typeof DeliveryTotalSchema>;

export const BotDeliveriesSchema = z.strictObject({
  botId: Id,
  name: z.string(),
  color: z.string(),
  avatarSet: BotAvatarSetSchema,
  /** The catalog role the bot was made for, as its title; null for a bot made without one. */
  role: z.string().nullable(),
  counts: z.partialRecord(DeliveryKindSchema, Count),
});
export type BotDeliveries = z.infer<typeof BotDeliveriesSchema>;

export const RecentDeliverySchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("page"),
    id: Id,
    title: z.string(),
    botId: Id,
    groupId: Id.nullable(),
    at: IsoDate,
  }),
  z.strictObject({
    kind: z.literal("file"),
    /** The file's family, the id the artifacts screen opens. */
    id: Id,
    title: z.string(),
    botId: Id,
    at: IsoDate,
  }),
  z.strictObject({
    kind: z.literal("ticket"),
    id: Id,
    /** The board it sits on. */
    collectionId: Id,
    title: z.string(),
    botId: Id,
    at: IsoDate,
  }),
]);
export type RecentDelivery = z.infer<typeof RecentDeliverySchema>;

/**
 * What the Space's bots brought in a month. Each part of the section is its own key, so a later
 * part is added beside these without changing them.
 */
export const MarketingSummarySchema = z.object({
  month: MonthSchema,
  /** The month it is now for the person, the last one that can be picked. */
  currentMonth: MonthSchema,
  deliveries: z.object({
    /** Only the kinds this person can have; tickets need a board. */
    totals: z.array(DeliveryTotalSchema),
    /** Bots that delivered anything in the month, most first. */
    bots: z.array(BotDeliveriesSchema),
    /** Newest first. */
    recent: z.array(RecentDeliverySchema),
  }),
  /** The page a bot made for the section, if any. */
  page: PageSummarySchema.nullable(),
});
export type MarketingSummary = z.infer<typeof MarketingSummarySchema>;

/** "November 2026" in `locale`. */
export function monthLabel(month: string, locale: string): string {
  const [year = 0, index = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1, 15)).toLocaleDateString(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
