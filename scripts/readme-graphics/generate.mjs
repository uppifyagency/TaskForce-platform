// Writes every README graphic to docs/readme in a light and a dark version.
// Run: pnpm exec tsx scripts/readme-graphics/generate.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { rect, svg, THEMES } from "./draw.mjs";
import { TILES } from "./tiles.mjs";
import { hero, selfHosting } from "./wide.mjs";

const OUT = new URL("../../docs/readme/", import.meta.url);
const BLINK =
  "@media (prefers-reduced-motion:no-preference){.blink{transform-box:fill-box;transform-origin:center;animation:b 6s infinite}@keyframes b{0%,95%,100%{transform:scaleY(1)}97.5%{transform:scaleY(.1)}}}";

const graphics = [
  ["hero", "TaskForce Platform. AI teammates you actually own", hero, 1280, 650],
  ...TILES.map(([name, title, draw]) => [name, title, draw, 480, 320]),
  ["self-hosting", "Devices, your server and the bots' computers", selfHosting, 960, 400],
];

mkdirSync(OUT, { recursive: true });
for (const [name, title, draw, width, height] of graphics) {
  for (const [mode, theme] of Object.entries(THEMES)) {
    const r = Math.round(width / 40) + 2;
    const drawing = draw(theme);
    const body =
      `<g clip-path="url(#c)">${rect(0, 0, width, height, { fill: theme.field })}${drawing}</g>` +
      rect(0.5, 0.5, width - 1, height - 1, { r, stroke: theme.edge });
    const defs = `<clipPath id="c">${rect(0, 0, width, height, { r })}</clipPath>`;
    const style = drawing.includes('class="blink"') ? BLINK : "";
    writeFileSync(
      new URL(`${name}-${mode}.svg`, OUT),
      svg({ width, height, title, body, defs, style }),
    );
  }
}
