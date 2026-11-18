import { describe, expect, it } from "vitest";
import { selectBuiltinToolsForRun } from "../runs/tools/run-tool-selection.js";
import { partitionTools } from "../tools/builtin-tool-bridge.js";
import { companyPagesResult } from "./company-pages-tool.js";

const PAGES = [
  { url: "https://acme.example/", title: "Acme Bakery", text: "Bread baked every morning." },
  { url: "https://acme.example/hours", title: "Hours", text: "Open 7 to 13." },
];

describe("company_pages", () => {
  const options = {
    graphicalToolsAllowed: false,
    groupId: null,
    trigger: "user",
    semanticMemoryEnabled: false,
    messagingChannelRun: false,
  };
  const offered = (patch = {}) =>
    selectBuiltinToolsForRun({ ...options, ...patch }).some(
      (tool) => tool.name === "company_pages",
    );

  it("is absent unless the server has the feature on and the Space kept pages", () => {
    expect(offered()).toBe(false);
    expect(offered({ companyPagesOffered: false })).toBe(false);
  });

  it("is offered in every kind of run in the Space but the creation intro", () => {
    const on = { companyPagesOffered: true };
    expect(offered(on)).toBe(true);
    expect(offered({ ...on, messagingChannelRun: true })).toBe(true);
    expect(offered({ ...on, groupId: "group-1" })).toBe(true);
    for (const trigger of ["bot_message", "webhook", "schedule", "tickets"])
      expect(offered({ ...on, trigger })).toBe(true);
    expect(offered({ ...on, trigger: "created" })).toBe(false);
  });

  it("is listed to the model when offered, since nothing else says the pages exist", () => {
    const { listed } = partitionTools(
      selectBuiltinToolsForRun({ ...options, companyPagesOffered: true }),
    );
    expect(listed.map((tool) => tool.name)).toContain("company_pages");
  });

  it("lists the pages by title and address, and reads one", () => {
    expect(companyPagesResult(PAGES, undefined)).toEqual({
      pages: [
        { url: "https://acme.example/", title: "Acme Bakery" },
        { url: "https://acme.example/hours", title: "Hours" },
      ],
    });
    expect(companyPagesResult(PAGES, " https://acme.example/hours ")).toEqual(PAGES[1]);
  });

  it("answers an unknown address with the addresses it has", () => {
    expect(companyPagesResult(PAGES, "https://acme.example/menu")).toEqual({
      error: "No saved company page has that address.",
      pages: PAGES.map(({ url, title }) => ({ url, title })),
    });
  });

  it("answers a Space without pages with an empty list", () => {
    expect(companyPagesResult([], undefined)).toEqual({ pages: [] });
    expect(companyPagesResult([], "https://acme.example/")).toMatchObject({ pages: [] });
  });
});
