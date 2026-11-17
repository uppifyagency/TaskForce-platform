import { defineMiddleware } from "astro:middleware";
import { BRAND, brandText } from "@rakazo/contracts/brand";

const appHost = new URL(BRAND.appUrl).host;

/** Upstream's hosted-service links point at Delera; values inside code spans stay, since they describe what the code does. */
function pointAtDelera(body: string, docsUrl: string): string {
  return body
    .replaceAll("https://rakazo.com/docs/", docsUrl)
    .replace(/(?<!`|<code>)https:\/\/(app\.)?rakazo\.com[^\s"'`<>)]*/g, BRAND.appUrl)
    .replace(/(?<!`|<code>|[\w./-])(app\.)?rakazo\.com(?!`|<\/code>|[\w/-])/g, appHost);
}

/** Rebrands every rendered page and markdown twin. */
export const onRequest = defineMiddleware(async (context, next) => {
  const response = await next();
  if (!response.headers.get("content-type")?.startsWith("text/")) return response;
  const docsUrl = new URL("/docs/", context.site).href;
  return new Response(pointAtDelera(brandText(await response.text()), docsUrl), response);
});
