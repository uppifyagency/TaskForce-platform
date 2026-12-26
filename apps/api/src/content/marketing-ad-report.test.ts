import type { MarketingAdAccount, MarketingAdObservation } from "@rakazo/adapter-kit";
import { expect, it } from "vitest";
import { campaignReport } from "./marketing-ad-report.js";

const row: MarketingAdObservation = {
  campaignId: "spring",
  campaignName: "Spring",
  status: null,
  day: "2026-02-01",
  spend: 120,
  impressions: 10,
  clicks: 3,
  results: 1,
  resultMetric: "lead",
};
function source(connectionId: string, observations: MarketingAdObservation[]) {
  const account: MarketingAdAccount = {
    accountId: "shared",
    accountName: "Store",
    currency: "USD",
    observations,
  };
  return { connectionId, app: "ads", accounts: [account] };
}

it("merges overlapping account grants without discarding distinct campaign-days or counting duplicates", () => {
  const sources = [
    source("empty", []),
    source("first", [row]),
    source("second", [row, { ...row, day: "2026-02-02" }]),
  ];
  const report = campaignReport(sources, "2026-02", "2026-01", "2026-02-28");
  expect(report.channels).toHaveLength(1);
  expect(report.campaigns).toHaveLength(1);
  expect(report.totals).toMatchObject([{ spend: 240, daysMeasured: 2, results: 2 }]);
});

it("keeps each campaign's measured result while refusing to sum incompatible result metrics", () => {
  const report = campaignReport(
    [source("one", [row, { ...row, campaignId: "other", resultMetric: "visit", results: 8 }])],
    "2026-02",
    "2026-01",
    "2026-02-28",
  );
  expect(report.totals[0]).toMatchObject({ spend: 240, results: null });
  expect(report.channels[0]?.results).toBeNull();
  expect(report.campaigns.map((c) => c.results)).toEqual([1, 8]);
});

it("rounds micro-unit spend once for each displayed total and day", () => {
  const { spend: _spend, ...base } = row;
  const a = { ...base, spendMicros: 4_900n };
  const b = { ...a, campaignId: "b" };
  const report = campaignReport(
    [source("one", [a, b, { ...a, day: "2026-02-02" }])],
    "2026-02",
    "2026-01",
    "2026-02-02",
  );
  expect(report.totals[0]?.spend).toBe(1);
  expect(report.channels[0]?.spend).toBe(1);
  expect(report.campaigns.map((c) => c.spend)).toEqual([1, 0]);
  expect(report.days.map((d) => d.spend)).toEqual([1, 0]);
});

it("records omitted zeros on full account reports while preserving missing days on other accounts", () => {
  const complete = {
    connectionId: "one",
    app: "a",
    accounts: [
      {
        accountId: "b",
        accountName: "Empty",
        currency: "USD",
        zeroThrough: "2026-02-03",
        observations: [],
      },
    ],
  };
  const month = "2026-02",
    previous = "2026-01",
    today = "2026-02-03";
  const empty = campaignReport([complete], month, previous, today);
  expect(empty.totals).toMatchObject([{ spend: 0, results: 0, daysMeasured: 3, daysInRange: 3 }]);
  expect(empty.previous).toMatchObject([{ daysMeasured: 31, daysInRange: 31 }]);
  expect(empty.days.map((d) => d.spend)).toEqual([0, 0, 0]);
  const mixed = campaignReport([complete, source("two", [row])], month, previous, today);
  expect(mixed.totals).toMatchObject([{ spend: 120, daysMeasured: 1 }]);
  expect(mixed.days.map((d) => d.spend)).toEqual([120, null, null]);
});

it("omits an unmeasured month and preserves observations after the last confirmed zero day", () => {
  const empty = source("one", []);
  const account = empty.accounts[0];
  if (!account) throw new Error("Expected an account");
  account.zeroThrough = "2026-01-31";
  const januaryOnly = campaignReport([empty], "2026-02", "2026-01", "2026-02-04");
  expect(januaryOnly).toMatchObject({
    totals: [],
    channels: [],
    days: [],
    previous: [{ daysMeasured: 31, spend: 0 }],
  });
  account.zeroThrough = "2026-02-02";
  account.observations = [{ ...row, day: "2026-02-04" }];
  const partial = campaignReport([empty], "2026-02", "2026-01", "2026-02-04");
  expect(partial.days.map(({ spend }) => spend)).toEqual([0, 0, null, 120]);
  for (const rows of [partial.totals, partial.channels, partial.campaigns]) {
    expect(rows).toMatchObject([{ daysMeasured: 3, daysInRange: 4, spend: 120 }]);
  }
});
