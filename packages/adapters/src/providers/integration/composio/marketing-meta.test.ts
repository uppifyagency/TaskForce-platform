import { expect, it, vi } from "vitest";
import { readMetaAds } from "./marketing-meta.js";

const range = { from: "2026-10-01", to: "2026-11-03" };
const account = { id: "act_123", name: "Autumn", currency: "KWD" };
const row = {
  campaign_id: "456",
  campaign_name: "Autumn sale",
  date_start: "2026-10-31",
  date_stop: "2026-10-31",
  spend: "1.005",
  impressions: "11",
  clicks: "3",
  results: [{ indicator: "actions:lead", values: [{ value: "2" }] }],
};
const ok = (data: unknown[], paging?: unknown) => ({ status: 200, data: { data, paging } });
const next = { next: "https://example.invalid/next", cursors: { after: "cursor" } };

it("reads all ad accounts and daily campaign pages through the account-bound GET proxy", async () => {
  const { results: _results, ...withoutResults } = row;
  const proxy = vi
    .fn()
    .mockResolvedValueOnce(ok([account], next))
    .mockResolvedValueOnce(ok([{ id: "act_789", name: "Winter", currency: "JPY" }]))
    .mockResolvedValueOnce(ok([row], next))
    .mockResolvedValueOnce(ok([{ ...withoutResults, campaign_id: "999" }]))
    .mockResolvedValueOnce(ok([]));
  const reports = await readMetaAds(proxy, range);
  expect(reports[0]).toEqual({
    accountId: "act_123",
    accountName: "Autumn",
    currency: "KWD",
    observations: [
      {
        campaignId: "456",
        campaignName: "Autumn sale",
        status: null,
        day: "2026-10-31",
        spend: 1005,
        impressions: 11,
        clicks: 3,
        results: 2,
        resultMetric: '["actions:lead",[]]',
      },
      {
        campaignId: "999",
        campaignName: "Autumn sale",
        status: null,
        day: "2026-10-31",
        spend: 1005,
        impressions: 11,
        clicks: 3,
        results: null,
      },
    ],
  });
  expect(reports[1]).toEqual({
    accountId: "act_789",
    accountName: "Winter",
    currency: "JPY",
    observations: [],
  });
  const [fourth] = proxy.mock.calls[3] ?? [];
  expect(fourth).toMatchObject({
    method: "GET",
    endpoint: "https://graph.facebook.com/v27.0/act_123/insights",
    parameters: expect.arrayContaining([
      { in: "query", name: "time_increment", value: "1" },
      { in: "query", name: "time_range", value: '{"since":"2026-10-01","until":"2026-11-03"}' },
      { in: "query", name: "level", value: "campaign" },
      { in: "query", name: "after", value: "cursor" },
    ]),
  });
});

it.each([
  [ok([row], next), { status: 403 }],
  [ok([row], next), ok([], next)],
  [ok([row, row])],
  [ok([{ ...row, clicks: undefined }])],
  [ok([{ ...row, date_start: "2025-01-01", date_stop: "2025-01-01" }])],
])("rejects incomplete or invalid reports as a whole", async (...pages) => {
  const proxy = vi.fn().mockResolvedValueOnce(ok([account]));
  for (const page of pages) proxy.mockResolvedValueOnce(page);
  await expect(readMetaAds(proxy, range)).rejects.toThrow();
});

it("keeps an explicit zero and leaves ambiguous attribution windows unmeasured", async () => {
  const first = {
    ...row,
    spend: "125.00",
    results: [{ indicator: "actions:lead", values: [{ value: "0" }] }],
  };
  const second = {
    ...first,
    campaign_id: "789",
    results: [{ indicator: "actions:lead", values: [{ value: "3" }, { value: "7" }] }],
  };
  const proxy = vi
    .fn()
    .mockResolvedValueOnce(ok([{ ...account, currency: "JPY" }]))
    .mockResolvedValueOnce(ok([first, second]));
  const [report] = await readMetaAds(proxy, range);
  expect(report?.observations.map(({ results, spend }) => ({ results, spend }))).toEqual([
    { results: 0, spend: 125 },
    { results: null, spend: 125 },
  ]);
});
