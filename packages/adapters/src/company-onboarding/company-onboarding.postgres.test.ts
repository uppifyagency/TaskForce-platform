import { randomBytes, randomUUID } from "node:crypto";
import type { AgentRuntime, AgentRuntimeEvent, MemoryStore } from "@rakazo/adapter-kit";
import {
  MemoryRevisionConflictError,
  ModelAccountError,
  RetryJobLaterError,
  TransientModelError,
} from "@rakazo/adapter-kit";
import type { Actor, CompanyOnboarding } from "@rakazo/contracts";
import { readyDraft } from "@rakazo/core/company";
import { deferred } from "@rakazo/core/test-async";
import type { PrismaClient } from "@rakazo/db";
import {
  createDb,
  createRepos,
  LocalKeyProvider,
  masterKeysFromEnv,
  runAsSystem,
  runAsTenant,
  withLease,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadBotRole } from "../bots/bot-role.js";
import { UnavailableModelForAuthError } from "../models/model-selection.js";
import type { CompanyOnboardingDeps } from "./index.js";
import { CompanyOnboardingConflictError, createCompanyOnboarding } from "./index.js";
import type { SitePage } from "./site-reader.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE === "1" && databaseUrl ? describe : describe.skip;

const PAGES: SitePage[] = [
  { url: "https://acme.example/", title: "Acme Bakery", text: "Bread baked every morning." },
];
const INPUT = {
  websiteUrl: "acme.example",
  description: "A family bakery in the old town, open since 1952.",
  language: "it",
};
const ANSWER = JSON.stringify({
  companyName: "Forno Acme",
  summary: "Forno Acme is a family bakery in the old town that bakes bread every morning.",
  industry: "Bakery",
  audience: "Neighbours and tourists",
  tone: "Warm",
  uncertainties: ["Opening hours"],
  colleagues: [
    { roleId: "social-media", name: "Giulia", personality: "Cheerful" },
    { roleId: "astronaut", name: "Nobody", personality: "" },
    { roleId: "designer", name: "Marco", personality: "" },
  ],
});

type Reply = string | Error | Promise<string>;
type MemoryCommitter = Pick<MemoryStore, "commit">;

function scriptedModel(replies: Reply[] | ((prompt: string) => Reply)) {
  const prompts: string[] = [];
  const runtime = {
    describe: () => ({ capabilities: { compaction: true } }),
    run: (request: { prompt: string }) =>
      (async function* (): AsyncGenerator<AgentRuntimeEvent> {
        prompts.push(request.prompt);
        const reply =
          typeof replies === "function" ? replies(request.prompt) : (replies.shift() ?? ANSWER);
        if (reply instanceof Error) throw reply;
        yield { type: "done", text: await reply } as AgentRuntimeEvent;
      })(),
    abort: async () => {},
  } as unknown as AgentRuntime;
  return { runtime, prompts };
}

const catalogProvider = {
  catalog: async () => [
    {
      connectorId: "apps",
      slug: "gmail",
      name: "Gmail",
      logo: null,
      connected: false,
      noAuth: false,
    },
    {
      connectorId: "apps",
      slug: "canva",
      name: "Canva",
      logo: null,
      connected: true,
      noAuth: false,
    },
    {
      connectorId: "apps",
      slug: "instagram",
      name: "Instagram",
      logo: null,
      connected: false,
      noAuth: false,
    },
  ],
};

