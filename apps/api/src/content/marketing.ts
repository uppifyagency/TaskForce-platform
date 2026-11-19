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
import { wallClock, zonedDateTime } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { HIDDEN_ARTIFACT_MIME_TYPES, Prisma } from "@rakazo/db";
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

type CountRow = { botId: string; count: number; previous: number };

/** Per bot, what it delivered of one kind in the month and in the month before. */
function countDeliveries(
  prisma: PrismaClient,
  actor: Actor,
  kind: DeliveryKind,
  { start, end, previousStart }: Month,
): Promise<CountRow[]> {
  const counts = (at: Prisma.Sql) => Prisma.sql`
    COUNT(*) FILTER (WHERE ${at} >= ${start})::int AS "count",
    COUNT(*) FILTER (WHERE ${at} < ${start})::int AS "previous"`;
  switch (kind) {
    // Each save of a page is a delivery; pages are the caller's own, as the pages list shows them.
    case "page":
      return prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT p."botId", ${counts(Prisma.sql`v."createdAt"`)}
        FROM "page_versions" v JOIN "pages" p ON p.id = v."pageId"
        WHERE p."spaceId" = ${actor.spaceId} AND p."userId" = ${actor.userId}
          AND p."botId" IS NOT NULL
          AND v."createdAt" >= ${previousStart} AND v."createdAt" < ${end}
        GROUP BY p."botId"`);
    // Files a run attached, every version, as the Space's artifacts list shows them.
    case "file":
      return prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT "botId", ${counts(Prisma.sql`"createdAt"`)}
        FROM "artifacts"
        WHERE "spaceId" = ${actor.spaceId} AND "botId" IS NOT NULL AND "runId" IS NOT NULL
          AND "mimeType" NOT IN (${Prisma.join(HIDDEN_ARTIFACT_MIME_TYPES)})
          AND "createdAt" >= ${previousStart} AND "createdAt" < ${end}
        GROUP BY "botId"`);
    case "ticket":
      return prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT "assigneeBotId" AS "botId", ${counts(Prisma.sql`"completedAt"`)}
        FROM "tickets"
        WHERE "spaceId" = ${actor.spaceId} AND "assigneeBotId" IS NOT NULL AND status = 'done'
          AND "completedAt" >= ${previousStart} AND "completedAt" < ${end}
        GROUP BY "assigneeBotId"`);
    // The caller's own runs: a teammate's chats in a shared Space stay theirs.
    case "run":
      return prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT "botId", ${counts(Prisma.sql`"completedAt"`)}
        FROM "runs"
        WHERE "spaceId" = ${actor.spaceId} AND "userId" = ${actor.userId} AND status = 'completed'
          AND "completedAt" >= ${previousStart} AND "completedAt" < ${end}
        GROUP BY "botId"`);
  }
}

async function recentDeliveries(
  prisma: PrismaClient,
  actor: Actor,
  { start, end }: Month,
  withTickets: boolean,
): Promise<RecentDelivery[]> {
  const take = RECENT_LIMIT;
  const [pages, files, tickets] = await Promise.all([
    prisma.page.findMany({
      where: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        botId: { not: null },
        versions: { some: { createdAt: { gte: start, lt: end } } },
      },
      select: { id: true, title: true, botId: true, groupId: true, updatedAt: true },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take,
    }),
    prisma.artifact.findMany({
      where: {
        spaceId: actor.spaceId,
        botId: { not: null },
        runId: { not: null },
        mimeType: { notIn: HIDDEN_ARTIFACT_MIME_TYPES },
        createdAt: { gte: start, lt: end },
      },
      select: { id: true, rootArtifactId: true, name: true, botId: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
    }),
    withTickets
      ? prisma.ticket.findMany({
          where: {
            spaceId: actor.spaceId,
            assigneeBotId: { not: null },
            status: "done",
            completedAt: { gte: start, lt: end },
          },
          select: { id: true, title: true, assigneeBotId: true, completedAt: true },
          orderBy: [{ completedAt: "desc" }, { id: "desc" }],
          take,
        })
      : [],
  ]);
  const items: RecentDelivery[] = [
    ...pages.flatMap((page) =>
      page.botId
        ? [
            {
              kind: "page" as const,
              id: page.id,
              title: page.title,
              botId: page.botId,
              groupId: page.groupId,
              at: page.updatedAt.toISOString(),
            },
          ]
        : [],
    ),
    ...files.flatMap((file) =>
      file.botId
        ? [
            {
              kind: "file" as const,
              id: file.rootArtifactId ?? file.id,
              title: file.name,
              botId: file.botId,
              at: file.createdAt.toISOString(),
            },
          ]
        : [],
    ),
    ...tickets.flatMap((ticket) =>
      ticket.assigneeBotId && ticket.completedAt
        ? [
            {
              kind: "ticket" as const,
              id: ticket.id,
              title: ticket.title,
              botId: ticket.assigneeBotId,
              at: ticket.completedAt.toISOString(),
            },
          ]
        : [],
    ),
  ];
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, RECENT_LIMIT);
}

async function botRows(
  prisma: PrismaClient,
  spaceId: string,
  counted: Map<string, Partial<Record<DeliveryKind, number>>>,
): Promise<BotDeliveries[]> {
  const bots = await prisma.bot.findMany({
    where: { spaceId, id: { in: [...counted.keys()] } },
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

export async function marketingSummary(
  deps: { prisma: PrismaClient; boardEnabled: () => Promise<boolean> },
  actor: Actor,
  input: { month?: string },
): Promise<MarketingSummary> {
  const { prisma } = deps;
  const user = await prisma.user.findUnique({
    where: { id: actor.userId },
    select: { timezone: true },
  });
  const timezone = user?.timezone ?? "UTC";
  const currentMonth = wallClock(new Date(), timezone).slice(0, 7);
  // A month still to come has nothing in it yet; it reads as the current one.
  const month = input.month && input.month < currentMonth ? input.month : currentMonth;
  const bounds = monthBounds(month, timezone);
  const withTickets = await deps.boardEnabled();
  const kinds: DeliveryKind[] = withTickets
    ? ["page", "file", "ticket", "run"]
    : ["page", "file", "run"];
  const [counted, recent, page] = await Promise.all([
    Promise.all(kinds.map((kind) => countDeliveries(prisma, actor, kind, bounds))),
    recentDeliveries(prisma, actor, bounds, withTickets),
    slotPage(prisma, actor, "marketing"),
  ]);
  const perBot = new Map<string, Partial<Record<DeliveryKind, number>>>();
  const totals: DeliveryTotal[] = kinds.map((kind, index) => {
    const rows = counted[index] ?? [];
    for (const row of rows) {
      if (row.count === 0) continue;
      perBot.set(row.botId, { ...perBot.get(row.botId), [kind]: row.count });
    }
    return {
      kind,
      count: rows.reduce((sum, row) => sum + row.count, 0),
      previous: rows.reduce((sum, row) => sum + row.previous, 0),
    };
  });
  return {
    month,
    currentMonth,
    deliveries: { totals, bots: await botRows(prisma, actor.spaceId, perBot), recent },
    page,
  };
}
