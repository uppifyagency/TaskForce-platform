import { randomBytes, randomUUID } from "node:crypto";
import { deferred } from "@rakazo/core/test-async";
import type { PrismaClient } from "@rakazo/db";
import {
  createDb,
  LocalKeyProvider,
  masterKeysFromEnv,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginRepoFetcher, PluginRepoFile } from "../integrations/plugin-connectors.js";
import type { RunContext } from "../runs/assembly/run-context.js";
import type { ToolCall } from "../runs/tools/run-tool-gate.js";
import { taskTools } from "../runs/tools/run-tools-tasks.js";
import type { RoleSkillDeps } from "./index.js";
import { readRoleSkill } from "./index.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE === "1" && databaseUrl ? describe : describe.skip;

const UNAVAILABLE = {
  error: "This skill cannot be loaded right now. Carry on without it and say so.",
};

function skillFolder(name: string, extra: Record<string, string> = {}) {
  return {
    "SKILL.md": `---\nname: ${name}\ndescription: How to write ${name}\n---\n\nRead references/guide.md first.\n`,
    "references/guide.md": "Lead with the benefit.\n",
    ...extra,
  };
}

function fetcherOf(folders: Record<string, Record<string, string>>) {
  return vi.fn<PluginRepoFetcher>(async (ref) => {
    const subdir = ref.subdir ?? "";
    const folder = folders[subdir.split("/").at(-1) ?? ""] ?? {};
    const files: PluginRepoFile[] = Object.entries(folder).map(([path, content]) => ({
      path: `${subdir}/${path}`,
      content,
    }));
    return { files, resolvedSha: ref.ref ?? "" };
  });
}

