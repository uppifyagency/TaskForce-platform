import { describe, expect, it } from "vitest";
import type { ResolveHostname } from "../web/web-ssrf.js";
import { normalizeWebsiteUrl, pickSiteLinks, readCompanySite } from "./site-reader.js";

const publicResolver: ResolveHostname = async () => [{ address: "203.0.113.10", family: 4 }];

type Route = { status?: number; body?: string; type?: string; location?: string };

function site(routes: Record<string, Route>) {
  const requested: string[] = [];
  const fetch: typeof globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    requested.push(url.href);
    const route = routes[url.href];
    if (!route) return new Response("missing", { status: 404 });
    return new Response(route.body ?? "", {
      status: route.status ?? 200,
      headers: {
        "content-type": route.type ?? "text/html; charset=utf-8",
        ...(route.location ? { location: route.location } : {}),
      },
    });
  };
  return { network: { fetch, resolveHostname: publicResolver }, requested };
}

const page = (title: string, text: string, extra = "") =>
  `<html><head><title>${title}</title></head><body>${extra}<main><article><h1>${title}</h1><p>${text}</p></article></main></body></html>`;

const signal = () => new AbortController().signal;

describe("normalizeWebsiteUrl", () => {
  it("adds https and refuses what is not a public web address", () => {
    expect(normalizeWebsiteUrl(" acme.example ")).toBe("https://acme.example/");
    expect(normalizeWebsiteUrl("http://acme.example/about#team")).toBe("http://acme.example/about");
    expect(normalizeWebsiteUrl("ftp://acme.example")).toBeUndefined();
    expect(normalizeWebsiteUrl("localhost")).toBeUndefined();
    expect(normalizeWebsiteUrl("https://user:pw@acme.example")).toBeUndefined();
  });
});

describe("pickSiteLinks", () => {
  it("prefers navigation, stays on the site, and reads shallow pages first", async () => {
    const html = `
      <a href="/blog/2024/a-post">Post</a>
      <a href="https://other.example/x">Elsewhere</a>
      <a href="mailto:hi@acme.example">Mail</a>
      <a href="/brochure.pdf">Brochure</a>
      <a href="#top">Top</a>
      <nav><a href="/chi-siamo">Chi siamo</a><a href="https://www.acme.example/servizi?x=1">Servizi</a></nav>
      <header><a href="/">Home</a><a href="/contatti">Contatti</a></header>
      <a href="/chi-siamo#team">Team</a>
      <a href="/menu">Menu</a>`;
    await expect(pickSiteLinks(html, "https://acme.example/")).resolves.toEqual([
      "https://acme.example/chi-siamo",
      "https://www.acme.example/servizi",
      "https://acme.example/contatti",
      "https://acme.example/menu",
    ]);
  });
});

describe("readCompanySite", () => {
  it("reads the home page and its linked pages after redirects", async () => {
    const { network } = site({
      "https://acme.example/": { status: 301, location: "https://www.acme.example/" },
      "https://www.acme.example/": {
        body: page(
          "Acme",
          "We bake bread every morning in the old town.",
          '<nav><a href="/about">About</a><a href="/shop">Shop</a></nav>',
        ),
      },
      "https://www.acme.example/about": {
        body: page("About", "A family bakery since 1952."),
      },
      "https://www.acme.example/shop": { body: "%PDF", type: "application/pdf" },
    });
    const pages = await readCompanySite("acme.example", signal(), network);
    expect(pages.map(({ url, title }) => ({ url, title }))).toEqual([
      { url: "https://www.acme.example/", title: "Acme" },
      { url: "https://www.acme.example/about", title: "About" },
    ]);
    expect(pages[1]!.text).toContain("family bakery");
  });

  it("drops a linked page that redirects off the site or repeats one already read", async () => {
    const home = page(
      "Acme",
      "Fresh bread daily.",
      '<nav><a href="/a">A</a><a href="/b">B</a></nav>',
    );
    const { network } = site({
      "https://acme.example/": { body: home },
      "https://acme.example/a": { status: 302, location: "https://other.example/" },
      "https://other.example/": { body: page("Other", "Not the company.") },
      "https://acme.example/b": { body: home },
    });
    const pages = await readCompanySite("https://acme.example", signal(), network);
    expect(pages.map((p) => p.url)).toEqual(["https://acme.example/"]);
  });

  it("yields no pages for a site that cannot be read", async () => {
    expect(await readCompanySite("https://acme.example", signal(), site({}).network)).toEqual([]);
    const pdf = site({ "https://acme.example/": { body: "%PDF", type: "application/pdf" } });
    expect(await readCompanySite("https://acme.example", signal(), pdf.network)).toEqual([]);
    const blocked = {
      fetch: site({}).network.fetch,
      resolveHostname: (async () => [{ address: "10.0.0.1", family: 4 }]) as ResolveHostname,
    };
    expect(await readCompanySite("https://acme.example", signal(), blocked)).toEqual([]);
    expect(await readCompanySite("not a url", signal(), site({}).network)).toEqual([]);
  });

  it("stops when the caller gives up", async () => {
    const controller = new AbortController();
    controller.abort(new Error("deadline"));
    const { network } = site({ "https://acme.example/": { body: page("Acme", "Bread.") } });
    await expect(
      readCompanySite("https://acme.example", controller.signal, network),
    ).rejects.toThrow("deadline");
  });
});
