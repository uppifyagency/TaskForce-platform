import type { MarketingAdAccount } from "@rakazo/adapter-kit";
import { validTimezoneOrUtc, wallClock } from "@rakazo/core";
import * as z from "zod";

export const googleAdsSearch = "GOOGLEADS_SEARCH_GAQL";
export const googleAdsVersion = "20261116_00";

type ExecutePinned = (
  tool: typeof googleAdsSearch,
  args: Record<string, unknown>,
) => Promise<unknown>;

const digits = z.string().regex(/^\d+$/);
const integer = z.union([digits.transform(Number), z.number()]).pipe(z.int().nonnegative());
const micros = z.union([digits, z.int().nonnegative()]).transform((value) => BigInt(value));

const customer = z.object({
  id: digits,
  descriptiveName: z.string().optional(),
  currencyCode: z.string().regex(/^[A-Z]{3}$/),
  manager: z.boolean().optional(),
  timeZone: z
    .string()
    .min(1)
    .refine((zone) => validTimezoneOrUtc(zone) === zone),
});
const campaignRow = z.object({
  customer: z.object({ id: digits }),
  campaign: z.object({ id: digits, name: z.string().min(1), status: z.string().optional() }),
  segments: z.object({ date: z.iso.date() }),
  metrics: z.object({
    costMicros: micros,
    impressions: integer,
    clicks: integer,
    conversions: z.number().nonnegative().nullish(),
  }),
});

// A bare REST response can omit "results" for an empty page but still has its field mask.
const page = z
  .object({
    results: z.array(z.unknown()).optional(),
    fieldMask: z.string().optional(),
    nextPageToken: z.string().nullish(),
    next_page_token: z.string().nullish(),
  })
  .refine((value) => value.results !== undefined || Boolean(value.fieldMask));

async function* search(execute: ExecutePinned, query: string) {
  const seen = new Set<string>();
  let token: string | undefined;
  do {
    const result = page.parse(
      await execute(googleAdsSearch, {
        query,
        ...(token ? { page_token: token } : {}),
      }),
    );
    yield* result.results ?? [];
    token = result.next_page_token || result.nextPageToken || undefined;
    if (token) {
      if (seen.has(token)) throw new Error("Repeated ads report page");
      if (seen.size >= 200) throw new Error("Ad report pagination did not finish");
      seen.add(token);
    }
  } while (token);
}

/** Read only the customer selected when this account was connected. */
export async function readGoogleAds(
  execute: ExecutePinned,
  range: { from: string; to: string },
): Promise<MarketingAdAccount[]> {
  const { from, to } = z
    .object({ from: z.iso.date(), to: z.iso.date() })
    .refine((value) => value.from <= value.to)
    .parse(range);
  const accountQuery =
    "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.manager, customer.time_zone FROM customer";
  let account: (MarketingAdAccount & { zeroThrough: string }) | undefined;
  for await (const row of search(execute, accountQuery)) {
    const value = z.object({ customer }).parse(row).customer;
    if (account || value.manager) throw new Error("Expected one advertising customer");
    const accountToday = wallClock(new Date(), value.timeZone).slice(0, 10);
    account = {
      accountId: value.id,
      accountName: value.descriptiveName?.trim() || "Google Ads",
      currency: value.currencyCode,
      zeroThrough: accountToday.localeCompare(to) < 0 ? accountToday : to,
      observations: [],
    };
  }
  if (!account) throw new Error("Missing advertising customer");
  if (account.zeroThrough < from) return [account];
  const query = [
    "SELECT customer.id, campaign.id, campaign.name, campaign.status, segments.date,",
    "metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions",
    `FROM campaign WHERE segments.date BETWEEN '${from}' AND '${account.zeroThrough}'`,
  ].join(" ");
  const observed = new Set<string>();
  for await (const raw of search(execute, query)) {
    const { customer, campaign, metrics, segments } = campaignRow.parse(raw);
    const key = `${campaign.id}/${segments.date}`;
    if (
      customer.id !== account.accountId ||
      segments.date < from ||
      segments.date > account.zeroThrough ||
      observed.has(key)
    )
      throw new Error("Unexpected advertising report row");
    observed.add(key);
    account.observations.push({
      day: segments.date,
      campaignId: campaign.id,
      campaignName: campaign.name,
      status: campaign.status ?? null,
      spendMicros: metrics.costMicros,
      impressions: metrics.impressions,
      clicks: metrics.clicks,
      results: metrics.conversions ?? null,
    });
  }
  return [account];
}