describePostgres("role skills (PostgreSQL)", () => {
  let db: ReturnType<typeof createDb>;
  let prisma: PrismaClient;

  beforeAll(() => {
    db = createDb(databaseUrl!, {
      keyProvider: new LocalKeyProvider([
        { id: "role-skills-test", key: randomBytes(32) },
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

  beforeEach(() => runAsSystem("test fixture", () => prisma.pinnedSkill.deleteMany({})));

  async function space() {
    const id = `role-skills-${randomUUID()}`;
    await runAsSystem("test fixture", async () => {
      await prisma.user.create({ data: { id, name: "Owner", email: `${id}@rakazo.test` } });
      await prisma.organization.create({
        data: { id, name: "Acme", slug: id, createdAt: new Date() },
      });
      await prisma.space.create({ data: { id, organizationId: id, name: "Acme" } });
    });
    return { userId: id, spaceId: id };
  }

  function read(
    tenant: { userId: string; spaceId: string },
    fetcher: PluginRepoFetcher,
    input: { name?: string; skillId?: string; file?: string },
    signal?: AbortSignal,
  ) {
    const deps: RoleSkillDeps = {
      prisma,
      companyOnboardingEnabled: true,
      roleSkillFetcher: fetcher,
    };
    return runAsTenant(tenant, () => readRoleSkill(deps, input, signal));
  }

  const storedCount = () => runAsSystem("test assertion", () => prisma.pinnedSkill.count());

  it("loads a role skill once, keeps it, and serves its files from the stored copy", async () => {
    const tenant = await space();
    const fetcher = fetcherOf({ "neville-copywriting": skillFolder("neville-copywriting") });

    expect(await read(tenant, fetcher, { name: " Neville-Copywriting " })).toEqual({
      name: "neville-copywriting",
      description: "How to write neville-copywriting",
      source: "plugin",
      readOnly: true,
      content: expect.stringContaining("Read references/guide.md first."),
      files: ["references/guide.md"],
    });
    expect(
      await read(tenant, fetcher, { name: "neville-copywriting", file: "./references/guide.md" }),
    ).toEqual({
      name: "neville-copywriting",
      file: "references/guide.md",
      content: "Lead with the benefit.\n",
    });
    expect(
      await read(tenant, fetcher, { name: "neville-copywriting", file: "../other/SKILL.md" }),
    ).toEqual({
      error: 'No file "../other/SKILL.md" in this skill.',
      files: ["references/guide.md"],
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toMatchObject({ subdir: "skills/neville-copywriting" });
    expect(await storedCount()).toBe(1);
  });

  it("loads a source once when several runs ask at the same time", async () => {
    const tenant = await space();
    const served = fetcherOf({ "ads-math": skillFolder("ads-math") });
    const release = deferred<void>();
    const fetcher = vi.fn<PluginRepoFetcher>(async (ref, signal) => {
      await release.promise;
      return served(ref, signal);
    });
    let storeReads = 0;
    const counting = new Proxy(prisma, {
      get(target, key) {
        const value = Reflect.get(target, key);
        if (key !== "pinnedSkill") return value;
        return {
          ...value,
          findUnique: async (args: Parameters<typeof value.findUnique>[0]) => {
            const row = await value.findUnique(args);
            storeReads += 1;
            return row;
          },
        };
      },
    });
    const deps = { prisma: counting, companyOnboardingEnabled: true, roleSkillFetcher: fetcher };

    const reads = [1, 2, 3].map(() =>
      runAsTenant(tenant, () => readRoleSkill(deps, { name: "ads-math" })),
    );
    await vi.waitFor(() => expect(storeReads).toBe(3));
    release.resolve();
    for (const answer of await Promise.all(reads))
      expect(answer).toMatchObject({ name: "ads-math" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await storedCount()).toBe(1);
  });

  it("answers an unreadable source with an error the bot can work around, and stores nothing", async () => {
    const tenant = await space();
    const failing = vi.fn<PluginRepoFetcher>(async () => {
      throw new Error("Request failed: HTTP 403");
    });

    expect(await read(tenant, failing, { name: "ads-budget" })).toEqual(UNAVAILABLE);
    expect(await storedCount()).toBe(0);

    const fetcher = fetcherOf({ "ads-budget": skillFolder("ads-budget") });
    expect(await read(tenant, fetcher, { name: "ads-budget" })).toMatchObject({
      name: "ads-budget",
    });
    expect(await storedCount()).toBe(1);
  });

  it("refuses a pin that loads anything but the declared skill", async () => {
    const tenant = await space();
    const renamed = fetcherOf({ "fazio-vsl": skillFolder("another-name") });
    await expect(read(tenant, renamed, { name: "fazio-vsl" })).rejects.toThrow(
      /does not load exactly the declared skill/,
    );
    const twoSkills = fetcherOf({
      "fazio-vsl": {
        ...skillFolder("fazio-vsl"),
        "extra/SKILL.md": "---\nname: extra\ndescription: Extra\n---\n\nBody.\n",
      },
    });
    await expect(read(tenant, twoSkills, { name: "fazio-vsl" })).rejects.toThrow(
      /does not load exactly the declared skill/,
    );
    expect(await storedCount()).toBe(0);
  });

  it("throws a fault in our own code instead of hiding it as an unreadable source", async () => {
    const tenant = await space();
    const broken = vi.fn<PluginRepoFetcher>(async () => {
      throw new TypeError("files is not iterable");
    });
    await expect(read(tenant, broken, { name: "hormozi-offers" })).rejects.toThrow(TypeError);
  });

  it("stops waiting when the run stops, and the load still finishes", async () => {
    const tenant = await space();
    const served = fetcherOf({ "dunford-positioning": skillFolder("dunford-positioning") });
    const release = deferred<void>();
    const fetcher = vi.fn<PluginRepoFetcher>(async (ref, signal) => {
      await release.promise;
      return served(ref, signal);
    });
    const run = new AbortController();

    const reading = read(tenant, fetcher, { name: "dunford-positioning" }, run.signal);
    run.abort(new Error("run stopped"));
    await expect(reading).rejects.toThrow("run stopped");
    release.resolve();
    await vi.waitFor(async () => expect(await storedCount()).toBe(1));
  });

  it("leaves a name no role declares, a lookup by id and a server with the flag off to the caller", async () => {
    const fetcher = fetcherOf({ "fazio-vsl": skillFolder("fazio-vsl") });
    const tenant = await space();
    expect(await read(tenant, fetcher, { name: "not-a-role-skill" })).toBeUndefined();
    expect(await read(tenant, fetcher, { skillId: "fazio-vsl" })).toBeUndefined();
    const off = await runAsTenant(tenant, () =>
      readRoleSkill({ prisma, roleSkillFetcher: fetcher }, { name: "fazio-vsl" }),
    );
    expect(off).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
  });

  describe("through skill_read", () => {
    function skillRead(
      tenant: { userId: string; spaceId: string },
      deps: { companyOnboardingEnabled?: boolean; roleSkillFetcher: PluginRepoFetcher },
      args: Record<string, unknown>,
    ) {
      const ctx = {
        deps: { prisma, ...deps },
        run: { spaceId: tenant.spaceId, userId: tenant.userId },
        tools: { builtins: [] },
        computer: { kind: "none", stored: { kind: "none" } },
        context: { signal: new AbortController().signal },
      } as unknown as RunContext;
      const toolCall = { args } as unknown as ToolCall;
      return runAsTenant(tenant, () => taskTools.skill_read!(ctx, toolCall));
    }

    it("reads a role skill and its files", async () => {
      const tenant = await space();
      const fetcher = fetcherOf({ "hormozi-leads": skillFolder("hormozi-leads") });
      const on = { companyOnboardingEnabled: true, roleSkillFetcher: fetcher };

      expect(await skillRead(tenant, on, { name: "hormozi-leads" })).toMatchObject({
        name: "hormozi-leads",
        source: "plugin",
        readOnly: true,
        files: ["references/guide.md"],
      });
      expect(
        await skillRead(tenant, on, { name: "hormozi-leads", file: "references/guide.md" }),
      ).toEqual({
        name: "hormozi-leads",
        file: "references/guide.md",
        content: "Lead with the benefit.\n",
      });
    });

    it("answers as before with the flag off", async () => {
      const fetcher = fetcherOf({ "hormozi-leads": skillFolder("hormozi-leads") });
      const tenant = await space();
      expect(
        await skillRead(tenant, { roleSkillFetcher: fetcher }, { name: "hormozi-leads" }),
      ).toEqual({ error: "Skill not found." });
      expect(fetcher).not.toHaveBeenCalled();
    });

    it("keeps a person's own skill of the same name", async () => {
      const tenant = await space();
      await runAsSystem("test fixture", () =>
        prisma.agentSkill.create({
          data: {
            ...tenant,
            name: "Hormozi-Leads",
            description: "My own way",
            content: "Call ten people a day.",
          },
        }),
      );
      const fetcher = fetcherOf({ "hormozi-leads": skillFolder("hormozi-leads") });

      expect(
        await skillRead(
          tenant,
          { companyOnboardingEnabled: true, roleSkillFetcher: fetcher },
          { name: "hormozi-leads" },
        ),
      ).toMatchObject({ name: "Hormozi-Leads", source: "user", content: "Call ten people a day." });
      expect(fetcher).not.toHaveBeenCalled();
    });

    it("tells the bot to carry on when the source cannot be read", async () => {
      const tenant = await space();
      const failing = vi.fn<PluginRepoFetcher>(async () => {
        throw new Error("Request failed: HTTP 503");
      });
      expect(
        await skillRead(
          tenant,
          { companyOnboardingEnabled: true, roleSkillFetcher: failing },
          { name: "hormozi-leads" },
        ),
      ).toEqual(UNAVAILABLE);
    });
  });
});
