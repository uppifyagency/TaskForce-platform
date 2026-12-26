// One 480x320 graphic per README feature. All names, people and numbers are made up.
import {
  BOT,
  bars,
  bot,
  circle,
  icon,
  line,
  panel,
  pill,
  pillWidth,
  rect,
  status,
  text,
  textWidth,
  toggle,
} from "./draw.mjs";

const join = (items, draw) => items.map(draw).join("");

/** Pills laid out left to right from x. */
function pillRow(t, x, y, labels, { gap = 8, ...options } = {}) {
  let left = x;
  return join(labels, (entry) => {
    const item = typeof entry === "string" ? { label: entry } : entry;
    const settings = { ...options, ...item };
    const drawn = pill(t, left, y, item.label, settings);
    left += pillWidth(item.label, settings) + gap;
    return drawn;
  });
}

/** A chat bubble with one or more lines, anchored left or right at x. */
function bubble(t, x, y, lines, { from = "bot", size = 15 } = {}) {
  const width = Math.round(Math.max(...lines.map((value) => textWidth(value, size))) + 30);
  const height = lines.length * 21 + 17;
  const mine = from === "user";
  const left = mine ? x - width : x;
  return (
    rect(left, y, width, height, { r: 17, fill: mine ? t.ink : t.raised }) +
    join(lines, (value) =>
      text(left + 15, y + 25 + lines.indexOf(value) * 21, value, {
        size,
        fill: mine ? t.onInk : t.text,
      }),
    )
  );
}

function computer(t) {
  const trains = [
    ["07:42", "2 h 10", "$38"],
    ["08:15", "1 h 55", "$44"],
    ["09:05", "2 h 20", "$31"],
  ];
  return [
    panel(t, 24, 22, 432, 276),
    bot(52, 48, 30, BOT.amber, 0),
    text(76, 53, "Scout's computer", { size: 16, fill: t.text, weight: 600 }),
    pill(t, 328, 33, "Take control", { solid: true, width: 114 }),
    rect(38, 76, 404, 208, { r: 10, fill: t.raised }),
    // Browser
    rect(54, 90, 288, 164, { r: 9, fill: t.panel, stroke: t.line }),
    icon("globe", 66, 101, 14, t.muted),
    rect(88, 98, 242, 20, { r: 10, fill: t.raised }),
    text(100, 112.5, "trains.example.com", { size: 12.5, fill: t.muted }),
    line("M54 127H342", t.line, 1),
    join(trains, ([leaves, time, price], index) => {
      const y = 136 + index * 37;
      const picked = index === 1;
      return (
        rect(64, y, 268, 32, {
          r: 7,
          fill: picked ? t.ink : "none",
          stroke: picked ? undefined : t.line,
        }) +
        text(77, y + 21, leaves, { size: 14, fill: picked ? t.onInk : t.text, weight: 600 }) +
        text(140, y + 21, time, { size: 14, fill: picked ? t.onInk : t.muted }) +
        text(319, y + 21, price, { size: 14, fill: picked ? t.onInk : t.text, anchor: "end" })
      );
    }),
    // Terminal
    rect(274, 209, 160, 68, { r: 9, fill: "#141414", stroke: t.line }),
    text(287, 230, "$ python fares.py", { size: 12, fill: "#f5f5f5", mono: true }),
    text(287, 248, "3 trains found", { size: 12, fill: "#a5a5a5", mono: true }),
    text(287, 266, "saved fares.csv", { size: 12, fill: "#a5a5a5", mono: true }),
    // The bot's pointer
    `<path d="M206 190l5 20 5-8 9-3z" fill="${BOT.amber}" stroke="${t.panel}" stroke-width="2" stroke-linejoin="round"/>`,
  ].join("");
}

