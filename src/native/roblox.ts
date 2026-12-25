import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

/**
 * Which Roblox experience is running, read from the log Roblox itself keeps on
 * this computer. No Roblox account is linked and no cookies are used: only the
 * public id of the experience is taken from the log, to look up its public name.
 */
const MAX_FIRST_READ = 16 * 1024 * 1024;

export type Joined = { universe?: string; place?: string } | null;

/** What one log says so far */
export interface Session {
  at: Joined;
  /** when the current experience was joined, from the log's own clock */
  joined: number;
  /** a join was started and the connection isn't up yet */
  joining: boolean;
  /** connections that are up: two for a moment while switching experiences */
  open: number;
}

export const newSession = (): Session => ({ at: null, joined: 0, joining: false, open: 0 });

const EVENT =
  /! Joining game '[0-9a-f-]{36}' place (\d+)|game_join_loadtime:.*?universeid:(\d+)|(Replicator created:|serverId:)|(Time to disconnect replication data:)|(leaveUGCGameInternal)/i;

/**
 * Walk through new log text. When someone switches experiences, the old
 * connection can close before or after the new one opens, so a disconnect only
 * means "left" when no other experience is open or being joined.
 */
export function follow(text: string, session: Session): Session {
  const s = { ...session };
  for (const line of text.split("\n")) {
    const m = EVENT.exec(line);
    if (!m) continue;
    if (m[1]) {
      s.at = { place: m[1] };
      s.joined = Date.parse(line.slice(0, line.indexOf(","))) || s.joined + 1;
      s.joining = true;
    } else if (m[2]) {
      if (s.at) s.at = { ...s.at, universe: m[2] };
    } else if (m[3]) {
      if (s.joining) s.open++;
      s.joining = false;
    } else if (m[4]) {
      const switching = s.open > (s.joining ? 0 : 1);
      s.open = Math.max(0, s.open - 1);
      if (!switching) Object.assign(s, newSession());
    } else {
      Object.assign(s, newSession()); // back in the Roblox menu
    }
  }
  return s;
}

/** "[UPDATE 21] Adopt Me!" -> "Adopt Me!" */
export function cleanName(raw: string) {
  const bare = raw.replace(/\[[^\]]*\]|【[^】]*】/g, " ").replace(/\s+/g, " ").trim();
  return Array.from(bare || raw.trim()).slice(0, 48).join("").trim();
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000), credentials: "omit" });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

const names = new Map<string, string>();

async function nameOf(at: NonNullable<Joined>): Promise<string | null> {
  const key = at.universe ?? `place:${at.place}`;
  const known = names.get(key);
  if (known) return known;
  try {
    const universe =
      at.universe ??
      ((await getJson(`https://apis.roblox.com/universes/v1/places/${at.place}/universe`)) as { universeId?: number })
        .universeId;
    if (!universe) return null;
    const found = (await getJson(`https://games.roblox.com/v1/games?universeIds=${universe}`)) as {
      data?: { name?: string }[];
    };
    const name = found.data?.[0]?.name;
    if (!name) return null;
    names.set(key, cleanName(name));
    return names.get(key)!;
  } catch {
    return null; // offline or rate limited: the next scan tries again
  }
}

interface Log extends Session {
  read: number;
  rest: string;
}

// a new Roblox window can open a little before the old one is gone
const OVERLAP = 15_000;

export class RobloxWatcher {
  #logs = new Map<string, Log>();
  #since = 0;

  constructor(private folder = join(process.env.LOCALAPPDATA ?? "", "Roblox", "logs")) {}

  reset() {
    this.#logs.clear();
    this.#since = 0;
  }

  /** Whether the user is currently inside a Roblox experience (not menu/background) */
  async inGame(startedAt?: number): Promise<boolean> {
    return (await this.activeSession(startedAt)) !== null;
  }

  /** Name of the experience being played, or null in the Roblox menu */
  async current(startedAt?: number): Promise<string | null> {
    const at = await this.activeSession(startedAt);
    return at ? nameOf(at) : null;
  }

  /** Active experience IDs from the Roblox log, or null when not in a game */
  async activeSession(startedAt?: number): Promise<Joined> {
    this.#since ||= Date.now();
    try {
      return await this.#playing(startedAt);
    } catch {
      return null; // no log folder, or a file was rotated away
    }
  }

  /**
   * Starting an experience from the website opens another Roblox, with its own
   * log, that either takes over or hands the join to the one already open. So
   * every live log is followed and the latest join wins.
   */
  async #playing(startedAt?: number): Promise<Joined> {
    const cutoff = startedAt && startedAt > 0 ? startedAt - 5_000 : this.#since - 60_000;
    const found: { path: string; changed: number; created: number }[] = [];
    for (const name of await readdir(this.folder)) {
      if (!name.includes("Player") || !name.endsWith(".log")) continue;
      const path = join(this.folder, name);
      const { mtimeMs, birthtimeMs } = await stat(path);
      // a log that stopped before Roblox started belongs to an earlier session
      if (!this.#logs.has(path) && mtimeMs < cutoff) continue;
      found.push({ path, changed: mtimeMs, created: birthtimeMs });
    }
    const newest = Math.max(...found.map((f) => f.created));
    let best: Log | undefined;
    for (const f of found) {
      // it went quiet when a newer Roblox opened: that one was closed
      if (f.created < newest && f.changed < newest + OVERLAP && Date.now() > newest + OVERLAP) {
        this.#logs.delete(f.path);
        continue;
      }
      const log = await this.#readLog(f.path);
      if (log.at && log.open > 0 && (!best || log.joined > best.joined)) best = log;
    }
    return best?.at ?? null;
  }

  async #readLog(path: string): Promise<Log> {
    let log = this.#logs.get(path) ?? { ...newSession(), read: 0, rest: "" };
    const handle = await open(path, "r");
    try {
      const { size } = await handle.stat();
      const from = Math.max(log.read, size - MAX_FIRST_READ);
      if (size > from) {
        const buffer = Buffer.alloc(size - from);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, from);
        // keep the unfinished last line for the next read
        const text = log.rest + buffer.toString("latin1", 0, bytesRead);
        const end = text.lastIndexOf("\n") + 1;
        log = { ...follow(text.slice(0, end), log), read: from + bytesRead, rest: text.slice(end) };
      }
    } finally {
      await handle.close();
    }
    this.#logs.set(path, log);
    return log;
  }
}
