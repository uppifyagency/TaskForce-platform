import { loadBotRole } from "@rakazo/adapters";
import type {
  Actor,
  BotDeliveries,
  DeliveryKind,
  DeliveryTotal,
  MarketingSummary,
  RecentDelivery,
} from "@rakazo/contracts";
import { resolveBotAvatarSet, shiftMonth } from "@rakazo/contracts";
import { isRecord, wallClock, zonedDateTime } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { HIDDEN_ARTIFACT_MIME_TYPES, MIGRATED_BOARD_COLLECTION_KIND, Prisma } from "@rakazo/db";
import { ACTIVITY_HIDDEN_TRIGGERS } from "../threads/runs.js";
import { slotPage } from "./pages.js";

const RECENT_LIMIT = 10;

type Month = { start: Date; end: Date; previousStart: Date };

function monthBounds(month: string, timezone: string): Month {
  const startOf = (value: string) => zonedDateTime(`${value}-01T00:00`, timezone) as Date;
  return {
    start: startOf(month),
    end: startOf(shiftMonth(month, 1)),
    previousStart: startOf(shiftMonth(month, -1)),
  };
}

type CountRow = { botId: string | null; total: boolean; count: number; previous: number };

/**
 * Per bot, how many things of one kind it delivered in the month and in the month before, plus a
 * total row. A page or file counts once however often it was saved, so the total is its own count:
 * a file two bots each saved a version of is one file.
 */
