import { createHash } from "node:crypto";
import path from "node:path";
import type { PortableFile } from "@rakazo/adapter-kit";
import { WorkspacePathError } from "../computers/screens/computer-support.js";

const PARALLEL_WRITES = 8;

/**
 * The name keeps the folder readable; the suffix from the skill's id keeps two skills whose
 * names reduce alike from writing into one folder.
 */
function skillFolder(skill: { id: string; name: string }): string {
  const slug = skill.name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-.]+|-+$/g, "")
    .slice(0, 64);
  const suffix = createHash("sha256").update(skill.id).digest("hex").slice(0, 8);
  return path.posix.join("skills", `${slug || "skill"}-${suffix}`);
}

function skillFilePath(folder: string, relative: string): string {
  const segments = relative.split("/");
  if (
    relative.includes("\\") ||
    relative.includes("\0") ||
    /^[a-zA-Z]:/.test(relative) ||
    segments.some((segment) => segment === "" || segment === "." || segment === "..")
  ) {
    throw new WorkspacePathError(`Skill file path "${relative}" leaves the skill folder`);
  }
  return path.posix.join(folder, relative);
}

export function hasRunnableFile(files: Record<string, string>): boolean {
  return Object.entries(files).some(
    ([relative, text]) => text.startsWith("#!") || /(^|\/)scripts\//.test(relative),
  );
}

/**
 * Writes every file of a skill into its folder, overwriting what an earlier read wrote, and
 * answers the folder. Checks every path before writing any, so a bad path writes nothing. A
 * skill with nothing to run writes nothing, so reading it never starts the computer.
 */
export async function writeSkillFiles(
  write: (file: PortableFile) => Promise<void>,
  skill: { id: string; name: string; files: Record<string, string> },
): Promise<string | undefined> {
  if (!hasRunnableFile(skill.files)) return undefined;
  const folder = skillFolder(skill);
  const encoder = new TextEncoder();
  const files: PortableFile[] = Object.entries(skill.files).map(([relative, text]) => ({
    path: skillFilePath(folder, relative),
    content: encoder.encode(text),
    executable: text.startsWith("#!"),
  }));
  for (let start = 0; start < files.length; start += PARALLEL_WRITES) {
    await Promise.all(files.slice(start, start + PARALLEL_WRITES).map(write));
  }
  return folder;
}
