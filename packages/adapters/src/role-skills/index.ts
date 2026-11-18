import { deadlineSignal, findSkillByName, withAbort } from "@rakazo/core";
import type { RoleSkill } from "@rakazo/core/company";
import { ROLE_SKILLS } from "@rakazo/core/company";
import type { PrismaClient } from "@rakazo/db";
import { readJsonColumn } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import * as z from "zod";
import type { PluginRepoFetcher } from "../integrations/plugin-connectors.js";
import { isPluginLoadFault, previewPluginInstall } from "../integrations/plugin-connectors.js";
import type { PinnedSkillSource } from "./sources.js";
import { pinnedSkillSource } from "./sources.js";

export interface RoleSkillDeps {
  prisma: PrismaClient;
  companyOnboardingEnabled?: boolean;
  roleSkillFetcher?: PluginRepoFetcher;
}

const LOAD_TIMEOUT_MS = 20_000;
const UNAVAILABLE = "This skill cannot be loaded right now. Carry on without it and say so.";

const FilesSchema = z.record(z.string(), z.string());

interface PinnedSkillContent {
  name: string;
  description: string;
  content: string;
  files: Record<string, string>;
}

class PinnedSkillMismatchError extends Error {
  constructor(source: PinnedSkillSource) {
    super(`Pinned skill source ${source} does not load exactly the declared skill`);
    this.name = "PinnedSkillMismatchError";
  }
}

/**
 * Answers a `skill_read` the person's own skills and the built-ins did not: the role skill of
 * that name, the same public text for every Space. Undefined means the name is not a role skill
 * here, so the caller keeps its own "Skill not found.".
 */
export async function readRoleSkill(
  deps: RoleSkillDeps,
  input: { name?: string; skillId?: string; file?: string },
  signal?: AbortSignal,
): Promise<Record<string, unknown> | undefined> {
  if (deps.companyOnboardingEnabled !== true || input.skillId || !input.name) return undefined;
  const skill = findSkillByName(ROLE_SKILLS, input.name);
  if (!skill) return undefined;
  const source = pinnedSkillSource(skill);
  const pinned = (await storedSkill(deps.prisma, source)) ?? (await loadOnce(deps, skill, signal));
  if (!pinned) return { error: UNAVAILABLE };
  const paths = Object.keys(pinned.files).sort();
  const wanted = input.file?.trim().replace(/^\.\//, "");
  if (wanted) {
    const text = pinned.files[wanted];
    if (text === undefined) return { error: `No file "${wanted}" in this skill.`, files: paths };
    return { name: pinned.name, file: wanted, content: text };
  }
  return {
    name: pinned.name,
    description: pinned.description,
    source: "plugin",
    readOnly: true,
    content: pinned.content,
    ...(paths.length ? { files: paths } : {}),
  };
}

async function storedSkill(
  prisma: PrismaClient,
  source: PinnedSkillSource,
): Promise<PinnedSkillContent | undefined> {
  const row = await prisma.pinnedSkill.findUnique({ where: { source } });
  if (!row) return undefined;
  const files = readJsonColumn(
    FilesSchema,
    row.files,
    { table: "pinned_skills", column: "files", id: source },
    "reject",
  );
  return { name: row.name, description: row.description, content: row.content, files };
}

const loading = new Map<PinnedSkillSource, Promise<PinnedSkillContent | undefined>>();

function loadOnce(
  deps: RoleSkillDeps,
  skill: RoleSkill,
  signal: AbortSignal | undefined,
): Promise<PinnedSkillContent | undefined> {
  const source = pinnedSkillSource(skill);
  let load = loading.get(source);
  if (!load) {
    load = loadAndStore(deps, skill, source).finally(() => loading.delete(source));
    loading.set(source, load);
  }
  return signal ? withAbort(load, signal) : load;
}

async function loadAndStore(
  deps: RoleSkillDeps,
  skill: RoleSkill,
  source: PinnedSkillSource,
): Promise<PinnedSkillContent | undefined> {
  let plugin: Awaited<ReturnType<typeof previewPluginInstall>>;
  try {
    plugin = await previewPluginInstall({
      source,
      fetcher: deps.roleSkillFetcher,
      signal: deadlineSignal(LOAD_TIMEOUT_MS),
    });
  } catch (error) {
    if (isPluginLoadFault(error)) throw error;
    getLogger().warn("role skill source could not be read", { source, error });
    return undefined;
  }
  const [entry, ...others] = plugin.skills;
  if (
    !entry ||
    others.length > 0 ||
    entry.name !== skill.name ||
    plugin.skipped.length > 0 ||
    plugin.builtinNames.length > 0
  ) {
    throw new PinnedSkillMismatchError(source);
  }
  const pinned: PinnedSkillContent = {
    name: entry.name,
    description: entry.description,
    content: entry.content,
    files: entry.files ?? {},
  };
  await deps.prisma.pinnedSkill.createMany({
    data: [{ source, ...pinned }],
    skipDuplicates: true,
  });
  return pinned;
}