describePostgres("company onboarding (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;

  beforeAll(() => {
    db = createDb(databaseUrl!, {
      keyProvider: new LocalKeyProvider([
        { id: "company-test", key: randomBytes(32) },
        ...masterKeysFromEnv(),
      ]),
      encryptContent: true,
    });
    prisma = db.prisma;
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await db.pool.end();
  });

  async function space(): Promise<Actor> {
    const id = `company-${randomUUID()}`;
    await runAsSystem("test fixture", async () => {
      await prisma.user.create({ data: { id, name: "Owner", email: `${id}@rakazo.test` } });
      await prisma.organization.create({
        data: { id, name: "Acme", slug: id, createdAt: new Date() },
      });
      await prisma.space.create({ data: { id, organizationId: id, name: "Acme" } });
      await prisma.member.create({
        data: { id, organizationId: id, userId: id, role: "owner", createdAt: new Date() },
      });
      await prisma.spaceMember.create({
        data: {
          id,
          spaceId: id,
          organizationId: id,
          userId: id,
          role: "owner",
          createdAt: new Date(),
        },
      });
    });
    return { userId: id, spaceId: id, email: `${id}@rakazo.test`, isDeploymentOwner: false };
  }

  function service(overrides: Partial<CompanyOnboardingDeps> = {}) {
    const jobs = {
      cancel: vi.fn(async () => {}),
      enqueue: vi.fn(async () => {}),
      enqueueIn: vi.fn(async () => {}),
      cancelIn: vi.fn(async () => {}),
    };
    const events = {
      publishSpaceChange: vi.fn(async () => {}),
      publishRosterChange: vi.fn(async () => {}),
      notify: vi.fn(async () => {}),
    };
    const company = createCompanyOnboarding({
      prisma,
      jobs,
      events,
      runtime: scriptedModel([]).runtime,
      resolveModel: async () => ({ provider: "test", id: "model" }) as never,
      readSite: async () => PAGES,
      memory: sharedMemory(),
      appCatalog: catalogProvider.catalog,
      ...overrides,
    });
    return { company, jobs, events };
  }

  /** Shared memory as the store keeps it: a save expecting revision 0 fails once the path exists. */
  function sharedMemory(): MemoryCommitter {
    return {
      commit: async (request, context) => {
        const existing = await prisma.memoryDocument.findFirst({
          where: { spaceId: context.spaceId, scope: "user", botId: null, path: request.path },
        });
        if (existing) throw new MemoryRevisionConflictError();
        const doc = await prisma.memoryDocument.create({
          data: {
            spaceId: context.spaceId,
            userId: context.userId,
            scope: "user",
            path: request.path,
            content: request.content,
          },
        });
        return { id: doc.id, path: doc.path, revision: doc.revision, content: doc.content };
      },
    };
  }

  const settled = (actor: Actor, company: ReturnType<typeof service>["company"]) =>
    vi.waitFor(
      async () => {
        const view = await runAsTenant(actor, () => company.read(actor));
        expect(view.status).not.toBe("reading");
        return view;
      },
      { timeout: 5_000 },
    );

  it("reads the site, asks the model and offers an edited-down proposal", async () => {
    const actor = await space();
    const { company, jobs, events } = service();
    expect(await runAsTenant(actor, () => company.read(actor))).toEqual({ status: "empty" });

    const reading = await runAsTenant(actor, () => company.analyze(actor, INPUT));
    expect(reading).toEqual({
      status: "reading",
      websiteUrl: "https://acme.example/",
      description: INPUT.description,
    });
    expect(jobs.enqueueIn).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ name: "company.onboarding", maxAttempts: 3 }),
    );

    const view = (await settled(actor, company)) as Extract<
      CompanyOnboarding,
      { status: "proposed" }
    >;
    expect(view.status).toBe("proposed");
    // Only what the review screen shows: the rest of the answer is page text the person never sees.
    expect(view.draft.profile).toEqual({
      name: "Forno Acme",
      summary: "Forno Acme is a family bakery in the old town that bakes bread every morning.",
    });
    expect(view.draft.team.map((member) => [member.roleId, member.name])).toEqual([
      ["social-media", "Giulia"],
      ["designer", "Marco"],
    ]);
    expect(readyDraft(view.draft)).toEqual(view.draft);
    expect(view.roles.map((role) => role.id)).toContain("analyst");
    expect(jobs.cancelIn).toHaveBeenCalledTimes(1);
    expect(events.publishSpaceChange).toHaveBeenCalledWith(actor.spaceId, "company");
  });

  it("keeps the company's words sealed at rest and away from other Spaces", async () => {
    const actor = await space();
    const other = await space();
    const { company } = service();
    await runAsTenant(actor, () => company.analyze(actor, INPUT));
    await settled(actor, company);
    const rows = await runAsSystem(
      "read the stored row",
      () =>
        prisma.$queryRaw<Array<{ description: string; draft: string; pages: string }>>`
        SELECT description, draft::text AS draft, pages::text AS pages
        FROM company_onboardings WHERE "spaceId" = ${actor.spaceId}`,
    );
    expect(rows[0]!.description).toMatch(/^rkz1:/);
    expect(rows[0]!.draft).not.toContain("Forno Acme");
    expect(rows[0]!.pages).not.toContain("Bread baked");
    expect(
      await runAsTenant(other, () =>
        prisma.companyOnboarding.findUnique({ where: { spaceId: actor.spaceId } }),
      ),
    ).toBeNull();
  });

  it("drops the result of a replaced submission", async () => {
    const actor = await space();
    const first = deferred<string>();
    const model = scriptedModel((prompt) =>
      prompt.includes("cakes") ? ANSWER.replace("Forno Acme", "Second") : first.promise,
    );
    const { company } = service({ runtime: model.runtime });
    await runAsTenant(actor, () => company.analyze(actor, INPUT));
    const row = await runAsSystem("test", () =>
      prisma.companyOnboarding.findUniqueOrThrow({ where: { spaceId: actor.spaceId } }),
    );
    // A second worker on the first submission, as the backup job would be.
    const stale = runAsTenant(actor, () => company.advance(row.id));
    await vi.waitFor(() => expect(model.prompts).toHaveLength(2));

    await runAsTenant(actor, () =>
      company.analyze(actor, { ...INPUT, description: `${INPUT.description} Now with cakes.` }),
    );
    await settled(actor, company);
    first.resolve(ANSWER.replace("Forno Acme", "First"));
    await stale;
    expect(await runAsTenant(actor, () => company.read(actor))).toMatchObject({
      status: "proposed",
      description: `${INPUT.description} Now with cakes.`,
      draft: { profile: { name: "Second" } },
    });
  });

  it("starts nothing new for the same submission while reading", async () => {
    const actor = await space();
    const answer = deferred<string>();
    const model = scriptedModel([answer.promise]);
    const { company, jobs } = service({ runtime: model.runtime });
    await runAsTenant(actor, () => company.analyze(actor, INPUT));
    await runAsTenant(actor, () => company.analyze(actor, INPUT));
    expect(jobs.enqueueIn).toHaveBeenCalledTimes(1);
    answer.resolve(ANSWER);
    await settled(actor, company);
  });

  it("proposes the default team when the model answers badly twice or no model exists", async () => {
    const actor = await space();
    const model = scriptedModel(["not json", "still not json"]);
    const { company } = service({ runtime: model.runtime });
    await runAsTenant(actor, () => company.analyze(actor, INPUT));
    const view = await settled(actor, company);
    expect(model.prompts).toHaveLength(2);
    expect(view).toMatchObject({
      status: "proposed",
      draft: { profile: { name: "Acme Bakery", summary: INPUT.description } },
    });

    const scripted = await space();
    const offline = service({
      runtime: {
        ...scriptedModel([]).runtime,
        describe: () => ({ capabilities: { compaction: false } }),
      } as unknown as AgentRuntime,
    });
    await runAsTenant(scripted, () => offline.company.analyze(scripted, INPUT));
    expect(await settled(scripted, offline.company)).toMatchObject({ status: "proposed" });
  });

  it("fails only when the model account refuses", async () => {
    const actor = await space();
    const { company } = service({
      runtime: scriptedModel([new ModelAccountError("credits")]).runtime,
    });
    await runAsTenant(actor, () => company.analyze(actor, INPUT));
    expect(await settled(actor, company)).toEqual({
      status: "failed",
      websiteUrl: "https://acme.example/",
      description: INPUT.description,
    });
  });

  it("hands a passing model failure to the queue and fails on its last try", async () => {
    const actor = await space();
    const flaky = () => scriptedModel([new TransientModelError("busy")]).runtime;
    const inProcess = service({ runtime: flaky() });
    await runAsTenant(actor, () => inProcess.company.analyze(actor, INPUT));
    await vi.waitFor(() =>
      expect(inProcess.jobs.enqueue).toHaveBeenCalledWith(
        expect.objectContaining({ name: "company.onboarding" }),
      ),
    );
    const row = await runAsSystem("test", () =>
      prisma.companyOnboarding.findUniqueOrThrow({ where: { spaceId: actor.spaceId } }),
    );
    expect(row.status).toBe("reading");

    const retry = service({ runtime: flaky() });
    await expect(
      runAsTenant(actor, () => retry.company.advance(row.id, { number: 1, max: 3 })),
    ).rejects.toBeInstanceOf(RetryJobLaterError);
    const last = service({ runtime: flaky() });
    await expect(
      runAsTenant(actor, () => last.company.advance(row.id, { number: 3, max: 3 })),
    ).rejects.toBeInstanceOf(TransientModelError);
    expect(await runAsTenant(actor, () => last.company.read(actor))).toMatchObject({
      status: "failed",
    });

    const settledAgain = service();
    await runAsTenant(actor, () => settledAgain.company.advance(row.id, { number: 1, max: 3 }));
    expect(settledAgain.events.publishSpaceChange).not.toHaveBeenCalled();
  });

  it("fails on the last try whatever went wrong, so the person can submit again", async () => {
    const actor = await space();
    const hung = deferred<string>();
    const first = service({ runtime: scriptedModel([hung.promise]).runtime });
    await runAsTenant(actor, () => first.company.analyze(actor, INPUT));
    const row = await runAsSystem("test", () =>
      prisma.companyOnboarding.findUniqueOrThrow({ where: { spaceId: actor.spaceId } }),
    );
    const last = service({ runtime: scriptedModel([new Error("unexpected")]).runtime });
    await expect(
      runAsTenant(actor, () => last.company.advance(row.id, { number: 3, max: 3 })),
    ).rejects.toThrow("unexpected");
    expect(await runAsTenant(actor, () => last.company.read(actor))).toMatchObject({
      status: "failed",
    });
    hung.resolve(ANSWER);

    expect(await runAsTenant(actor, () => last.company.analyze(actor, INPUT))).toMatchObject({
      status: "reading",
    });
    expect(await settled(actor, last.company)).toMatchObject({ status: "proposed" });
  });

  it("refuses a Space that already has bots, and a website that is not one", async () => {
    const actor = await space();
    const { company } = service();
    await expect(
      runAsTenant(actor, () => company.analyze(actor, { ...INPUT, websiteUrl: "ftp://x.example" })),
    ).rejects.toMatchObject({ code: "company_website_invalid" });
    await runAsSystem("test fixture", () =>
      prisma.bot.create({
        data: { spaceId: actor.spaceId, userId: actor.userId, name: "Chief", color: "ink" },
      }),
    );
    expect(await runAsTenant(actor, () => company.read(actor))).toEqual({ status: "not_offered" });
    await expect(runAsTenant(actor, () => company.analyze(actor, INPUT))).rejects.toBeInstanceOf(
      CompanyOnboardingConflictError,
    );
  });

  async function proposed(actor: Actor, overrides: Partial<CompanyOnboardingDeps> = {}) {
    const made = service(overrides);
    await runAsTenant(actor, () => made.company.analyze(actor, INPUT));
    const view = await settled(actor, made.company);
    if (view.status !== "proposed") throw new Error(`expected a proposal, got ${view.status}`);
    return { ...made, view };
  }

  const teamOf = (actor: Actor) =>
    runAsSystem("read the team", async () => ({
      bots: await prisma.bot.findMany({
        where: { spaceId: actor.spaceId, archivedAt: null },
        select: { id: true, name: true, instructions: true, spawnKey: true },
        orderBy: { createdAt: "asc" },
      }),
      groups: await prisma.chatGroup.findMany({
        where: { spaceId: actor.spaceId },
        select: { id: true, members: { select: { botId: true } } },
      }),
      profiles: await prisma.memoryDocument.findMany({
        where: { spaceId: actor.spaceId, scope: "user", path: "company/profile.md" },
        select: { content: true },
      }),
      runs: await prisma.run.findMany({
        where: { spaceId: actor.spaceId, trigger: "created" },
        select: { botId: true, task: { select: { prompt: true } } },
      }),
    }));

  it("makes the Chief, the specialists, one group and the profile, and asks for the first goal", async () => {
    const actor = await space();
    const { company, jobs, events, view } = await proposed(actor);
    const draft = {
      ...view.draft,
      team: view.draft.team.map((member, index) =>
        index === 0 ? { ...member, name: "Giulia Rossi" } : member,
      ),
    };
    const confirmed = await runAsTenant(actor, () =>
      company.confirm(actor, { analysisId: view.analysisId, draft }),
    );
    expect(confirmed).toMatchObject({ status: "confirmed" });
    if (confirmed.status !== "confirmed") throw new Error("not confirmed");

    const { bots, groups, profiles, runs } = await teamOf(actor);
    expect(bots.map((bot) => bot.name)).toEqual(["Chief", "Giulia Rossi", "Marco"]);
    expect(bots[0]).toMatchObject({ id: confirmed.chiefBotId, spawnKey: "onboarding:first" });
    expect(bots[0]!.instructions).toContain("Giulia Rossi, Social media");
    const roles = await runAsSystem("read the roles", () =>
      Promise.all(bots.map((bot) => loadBotRole(prisma, { ...bot, spaceId: actor.spaceId }))),
    );
    expect(roles.map((role) => role?.id)).toEqual([
      undefined,
      ...draft.team.map((member) => member.roleId),
    ]);
    expect(groups).toEqual([
      { id: confirmed.groupId, members: bots.map((bot) => ({ botId: bot.id })) },
    ]);
    expect(profiles).toHaveLength(1);
    expect(profiles[0]!.content).toBe(
      ["# Forno Acme", "", draft.profile.summary, "", "Website: https://acme.example/"].join("\n"),
    );
    expect(runs).toHaveLength(1);
    expect(runs[0]!.botId).toBe(confirmed.chiefBotId);
    expect(runs[0]!.task.prompt).toContain("first goal");

    const cards = await runAsSystem("read the cards", () =>
      prisma.message.findMany({
        where: { thread: { botId: confirmed.chiefBotId }, role: "bot" },
        select: { blocks: true },
      }),
    );
    expect(cards.flatMap((message) => message.blocks as Array<{ provider?: string }>)).toEqual([
      expect.objectContaining({ kind: "app_connect", provider: "instagram", status: "pending" }),
    ]);
    expect(jobs.cancelIn).toHaveBeenCalledTimes(2);
    expect(events.publishRosterChange).toHaveBeenCalledWith({ spaceIds: [actor.spaceId] });

    // Sent again, it answers with the same team and makes nothing more.
    expect(
      await runAsTenant(actor, () =>
        company.confirm(actor, { analysisId: view.analysisId, draft }),
      ),
    ).toEqual(confirmed);
    const again = await teamOf(actor);
    expect([
      again.bots.length,
      again.groups.length,
      again.profiles.length,
      again.runs.length,
    ]).toEqual([3, 1, 1, 1]);
  });

  it("finishes the same team after a failure partway, from the queue", async () => {
    const actor = await space();
    let failures = 1;
    const memory = sharedMemory();
    const flaky: MemoryCommitter = {
      commit: async (request, context) => {
        if (failures-- > 0) throw new Error("database went away");
        return memory.commit(request, context);
      },
    };
    const { company, jobs, view } = await proposed(actor, { memory: flaky });
    expect(
      await runAsTenant(actor, () =>
        company.confirm(actor, { analysisId: view.analysisId, draft: view.draft }),
      ),
    ).toEqual({ status: "confirming" });
    expect(jobs.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ name: "company.onboarding" }),
    );
    const half = await teamOf(actor);
    expect([half.bots.length, half.groups.length, half.profiles.length]).toEqual([3, 1, 0]);

    const row = await runAsSystem("test", () =>
      prisma.companyOnboarding.findUniqueOrThrow({ where: { spaceId: actor.spaceId } }),
    );
    await runAsTenant(actor, () => company.advance(row.id, { number: 1, max: 3 }));
    const whole = await teamOf(actor);
    expect([
      whole.bots.length,
      whole.groups.length,
      whole.profiles.length,
      whole.runs.length,
    ]).toEqual([3, 1, 1, 1]);
    expect(whole.bots.map((bot) => bot.id)).toEqual(half.bots.map((bot) => bot.id));
    expect(await runAsTenant(actor, () => company.read(actor))).toMatchObject({
      status: "confirmed",
    });
  });

  it("keeps the accepted draft after the last try fails, and makes only that team", async () => {
    const actor = await space();
    let failures = 2;
    const memory = sharedMemory();
    const flaky: MemoryCommitter = {
      commit: async (request, context) => {
        if (failures-- > 0) throw new Error("database went away");
        return memory.commit(request, context);
      },
    };
    const { company, view } = await proposed(actor, { memory: flaky });
    await runAsTenant(actor, () =>
      company.confirm(actor, { analysisId: view.analysisId, draft: view.draft }),
    );
    const row = await runAsSystem("test", () =>
      prisma.companyOnboarding.findUniqueOrThrow({ where: { spaceId: actor.spaceId } }),
    );
    await expect(
      runAsTenant(actor, () => company.advance(row.id, { number: 3, max: 3 })),
    ).rejects.toThrow("database went away");
    expect(await runAsTenant(actor, () => company.read(actor))).toEqual({
      status: "confirm_failed",
      analysisId: view.analysisId,
      draft: view.draft,
    });
    await expect(runAsTenant(actor, () => company.analyze(actor, INPUT))).rejects.toMatchObject({
      code: "company_onboarding_settled",
    });
    await expect(
      runAsTenant(actor, () =>
        company.confirm(actor, { analysisId: "replaced", draft: view.draft }),
      ),
    ).rejects.toMatchObject({ code: "company_onboarding_stale" });

    const edited = { ...view.draft, team: [{ ...view.draft.team[0]!, name: "Someone Else" }] };
    const confirmed = await runAsTenant(actor, () =>
      company.confirm(actor, { analysisId: view.analysisId, draft: edited }),
    );
    if (confirmed.status !== "confirmed") throw new Error(`not confirmed: ${confirmed.status}`);
    const { bots, groups } = await teamOf(actor);
    expect(bots.map((bot) => bot.name)).toEqual(["Chief", "Giulia", "Marco"]);
    expect(groups).toEqual([
      { id: confirmed.groupId, members: bots.map((bot) => ({ botId: bot.id })) },
    ]);
  });

  it("answers confirming while another process makes the team", async () => {
    const actor = await space();
    const { company, view } = await proposed(actor);
    const row = await runAsSystem("test", () =>
      prisma.companyOnboarding.findUniqueOrThrow({ where: { spaceId: actor.spaceId } }),
    );
    const release = deferred<void>();
    const held = withLease(
      prisma,
      `company.onboarding:${row.id}`,
      { ttlMs: 30_000 },
      () => release.promise,
    );
    try {
      expect(
        await runAsTenant(actor, () =>
          company.confirm(actor, { analysisId: view.analysisId, draft: view.draft }),
        ),
      ).toEqual({ status: "confirming" });
      // The backup job tries again later rather than counting as done.
      await expect(
        runAsTenant(actor, () => company.advance(row.id, { number: 1, max: 3 })),
      ).rejects.toBeInstanceOf(RetryJobLaterError);
    } finally {
      release.resolve();
      await held;
    }
    expect((await teamOf(actor)).bots).toEqual([]);
  });

  it("puts back a lost backup job when the onboarding is read while work is open", async () => {
    const actor = await space();
    const answer = deferred<string>();
    const reading = service({ runtime: scriptedModel([answer.promise]).runtime });
    await runAsTenant(actor, () => reading.company.analyze(actor, INPUT));
    await runAsTenant(actor, () => reading.company.read(actor));
    const row = await runAsSystem("test", () =>
      prisma.companyOnboarding.findUniqueOrThrow({ where: { spaceId: actor.spaceId } }),
    );
    const backup = {
      name: "company.onboarding",
      payload: { onboardingId: row.id },
      replaceKey: `company.onboarding:${row.id}`,
      keepExisting: true,
    };
    expect(reading.jobs.enqueue).toHaveBeenCalledWith(expect.objectContaining(backup));
    const [job] = reading.jobs.enqueue.mock.calls[0] as unknown as [{ availableAt: Date }];
    expect(job.availableAt.getTime()).toBeLessThanOrEqual(Date.now());
    answer.resolve(ANSWER);
    const view = await settled(actor, reading.company);
    if (view.status !== "proposed") throw new Error(`expected a proposal, got ${view.status}`);

    const confirming = service();
    await runAsTenant(actor, () => confirming.company.read(actor));
    expect(confirming.jobs.enqueue).not.toHaveBeenCalled();
    const release = deferred<void>();
    const held = withLease(prisma, backup.replaceKey, { ttlMs: 30_000 }, () => release.promise);
    try {
      await runAsTenant(actor, () =>
        confirming.company.confirm(actor, { analysisId: view.analysisId, draft: view.draft }),
      );
      confirming.jobs.enqueue.mockClear();
      await runAsTenant(actor, () => confirming.company.read(actor));
      expect(confirming.jobs.enqueue).toHaveBeenCalledWith(expect.objectContaining(backup));
    } finally {
      release.resolve();
      await held;
    }
  });

  it("keeps a Chief the person already has, writing its instructions only when empty", async () => {
    const actor = await space();
    const { company, view } = await proposed(actor);
    const existing = await runAsTenant(actor, () =>
      createRepos(prisma).createBot(actor, {
        name: "Chief",
        description: "",
        instructions: "",
        notifyOnFinish: true,
        spawnKey: "onboarding:first",
      }),
    );
    const confirmed = await runAsTenant(actor, () =>
      company.confirm(actor, { analysisId: view.analysisId, draft: view.draft }),
    );
    expect(confirmed).toMatchObject({ status: "confirmed", chiefBotId: existing.id });
    expect((await teamOf(actor)).bots[0]!.instructions).toContain("You lead the company's team");

    const other = await space();
    const second = await proposed(other);
    await runAsTenant(other, () =>
      createRepos(prisma).createBot(other, {
        name: "Chief",
        description: "",
        instructions: "Mine.",
        notifyOnFinish: true,
        spawnKey: "onboarding:first",
      }),
    );
    await runAsTenant(other, () =>
      second.company.confirm(other, {
        analysisId: second.view.analysisId,
        draft: second.view.draft,
      }),
    );
    expect((await teamOf(other)).bots[0]!.instructions).toBe("Mine.");
  });

  it("starts no first turn without a model, nor a second one for a Chief that had one", async () => {
    const actor = await space();
    const offline = await proposed(actor, {
      resolveModel: async () => {
        throw new UnavailableModelForAuthError("No model");
      },
    });
    expect(
      await runAsTenant(actor, () =>
        offline.company.confirm(actor, {
          analysisId: offline.view.analysisId,
          draft: offline.view.draft,
        }),
      ),
    ).toMatchObject({ status: "confirmed" });
    expect((await teamOf(actor)).runs).toEqual([]);

    const other = await space();
    const { company, view } = await proposed(other);
    const chief = await runAsTenant(other, () =>
      createRepos(prisma).createBot(other, {
        name: "Chief",
        description: "",
        instructions: "",
        notifyOnFinish: true,
        spawnKey: "onboarding:first",
      }),
    );
    await runAsSystem("test fixture", async () => {
      const target = { spaceId: other.spaceId, botId: chief.id, threadId: chief.threadId! };
      const task = await prisma.task.create({
        data: { ...target, userId: other.userId, prompt: "Hello", status: "completed" },
      });
      await prisma.run.create({
        data: {
          ...target,
          taskId: task.id,
          userId: other.userId,
          status: "completed",
          trigger: "created",
        },
      });
    });
    await runAsTenant(other, () =>
      company.confirm(other, { analysisId: view.analysisId, draft: view.draft }),
    );
    expect((await teamOf(other)).runs).toHaveLength(1);
  });

  it("refuses a replaced proposal and a team confirm cannot build", async () => {
    const actor = await space();
    const { company, view } = await proposed(actor);
    await expect(
      runAsTenant(actor, () =>
        company.confirm(actor, { analysisId: "replaced", draft: view.draft }),
      ),
    ).rejects.toMatchObject({ code: "company_onboarding_stale" });
    const unknownRole = {
      ...view.draft,
      team: view.draft.team.map((member) => ({ ...member, roleId: "astronaut" })),
    };
    await expect(
      runAsTenant(actor, () =>
        company.confirm(actor, { analysisId: view.analysisId, draft: unknownRole }),
      ),
    ).rejects.toMatchObject({ code: "company_draft_invalid" });
    expect(await runAsTenant(actor, () => company.read(actor))).toMatchObject({
      status: "proposed",
    });
  });
});