function groups(t) {
  return [
    bubble(t, 452, 20, ["@everyone get the launch ready"], { from: "user" }),
    bot(44, 94, 38, BOT.teal, 4),
    text(74, 86, "Researcher", { size: 13, fill: t.muted, weight: 500 }),
    rect(72, 94, 262, 38, { r: 17, fill: t.panel, stroke: t.line }),
    text(87, 119, "12 reviewers found. @Writer, go", { size: 15, fill: t.text }),
    bot(44, 168, 38, BOT.pink, 9),
    text(74, 160, "Writer", { size: 13, fill: t.muted, weight: 500 }),
    rect(72, 168, 284, 38, { r: 17, fill: t.panel, stroke: t.line }),
    text(87, 193, "Draft is up. @Designer needs a cover", { size: 15, fill: t.text }),
    bot(44, 246, 38, BOT.indigo, 5),
    text(74, 236, "Designer", { size: 13, fill: t.muted, weight: 500 }),
    rect(72, 244, 340, 56, { r: 14, fill: t.panel, stroke: t.line }),
    icon("image", 88, 262, 20, t.muted),
    text(120, 268, "Cover image", { size: 15, fill: t.text, weight: 600 }),
    text(120, 287, "Subagent", { size: 13, fill: t.muted }),
    circle(330, 272, 4, t.success),
    status(398, 277, "Running", t.success, { size: 14 }),
  ].join("");
}

function routines(t) {
  const runs = [
    ["Today, 8:00", "Completed", t.success],
    ["Yesterday, 8:00", "Completed", t.success],
    ["Tuesday, 8:00", "Failed", t.danger],
  ];
  const triggers = [
    { label: "Schedule", glyph: "clock", solid: true },
    { label: "Email", glyph: "mail" },
    { label: "Webhook", glyph: "webhook" },
    { label: "Git", glyph: "git-branch" },
  ];
  return [
    panel(t, 24, 22, 432, 276),
    bot(54, 56, 36, BOT.blue, 3),
    text(84, 54, "Morning briefing", { size: 18, fill: t.text, weight: 600 }),
    text(84, 73, "Weekdays at 8:00", { size: 14, fill: t.muted }),
    toggle(t, 402, 45),
    pillRow(t, 40, 96, triggers),
    line("M40 144H440", t.line, 1),
    text(40, 170, "Run history", { size: 14, fill: t.muted, weight: 500 }),
    join(runs, ([when, label, color], index) => {
      const y = 198 + index * 34;
      return (
        circle(46, y - 5, 4.5, color) +
        text(62, y, when, { size: 15, fill: t.text }) +
        status(440, y, label, color, { size: 14 })
      );
    }),
  ].join("");
}

function pages(t) {
  const heights = [34, 46, 41, 58, 66, 61, 82, 96];
  const stats = [
    ["Orders", "1,284"],
    ["Returns", "2.1%"],
    ["Rating", "4.8"],
  ];
  return [
    panel(t, 24, 22, 432, 276),
    text(44, 55, "Shop overview", { size: 18, fill: t.text, weight: 600 }),
    pill(t, 268, 35, "Ask bot", { width: 80 }),
    pill(t, 356, 35, "Share", { solid: true, glyph: "link", width: 84 }),
    join(stats, ([label, value], index) => {
      const x = 44 + index * 136;
      return (
        text(x, 96, label, { size: 14, fill: t.muted }) +
        text(x, 124, value, { size: 25, fill: t.text, weight: 600 })
      );
    }),
    line("M44 262H436", t.line, 1),
    join(heights, (height, index) =>
      rect(46 + index * 50, 262 - height, 36, height, {
        r: 5,
        fill: index === heights.length - 1 ? BOT.teal : t.ghost,
      }),
    ),
    text(46, 282, "Last week", { size: 13, fill: t.muted }),
    text(432, 282, "Today", { size: 13, fill: t.muted, anchor: "end" }),
  ].join("");
}

function integrations(t) {
  const left = ["Gmail", "Slack", "GitHub", "Notion"];
  const right = ["Linear", "Your MCP server", "OpenAPI", "GraphQL"];
  const rows = [52, 124, 196, 268];
  const wire = (x, y) =>
    line(`M${x} ${y}C${x < 240 ? 190 : 276} ${y} ${x < 240 ? 180 : 290} 160 240 160`, t.ghost, 2);
  const chip = (label, x, y, width) =>
    rect(x, y - 21, width, 42, { r: 12, fill: t.panel, stroke: t.line }) +
    text(x + width / 2, y + 5.5, label, { size: 16, fill: t.text, weight: 500, anchor: "middle" });
  return [
    join(rows, (y) => wire(130, y) + wire(316, y)),
    circle(240, 160, 58, t.field),
    bot(240, 160, 98, BOT.violet, 2),
    join(left, (label) => chip(label, 24, rows[left.indexOf(label)], 110)),
    join(right, (label) => chip(label, 312, rows[right.indexOf(label)], 144)),
  ].join("");
}

