import fs from "node:fs";
import path from "node:path";
import { dataDir, ensureDir } from "./paths.js";
import { newId } from "./store.js";
import type { Skill } from "./types.js";

function file(): string {
  return path.join(dataDir(), "skills.json");
}

export function loadSkills(): Skill[] {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), "utf8")) as Skill[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function save(skills: Skill[]): void {
  ensureDir(dataDir());
  const tmp = file() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(skills, null, 2), "utf8");
  fs.renameSync(tmp, file());
}

export function listSkills(): Skill[] {
  return loadSkills();
}

export function createSkill(input: Partial<Skill> = {}): Skill {
  const skills = loadSkills();
  const now = Date.now();
  const skill: Skill = {
    id: newId("skill"),
    name: input.name?.trim() || "Untitled skill",
    description: input.description?.trim() ?? "",
    body: input.body ?? "",
    triggers: input.triggers ?? [],
    triggerRule: input.triggerRule?.trim() ?? "",
    stateless: input.stateless ?? false,
    enabled: input.enabled ?? true,
    onlyIn: input.onlyIn ?? null,
    source: input.source ?? "created",
    createdAt: now,
    updatedAt: now,
  };
  skills.push(skill);
  save(skills);
  return skill;
}

export function updateSkill(id: string, patch: Partial<Skill>): Skill | null {
  const skills = loadSkills();
  const at = skills.findIndex((skill) => skill.id === id);
  if (at < 0) return null;
  skills[at] = { ...skills[at], ...patch, id, updatedAt: Date.now() };
  save(skills);
  return skills[at];
}

export function deleteSkill(id: string): void {
  save(loadSkills().filter((skill) => skill.id !== id));
}

export function toggleSkill(id: string, enabled: boolean): Skill | null {
  return updateSkill(id, { enabled });
}

/** A folder picked by the user: its SKILL.md becomes a skill. */
export function addSkillFolder(dir: string): { ok: boolean; error?: string; skill?: Skill } {
  try {
    const body = fs.readFileSync(path.join(dir, "SKILL.md"), "utf8");
    const front = /^\s*---\s*([\s\S]*?)\s*---\s*([\s\S]*)$/.exec(body);
    const meta = front?.[1] ?? "";
    const content = front?.[2] ?? body;
    const name = /(?:^|\n)\s*name:\s*(.+)/.exec(meta)?.[1]?.trim().replace(/^["']|["']$/g, "") || path.basename(dir);
    const description = /(?:^|\n)\s*description:\s*(.+)/.exec(meta)?.[1]?.trim().replace(/^["']|["']$/g, "") ?? "";
    const skill = createSkill({ name, description, body: content.trim(), source: "added" });
    return { ok: true, skill };
  } catch {
    return { ok: false, error: "No SKILL.md in that folder" };
  }
}
