import { randomBytes, randomUUID } from "node:crypto";
import type { PrismaClient } from "@rakazo/db";
import {
  createDb,
  LocalKeyProvider,
  masterKeysFromEnv,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RunContext } from "../runs/assembly/run-context.js";
import type { ToolCall } from "../runs/tools/run-tool-gate.js";
import { companyPagesOffered, companyPagesTools } from "./company-pages-tool.js";
import type { SitePage } from "./site-reader.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE === "1" && databaseUrl ? describe : describe.skip;

const PAGES: SitePage[] = [
  { url: "https://acme.example/", title: "Acme Bakery", text: "Bread baked every morning." },
  { url: "https://acme.example/hours", title: "Hours", text: "Open 7 to 13." },
];

describePostgres("company_pages (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;

  beforeAll(() => {
    db = createDb(databaseUrl!, {
      keyProvider: new LocalKeyProvider([
        { id: "company-pages-test", key: randomBytes(32) },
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

  async function space(onboarding?: { status: string; pages: SitePage[] }) {
    const id = `company-pages-${randomUUID()}`;
    await runAsSystem("test fixture", async () => {
      await prisma.user.create({ data: { id, name: "Owner", email: `${id}@rakazo.test` } });
      await prisma.organization.create({
        data: { id, name: "Acme", slug: id, createdAt: new Date() },
      });
      await prisma.space.create({ data: { id, organizationId: id, name: "Acme" } });
      if (onboarding)
        await prisma.companyOnboarding.create({
          data: {
            spaceId: id,
            userId: id,
            analysisId: randomUUID(),
            websiteUrl: "https://acme.example/",
            description: "A family bakery in the old town, open since 1952.",
            language: "it",
            ...onboarding,
          },
        });
    });
    return { userId: id, spaceId: id };
  }

  /** The handler as a run in `runSpace` calls it, with the database the run's tenant sees. */
  function call(tenant: { userId: string; spaceId: string }, args: Record<string, unknown>) {
    const ctx = {
      deps: { prisma, companyOnboardingEnabled: true },
      run: { spaceId: tenant.spaceId },
    } as unknown as RunContext;
    const toolCall = { args, finish: async (result: unknown) => result } as unknown as ToolCall;
    return runAsTenant(tenant, () => companyPagesTools.company_pages!(ctx, toolCall));
  }

  const offered = (spaceId: string, companyOnboardingEnabled: boolean) =>
    runAsSystem("tool selection", () =>
      companyPagesOffered({ prisma, companyOnboardingEnabled }, spaceId),
    );

  it("lists a confirmed Space's pages and reads one, unsealed", async () => {
    const tenant = await space({ status: "confirmed", pages: PAGES });
    expect(await call(tenant, {})).toEqual({
      pages: PAGES.map(({ url, title }) => ({ url, title })),
    });
    expect(await call(tenant, { url: "https://acme.example/hours" })).toEqual(PAGES[1]);
    expect(await call(tenant, { url: "https://acme.example/menu" })).toMatchObject({
      error: "No saved company page has that address.",
    });
  });

  it("is offered only with the server flag on and a confirmed onboarding that kept pages", async () => {
    const confirmed = await space({ status: "confirmed", pages: PAGES });
    expect(await offered(confirmed.spaceId, true)).toBe(true);
    expect(await offered(confirmed.spaceId, false)).toBe(false);
    for (const tenant of [
      await space(),
      await space({ status: "confirmed", pages: [] }),
      await space({ status: "proposed", pages: PAGES }),
    ])
      expect(await offered(tenant.spaceId, true)).toBe(false);
  });

  it("answers a Space without pages with an empty list", async () => {
    for (const tenant of [await space(), await space({ status: "proposed", pages: PAGES })])
      expect(await call(tenant, {})).toEqual({ pages: [] });
  });

  it("never reads another Space's pages", async () => {
    const owner = await space({ status: "confirmed", pages: PAGES });
    const other = await space();
    // The run's own Space scopes the read, and row security keeps the row out of another tenant.
    expect(await call(other, {})).toEqual({ pages: [] });
    const ctx = {
      deps: { prisma, companyOnboardingEnabled: true },
      run: { spaceId: owner.spaceId },
    } as unknown as RunContext;
    const toolCall = { args: {}, finish: async (result: unknown) => result } as unknown as ToolCall;
    expect(await runAsTenant(other, () => companyPagesTools.company_pages!(ctx, toolCall))).toEqual(
      { pages: [] },
    );
  });
});