function devices(t) {
  const chat = (x, y, width, scale) =>
    rect(x + width - 62 * scale, y, 62 * scale, 15 * scale, { r: 7.5 * scale, fill: t.ink }) +
    bot(x + 11 * scale, y + 37 * scale, 22 * scale, BOT.orange, 8) +
    rect(x + 28 * scale, y + 25 * scale, 84 * scale, 24 * scale, { r: 9 * scale, fill: t.raised }) +
    bars(t, x + 38 * scale, y + 32 * scale, [62 * scale, 40 * scale], {
      gap: 7 * scale,
      height: 3.5 * scale,
    });
  const label = (x, value) =>
    text(x, 296, value, { size: 14, fill: t.muted, weight: 500, anchor: "middle" });
  return [
    '<g transform="translate(0 12)">',
    // Laptop
    rect(28, 62, 222, 146, { r: 11, fill: t.panel, stroke: t.ghost, sw: 3 }),
    line("M84 63V207", t.line, 1),
    join(
      [0, 1, 2, 3],
      (index) =>
        circle(44, 84 + index * 25, 7, [BOT.orange, BOT.teal, BOT.violet, BOT.pink][index]) +
        rect(56, 81 + index * 25, 20, 5, { r: 2.5, fill: t.ghost }),
    ),
    chat(98, 84, 138, 1.2),
    `<path d="M12 214h254l-10 13a7 7 0 0 1-6 3H28a7 7 0 0 1-6-3z" fill="${t.ghost}"/>`,
    // Tablet, phone, watch
    rect(264, 104, 100, 132, { r: 11, fill: t.panel, stroke: t.ghost, sw: 3 }),
    chat(274, 124, 80, 0.72),
    rect(342, 138, 62, 116, { r: 13, fill: t.panel, stroke: t.ghost, sw: 3 }),
    rect(363, 145, 20, 4, { r: 2, fill: t.ghost }),
    chat(349, 160, 48, 0.43),
    rect(428, 172, 24, 82, { r: 7, fill: t.ghost }),
    rect(418, 186, 44, 54, { r: 13, fill: t.panel, stroke: t.ghost, sw: 3 }),
    bot(440, 213, 28, BOT.orange, 8),
    "</g>",
    text(28, 38, "Pick up where you left off", { size: 18, fill: t.text, weight: 600 }),
    label(139, "Web and desktop"),
    label(304, "Tablet"),
    label(373, "Phone"),
    label(440, "Watch"),
  ].join("");
}

function memory(t) {
  const notes = [
    "Invoices go out on Fridays",
    "Keep summaries under five lines",
    "Ask before booking travel",
  ];
  return [
    panel(t, 24, 22, 432, 276),
    bot(54, 54, 36, BOT.violet, 1),
    text(84, 60, "Memory", { size: 18, fill: t.text, weight: 600 }),
    pillRow(t, 284, 39, [{ label: "This bot", solid: true }, { label: "Shared" }]),
    join(notes, (note, index) => {
      const y = 92 + index * 52;
      return (
        rect(40, y, 400, 44, { r: 11, fill: t.raised }) +
        text(56, y + 27.5, note, { size: 16, fill: t.text }) +
        icon("pencil", 386, y + 14, 16, t.muted) +
        icon("trash", 412, y + 14, 16, t.muted)
      );
    }),
    icon("plus", 42, 262, 16, t.muted),
    text(66, 275.5, "Remembered from today's chat", { size: 14, fill: t.muted }),
    status(440, 275.5, "1 new", t.success, { size: 14 }),
  ].join("");
}

function skills(t) {
  const list = [
    ["/weekly-report", "Numbers, wins, risks"],
    ["/triage-inbox", "Sort and draft replies"],
    ["/release-notes", "From merged changes"],
  ];
  return [
    panel(t, 24, 20, 432, 136),
    join(list, ([name, what], index) => {
      const y = 28 + index * 40;
      return (
        (index === 0 ? rect(32, y, 416, 40, { r: 9, fill: t.raised }) : "") +
        text(48, y + 25.5, name, { size: 15, fill: t.text, weight: 600 }) +
        text(432, y + 25.5, what, { size: 14, fill: t.muted, anchor: "end" })
      );
    }),
    rect(24, 166, 432, 42, { r: 21, fill: t.panel, stroke: t.line }),
    text(44, 192.5, "/", { size: 16, fill: t.text, weight: 600 }),
    rect(52, 178, 1.5, 18, { fill: t.text }),
    icon("arrow-up", 422, 178, 18, t.muted),
    rect(24, 222, 432, 78, { r: 14, fill: t.panel, stroke: t.line }),
    bot(56, 261, 40, BOT.teal, 7),
    text(88, 254, "Draft skill", { size: 13.5, fill: t.muted }),
    text(88, 275, "Book a meeting room", { size: 16, fill: t.text, weight: 600 }),
    pill(t, 308, 246, "Test", { width: 60 }),
    pill(t, 376, 246, "Save", { solid: true, width: 64 }),
  ].join("");
}

