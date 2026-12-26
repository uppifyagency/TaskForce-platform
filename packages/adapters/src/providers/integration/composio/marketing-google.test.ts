import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readGoogleAds } from "./marketing-google.js";

const range = { from: "2026-04-01", to: "2026-05-12" };
const account = {
  id: "42",
  descriptiveName: "Shop",
  currencyCode: "KWD",
  timeZone: "America/Los_Angeles",
};
const observation = {
  customer: { id: "42" },
  campaign: { id: "99", name: "Spring", status: "ENABLED" },
  segments: { date: "2026-04-30" },
  metrics: { costMicros: "1234500", clicks: "2", impressions: "15", conversions: 0.25 },
};

describe("connected ads report", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-31T23:15:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  it("reads every page of the connection's customer with the same report and converts money and attributed results", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ results: [{ customer: account }] })
      .mockResolvedValueOnce({ results: [observation], next_page_token: "second" })
      .mockResolvedValueOnce({
        results: [
          {
            ...observation,
            segments: { date: "2026-05-01" },
            metrics: { costMicros: "0", clicks: "0", impressions: "1" },
          },
        ],
      });
    expect(await readGoogleAds(execute, range)).toEqual([
      {
        accountId: "42",
        accountName: "Shop",
        currency: "KWD",
        zeroThrough: range.to,
        observations: [
          {
            day: "2026-04-30",
            campaignId: "99",
            campaignName: "Spring",
            status: "ENABLED",
            spendMicros: 1234500n,
            impressions: 15,
            clicks: 2,
            results: 0.25,
          },
          {
            day: "2026-05-01",
            campaignId: "99",
            campaignName: "Spring",
            status: "ENABLED",
            spendMicros: 0n,
            impressions: 1,
            clicks: 0,
            results: null,
          },
        ],
      },
    ]);
    const report = expect.stringContaining("BETWEEN '2026-04-01' AND '2026-05-12'");
    expect(execute).toHaveBeenNthCalledWith(2, "GOOGLEADS_SEARCH_GAQL", { query: report });
    expect(execute).toHaveBeenNthCalledWith(3, "GOOGLEADS_SEARCH_GAQL", {
      query: execute.mock.calls[1]?.[1].query,
      page_token: "second",
    });
  });

  it("stops at the account's October 31 when it is already November in the person's timezone", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ results: [{ customer: account }] })
      .mockResolvedValueOnce({ results: [] });
    const result = await readGoogleAds(execute, { from: "2026-10-01", to: "2026-11-01" });
    expect(result[0]?.zeroThrough).toBe("2026-10-31");
    expect(execute).toHaveBeenNthCalledWith(1, "GOOGLEADS_SEARCH_GAQL", {
      query: expect.stringContaining("customer.time_zone"),
    });
    expect(execute).toHaveBeenNthCalledWith(2, "GOOGLEADS_SEARCH_GAQL", {
      query: expect.stringContaining("BETWEEN '2026-10-01' AND '2026-10-31'"),
    });
  });
  it("leaves an unrecognized account timezone unread", async () => {
    const execute = vi
      .fn()
      .mockResolvedValue({ results: [{ customer: { ...account, timeZone: "invalid" } }] });
    await expect(readGoogleAds(execute, range)).rejects.toThrow();
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it("retains the customer and currency when a completed report contains no activity", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ results: [{ customer: account }] })
      .mockResolvedValueOnce({ fieldMask: "campaign.id" });
    expect(await readGoogleAds(execute, range)).toEqual([
      {
        accountId: "42",
        accountName: "Shop",
        currency: "KWD",
        zeroThrough: range.to,
        observations: [],
      },
    ]);
  });

  it.each([
    { results: [{ ...observation, customer: { id: "77" } }] },
    { results: [{ ...observation, segments: { date: "2026-05-13" } }] },
    { results: [{ ...observation, metrics: {} }] },
    { results: [observation, observation] },
    { error: "report unavailable" },
  ])("rejects bad pages without returning partial figures", async (badPage) => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ results: [{ customer: account }] })
      .mockResolvedValueOnce({ results: [], nextPageToken: "second" })
      .mockResolvedValueOnce(badPage);
    await expect(readGoogleAds(execute, range)).rejects.toThrow();
  });

  it("stops a repeated cursor", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce({ results: [{ customer: account }] })
      .mockResolvedValue({ results: [], next_page_token: "same" });
    await expect(readGoogleAds(execute, range)).rejects.toThrow("Repeated");
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it("keeps a manager account from reporting across its children", async () => {
    const execute = vi
      .fn()
      .mockResolvedValue({ results: [{ customer: { ...account, manager: true } }] });
    await expect(readGoogleAds(execute, range)).rejects.toThrow("customer");
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it("validates the window before executing a report", async () => {
    const execute = vi.fn();
    await expect(
      readGoogleAds(execute, { from: "2026-05-17", to: "2026-05-01" }),
    ).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
  });
});
