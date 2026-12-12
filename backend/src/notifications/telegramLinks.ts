import { randomBytes } from "node:crypto";
import { privateTelegramId } from "./telegram.js";

type Link = {
  session: string;
  key: string;
  expires: number;
  chat?: string;
  label?: string;
  conflict?: boolean;
};
type Update = {
  update_id: number;
  message?: {
    text?: string;
    chat?: { type?: string; id?: number };
    from?: { id?: number; is_bot?: boolean; first_name?: string; username?: string };
  };
};

// One dedicated project bot, one update reader shared by all signed-in Residents.
export class TelegramLinks {
  private links = new Map<string, Link>();
  private bot?: string;
  private offset?: number;
  private reading?: Promise<void>;
  private nextRead = 0;

  constructor(private token: string, private now: () => Date, private request: typeof fetch = fetch) {}

  private async call(method: string, body: object) {
    const response = await this.request("https://api.telegram.org/bot" + this.token + "/" + method, {
      method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(5000), redirect: "error",
    });
    if (!response.ok) throw new Error("Bot unavailable");
    const result = await response.json();
    if (result?.ok !== true) throw new Error("Bot unavailable");
    return result.result;
  }

  private expire() {
    const time = this.now().getTime();
    for (const [owner, link] of this.links) if (time >= link.expires) this.links.delete(owner);
    return time;
  }

  async start(owner: string, session: string) {
    if (!this.bot) {
      const me = await this.call("getMe", {});
      if (!me?.is_bot || typeof me.username !== "string" || !/^[a-zA-Z0-9_]{4,32}$/.test(me.username))
        throw new Error("Invalid bot");
      this.bot = me.username;
    }
    const expires = this.expire() + 5 * 60_000;
    const key = randomBytes(24).toString("base64url");
    this.links.set(owner, { session, key, expires });
    return { key, bot: this.bot };
  }

  private async poll() {
    const updates: Update[] = await this.call("getUpdates", { offset: this.offset, limit: 100, timeout: 0 });
    if (!Array.isArray(updates)) throw new Error("Invalid updates");
    this.expire();
    const byKey = new Map([...this.links.values()].map(link => [link.key, link]));
    for (const update of updates) {
      if (!Number.isSafeInteger(update?.update_id)) continue;
      this.offset = update.update_id + 1;
      const msg = update.message;
      if (msg?.chat?.type !== "private" || msg.from?.is_bot !== false || msg.chat.id !== msg.from.id) continue;
      const match = /^\/start ([\w-]{32})$/.exec(msg.text ?? "");
      const chat = privateTelegramId(String(msg.chat.id));
      const link = match && byKey.get(match[1]);
      if (!chat || !link) continue;
      if (link.chat && link.chat !== chat) { link.conflict = true; continue; }
      link.chat = chat;
      link.label = msg.from.username ? "@" + msg.from.username : msg.from.first_name || "Private chat";
    }
  }

  private lookup(owner: string, session: string, key: string) {
    this.expire();
    const link = this.links.get(owner);
    return link && link.session === session && link.key === key && !link.conflict ? link : null;
  }

  async check(owner: string, session: string, key: string) {
    if (!this.lookup(owner, session, key)) return null;
    const time = this.now().getTime();
    if (!this.reading && time >= this.nextRead) {
      this.nextRead = time + 1500;
      this.reading = this.poll().finally(() => { this.reading = undefined; });
    }
    await this.reading;
    const link = this.lookup(owner, session, key);
    return link ? { label: link.label ?? null } : null;
  }

  take(owner: string, session: string, key: string) {
    const link = this.lookup(owner, session, key);
    if (!link?.chat) return null;
    this.links.delete(owner);
    return link.chat;
  }

  clear(owner: string) { this.links.delete(owner); }
}