function countDeliveries(
  prisma: PrismaClient,
  actor: Actor,
  kind: Exclude<DeliveryKind, "ticket">,
  { start, end, previousStart }: Month,
): Promise<CountRow[]> {
  const counts = (thing: Prisma.Sql, at: Prisma.Sql, botId: Prisma.Sql) => Prisma.sql`
    ${botId} AS "botId", GROUPING(${botId}) = 1 AS "total",
    COUNT(DISTINCT ${thing}) FILTER (WHERE ${at} >= ${start})::int AS "count",
    COUNT(DISTINCT ${thing}) FILTER (WHERE ${at} < ${start})::int AS "previous"`;
  switch (kind) {
    // Pages a bot saved in the month; pages are the caller's own, as the pages list shows them.
    case "page":
      return prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT ${counts(Prisma.sql`p.id`, Prisma.sql`v."createdAt"`, Prisma.sql`p."botId"`)}
        FROM "page_versions" v JOIN "pages" p ON p.id = v."pageId"
        WHERE p."spaceId" = ${actor.spaceId} AND p."userId" = ${actor.userId}
          AND p."botId" IS NOT NULL
          AND v."createdAt" >= ${previousStart} AND v."createdAt" < ${end}
        GROUP BY GROUPING SETS ((p."botId"), ())`);
    // Files a run attached, one per family of versions, as the Space's artifacts list shows them.
    case "file":
      return prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT ${counts(Prisma.sql`COALESCE("rootArtifactId", id)`, Prisma.sql`"createdAt"`, Prisma.sql`"botId"`)}
        FROM "artifacts"
        WHERE "spaceId" = ${actor.spaceId} AND "botId" IS NOT NULL AND "runId" IS NOT NULL
          AND "mimeType" NOT IN (${Prisma.join(HIDDEN_ARTIFACT_MIME_TYPES)})
          AND "createdAt" >= ${previousStart} AND "createdAt" < ${end}
        GROUP BY GROUPING SETS (("botId"), ())`);
    // The caller's own runs, as Activity lists them: a teammate's chats in a shared Space stay theirs.
    case "run":
      return prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT ${counts(Prisma.sql`id`, Prisma.sql`"completedAt"`, Prisma.sql`"botId"`)}
        FROM "runs"
        WHERE "spaceId" = ${actor.spaceId} AND "userId" = ${actor.userId} AND status = 'completed'
          AND trigger NOT IN (${Prisma.join([...ACTIVITY_HIDDEN_TRIGGERS])})
          AND "completedAt" >= ${previousStart} AND "completedAt" < ${end}
        GROUP BY GROUPING SETS (("botId"), ())`);
  }
}

type DoneTicket = Extract<RecentDelivery, { kind: "ticket" }>;

/**
 * Finished tickets on the Space's board, newest first; undefined without a board. The board is a
 * collection whose values are sealed, so status and assignee are read here and not in SQL. It
 * keeps no completion date, so a finished ticket counts when it was last changed.
 */
async function doneTickets(
  prisma: PrismaClient,
  actor: Actor,
  { end, previousStart }: Month,
): Promise<DoneTicket[] | undefined> {
  const board = await prisma.collection.findFirst({
    where: {
      spaceId: actor.spaceId,
      kind: MIGRATED_BOARD_COLLECTION_KIND,
      memberUserId: null,
      archivedAt: null,
    },
    select: { id: true },
  });
  if (!board) return undefined;
  const [records, bots] = await Promise.all([
    prisma.collectionRecord.findMany({
      where: {
        collectionId: board.id,
        spaceId: actor.spaceId,
        archivedAt: null,
        updatedAt: { gte: previousStart, lt: end },
      },
      select: { id: true, values: true, updatedAt: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    }),
    prisma.bot.findMany({
      where: { spaceId: actor.spaceId },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  return records.flatMap((record) => {
    const { status, title, assignee } = isRecord(record.values) ? record.values : {};
    const bot = bots.find((candidate) => candidate.name === assignee);
    if (status !== "done" || !bot) return [];
    return [
      {
        kind: "ticket" as const,
        id: record.id,
        collectionId: board.id,
        title: String(title ?? ""),
        botId: bot.id,
        at: record.updatedAt.toISOString(),
      },
    ];
  });
}

function countTickets(tickets: DoneTicket[], { start }: Month): CountRow[] {
  const total: CountRow = { botId: null, total: true, count: 0, previous: 0 };
  const perBot = new Map<string, CountRow>();
  for (const { botId, at } of tickets) {
    const row = perBot.get(botId) ?? { botId, total: false, count: 0, previous: 0 };
    perBot.set(botId, row);
    const month = new Date(at) >= start ? "count" : "previous";
    row[month] += 1;
    total[month] += 1;
  }
  return [...perBot.values(), total];
}

type RecentRow = { id: string; title: string; botId: string; groupId: string | null; at: Date };

/** Each page and file once, at its latest delivery in the month, with the finished tickets. */
async function recentDeliveries(
  prisma: PrismaClient,
  actor: Actor,
  { start, end }: Month,
  tickets: DoneTicket[],
): Promise<RecentDelivery[]> {
  const take = RECENT_LIMIT;
  const [pages, files] = await Promise.all([
    prisma.$queryRaw<RecentRow[]>(Prisma.sql`
      SELECT p.id, p.title, p."botId", p."groupId", MAX(v."createdAt") AS "at"
      FROM "page_versions" v JOIN "pages" p ON p.id = v."pageId"
      WHERE p."spaceId" = ${actor.spaceId} AND p."userId" = ${actor.userId}
        AND p."botId" IS NOT NULL
        AND v."createdAt" >= ${start} AND v."createdAt" < ${end}
      GROUP BY p.id
      ORDER BY "at" DESC, p.id DESC
      LIMIT ${take}`),
    prisma.$queryRaw<RecentRow[]>(Prisma.sql`
      SELECT * FROM (
        SELECT DISTINCT ON (COALESCE("rootArtifactId", id))
          COALESCE("rootArtifactId", id) AS id, name AS title, "botId", "groupId", "createdAt" AS "at"
        FROM "artifacts"
        WHERE "spaceId" = ${actor.spaceId} AND "botId" IS NOT NULL AND "runId" IS NOT NULL
          AND "mimeType" NOT IN (${Prisma.join(HIDDEN_ARTIFACT_MIME_TYPES)})
          AND "createdAt" >= ${start} AND "createdAt" < ${end}
        ORDER BY COALESCE("rootArtifactId", id), "createdAt" DESC, version DESC
      ) latest
      ORDER BY "at" DESC, id DESC
      LIMIT ${take}`),
  ]);
  const items: RecentDelivery[] = [
    ...pages.map((page) => ({
      kind: "page" as const,
      id: page.id,
      title: page.title,
      botId: page.botId,
      groupId: page.groupId,
      at: page.at.toISOString(),
    })),
    ...files.map((file) => ({
      kind: "file" as const,
      id: file.id,
      title: file.title,
      botId: file.botId,
      at: file.at.toISOString(),
    })),
    ...tickets.filter((ticket) => new Date(ticket.at) >= start),
  ];
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, RECENT_LIMIT);
}

async function botRows(
  prisma: PrismaClient,
  spaceId: string,
  counted: Map<string, Partial<Record<DeliveryKind, number>>>,
): Promise<BotDeliveries[]> {
  const bots = await prisma.bot.findMany({
    // An archived bot's chat no longer opens; its deliveries still count in the totals.
    where: { spaceId, id: { in: [...counted.keys()] }, archivedAt: null },
    select: { id: true, spaceId: true, spawnKey: true, name: true, color: true, avatarSet: true },
  });
  const rows = await Promise.all(
    bots.map(async (bot) => ({
      botId: bot.id,
      name: bot.name,
      color: bot.color,
      avatarSet: resolveBotAvatarSet(bot.avatarSet),
      role: (await loadBotRole(prisma, bot))?.title ?? null,
      counts: counted.get(bot.id) ?? {},
    })),
  );
  const total = (row: BotDeliveries) =>
    Object.values(row.counts).reduce((sum, count) => sum + count, 0);
  return rows.sort((a, b) => total(b) - total(a) || a.name.localeCompare(b.name));
}

/** The month asked for, read in the person's timezone; a month still to come reads as this one. */
export async function pickedMonth(
  prisma: PrismaClient,
  actor: Actor,
  input: { month?: string },
): Promise<{ month: string; currentMonth: string; timezone: string }> {
  const user = await prisma.user.findUnique({
    where: { id: actor.userId },
    select: { timezone: true },
  });
  const timezone = user?.timezone ?? "UTC";
  const currentMonth = wallClock(new Date(), timezone).slice(0, 7);
  const month = input.month && input.month < currentMonth ? input.month : currentMonth;
  return { month, currentMonth, timezone };
}

export async function marketingSummary(
  prisma: PrismaClient,
  actor: Actor,
  input: { month?: string },
): Promise<MarketingSummary> {
  const { month, currentMonth, timezone } = await pickedMonth(prisma, actor, input);
  const bounds = monthBounds(month, timezone);
  const tickets = await doneTickets(prisma, actor, bounds);
  const kinds: DeliveryKind[] = tickets
    ? ["page", "file", "ticket", "run"]
    : ["page", "file", "run"];
  const [counted, recent, page] = await Promise.all([
    Promise.all(
      kinds.map((kind) =>
        kind === "ticket"
          ? countTickets(tickets ?? [], bounds)
          : countDeliveries(prisma, actor, kind, bounds),
      ),
    ),
    recentDeliveries(prisma, actor, bounds, tickets ?? []),
    slotPage(prisma, actor, "marketing"),
  ]);
  const perBot = new Map<string, Partial<Record<DeliveryKind, number>>>();
  const totals: DeliveryTotal[] = kinds.map((kind, index) => {
    const rows = counted[index] ?? [];
    for (const row of rows) {
      if (row.total || !row.botId || row.count === 0) continue;
      perBot.set(row.botId, { ...perBot.get(row.botId), [kind]: row.count });
    }
    const total = rows.find((row) => row.total);
    return { kind, count: total?.count ?? 0, previous: total?.previous ?? 0 };
  });
  return {
    month,
    currentMonth,
    deliveries: { totals, bots: await botRows(prisma, actor.spaceId, perBot), recent },
    page,
  };
}
