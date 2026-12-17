// Drawing primitives for the README graphics. Everything returns an SVG string.
import { createRequire } from "node:module";

// The web app depends on both the avatar shapes and the icons, so resolve them from there.
const webRequire = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const { avatarEyeRects, ORGANIC_AVATAR_EYES, organicAvatarPath } = webRequire("@rakazo/core");

export const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";

/** Bot identity colours, as in packages/ui-tokens. */
export const BOT = {
  teal: "#3EC5A8",
  amber: "#F5A03C",
  indigo: "#6A6BF5",
  violet: "#9B5CF6",
  blue: "#3B82F6",
  orange: "#F2622A",
  pink: "#D9508A",
};
const EYE = "#101014";

export const THEMES = {
  light: {
    field: "#f2f2f2",
    panel: "#ffffff",
    raised: "#f2f2f2",
    line: "#dedede",
    edge: "#e4e4e4",
    text: "#1c1c1c",
    muted: "#5c5c5c",
    ghost: "#d6d6d6",
    ink: "#1c1c1c",
    onInk: "#fcfcfc",
    success: "#00854a",
    warning: "#aa6300",
    danger: "#cd2834",
    link: "#0b6dd3",
  },
  dark: {
    field: "#161616",
    panel: "#232323",
    raised: "#323232",
    line: "#3d3d3d",
    edge: "#2c2c2c",
    text: "#f5f5f5",
    muted: "#b0b0b0",
    ghost: "#4a4a4a",
    ink: "#f5f5f5",
    onInk: "#121212",
    success: "#00ba69",
    warning: "#e28600",
    danger: "#ff6463",
    link: "#4d9bff",
  },
};

const escapeXml = (value) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Width of a string in the widest of the fallback fonts, close enough to size pills. */
export function textWidth(value, size, weight = 400) {
  let units = 0;
  for (const char of value) {
    if (" .,:;'!|ijlI/".includes(char)) units += 0.28;
    else if ("frt()-*".includes(char)) units += 0.36;
    else if ("mwMW@%".includes(char)) units += 0.88;
    else if (char >= "A" && char <= "Z") units += 0.69;
    else units += 0.56;
  }
  return units * size * (weight >= 600 ? 1.05 : 1);
}

export function text(x, y, value, { size = 15, fill, weight = 400, anchor, mono, spacing } = {}) {
  const attributes = [
    `x="${x}" y="${y}" font-size="${size}" fill="${fill}"`,
    weight === 400 ? "" : `font-weight="${weight}"`,
    anchor ? `text-anchor="${anchor}"` : "",
    mono ? `font-family="${MONO}"` : "",
    spacing ? `letter-spacing="${spacing}"` : "",
  ];
  return `<text ${attributes.filter(Boolean).join(" ")}>${escapeXml(value)}</text>`;
}

export function rect(
  x,
  y,
  width,
  height,
  { r = 0, fill = "none", stroke, sw = 1, extra = "" } = {},
) {
  const border = stroke ? ` stroke="${stroke}" stroke-width="${sw}"` : "";
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${r}" fill="${fill}"${border}${extra}/>`;
}

export const circle = (cx, cy, r, fill, extra = "") =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"${extra}/>`;

export const line = (d, stroke, sw = 1.5, extra = "") =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;

export const panel = (t, x, y, width, height, r = 14) =>
  rect(x, y, width, height, { r, fill: t.panel, stroke: t.line });

/** A bot: one of the app's generated bodies, centred on cx, cy. */
export function bot(cx, cy, size, color, family, { blink = false } = {}) {
  const eyes = avatarEyeRects(ORGANIC_AVATAR_EYES)
    .map((eye) => rect(eye.x, eye.y, eye.width, eye.height, { r: eye.rx, fill: EYE }))
    .join("");
  const scale = Math.round((size / 104) * 1000) / 1000;
  return `<g transform="translate(${cx} ${cy}) scale(${scale})"><path d="${organicAvatarPath(family)}" fill="${color}"/><g${blink ? ' class="blink"' : ""}>${eyes}</g></g>`;
}

/** A Lucide icon (ISC), the set the app uses, with its top left corner at x, y. */
export function icon(name, x, y, size, color, sw = 2) {
  const { node } = webRequire(`lucide-react/dist/esm/icons/${name}.mjs`).__iconData;
  const shapes = node
    .map(([tag, { key: _key, ...attributes }]) => {
      const list = Object.entries(attributes).map(([name, value]) => `${name}="${value}"`);
      return `<${tag} ${list.join(" ")}/>`;
    })
    .join("");
  return `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${shapes}</g>`;
}

export const pillWidth = (label, { size = 14, pad = 12, glyph } = {}) =>
  Math.round(textWidth(label, size, 500) + pad * 2 + (glyph ? size + 6 : 0));

export function pill(t, x, y, label, options = {}) {
  const { size = 14, height = 30, glyph, solid, outline, width } = options;
  const w = width ?? pillWidth(label, options);
  const fill = solid ? t.ink : outline ? t.panel : t.raised;
  const ink = solid ? t.onInk : t.text;
  const content = textWidth(label, size, 500) + (glyph ? size + 6 : 0);
  const left = x + (w - content) / 2;
  const mid = y + height / 2;
  return [
    rect(x, y, w, height, { r: height / 2, fill, stroke: outline && t.line }),
    glyph ? icon(glyph, left, mid - size / 2, size, ink) : "",
    glyph
      ? text(left + size + 6, mid + size * 0.35, label, { size, fill: ink, weight: 500 })
      : text(x + w / 2, mid + size * 0.35, label, {
          size,
          fill: ink,
          weight: 500,
          anchor: "middle",
        }),
  ].join("");
}

export function toggle(t, x, y) {
  return rect(x, y, 36, 22, { r: 11, fill: t.success }) + circle(x + 25, y + 11, 8, "#ffffff");
}

/** Placeholder copy: bars where real text would only be noise. */
export const bars = (t, x, y, widths, { gap = 12, height = 6, fill = t.ghost } = {}) =>
  widths
    .map((width, index) => rect(x, y + index * gap, width, height, { r: height / 2, fill }))
    .join("");

export const status = (x, y, label, color, { size = 13, anchor = "end" } = {}) =>
  text(x, y, label, { size, fill: color, weight: 500, anchor });

export function svg({ width, height, title, body, style = "", defs = "" }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" font-family="${FONT}"><title>${escapeXml(title)}</title>${style ? `<style>${style}</style>` : ""}${defs ? `<defs>${defs}</defs>` : ""}${body}</svg>\n`;
}
