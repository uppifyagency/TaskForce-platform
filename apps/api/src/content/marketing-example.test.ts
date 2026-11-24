import {
  MarketingAdsSchema,
  MarketingContactsSchema,
  MarketingDealsSchema,
} from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import type { ExampleInput } from "./marketing-example.js";
import { exampleAds, exampleContacts, exampleDeals, monthDays } from "./marketing-example.js";

const INPUT: ExampleInput = {
  month: "2026-11",
  today: "2026-11-19",
  adApps: ["ads-one", "ads-two"],
  crmApp: "crm-one",
};

describe("example marketing figures", () => {
  it("fits the contract", () => {
    expect(() => MarketingAdsSchema.parse(exampleAds(INPUT))).not.toThrow();
    expect(() => MarketingContactsSchema.parse(exampleContacts(INPUT))).not.toThrow();
    expect(() => MarketingDealsSchema.parse(exampleDeals(INPUT))).not.toThrow();
  });

  it("gives the same figures for the same input", () => {
    expect(exampleAds(INPUT)).toEqual(exampleAds({ ...INPUT }));
    expect(exampleContacts(INPUT)).toEqual(exampleContacts({ ...INPUT }));
    expect(exampleDeals(INPUT)).toEqual(exampleDeals({ ...INPUT }));
  });

  it("runs the current month up to today and a past month in full", () => {
    expect(exampleAds(INPUT).days.at(-1)?.day).toBe("2026-11-19");
    expect(exampleAds(INPUT).totals[0]).toMatchObject({ daysInRange: 19, daysMeasured: 19 });
    expect(exampleAds({ ...INPUT, month: "2026-10" }).days).toHaveLength(31);
    expect(exampleAds(INPUT).previous[0]?.daysInRange).toBe(31);
    expect(monthDays("2028-02", "2026-11-19")).toHaveLength(29);
  });

  it("keeps ad figures consistent with each other", () => {
    const ads = exampleAds(INPUT);
    const [totals] = ads.totals;
    expect(totals?.currency).toBe("EUR");
    expect(ads.channels.map((row) => row.app)).toEqual(["ads-one", "ads-two"]);
    expect(ads.campaigns.length).toBeGreaterThanOrEqual(6);
    for (const row of [...ads.campaigns, ...ads.channels, ...ads.totals]) {
      expect(row.clicks).toBeLessThan(row.impressions);
      expect(row.results).toBeLessThanOrEqual(row.clicks);
    }
    const spend = (rows: { spend: number | null }[]) =>
      rows.reduce((total, row) => total + (row.spend ?? 0), 0);
    expect(spend(ads.channels)).toBe(totals?.spend);
    expect(spend(ads.campaigns)).toBe(totals?.spend);
    expect(spend(ads.days)).toBe(totals?.spend);
    expect(ads.previous[0]?.spend).not.toBe(totals?.spend);
  });

  it("splits new contacts across sources that add up to the month", () => {
    const contacts = exampleContacts(INPUT);
    const fromDays = contacts.days.reduce((total, day) => total + (day.contacts ?? 0), 0);
    const fromSources = contacts.sources.reduce((total, row) => total + row.contacts, 0);
    expect(contacts.added).toBe(fromDays);
    expect(fromSources).toBe(fromDays);
    expect(contacts.previousAdded).not.toBe(contacts.added);
    expect(contacts.sources.filter((row) => row.kind === "paid").map((row) => row.app)).toEqual([
      "ads-one",
      "ads-two",
    ]);
  });

  it("builds one pipeline with five open stages, then won and lost", () => {
    const deals = exampleDeals(INPUT);
    expect(new Set(deals.stages.map((stage) => stage.pipelineId)).size).toBe(1);
    expect(deals.stages.map((stage) => stage.kind)).toEqual([
      "open",
      "open",
      "open",
      "open",
      "open",
      "won",
      "lost",
    ]);
    expect(deals.period.map((row) => row.outcome)).toEqual(["created", "won", "lost"]);
    const won = deals.stages.find((stage) => stage.kind === "won");
    const wonInMonth = deals.period.find((row) => row.outcome === "won");
    expect(won?.deals).toBeGreaterThan(wonInMonth?.deals ?? 0);
  });
});