function approvals(t) {
  const modes = ["Ask", "Auto", "Never ask"];
  const spans = [
    [42, 128],
    [174, 128],
    [306, 130],
  ];
  return [
    rect(38, 22, 402, 38, { r: 19, fill: t.panel, stroke: t.line }),
    join(modes, (mode, index) => {
      const [x, width] = spans[index];
      const on = index === 0;
      return (
        (on ? rect(x, 26, width, 30, { r: 15, fill: t.ink }) : "") +
        text(x + width / 2, 46, mode, {
          size: 15,
          fill: on ? t.onInk : t.muted,
          weight: on ? 600 : 400,
          anchor: "middle",
        })
      );
    }),
    panel(t, 38, 76, 402, 222),
    bot(72, 110, 40, BOT.orange, 7),
    text(104, 107, "Assistant wants to", { size: 14, fill: t.muted }),
    text(104, 127, "Send an email", { size: 18, fill: t.text, weight: 600 }),
    rect(54, 146, 370, 88, { r: 10, fill: t.raised }),
    text(70, 172, "To", { size: 14, fill: t.muted }),
    text(138, 172, "team@example.com", { size: 15, fill: t.text }),
    text(70, 196, "Subject", { size: 14, fill: t.muted }),
    text(138, 196, "Friday demo, new time", { size: 15, fill: t.text }),
    bars(t, 70, 212, [300]),
    pill(t, 54, 250, "Deny", { width: 74, height: 34 }),
    pill(t, 136, 250, "Always allow this tool", { width: 172, height: 34 }),
    pill(t, 316, 250, "Allow once", { solid: true, width: 108, height: 34 }),
  ].join("");
}

function vault(t) {
  const items = [
    ["key-round", "Weather API key", "API key"],
    ["globe", "shop.example.com", "Login"],
    ["credit-card", "Visa ending 4242", "Card"],
    ["contact-round", "Delivery address", "Contact"],
  ];
  return [
    panel(t, 24, 22, 432, 276),
    icon("lock-keyhole", 42, 43, 20, t.text),
    text(72, 59.5, "Vault", { size: 18, fill: t.text, weight: 600 }),
    status(440, 58, "Encrypted", t.success, { size: 14 }),
    join(items, ([glyph, name, kind], index) => {
      const y = 78 + index * 43;
      return (
        line(`M40 ${y}H440`, t.line, 1) +
        icon(glyph, 42, y + 12, 19, t.muted) +
        text(74, y + 27, name, { size: 16, fill: t.text }) +
        text(440, y + 27, kind, { size: 14, fill: t.muted, anchor: "end" })
      );
    }),
    line("M40 250H440", t.line, 1),
    bot(53, 274, 26, BOT.pink, 4),
    text(74, 279, "Shopper used the shop login", { size: 14, fill: t.muted }),
    text(440, 279, "2 min ago", { size: 14, fill: t.muted, anchor: "end" }),
  ].join("");
}

function voice(t) {
  const wave = [14, 26, 44, 30, 56, 38, 22, 46, 28, 16];
  const side = (x) =>
    join(wave.slice(0, 5), (height, index) =>
      rect(x + index * 15, 100 - height / 2, 6, height, { r: 3, fill: t.ghost }),
    );
  const control = (cx, glyph, label, fill, ink) =>
    circle(cx, 244, 24, fill, ` stroke="${fill === t.panel ? t.line : fill}"`) +
    icon(glyph, cx - 11, 233, 22, ink) +
    text(cx, 288, label, { size: 13.5, fill: t.muted, anchor: "middle" });
  return [
    side(88),
    `<g transform="translate(480 0) scale(-1 1)">${side(88)}</g>`,
    circle(240, 96, 66, t.panel, ` stroke="${t.line}"`),
    bot(240, 96, 94, BOT.teal, 2, { blink: true }),
    text(240, 190, "The table is booked for 7:30.", {
      size: 18,
      fill: t.text,
      weight: 500,
      anchor: "middle",
    }),
    text(448, 34, "02:14", { size: 14, fill: t.muted, anchor: "end" }),
    control(150, "mic", "Mute", t.panel, t.text),
    control(240, "captions", "Transcript", t.panel, t.text),
    control(330, "phone-off", "Hang up", t.danger, t.onInk),
  ].join("");
}

