import { bestEffort } from "@rakazo/logging";
import { extractReadableText } from "../providers/web/keyless-http/keyless-http-web.js";
import type { SafeWebFetchOptions } from "../web/web-ssrf.js";
import { fetchSafeWebText } from "../web/web-ssrf.js";

export const SITE_PAGES_MAX = 5;
export const SITE_PAGE_TEXT_MAX = 12_000;
const PAGE_TIMEOUT_MS = 10_000;
const PAGE_MAX_BYTES = 2_000_000;
const DOWNLOAD_EXTENSIONS =
  /\.(pdf|zip|rar|7z|gz|dmg|exe|docx?|xlsx?|pptx?|csv|jpe?g|png|gif|webp|svg|mp[34]|mov|avi)$/i;

export type SitePage = {
  /** The address the page ended up at, after redirects. */
  url: string;
  title: string;
  text: string;
};

export type SiteNetwork = Pick<SafeWebFetchOptions, "fetch" | "resolveHostname">;

/** Adds https:// when the scheme is missing; undefined for anything but http(s) with a host. */
export function normalizeWebsiteUrl(input: string): string | undefined {
  const trimmed = input.trim();
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (!URL.canParse(candidate)) return undefined;
  const url = new URL(candidate);
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  if (!url.hostname.includes(".") || url.username || url.password) return undefined;
  url.hash = "";
  return url.href;
}

const siteHost = (url: URL) => url.hostname.toLowerCase().replace(/^www\./, "");

function sameSite(a: string, b: string): boolean {
  return siteHost(new URL(a)) === siteHost(new URL(b));
}

/**
 * Which links of a home page to read, in reading order: navigation and header links first, then
 * the rest; same site only; shallow paths before deeper ones. Structural, so it works in any
 * language. Readability drops navigation, so links come from the raw HTML.
 */
export async function pickSiteLinks(html: string, pageUrl: string): Promise<string[]> {
  const { JSDOM } = await import("jsdom");
  const document = JSDOM.fragment(html);
  const baseHref = document.querySelector("base[href]")?.getAttribute("href")?.trim();
  const base =
    baseHref && URL.canParse(baseHref, pageUrl) ? new URL(baseHref, pageUrl).href : pageUrl;
  const home = new URL(pageUrl);
  const anchors = [
    ...document.querySelectorAll("nav a[href], header a[href]"),
    ...document.querySelectorAll("a[href]"),
  ];
  const seen = new Set<string>([home.origin + home.pathname]);
  const links: { href: string; depth: number; order: number }[] = [];
  for (const anchor of anchors) {
    const href = anchor.getAttribute("href")?.trim() ?? "";
    if (!URL.canParse(href, base)) continue;
    const url = new URL(href, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") continue;
    if (siteHost(url) !== siteHost(home) || DOWNLOAD_EXTENSIONS.test(url.pathname)) continue;
    url.hash = "";
    url.search = "";
    const key = url.origin + url.pathname;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({
      href: url.href,
      depth: url.pathname.split("/").filter(Boolean).length,
      order: links.length,
    });
  }
  const deep = (link: { depth: number }) => (link.depth > 1 ? 1 : 0);
  return links
    .sort((a, b) => deep(a) - deep(b) || a.order - b.order)
    .slice(0, SITE_PAGES_MAX - 1)
    .map((link) => link.href);
}

function isHtml(contentType: string | null): boolean {
  if (!contentType) return true;
  const type = contentType.split(";")[0]!.trim().toLowerCase();
  return type === "text/html" || type === "application/xhtml+xml";
}

/**
 * Reads the home page and up to four pages it links to, one at a time so one DOM is alive at
 * once. A site that cannot be read yields the pages it did get, possibly none: the proposal is
 * then made from the description alone. Throws only when `signal` aborts.
 */
export async function readCompanySite(
  websiteUrl: string,
  signal: AbortSignal,
  network: SiteNetwork = {},
): Promise<SitePage[]> {
  const home = normalizeWebsiteUrl(websiteUrl);
  if (!home) return [];
  const fetchPage = (url: string) =>
    bestEffort(
      "read a company page",
      fetchSafeWebText(url, {
        ...network,
        signal,
        timeoutMs: PAGE_TIMEOUT_MS,
        maxBytes: PAGE_MAX_BYTES,
        truncate: true,
        headers: { accept: "text/html,application/xhtml+xml;q=0.9" },
      }),
    );
  const first = await fetchPage(home);
  signal.throwIfAborted();
  if (!first || !isHtml(first.contentType)) return [];
  const pages: SitePage[] = [];
  const keep = async (url: string, html: string) => {
    const { title, text } = await extractReadableText(html, url);
    const trimmed = text.trim().slice(0, SITE_PAGE_TEXT_MAX);
    if (!trimmed || pages.some((page) => page.url === url || page.text === trimmed)) return;
    pages.push({ url, title: title.trim(), text: trimmed });
  };
  await keep(first.url, first.body);
  for (const link of await pickSiteLinks(first.body, first.url)) {
    const page = await fetchPage(link);
    signal.throwIfAborted();
    if (page && isHtml(page.contentType) && sameSite(page.url, first.url))
      await keep(page.url, page.body);
  }
  return pages;
}
