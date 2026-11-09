export const BRAND = {
  name: "Delera",
  upstreamName: "Rakazo",
  /** Published docs site; placeholder until the docs deployment has a URL. */
  siteUrl: "https://delera-docs.vercel.app",
  appUrl: "https://platform.delera.it",
  mark: {
    width: 164.2,
    height: 181.4,
    gradient: ["#e62a6f", "#7e2da8", "#4733e0"],
    path: "M7.44 41.44C2.71 45.7 0 51.76 0 58.11L0 120.49C0 129.91 4.39 139.01 11.79 144.86C12.29 145.22 14.79 147.03 15.56 147.45L43.63 163.65L46.19 164.98L45.56 161.3C45.5 160.95 45.44 160.59 45.4 160.25L45.35 159.98C45.26 159.33 45.2 158.71 45.13 157.96L45.07 157.27C45.04 156.85 45 156.42 44.99 155.94C44.94 155.16 44.92 154.36 44.92 153.56L44.92 64.78C44.92 62.89 45.06 60.79 45.32 58.56C45.91 54.53 47 50.63 48.59 46.97L49.09 45.82L38.2 39.52C33.7 37.13 28.83 35.85 23.73 35.71C22.88 35.66 22.01 35.64 21.17 35.69C16.29 35.97 11.77 37.77 8.06 40.9ZM76.42 180.24C78.68 180.97 81.02 181.33 83.35 181.33C87.24 181.33 91.11 180.32 94.54 178.34L148.56 147.15C156.73 142.44 162.41 134.08 163.77 124.75C163.84 124.14 164.16 121.07 164.14 120.19L164.13 87.79L164 84.93L161.14 87.28C160.86 87.51 160.58 87.74 160.3 87.96L160.09 88.13C159.53 88.56 158.97 88.96 158.45 89.34L157.9 89.71C157.54 89.96 157.18 90.21 156.78 90.46C156.12 90.89 155.44 91.31 154.74 91.71L77.86 136.1C76.22 137.05 74.34 137.98 72.28 138.86C68.5 140.37 64.57 141.37 60.6 141.83L59.36 141.97L59.34 154.55C59.53 159.64 60.85 164.5 63.26 168.95C63.46 169.34 63.66 169.74 63.88 170.12C64.09 170.48 64.31 170.87 64.54 171.22C67.22 175.3 71.05 178.32 75.62 179.97ZM162.13 51.4C160.81 45.19 156.91 39.82 151.42 36.65L97.4 5.46C89.24 0.75 79.16 0 70.4 3.49C69.84 3.74 67.01 5 66.26 5.45L38.2 21.66L35.8 23.2L39.25 24.5C39.59 24.63 39.94 24.75 40.27 24.9L40.53 24.99C41.18 25.26 41.8 25.54 42.39 25.8L42.99 26.1C43.38 26.28 43.78 26.47 44.2 26.69C44.9 27.04 45.6 27.43 46.3 27.83L123.18 72.22C124.82 73.16 126.58 74.33 128.37 75.67C131.57 78.19 134.4 81.1 136.78 84.3L137.52 85.3L148.43 79.03C152.74 76.32 156.28 72.75 158.99 68.35C159.21 68.01 159.43 67.67 159.64 67.32C159.85 66.95 160.07 66.57 160.25 66.19C162.44 61.85 163.15 57.05 162.31 52.29Z",
  },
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
