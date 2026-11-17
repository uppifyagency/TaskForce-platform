import { randomBytes, randomUUID } from "node:crypto";
import type { AgentRuntime, AgentRuntimeEvent } from "@rakazo/adapter-kit";
import { ModelAccountError, RetryJobLaterError, TransientModelError } from "@rakazo/adapter-kit";
import type { Actor, CompanyOnboarding } from "@rakazo/contracts";
import { readyDraft } from "@rakazo/core";
import { deferred } from "@rakazo/core/test-async";
import type { PrismaClient } from "@rakazo/db";
import {
  createDb,
  LocalKeyProvider,
  masterKeysFromEnv,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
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
      enqueue: vi.fn(async () => {}),
      enqueueIn: vi.fn(async () => {}),
      cancelIn: vi.fn(async () => {}),
    };
    const events = { publishSpaceChange: vi.fn(async () => {}) };
    const company = createCompanyOnboarding({
      prisma,
      jobs,
      events,
      runtime: scriptedModel([]).runtime,
      resolveModel: async () => ({ provider: "test", id: "model" }) as never,
      readSite: async () => PAGES,
      ...overrides,
    });
    return { company, jobs, events };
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
    expect(view.draft.profile).toMatchObject({
      name: "Forno Acme",
      uncertainties: ["Opening hours"],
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
    await runAsTenant(actor, () => last.company.advance(row.id, { number: 3, max: 3 }));
    expect(await runAsTenant(actor, () => last.company.read(actor))).toMatchObject({
      status: "failed",
    });

    const settledAgain = service();
    await runAsTenant(actor, () => settledAgain.company.advance(row.id, { number: 1, max: 3 }));
    expect(settledAgain.events.publishSpaceChange).not.toHaveBeenCalled();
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
});
