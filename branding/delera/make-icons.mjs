import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const adaptersRequire = createRequire(path.join(root, "packages/adapters/package.json"));
const sharp = adaptersRequire("sharp");
const { BRAND } = await import(
  pathToFileURL(adaptersRequire.resolve("@rakazo/contracts/brand")).href
);
const out = path.join(root, "apps/web/public");

const { width, height, path: d, gradient } = BRAND.mark;
const stops = gradient
  .map((color, i) => `<stop offset="${i / (gradient.length - 1)}" stop-color="${color}"/>`)
  .join("");
const defs = `<linearGradient id="delera-mark" x1="${width}" y1="0" x2="0" y2="${height}" gradientUnits="userSpaceOnUse">${stops}</linearGradient>`;
const mark = (transform) =>
  `<path${transform ? ` transform="${transform}"` : ""} fill="url(#delera-mark)" d="${d}"/>`;
const svg = (w, h, body, extraDefs = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n  <defs>${defs}${extraDefs}</defs>\n  ${body}\n</svg>\n`;

const iconScale = 1.54;
const icon = svg(
  512,
  512,
  `<rect width="512" height="512" fill="url(#delera-deep)"/>
  ${mark(`translate(${(512 - width * iconScale) / 2} ${(512 - height * iconScale) / 2}) scale(${iconScale})`)}`,
  `<radialGradient id="delera-deep" cx="0.3" cy="0.15" r="0.95"><stop offset="0" stop-color="#2a1b78"/><stop offset="1" stop-color="#140a3a"/></radialGradient>`,
);
const files = {
  "delera-mark.svg": svg(width, height, mark()),
  "delera-icon.svg": icon,
  "delera-wordmark.svg": svg(
    420,
    96,
    `${mark("translate(0 4) scale(0.485)")}
  <text x="104" y="68" font-family="Sora, sans-serif" font-weight="700" font-size="62" letter-spacing="-1.6" fill="#16104f">${BRAND.name}</text>`,
  ),
};
for (const [file, source] of Object.entries(files)) {
  writeFileSync(path.join(here, "logo", file), source);
}

const pngs = {
  "favicon-16x16.png": 16,
  "favicon-32x32.png": 32,
  "favicon.png": 128,
  "apple-touch-icon.png": 180,
  "icon-192.png": 192,
  "icon-512.png": 512,
};

const render = (size) =>
  sharp(Buffer.from(icon), { density: 144 }).resize(size, size).png().toBuffer();

for (const [file, size] of Object.entries(pngs)) {
  writeFileSync(path.join(out, file), await render(size));
}

const frames = await Promise.all([16, 32].map(async (size) => ({ size, png: await render(size) })));
const header = Buffer.alloc(6 + 16 * frames.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(frames.length, 4);
let offset = header.length;
frames.forEach(({ size, png }, i) => {
  const entry = 6 + 16 * i;
  header.writeUInt8(size, entry);
  header.writeUInt8(size, entry + 1);
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(png.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += png.length;
});
writeFileSync(path.join(out, "favicon.ico"), Buffer.concat([header, ...frames.map((f) => f.png)]));
