export const BRAND = {
  name: "Delera",
  upstreamName: "Rakazo",
} as const;

const UPSTREAM_NAME = new RegExp(`\\b${BRAND.upstreamName}\\b`, "g");

/** User-facing copy names the product as the brand; lowercase ids such as `rakazo-shared` stay. */
export function brandText(text: string): string {
  return text.replace(UPSTREAM_NAME, BRAND.name);
}

/** Rebrands every string inside a message catalog, including compiled ICU token arrays. */
export function brandMessages<T>(value: T): T {
  if (typeof value === "string") return brandText(value) as T;
  if (Array.isArray(value)) return value.map(brandMessages) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, brandMessages(entry)]),
    ) as T;
  }
  return value;
}