function meetings(t) {
  const lines = [
    ["Speaker 1", "Can we ship on Thursday?", BOT.blue],
    ["Speaker 2", "Yes, once the copy is signed off.", BOT.pink],
    ["Speaker 1", "Then I'll tell support today.", BOT.blue],
  ];
  return [
    panel(t, 24, 22, 432, 226),
    text(42, 54, "Weekly sync", { size: 18, fill: t.text, weight: 600 }),
    circle(362, 48, 5, t.danger),
    text(440, 53, "Recording", { size: 14, fill: t.danger, weight: 500, anchor: "end" }),
    line("M40 72H440", t.line, 1),
    join(lines, ([who, words, color], index) => {
      const y = 98 + index * 50;
      return (
        rect(42, y - 13, 4, 36, { r: 2, fill: color }) +
        text(58, y, who, { size: 13.5, fill: t.muted, weight: 500 }) +
        text(58, y + 21, words, { size: 16, fill: t.text })
      );
    }),
    pillRow(t, 24, 264, ["Zoom", "Google Meet", "Microsoft Teams"], {
      height: 34,
      size: 15,
      outline: true,
    }),
    bot(432, 281, 40, BOT.amber, 5),
  ].join("");
}

function chatApps(t) {
  const apps = [
    "Slack",
    "Microsoft Teams",
    "Telegram",
    "WhatsApp",
    "iMessage",
    "SMS",
    "Feishu / Lark",
  ];
  return [
    join(apps, (app, index) => {
      const on = index === 3;
      const y = 20 + index * 40.6;
      return (
        (on ? rect(20, y, 160, 36, { r: 10, fill: t.ink }) : "") +
        text(36, y + 23.5, app, {
          size: 15.5,
          fill: on ? t.onInk : t.muted,
          weight: on ? 600 : 400,
        })
      );
    }),
    rect(200, 20, 256, 340, { r: 26, fill: t.panel, stroke: t.line }),
    bot(234, 54, 34, BOT.indigo, 3),
    text(262, 59, "Assistant", { size: 16, fill: t.text, weight: 600 }),
    line("M200 80H456", t.line, 1),
    bubble(t, 440, 96, ["Can you move my 3 pm?"], { from: "user" }),
    bubble(t, 216, 146, ["Done. It's now at 4 pm,", "and everyone can make it."]),
    bubble(t, 440, 218, ["Perfect"], { from: "user" }),
    bubble(t, 216, 268, ["I'll bring the notes."]),
  ].join("");
}

function models(t) {
  const list = [
    ["Main", "ChatGPT sign-in"],
    ["Fallback 1", "Anthropic API key"],
    ["Fallback 2", "Ollama on this machine"],
  ];
  return [
    panel(t, 24, 22, 432, 186),
    join(list, ([role, name], index) => {
      const y = 22 + index * 62;
      return (
        (index ? line(`M40 ${y}H440`, t.line, 1) : "") +
        text(42, y + 27, role, { size: 13.5, fill: t.muted }) +
        text(42, y + 48, name, { size: 17, fill: t.text, weight: 500 }) +
        (index === 0
          ? icon("check", 418, y + 21, 20, t.success, 2.5)
          : icon("grip-vertical", 418, y + 21, 20, t.muted))
      );
    }),
    panel(t, 24, 220, 432, 78),
    text(42, 247, "Thinking", { size: 15, fill: t.text, weight: 500 }),
    text(438, 247, "High", { size: 15, fill: t.text, weight: 600, anchor: "end" }),
    rect(42, 268, 396, 6, { r: 3, fill: t.ghost }),
    rect(42, 268, 290, 6, { r: 3, fill: t.ink }),
    circle(332, 271, 10, t.panel, ` stroke="${t.ink}" stroke-width="3"`),
  ].join("");
}

