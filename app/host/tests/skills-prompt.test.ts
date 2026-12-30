import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createSkill, deleteSkill } from "../server/skills.js";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-skills-"));
process.env.MCV_DATA_DIR = dataDir;

import { AgentLoop, skillMatches, skillsForMessage, statelessForSkills, systemPrompt, triggerMatches } from "../server/agent/loop.js";
import { defaultConfig } from "../server/config.js";
import { SessionManager } from "../server/agent/sessions.js";
import { createToolRegistry } from "../server/agent/tools/index.js";
import { BasaltClient } from "../server/basalt/client.js";
import { ChatStore } from "../server/store.js";
import type { Logger } from "../server/logger.js";
import type { AgentEvent, Chat, McvConfig } from "../server/types.js";

const logger = {
  info() {},
  warn() {},
  error() {},
  raw() {},
  tail() {
    return [];
  },
  subscribe() {
    return () => {};
  },
} as unknown as Logger;

function chunkText(text: string): string {
  return (
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n` +
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n` +
    "data: [DONE]\n\n"
  );
}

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

  it("announces the skill while the answer streams and keeps its name on the message", async () => {
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end(chunkText("ok"));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    const skill = makeSkill({
      name: "Spelling skill",
      description: "normalises a dictated address",
      body: "SPELLING BODY",
      triggers: ["spelling"],
    });
    const events: AgentEvent[] = [];
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const chat = store.create({ workspace: "C:/work/one", mode: "manual" });
    const turnConfig: McvConfig = {
      ...config,
      models: [{ alias: "mock", model: "mock", gpu: "", kv: "", maxContext: 0, vision: "", effort: "default" }],
    };
    const loop = new AgentLoop({
      config: turnConfig,
      logger,
      registry: createToolRegistry(turnConfig, logger),
      sessions: new SessionManager(),
      getClient: () => new BasaltClient(`http://127.0.0.1:${port}`, "", logger),
      getModel: () => "mock",
      getStats: () => null,
      emit: (_chatId, event) => events.push(event),
      askApproval: async () => "allow",
      save: (saved) => store.save(saved),
    });
    await loop.runTurn(chat, "please do the spelling of my address");
    expect(events.some((event) => event.kind === "skill" && event.skill === "Spelling skill")).toBe(true);
    expect(chat.messages.at(-1)?.skills).toEqual(["Spelling skill"]);
    deleteSkill(skill.id);
    await new Promise<void>((resolve) => server.close(() => resolve()));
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

describe("skill trigger rules", () => {
  it("evaluates AND, OR, parentheses and quoted phrases", () => {
    expect(triggerMatches("spelling", "estrai la email dal seguente spelling")).toBe(true);
    expect(triggerMatches("spelling AND email", "spelling of my email")).toBe(true);
    expect(triggerMatches("spelling AND email", "just spelling")).toBe(false);
    expect(triggerMatches("email OR address", "an address please")).toBe(true);
    expect(triggerMatches("(spelling OR address) AND email", "spelling the email")).toBe(true);
    expect(triggerMatches('"extract email" OR address', "please extract email now")).toBe(true);
    expect(triggerMatches("", "anything")).toBe(false);
  });

  it("fires on the skill name even when the rule does not match", () => {
    const skill = makeSkill({ name: "Extract Email", triggerRule: "spelling AND email" });
    expect(skillMatches(skill, "extract email please")).toBe(true);
    expect(skillMatches(skill, "something unrelated")).toBe(false);
    deleteSkill(skill.id);
  });

  it("respects the chat's own skill selection and exposes stateless skills", () => {
    const first = makeSkill({ name: "First", triggerRule: "alpha", stateless: true });
    const second = makeSkill({ name: "Second", triggerRule: "alpha" });
    const restricted = { ...chat, skills: [first.id] } as Chat;
    const matched = skillsForMessage(config, restricted, "alpha please");
    expect(matched.map((skill) => skill.name)).toEqual(["First"]);
    expect(matched[0].stateless).toBe(true);
    const all = skillsForMessage(config, chat, "alpha please").map((skill) => skill.name);
    expect(all).toEqual(expect.arrayContaining(["First", "Second"]));
    deleteSkill(first.id);
    deleteSkill(second.id);
  });
});

describe("chat-level skill overrides", () => {
  it("lets the chat rule replace the skill rule", () => {
    const skill = makeSkill({ name: "Overridable", triggerRule: "alpha" });
    const scoped = { ...chat, skillSettings: { [skill.id]: { rule: "beta" } } } as Chat;
    expect(skillMatches(skill, "beta please", scoped.skillSettings?.[skill.id]?.rule)).toBe(true);
    expect(skillMatches(skill, "alpha please", scoped.skillSettings?.[skill.id]?.rule)).toBe(false);
    expect(skillMatches(skill, "alpha please")).toBe(true);
    deleteSkill(skill.id);
  });

  it("lets the chat switch override the stateless flag", () => {
    const stateless = makeSkill({ name: "Quiet", triggerRule: "x", stateless: true });
    const stateful = makeSkill({ name: "Loud", triggerRule: "y", stateless: false });
    const quiet = { ...chat, skillSettings: { [stateless.id]: { stateless: false } } } as Chat;
    expect(statelessForSkills(chat, [stateless])).toBe(true);
    expect(statelessForSkills(quiet, [stateless])).toBe(false);
    expect(statelessForSkills(chat, [stateful])).toBe(false);
    deleteSkill(stateless.id);
    deleteSkill(stateful.id);
  });
});
