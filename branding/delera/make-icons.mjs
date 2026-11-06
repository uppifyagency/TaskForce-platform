import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const sharp = createRequire(path.join(root, "packages/adapters/package.json"))("sharp");
const icon = readFileSync(path.join(here, "logo/delera-icon.svg"));
const out = path.join(root, "apps/web/public");

const pngs = {
  "favicon-16x16.png": 16,
  "favicon-32x32.png": 32,
  "favicon.png": 128,
  "apple-touch-icon.png": 180,
  "icon-192.png": 192,
  "icon-512.png": 512,
};

const render = (size) => sharp(icon, { density: 144 }).resize(size, size).png().toBuffer();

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