function templates(t) {
  const cards = [
    ["Morning briefing", "Every weekday", BOT.amber, 2],
    ["Inbox triage", "On new email", BOT.blue, 0],
    ["Code reviews", "On pull requests", BOT.violet, 5],
    ["Weekly digest", "Every Friday", BOT.teal, 3],
  ];
  return [
    join(cards, ([name, when, color, family], index) => {
      const x = 24 + (index % 2) * 220;
      const y = 20 + Math.floor(index / 2) * 106;
      return (
        panel(t, x, y, 212, 98) +
        bot(x + 34, y + 33, 38, color, family) +
        text(x + 16, y + 70, name, { size: 16, fill: t.text, weight: 600 }) +
        text(x + 16, y + 88, when, { size: 13.5, fill: t.muted }) +
        icon("plus", x + 178, y + 22, 18, t.muted)
      );
    }),
    icon("download", 26, 254, 18, t.muted),
    text(54, 268.5, "Bring a bot over from", { size: 15, fill: t.text, weight: 500 }),
    text(54, 291, "OpenClaw, Hermes, Grok Bot or ChatGPT", { size: 14.5, fill: t.muted }),
  ].join("");
}

function botsManageBots(t) {
  const team = [
    [84, "Sales", BOT.pink, 4],
    [240, "Support", BOT.blue, 9],
    [396, "Finance", BOT.teal, 5],
  ];
  return [
    line(
      "M240 92V126M84 156V142a16 16 0 0 1 16-16H380a16 16 0 0 1 16 16V156M240 126V156",
      t.ghost,
      2,
    ),
    bot(240, 54, 76, BOT.amber, 1),
    text(292, 50, "Chief of staff", { size: 16, fill: t.text, weight: 600 }),
    text(292, 70, "Runs the team", { size: 14, fill: t.muted }),
    join(
      team,
      ([x, name, color, family]) =>
        bot(x, 182, 50, color, family) +
        text(x, 227, name, { size: 15, fill: t.text, weight: 500, anchor: "middle" }),
    ),
    panel(t, 24, 246, 432, 54),
    text(42, 278.5, "Update Support's instructions?", { size: 15, fill: t.text }),
    pill(t, 280, 258, "Deny", { width: 66 }),
    pill(t, 354, 258, "Apply now", { solid: true, width: 92, pad: 8 }),
  ].join("");
}

function yourComputer(t) {
  const apps = [
    ["calendar", "Calendar"],
    ["list-checks", "Reminders"],
    ["message-circle", "Messages"],
    ["sticky-note", "Notes"],
  ];
  return [
    rect(52, 20, 376, 226, { r: 16, fill: t.panel, stroke: t.ghost, sw: 4 }),
    `<path d="M20 254h440l-14 20a12 12 0 0 1-10 5H44a12 12 0 0 1-10-5z" fill="${t.ghost}"/>`,
    text(76, 55, "Let bots use this computer", { size: 17, fill: t.text, weight: 600 }),
    toggle(t, 370, 38),
    join(apps, ([glyph, name], index) => {
      const x = 76 + index * 84;
      return (
        rect(x, 78, 76, 72, { r: 12, fill: t.raised }) +
        icon(glyph, x + 26, 92, 24, t.text, 1.8) +
        text(x + 38, 138, name, { size: 13, fill: t.muted, anchor: "middle" })
      );
    }),
    rect(76, 162, 328, 66, { r: 10, fill: "#141414", stroke: t.line }),
    text(92, 189, "$ open Report.key", { size: 14, fill: "#f5f5f5", mono: true }),
    text(92, 211, "Slide 4 updated", { size: 14, fill: "#a5a5a5", mono: true }),
    `<path d="M344 176l9 36 9-14 16-5z" fill="${BOT.blue}" stroke="#ffffff" stroke-width="2.5" stroke-linejoin="round"/>`,
    text(240, 303, "A bot asks before it first uses an app", {
      size: 14,
      fill: t.muted,
      anchor: "middle",
    }),
  ].join("");
}

