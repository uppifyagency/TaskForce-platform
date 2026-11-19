import { randomUUID } from "node:crypto";
import { onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import type { Actor, MarketingMetrics, MarketingSummary } from "@rakazo/contracts";
import { STEP_SCREENSHOT_MIME_TYPES } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { asSystem, createDb, createRepos, runAsTenant } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import { handleRpcError } from "../rpc-errors.js";

const describePostgres =
  process.env.VERIFY_DATABASE && process.env.DATABASE_URL ? describe : describe.skip;

// A month long past, so "the current month" never clamps it and nothing else lands in it.
const MONTH = "2025-06";
const IN_MONTH = new Date("2025-06-15T12:00:00Z");
const MONTH_BEFORE = new Date("2025-05-20T12:00:00Z");
const MONTH_AFTER = new Date("2025-07-02T12:00:00Z");

// Apps the provider reports connected for the person, whatever Space they connected them from.
const connectedAtProvider = new Set<string>();
const appsProvider = {
  describe: () => ({ id: "apps" }),
  catalog: async () =>
    ["metaads", "hubspot"].map((slug) => ({
      connectorId: "apps",
      slug,
      name: slug,
      logo: null,
      connected: connectedAtProvider.has(slug),
      noAuth: false,
    })),
};

describePostgres("marketing summary (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;
  let system: PrismaClient;
  const users: string[] = [];

  async function person(name: string): Promise<Actor> {
    const id = `marketing-${name}-${randomUUID()}`;
    users.push(id);
    const createdAt = new Date();
    await system.user.create({
      data: { id, name, email: `${id}@example.test`, emailVerified: true },
    });
    await system.organization.create({ data: { id, name: "Personal", slug: id, createdAt } });
    await system.member.create({
      data: { id: `m-${id}`, organizationId: id, userId: id, role: "owner", createdAt },
    });
    await system.space.create({
      data: { id, organizationId: id, name: "Personal", isDefault: true, createdByUserId: id },
    });
    await system.spaceMember.create({
      data: {
        id: `sm-${id}`,
        spaceId: id,
        organizationId: id,
        userId: id,
        role: "owner",
        createdAt,
      },
    });
    return { userId: id, spaceId: id, email: `${id}@example.test`, isDeploymentOwner: false };
  }

  function handlerWith(deploymentLabs: string[]) {
    const deps = {
      prisma,
      env: {
        agentRuntime: "scripted",
        defaultProvider: "fake",
        defaultModel: "fake-model",
        webOrigin: "https://app.example.test",
        screenProxySecret: "fake-test-secret",
        sandboxProvider: "fake",
        deploymentLabs,
      },
      connectors: { managedProviders: () => [appsProvider] },
      dataDir: "/tmp/rakazo-marketing-test",
    } as unknown as RouterDeps;
    return new RPCHandler(createRouter(deps), {
      clientInterceptors: [
        onError((error, { path, signal }) => handleRpcError(error, path, signal)),
      ],
    });
  }

  async function summary(
    handler: ReturnType<typeof handlerWith>,
    actor: Actor,
    input: unknown = { month: MONTH },
  ) {
    const { response } = await handler.handle(
      new Request("http://127.0.0.1/rpc/marketing/summary", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: input }),
      }),
      { prefix: "/rpc", context: { actor } },
    );
    const body = (await response!.json()) as { json: unknown };
    return { status: response!.status, json: body.json as MarketingSummary };
  }

  async function metrics(handler: ReturnType<typeof handlerWith>, actor: Actor) {
    const { response } = await handler.handle(
      new Request("http://127.0.0.1/rpc/marketing/metrics", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json: {} }),
      }),
      { prefix: "/rpc", context: { actor } },
    );
    const body = (await response!.json()) as { json: unknown };
    return { status: response!.status, json: body.json as MarketingMetrics };
  }

  async function newBot(actor: Actor, name: string) {
    return runAsTenant(actor, () =>
      createRepos(prisma).createBot(actor, {
        name,
        description: "",
        instructions: "",
        notifyOnFinish: false,
      }),
    );
  }

  async function page(actor: Actor, botId: string, title: string, saves: Date[], slot?: string) {
    return system.page.create({
      data: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        botId,
        title,
        slot,
        currentVersion: saves.length,
        updatedAt: saves.at(-1),
        versions: {
          create: saves.map((createdAt, index) => ({
            version: index + 1,
            title,
            source: "export default () => null;",
            code: "",
            createdAt,
          })),
        },
      },
    });
  }

  async function file(
    actor: Actor,
    botId: string,
    name: string,
    createdAt: Date,
    options: {
      runId?: string | null;
      mimeType?: string;
      versionOf?: { id: string };
      version?: number;
    } = {},
  ) {
    return system.artifact.create({
      data: {
        spaceId: actor.spaceId,
        userId: actor.userId,
        botId,
        runId: options.runId === undefined ? `run-${randomUUID()}` : options.runId,
        name,
        mimeType: options.mimeType ?? "text/plain",
        size: 1,
        hash: randomUUID(),
        storageKey: randomUUID(),
        createdAt,
        rootArtifactId: options.versionOf?.id,
        version: options.version,
      },
    });
  }

  async function finishedRun(
    actor: Actor,
    botId: string,
    completedAt: Date,
    status = "completed",
    trigger = "chat",
  ) {
    const thread = await system.thread.findFirstOrThrow({ where: { botId } });
    const ids = { userId: actor.userId, spaceId: actor.spaceId, botId, threadId: thread.id };
    const task = await system.task.create({ data: { ...ids, prompt: "fixture", status } });
    await system.run.create({
      data: { ...ids, taskId: task.id, trigger, status, completedAt },
    });
  }

  beforeAll(() => {
    db = createDb(process.env.DATABASE_URL!);
    prisma = db.prisma;
    system = asSystem(prisma);
  });

  afterAll(async () => {
    if (!prisma) return;
    await system.organization.deleteMany({ where: { id: { in: users } } });
    await system.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
    await db.pool.end();
  });

  it("counts a month's deliveries per bot beside the month before, within what each person sees", async () => {
    const ownerHome = await person("owner");
    const partnerHome = await person("partner");
    const outsider = await person("outsider");
    const spaceId = randomUUID();
    await system.space.create({
      data: {
        id: spaceId,
        organizationId: ownerHome.spaceId,
        name: "Shop",
        createdByUserId: ownerHome.userId,
      },
    });
    const createdAt = new Date();
    await system.spaceMember.create({
      data: {
        id: randomUUID(),
        spaceId,
        organizationId: ownerHome.spaceId,
        userId: ownerHome.userId,
        role: "owner",
        createdAt,
      },
    });
    await system.member.create({
      data: {
        id: randomUUID(),
        organizationId: ownerHome.spaceId,
        userId: partnerHome.userId,
        role: "member",
        createdAt,
      },
    });
    await system.spaceMember.create({
      data: {
        id: randomUUID(),
        spaceId,
        organizationId: ownerHome.spaceId,
        userId: partnerHome.userId,
        role: "member",
        createdAt,
      },
    });
    const owner: Actor = { ...ownerHome, spaceId };
    const partner: Actor = { ...partnerHome, spaceId };

    const writer = await newBot(owner, "Writer");
    const designer = await newBot(owner, "Designer");
    const idle = await newBot(owner, "Idle");
    const stranger = await newBot(outsider, "Stranger");

    // Pages: each page once however often it was saved, and only the person's own pages.
    const brief = await page(owner, writer.id, "Launch brief", [MONTH_BEFORE, IN_MONTH, IN_MONTH]);
    await page(owner, designer.id, "Marketing", [IN_MONTH], "marketing");
    await page(partner, writer.id, "Partner notes", [IN_MONTH]);
    await page(outsider, stranger.id, "Elsewhere", [IN_MONTH]);

    // Files: a run's attachments; uploads and step screenshots are not deliveries.
    const poster = await file(owner, designer.id, "poster.png", IN_MONTH);
    await file(partner, designer.id, "flyer.png", IN_MONTH);
    await file(owner, designer.id, "old.png", MONTH_BEFORE);
    await file(owner, designer.id, "next.png", MONTH_AFTER);
    await file(owner, designer.id, "upload.png", IN_MONTH, { runId: null });
    await file(owner, designer.id, "step.png", IN_MONTH, {
      mimeType: STEP_SCREENSHOT_MIME_TYPES[0],
    });
    await file(outsider, stranger.id, "theirs.png", IN_MONTH);

    // Tickets: done, assigned to a bot, in the Space.
    const board = await system.board.create({ data: { spaceId } });
    const ticket = await system.ticket.create({
      data: {
        boardId: board.id,
        spaceId,
        number: 1,
        title: "Write the launch post",
        status: "done",
        assigneeBotId: writer.id,
        completedAt: IN_MONTH,
      },
    });
    await system.ticket.create({
      data: {
        boardId: board.id,
        spaceId,
        number: 2,
        title: "Dropped",
        status: "closed",
        assigneeBotId: writer.id,
        completedAt: IN_MONTH,
      },
    });

    // Runs: the person's own finished runs.
    await finishedRun(owner, writer.id, IN_MONTH);
    await finishedRun(owner, writer.id, MONTH_BEFORE);
    await finishedRun(owner, writer.id, IN_MONTH, "failed");
    await finishedRun(partner, writer.id, IN_MONTH);

    const withBoard = handlerWith(["board"]);
    const seen = await summary(withBoard, owner);
    expect(seen.status).toBe(200);
    expect(seen.json.month).toBe(MONTH);
    expect(seen.json.deliveries.totals).toEqual([
      { kind: "page", count: 2, previous: 1 },
      { kind: "file", count: 2, previous: 1 },
      { kind: "ticket", count: 1, previous: 0 },
      { kind: "run", count: 1, previous: 1 },
    ]);
    expect(seen.json.deliveries.bots).toEqual([
      {
        botId: designer.id,
        name: "Designer",
        color: designer.color,
        avatarSet: expect.any(String),
        role: null,
        counts: { page: 1, file: 2 },
      },
      {
        botId: writer.id,
        name: "Writer",
        color: writer.color,
        avatarSet: expect.any(String),
        role: null,
        counts: { page: 1, ticket: 1, run: 1 },
      },
    ]);
    expect(seen.json.deliveries.bots.map((bot) => bot.botId)).not.toContain(idle.id);
    const recent = seen.json.deliveries.recent.map((item) => `${item.kind}:${item.id}`);
    expect(recent).toEqual(
      expect.arrayContaining([`page:${brief.id}`, `file:${poster.id}`, `ticket:${ticket.id}`]),
    );
    expect(recent).toHaveLength(5);
    expect(seen.json.page).toMatchObject({ title: "Marketing", botId: designer.id });

    // The partner shares the Space's files and tickets, but not the owner's pages or runs.
    const theirs = await summary(withBoard, partner);
    expect(theirs.json.deliveries.totals).toEqual([
      { kind: "page", count: 1, previous: 0 },
      { kind: "file", count: 2, previous: 1 },
      { kind: "ticket", count: 1, previous: 0 },
      { kind: "run", count: 1, previous: 0 },
    ]);
    expect(theirs.json.page).toBeNull();

    // Another Space's person sees only their own.
    const elsewhere = await summary(withBoard, outsider);
    expect(elsewhere.json.deliveries.totals).toEqual([
      { kind: "page", count: 1, previous: 0 },
      { kind: "file", count: 1, previous: 0 },
      { kind: "ticket", count: 0, previous: 0 },
      { kind: "run", count: 0, previous: 0 },
    ]);
    expect(elsewhere.json.deliveries.bots.map((bot) => bot.botId)).toEqual([stranger.id]);

    // Without the board, tickets are left out entirely.
    const noBoard = await summary(handlerWith([]), owner);
    expect(noBoard.json.deliveries.totals.map((total) => total.kind)).toEqual([
      "page",
      "file",
      "run",
    ]);
    expect(noBoard.json.deliveries.recent.some((item) => item.kind === "ticket")).toBe(false);
  });

  it("reads an empty or future month as what it holds, and the current month by default", async () => {
    const actor = await person("empty");
    const handler = handlerWith([]);
    const now = await summary(handler, actor, {});
    expect(now.status).toBe(200);
    expect(now.json.month).toBe(now.json.currentMonth);
    expect(now.json.deliveries).toEqual({
      totals: [
        { kind: "page", count: 0, previous: 0 },
        { kind: "file", count: 0, previous: 0 },
        { kind: "run", count: 0, previous: 0 },
      ],
      bots: [],
      recent: [],
    });
    const future = await summary(handler, actor, { month: "2999-01" });
    expect(future.json.month).toBe(now.json.currentMonth);
    const invalid = await summary(handler, actor, { month: "2025-13" });
    expect(invalid.status).toBe(400);
  });

  it("starts the month at midnight in the person's timezone", async () => {
    const actor = await person("tokyo");
    await system.user.update({ where: { id: actor.userId }, data: { timezone: "Asia/Tokyo" } });
    const bot = await newBot(actor, "Night owl");
    // 23:30 UTC on 31 May is 08:30 on 1 June in Tokyo.
    await file(actor, bot.id, "early.png", new Date("2025-05-31T23:30:00Z"));
    const seen = await summary(handlerWith([]), actor);
    expect(seen.json.deliveries.totals.find((total) => total.kind === "file")).toEqual({
      kind: "file",
      count: 1,
      previous: 0,
    });
  });
  it("counts only the runs the person sees in Activity", async () => {
    const actor = await person("runs");
    const bot = await newBot(actor, "Runner");
    await finishedRun(actor, bot.id, IN_MONTH);
    await finishedRun(actor, bot.id, IN_MONTH, "completed", "routine");
    for (const hidden of ["helper", "helper_result", "tickets"])
      await finishedRun(actor, bot.id, IN_MONTH, "completed", hidden);
    const seen = await summary(handlerWith([]), actor);
    expect(seen.json.deliveries.totals.find((total) => total.kind === "run")?.count).toBe(2);
    expect(seen.json.deliveries.bots[0]?.counts.run).toBe(2);
  });

  it("counts pages and files once each, however often they were saved", async () => {
    const actor = await person("distinct");
    const bot = await newBot(actor, "Saver");
    await page(actor, bot.id, "Brief", [MONTH_BEFORE, IN_MONTH, IN_MONTH, IN_MONTH]);
    const first = await file(actor, bot.id, "report.pdf", MONTH_BEFORE);
    for (let version = 2; version <= 12; version++)
      await file(actor, bot.id, "report.pdf", IN_MONTH, { versionOf: first, version });
    const seen = await summary(handlerWith([]), actor);
    expect(seen.json.deliveries.totals).toEqual([
      { kind: "page", count: 1, previous: 1 },
      { kind: "file", count: 1, previous: 1 },
      { kind: "run", count: 0, previous: 0 },
    ]);
    expect(seen.json.deliveries.bots[0]?.counts).toEqual({ page: 1, file: 1 });
  });

  it("lists each page and file once in Recent, at its latest delivery in the month", async () => {
    const actor = await person("recent");
    const bot = await newBot(actor, "Maker");
    const lateJune = new Date("2025-06-28T12:00:00Z");
    const brief = await page(actor, bot.id, "Brief", [IN_MONTH, lateJune, MONTH_AFTER]);
    const other = await page(actor, bot.id, "Other", [new Date("2025-06-10T12:00:00Z")]);
    const first = await file(actor, bot.id, "report.pdf", new Date("2025-06-01T12:00:00Z"));
    for (let version = 2; version <= 11; version++)
      await file(actor, bot.id, "report.pdf", new Date(`2025-06-${10 + version}T12:00:00Z`), {
        versionOf: first,
        version,
      });
    const seen = await summary(handlerWith([]), actor);
    expect(seen.json.deliveries.recent.map((item) => [item.kind, item.id, item.at])).toEqual([
      ["page", brief.id, lateJune.toISOString()],
      ["file", first.id, "2025-06-21T12:00:00.000Z"],
      ["page", other.id, "2025-06-10T12:00:00.000Z"],
    ]);
  });

  it("counts an archived bot's deliveries but leaves the bot out of the list", async () => {
    const actor = await person("archived");
    const bot = await newBot(actor, "Retired");
    await file(actor, bot.id, "poster.png", IN_MONTH);
    await finishedRun(actor, bot.id, IN_MONTH);
    await system.bot.update({ where: { id: bot.id }, data: { archivedAt: new Date() } });
    const seen = await summary(handlerWith([]), actor);
    expect(seen.json.deliveries.totals).toEqual([
      { kind: "page", count: 0, previous: 0 },
      { kind: "file", count: 1, previous: 0 },
      { kind: "run", count: 1, previous: 0 },
    ]);
    expect(seen.json.deliveries.bots).toEqual([]);
  });

  it("lists only the caller's own marketing apps in a shared Space", async () => {
    const ownerHome = await person("apps-owner");
    const partnerHome = await person("apps-partner");
    const spaceId = randomUUID();
    const createdAt = new Date();
    await system.space.create({
      data: {
        id: spaceId,
        organizationId: ownerHome.spaceId,
        name: "Shop",
        createdByUserId: ownerHome.userId,
      },
    });
    await system.member.create({
      data: {
        id: randomUUID(),
        organizationId: ownerHome.spaceId,
        userId: partnerHome.userId,
        role: "member",
        createdAt,
      },
    });
    for (const [userId, role] of [
      [ownerHome.userId, "owner"],
      [partnerHome.userId, "member"],
    ] as const) {
      await system.spaceMember.create({
        data: {
          id: randomUUID(),
          spaceId,
          organizationId: ownerHome.spaceId,
          userId,
          role,
          createdAt,
        },
      });
    }
    const owner: Actor = { ...ownerHome, spaceId };
    const partner: Actor = { ...partnerHome, spaceId };
    const connection = (actor: Actor, provider: string, status = "connected") =>
      system.connection.create({
        data: {
          spaceId: actor.spaceId,
          userId: actor.userId,
          connectorId: "apps",
          provider,
          displayName: provider,
          status,
        },
      });
    const partnerAds = await connection(partner, "metaads");
    await connection(owner, "hubspot", "revoked");
    const handler = handlerWith([]);

    const seenByOwner = await metrics(handler, owner);
    const seenByPartner = await metrics(handler, partner);

    expect(seenByOwner.status).toBe(200);
    expect(seenByOwner.json.sources).toEqual([]);
    expect(seenByOwner.json.offers.map((offer) => offer.capability)).toEqual(["ads", "crm"]);
    expect(seenByPartner.json.sources.map((source) => source.connectionId)).toEqual([
      partnerAds.id,
    ]);
    expect(seenByPartner.json.offers.map((offer) => offer.capability)).toEqual(["crm"]);
  });

  it("keeps an independently pending connection in a second Space pending when Marketing opens", async () => {
    const shop = await person("apps-reconcile");
    const elsewhere = { ...shop, spaceId: randomUUID() };
    await system.space.create({
      data: {
        id: elsewhere.spaceId,
        organizationId: shop.spaceId,
        name: "Second",
        createdByUserId: shop.userId,
      },
    });
    await system.spaceMember.create({
      data: {
        id: randomUUID(),
        spaceId: elsewhere.spaceId,
        organizationId: shop.spaceId,
        userId: shop.userId,
        role: "owner",
        createdAt: new Date(),
      },
    });
    const connected = await system.connection.create({
      data: {
        spaceId: shop.spaceId,
        userId: shop.userId,
        connectorId: "apps",
        provider: "metaads",
        displayName: "Shop ads",
        status: "connected",
      },
    });
    const pending = await system.connection.create({
      data: {
        spaceId: elsewhere.spaceId,
        userId: shop.userId,
        connectorId: "apps",
        provider: "metaads",
        displayName: "Second ads",
        status: "pending",
      },
    });
    connectedAtProvider.add("metaads");
    const handler = handlerWith([]);

    try {
      const here = await metrics(handler, shop);
      const there = await metrics(handler, elsewhere);

      expect(here.json.sources.map((source) => [source.connectionId, source.name])).toEqual([
        [connected.id, "Shop ads"],
      ]);
      expect(here.json.offers.map((offer) => offer.capability)).toEqual(["crm"]);
      expect(await system.connection.findUniqueOrThrow({ where: { id: pending.id } })).toEqual(
        pending,
      );
      expect(await system.connection.findUniqueOrThrow({ where: { id: connected.id } })).toEqual(
        connected,
      );
      expect(there.json.sources).toEqual([]);
      expect(
        there.json.offers.map((offer) => [offer.capability, offer.item.slug, offer.item.connected]),
      ).toEqual([
        ["ads", "metaads", false],
        ["crm", "hubspot", false],
      ]);
    } finally {
      connectedAtProvider.clear();
    }
  });
});
