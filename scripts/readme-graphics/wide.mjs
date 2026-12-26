// The two full-width README graphics: the hero and the self-hosting map.
import { BOT, bot, icon, line, panel, text } from "./draw.mjs";

/** The mark drawn for these graphics: a shield with a bot's eyes. */
const mark = (t, x, y, size) =>
  `<g transform="translate(${x} ${y}) scale(${size / 48})"><path d="M24 2l17 5.5a4 4 0 0 1 3 4V24c0 11-8 18.5-18.6 21.7a5 5 0 0 1-2.8 0C12 42.5 4 35 4 24V11.5a4 4 0 0 1 3-4z" fill="${t.ink}"/><rect x="15.5" y="15" width="5.5" height="16" rx="2.75" fill="${t.onInk}"/><rect x="27" y="15" width="5.5" height="16" rx="2.75" fill="${t.onInk}"/></g>`;

export function hero(t) {
  const crew = [
    [128, 462, 160, BOT.blue, 0, "Inbox", "9 drafts ready"],
    [334, 462, 160, BOT.teal, 4, "Research", "Reading 14 pages"],
    [540, 462, 160, BOT.amber, 1, "Finance", "Needs you"],
    [746, 462, 160, BOT.pink, 9, "Support", "All caught up"],
    [952, 462, 160, BOT.violet, 5, "Code", "Review posted"],
    [1158, 462, 160, BOT.orange, 3, "Travel", "Booked for 7:42"],
  ];
  return [
    mark(t, 56, 48, 52),
    text(124, 85, "TaskForce Platform", { size: 32, fill: t.text, weight: 600, spacing: "-0.3" }),
    text(50, 220, "AI teammates", { size: 108, fill: t.text, weight: 700, spacing: "-3.5" }),
    text(50, 328, "you actually own", { size: 108, fill: t.text, weight: 700, spacing: "-3.5" }),
    ...crew.map(([x, y, size, color, family, name, now]) => {
      const waiting = now === "Needs you";
      return (
        bot(x, y, size, color, family, { blink: true }) +
        text(x, 582, name, { size: 26, fill: t.text, weight: 600, anchor: "middle" }) +
        text(x, 613, now, {
          size: 21,
          fill: waiting ? t.warning : t.muted,
          weight: waiting ? 600 : 400,
          anchor: "middle",
        })
      );
    }),
  ].join("");
}

export function selfHosting(t) {
  const column = (x, width, title, rows) =>
    panel(t, x, 64, width, 268, 16) +
    text(x, 46, title, { size: 18, fill: t.text, weight: 600 }) +
    rows
      .map(([glyph, label, note], index) => {
        const y = 64 + index * 67;
        return (
          (index ? line(`M${x + 18} ${y}H${x + width - 18}`, t.line, 1) : "") +
          icon(glyph, x + 20, y + 22, 24, t.text, 1.8) +
          text(x + 60, y + (note ? 31 : 39.5), label, { size: 17, fill: t.text, weight: 500 }) +
          (note ? text(x + 60, y + 51, note, { size: 14.5, fill: t.muted }) : "")
        );
      })
      .join("");
  const arrow = (x) =>
    line(`M${x} 198h44`, t.muted, 2) +
    line(`M${x + 7} 191l-7 7 7 7M${x + 37} 191l7 7-7 7`, t.muted, 2);
  const guard = [
    ["lock-keyhole", "Encrypted content"],
    ["scroll-text", "Audit log"],
    ["database-backup", "Backups"],
    ["chart-line", "Logs and monitoring"],
  ];
  const guardX = [36, 319, 527, 735];
  return [
    column(32, 232, "Your devices", [
      ["globe", "Web"],
      ["laptop", "Desktop"],
      ["smartphone", "iPhone and iPad"],
      ["tablet-smartphone", "Android"],
    ]),
    arrow(276),
    column(332, 272, "Your server", [
      ["server", "API", "Accounts, chats, approvals"],
      ["cog", "Worker", "Routines and runs"],
      ["database", "Postgres", "Chats, memory, settings"],
      ["hard-drive", "Files", "Disk, S3 or Azure Blob"],
    ]),
    arrow(616),
    column(672, 256, "Bot computers", [
      ["container", "Docker", "The default"],
      ["boxes", "Kubernetes or Incus", "On your own hosts"],
      ["cloud", "Cloud sandboxes", "E2B, Daytona and more"],
      ["monitor", "This computer", "With the desktop app"],
    ]),
    ...guard.map(
      ([glyph, label], index) =>
        icon(glyph, guardX[index], 356, 20, t.success) +
        text(guardX[index] + 30, 372, label, { size: 16, fill: t.text, weight: 500 }),
    ),
  ].join("");
}
