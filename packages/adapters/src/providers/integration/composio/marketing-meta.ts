import type { ToolProxyParams } from "@composio/core";
import type { MarketingAdAccount } from "@rakazo/adapter-kit";
import * as z from "zod";

type Proxy = (request: Omit<ToolProxyParams, "connectedAccountId">) => Promise<{
  status: number;
  data?: unknown;
}>;

const graph = "https://graph.facebook.com/v27.0";
const account = z.object({
  id: z.string().regex(/^act_\d+$/),
  name: z.string().trim().min(1),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
const count = z.string().regex(/^\d+$/).transform(Number).pipe(z.int().nonnegative());
const decimal = z.string().regex(/^\d+(?:\.\d+)?$/);
const insight = z.object({
  campaign_id: z.string().regex(/^\d+$/),
  campaign_name: z.string().trim().min(1),
  date_start: z.iso.date(),
  date_stop: z.iso.date(),
  impressions: count,
  clicks: count,
  spend: decimal,
  results: z.unknown().optional(),
});
const result = z.tuple([
  z.object({
    indicator: z.string().min(1),
    values: z.tuple([
      z.object({ value: count, attribution_windows: z.array(z.string().min(1)).optional() }),
    ]),
  }),
]);
const paging = z.object({
  next: z.string().min(1).optional(),
  cursors: z.object({ after: z.string().min(1).optional() }).optional(),
});

async function pages<T>(
  proxy: Proxy,
  path: string,
  params: Record<string, string>,
  row: z.ZodType<T>,
): Promise<T[]> {
  const schema = z.object({ data: z.array(row), paging: paging.optional() });
  const items: T[] = [];
  const cursors = new Set<string>();
  let after: string | undefined;
  for (let page = 0; page < 200; page++) {
    const query = { ...params, limit: "500", ...(after ? { after } : {}) };
    const response = await proxy({
      method: "GET",
      endpoint: `${graph}/${path}`,
      parameters: Object.entries(query).map(([name, value]) => ({ in: "query", name, value })),
    });
    if (response.status !== 200) throw new Error("Ad report request failed");
    const body = schema.parse(response.data);
    items.push(...body.data);
    if (!body.paging?.next) return items;
    // Rebuild the same request. A next URL can contain credentials.
    after = body.paging.cursors?.after;
    if (!after || cursors.has(after)) break;
    cursors.add(after);
  }
  throw new Error("Ad report pagination did not finish");
}

function minorUnits(amount: string, digits: number) {
  const [whole, fraction = ""] = amount.split(".");
  if (/[1-9]/.test(fraction.slice(digits))) throw new Error("Invalid ad spend precision");
  return z
    .int()
    .nonnegative()
    .parse(Number(whole + fraction.slice(0, digits).padEnd(digits, "0")));
}

/** Reads the assets visible to this already owner-checked, pinned connection. */
export async function readMetaAds(
  proxy: Proxy,
  range: { from: string; to: string },
): Promise<MarketingAdAccount[]> {
  const accounts = await pages(proxy, "me/adaccounts", { fields: "id,name,currency" }, account);
  const seen = new Set<string>();
  const reports: MarketingAdAccount[] = [];
  for (const { id, name, currency } of accounts) {
    if (seen.has(id)) throw new Error("Duplicate advertising account");
    seen.add(id);
    const rows = await pages(
      proxy,
      `${id}/insights`,
      {
        fields: "campaign_id,campaign_name,date_start,date_stop,impressions,clicks,spend,results",
        level: "campaign",
        time_increment: "1",
        time_range: JSON.stringify({ since: range.from, until: range.to }),
      },
      insight,
    );
    const digits =
      new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
        .minimumFractionDigits ?? 2;
    const campaignDays = new Set<string>();
    const observations = rows.map((row) => {
      const key = `${row.campaign_id}/${row.date_start}`;
      if (
        campaignDays.has(key) ||
        row.date_start !== row.date_stop ||
        row.date_start < range.from ||
        row.date_stop > range.to
      ) {
        throw new Error("Invalid daily campaign report");
      }
      campaignDays.add(key);
      // Multiple result indicators or attribution windows have no single count.
      const measured = result.safeParse(row.results);
      return {
        day: row.date_start,
        campaignId: row.campaign_id,
        campaignName: row.campaign_name,
        status: null,
        spend: minorUnits(row.spend, digits),
        impressions: row.impressions,
        clicks: row.clicks,
        results: measured.success ? measured.data[0].values[0].value : null,
        ...(measured.success && {
          resultMetric: JSON.stringify([
            measured.data[0].indicator,
            (measured.data[0].values[0].attribution_windows ?? []).slice().sort(),
          ]),
        }),
      };
    });
    reports.push({ accountId: id, accountName: name, currency, observations });
  }
  return reports;
}
