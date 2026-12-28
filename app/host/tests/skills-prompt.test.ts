import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createSkill, deleteSkill } from "../server/skills.js";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-skills-"));
process.env.MCV_DATA_DIR = dataDir;

import { systemPrompt } from "../server/agent/loop.js";
import { defaultConfig } from "../server/config.js";
import type { Chat } from "../server/types.js";

const config = defaultConfig();
const chat = { id: "chat_test", workspace: "C:/work/one", mode: "manual" } as Chat;

function makeSkill(patch: Partial<Parameters<typeof createSkill>[0]>): ReturnType<typeof createSkill> {
  return createSkill({ body: "Apply this exact procedure.", ...patch });
}

describe("skill instructions in the system prompt", () => {
  it("injects the full body when a trigger phrase appears", () => {
    const skill = makeSkill({
      name: "Extract Email",
      description: "extract an email",
      body: "RULE: answer with the spelling only, never guess names.",
      triggers: ["spelling"],
    });
    const prompt = systemPrompt(chat, config, [], "here is the spelling of my address");
    expect(prompt).toContain("RULE: answer with the spelling only");
    expect(prompt).toContain("# Skill: Extract Email");
    deleteSkill(skill.id);
  });

  it("keeps a non-matching skill out, listing it only", () => {
    const skill = makeSkill({
      name: "Other Skill",
      description: "something else",
      body: "SECRET BODY MUST NOT LEAK",
      triggers: ["review"],
    });
    const prompt = systemPrompt(chat, config, [], "estrai la email dallo spelling");
    expect(prompt).not.toContain("SECRET BODY MUST NOT LEAK");
    expect(prompt).toContain("Other Skill — something else");
    deleteSkill(skill.id);
  });

  it("honours the workspace restriction", () => {
    const skill = makeSkill({
      name: "Only here",
      description: "only one workspace",
      body: "WORKSPACE BOUND BODY",
      triggers: ["spelling"],
      onlyIn: "C:/work/two",
    });
    expect(systemPrompt(chat, config, [], "spelling")).not.toContain("WORKSPACE BOUND BODY");
    const elsewhere = { ...chat, workspace: "C:/work/two" } as Chat;
    expect(systemPrompt(elsewhere, config, [], "spelling")).toContain("WORKSPACE BOUND BODY");
    deleteSkill(skill.id);
  });

  it("ignores disabled skills and respects the skills switch", () => {
    const skill = makeSkill({
      name: "Disabled skill",
      description: "off",
      body: "DISABLED BODY",
      triggers: ["spelling"],
      enabled: false,
    });
    expect(systemPrompt(chat, config, [], "spelling")).not.toContain("DISABLED BODY");
    const off = { ...config, toolGroupsOff: ["skills"] };
    expect(systemPrompt(chat, off, [], "spelling")).not.toContain("Saved skill");
    deleteSkill(skill.id);
  });
});
