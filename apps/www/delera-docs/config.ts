import { copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sitemap from "@astrojs/sitemap";
import { BRAND } from "@rakazo/contracts/brand";
import type { AstroIntegration, AstroUserConfig } from "astro";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const FAVICONS = [
  "favicon.ico",
  "favicon.png",
  "favicon-16x16.png",
  "favicon-32x32.png",
  "apple-touch-icon.png",
];

const deleraDocs: AstroIntegration = {
  name: "delera-docs",
  hooks: {
    "astro:config:setup": ({ injectRoute, injectScript, addMiddleware }) => {
      injectRoute({
        pattern: "/docs/[...slug]",
        entrypoint: here("../src/pages/docs/[...slug].astro"),
      });
      injectRoute({
        pattern: "/docs/[...slug].md",
        entrypoint: here("../src/pages/docs/[...slug].md.ts"),
      });
      injectRoute({ pattern: "/docs.md", entrypoint: here("../src/pages/docs.md.ts") });
      injectRoute({ pattern: "/changelog.md", entrypoint: here("../src/pages/changelog.md.ts") });
      injectScript("page-ssr", `import ${JSON.stringify(here("./theme.css"))};`);
      addMiddleware({ entrypoint: here("./middleware.ts"), order: "post" });
    },
    "astro:build:done": async ({ dir }) => {
      await Promise.all(
        FAVICONS.map((file) =>
          copyFile(here(`../../web/public/${file}`), fileURLToPath(new URL(file, dir))),
        ),
      );
    },
  },
};

/** Docs-only build for the Delera deployment: no marketing, legal, or locale pages, no analytics. */
export function deleraDocsConfig(): AstroUserConfig {
  return {
    site: process.env.SITE_URL || BRAND.siteUrl,
    srcDir: "./delera-docs",
    publicDir: "./delera-docs/public",
    i18n: undefined,
    redirects: { "/": "/docs/" },
    integrations: [sitemap(), deleraDocs],
  };
}
