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
