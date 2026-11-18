import type { RoleSkill, RoleSkillSourceId } from "@rakazo/core/company";

interface SkillRepository {
  url: string;
  commit: string;
  subdir: string;
}

const REPOSITORIES: Record<RoleSkillSourceId, SkillRepository> = {
  house: {
    url: "https://github.com/uppifyagency/vlad-skills",
    commit: "02c40be5bc7bbbf30d67f9c678c2a4e64f410019",
    subdir: "skills",
  },
  ads: {
    url: "https://github.com/agricidaniel/claude-ads",
    commit: "fc3908e786c318776df89a3a098333da377364be",
    subdir: "skills",
  },
};

export type PinnedSkillSource = string & { readonly __brand: "PinnedSkillSource" };

export function pinnedSkillSource(skill: RoleSkill): PinnedSkillSource {
  const repository = REPOSITORIES[skill.source];
  return `${repository.url}@${repository.commit}#${repository.subdir}/${skill.name}` as PinnedSkillSource;
}