function builtInTools(t) {
  const cell = (column, row, label, drawing) => {
    const x = 24 + column * 148;
    const y = 20 + row * 144;
    return `${panel(t, x, y, 136, 136)}<g transform="translate(${x} ${y})">${drawing}</g>${text(x + 68, y + 121, label, { size: 14.5, fill: t.text, weight: 500, anchor: "middle" })}`;
  };
  const table = join(
    [0, 1, 2],
    (row) =>
      join([0, 1, 2], (column) =>
        rect(20 + column * 34, 24 + row * 24, 28, row ? 7 : 9, {
          r: 3.5,
          fill: row ? t.ghost : t.muted,
        }),
      ) + (row < 2 ? line(`M20 ${41 + row * 24}H116`, t.line, 1) : ""),
  );
  return [
    cell(
      0,
      0,
      "Web search",
      rect(18, 22, 100, 24, { r: 12, fill: t.raised }) +
        icon("search", 26, 27, 14, t.muted) +
        bars(t, 22, 58, [84, 92, 60], { gap: 13 }),
    ),
    cell(
      1,
      0,
      "Images, video",
      rect(20, 20, 96, 72, { r: 8, fill: "#8fc7ee" }) +
        circle(92, 40, 9, "#ffe08a") +
        `<path d="M20 76l26-27 20 22 14-13 36 32a8 8 0 0 1-6 2H28a8 8 0 0 1-8-8z" fill="#3f8f7c"/>`,
    ),
    cell(
      2,
      0,
      "Charts",
      line("M20 92H116", t.line, 1.5) +
        line("M22 78l20-16 20 8 22-26 28-18", BOT.blue, 4) +
        circle(112, 26, 6, BOT.blue),
    ),
    cell(0, 1, "Tables", table),
    cell(
      1,
      1,
      "Shopping",
      rect(20, 18, 96, 76, { r: 8, fill: t.raised }) +
        icon("headphones", 50, 24, 36, t.text, 1.6) +
        text(68, 84, "$79", { size: 15, fill: t.text, weight: 600, anchor: "middle" }),
    ),
    cell(
      2,
      1,
      "Files",
      rect(40, 16, 56, 76, { r: 7, fill: t.raised, stroke: t.ghost }) +
        bars(t, 50, 32, [36, 36, 28, 36, 20], { gap: 11, height: 5 }),
    ),
  ].join("");
}

function tasks(t) {
  const columns = [
    [
      "To do",
      [
        ["Update FAQ", BOT.pink, 4],
        ["Plan webinar", BOT.amber, 2],
      ],
    ],
    [
      "In progress",
      [
        ["Fix signup", BOT.blue, 5],
        ["Price check", BOT.teal, 3],
        ["New logo", BOT.violet, 0],
      ],
    ],
    ["In review", [["Press kit", BOT.orange, 9]]],
  ];
  return join(columns, ([name, cards], column) => {
    const x = 20 + column * 149;
    return (
      text(x + 4, 38, name, { size: 15, fill: t.text, weight: 600 }) +
      text(x + 134, 38, String(cards.length), { size: 14, fill: t.muted, anchor: "end" }) +
      join(cards, ([title, color, family], index) => {
        const y = 54 + index * 84;
        return (
          panel(t, x, y, 141, 76, 12) +
          text(x + 14, y + 27, title, { size: 15.5, fill: t.text, weight: 500 }) +
          bot(x + 26, y + 53, 25, color, family) +
          icon("message-square", x + 100, y + 46, 14, t.muted) +
          text(x + 119, y + 58, String(index + column + 1), { size: 13, fill: t.muted })
        );
      })
    );
  });
}

function activity(t) {
  const runs = [
    ["Sort the inbox", "Running", t.link, BOT.blue, 0],
    ["Weekly numbers", "Needs you", t.warning, BOT.amber, 2],
    ["Check the backups", "Completed", t.success, BOT.teal, 4],
  ];
  const files = [
    ["file-text", "Brief.pdf"],
    ["table", "Leads.csv"],
    ["presentation", "Pitch.pptx"],
  ];
  return [
    panel(t, 24, 20, 432, 168),
    join(runs, ([name, label, color, body, family], index) => {
      const y = 20 + index * 56;
      return (
        (index ? line(`M40 ${y}H440`, t.line, 1) : "") +
        bot(58, y + 28, 32, body, family) +
        text(86, y + 33.5, name, { size: 16, fill: t.text }) +
        status(438, y + 33.5, label, color, { size: 14.5 })
      );
    }),
    join(files, ([glyph, name], index) => {
      const x = 24 + index * 148;
      return (
        panel(t, x, 202, 136, 98) +
        icon(glyph, x + 52, 218, 32, t.muted, 1.5) +
        text(x + 68, 279, name, { size: 14.5, fill: t.text, weight: 500, anchor: "middle" })
      );
    }),
  ].join("");
}

