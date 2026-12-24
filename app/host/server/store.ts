import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chatsDir, ensureDir } from "./paths.js";
import type { Chat, GateMode, ThinkingLevel } from "./types.js";

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(12).toString("hex")}`;
}

const THINKING: ThinkingLevel[] = ["none", "default", "low", "medium", "high", "max"];

/** Coerce a persisted chat to the current shape (older chats stored thinking as a boolean). */
export function normalizeChat(chat: Chat): Chat {
  const thinking = chat.thinking as unknown;
  return {
    ...chat,
    thinking: THINKING.includes(thinking as ThinkingLevel) ? (thinking as ThinkingLevel) : "default",
    model: chat.model ?? null,
    messages: Array.isArray(chat.messages) ? chat.messages : [],
  };
}

function chatFile(dir: string, id: string): string {
  return path.join(dir, `${id}.json`);
}

export class ChatStore {
  constructor(private dir: string = chatsDir()) {
    ensureDir(this.dir);
  }

  list(): Chat[] {
    let files: string[];
    try {
      files = fs.readdirSync(this.dir).filter((f) => f.endsWith(".json"));
    } catch {
      return [];
    }
    const chats: Chat[] = [];
    for (const file of files) {
      try {
        const chat = JSON.parse(fs.readFileSync(path.join(this.dir, file), "utf8")) as Chat;
        if (chat && typeof chat.id === "string") chats.push(normalizeChat(chat));
      } catch {
        /* a corrupt chat file is skipped */
      }
    }
    return chats.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id: string): Chat | null {
    try {
      return normalizeChat(JSON.parse(fs.readFileSync(chatFile(this.dir, id), "utf8")) as Chat);
    } catch {
      return null;
    }
  }

  save(chat: Chat): void {
    const tmp = chatFile(this.dir, chat.id) + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(chat, null, 2), "utf8");
    fs.renameSync(tmp, chatFile(this.dir, chat.id));
  }

  delete(id: string): void {
    try {
      fs.unlinkSync(chatFile(this.dir, id));
    } catch {
      /* already gone */
    }
  }

  create(opts: {
    title?: string;
    workspace: string;
    mode?: GateMode;
    useTools?: boolean;
    thinking?: ThinkingLevel;
  }): Chat {
    const now = Date.now();
    const chat: Chat = {
      id: newId("chat"),
      title: opts.title || "New chat",
      workspace: opts.workspace,
      sessionId: newId("mcv"),
      mode: opts.mode ?? "manual",
      useTools: opts.useTools ?? true,
      thinking: opts.thinking ?? "default",
      model: null,
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    this.save(chat);
    return chat;
  }
}
