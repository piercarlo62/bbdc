export interface ChatSession {
  chatId: string;
  abort: AbortController | null;
  allowAlways: Set<string>;
  busy: boolean;
}

export class SessionManager {
  private sessions = new Map<string, ChatSession>();

  get(chatId: string): ChatSession {
    let session = this.sessions.get(chatId);
    if (!session) {
      session = { chatId, abort: null, allowAlways: new Set(), busy: false };
      this.sessions.set(chatId, session);
    }
    return session;
  }

  remove(chatId: string): void {
    const session = this.sessions.get(chatId);
    if (session?.abort) session.abort.abort();
    this.sessions.delete(chatId);
  }

  isBusy(chatId: string): boolean {
    return this.sessions.get(chatId)?.busy ?? false;
  }
}