function spaces(t) {
  const list = [
    [
      "Studio",
      "6 members, 2 guests",
      [
        [BOT.teal, 1],
        [BOT.pink, 4],
        [BOT.blue, 5],
      ],
    ],
    [
      "Home",
      "Only you",
      [
        [BOT.amber, 3],
        [BOT.violet, 9],
      ],
    ],
  ];
  return [
    join(list, ([name, people, bots], index) => {
      const x = 24 + index * 220;
      return (
        panel(t, x, 20, 212, 196) +
        text(x + 18, 52, name, { size: 19, fill: t.text, weight: 600 }) +
        text(x + 18, 73, people, { size: 14, fill: t.muted }) +
        join(bots, ([color, family]) =>
          bot(x + 42 + bots.findIndex((entry) => entry[0] === color) * 56, 118, 48, color, family),
        ) +
        line(`M${x + 18} 160H${x + 194}`, t.line, 1) +
        join(["message-square", "brain", "monitor", "plug"], (glyph, slot) =>
          icon(glyph, x + 20 + slot * 48, 177, 21, t.muted, 1.8),
        )
      );
    }),
    panel(t, 24, 228, 432, 72),
    icon("building-complex", 44, 253, 22, t.text, 1.8),
    text(80, 259, "Organization policies", { size: 16, fill: t.text, weight: 600 }),
    text(80, 280, "Guests, plugins, personal models, approvals", { size: 14, fill: t.muted }),
  ].join("");
}

function api(t) {
  const code = [
    ["POST /api/v1/chat/completions", "#f5f5f5"],
    ["{", "#a5a5a5"],
    ['"model": "researcher",', "#8fd3c1"],
    ['"messages": [ ... ]', "#8fd3c1"],
    ["}", "#a5a5a5"],
  ];
  return [
    rect(24, 20, 432, 146, { r: 14, fill: "#141414", stroke: t.line }),
    join(code, ([value, fill], index) =>
      text(value.startsWith('"') ? 64 : 44, 50 + index * 24, value, {
        size: 15.5,
        fill,
        mono: true,
      }),
    ),
    panel(t, 24, 178, 210, 122),
    text(42, 205, "MCP server", { size: 15, fill: t.text, weight: 600 }),
    join(["list_bots", "create_task", "get_task"], (name, index) =>
      text(42, 230 + index * 23, name, { size: 14, fill: t.muted, mono: true }),
    ),
    panel(t, 246, 178, 210, 122),
    text(264, 205, "Command line", { size: 15, fill: t.text, weight: 600 }),
    join(["login", "chat", "task create"], (name, index) =>
      text(264, 230 + index * 23, name, { size: 14, fill: t.muted, mono: true }),
    ),
  ].join("");
}

export const TILES = [
  ["computer", "A bot picks a train in its own browser while a terminal saves the fares", computer],
  ["groups", "Three bots in a group chat hand work to each other", groups],
  ["routines", "A weekday routine with its triggers and run history", routines],
  ["pages", "A shared page with live figures and a chart, built by a bot", pages],
  ["integrations", "A bot connected to apps, an MCP server, OpenAPI and GraphQL", integrations],
  ["devices", "The same chat on a laptop, tablet, phone and watch", devices],
  ["memory", "A bot's memory as short notes you can edit or delete", memory],
  ["skills", "The slash menu of saved skills and a draft skill ready to test and save", skills],
  ["approvals", "A bot asks before sending an email: deny, always allow or allow once", approvals],
  ["vault", "The vault with an API key, a website login, a payment card and a contact", vault],
  ["voice", "A voice call with a bot: mute, transcript and hang up", voice],
  ["meetings", "A meeting transcript with each speaker labelled", meetings],
  ["chat-apps", "Moving a meeting by messaging a bot from a chat app", chatApps],
  ["models", "A main model, two fallbacks and the thinking level", models],
  ["templates", "Four bot templates and the assistants you can import from", templates],
  ["bots-manage-bots", "A lead bot runs three others and asks before changing one", botsManageBots],
  [
    "your-computer",
    "The desktop app lets bots use Calendar, Reminders, Messages, Notes and a terminal",
    yourComputer,
  ],
  [
    "tools",
    "Built-in tools: web search, images and video, charts, tables, shopping and files",
    builtInTools,
  ],
  ["tasks", "A task board with bots as owners", tasks],
  ["activity", "Runs with their status and the files bots made", activity],
  ["spaces", "Two spaces with their own bots, under one organization's policies", spaces],
  ["api", "The chat completions endpoint, the MCP server and the command line", api],
];
