import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

/**
 * Which Roblox experience is running, read from the log Roblox itself keeps on
 * this computer. No Roblox account is linked and no cookies are used: only the
 * public id of the experience is taken from the log, to look up its public name.
 */
const MAX_FIRST_READ = 16 * 1024 * 1024;

export type Joined = { universe?: string; place?: string } | null;

const EVENT =
  /! Joining game '[0-9a-f-]{36}' place (\d+)|game_join_loadtime:.*?universeid:(\d+)|Time to disconnect replication data:/gi;

/** Walk through new log text: the last join or leave in it decides where we are */
export function follow(text: string, at: Joined): Joined {
  for (const m of text.matchAll(EVENT)) {
    if (m[1]) at = { place: m[1] };
    else if (m[2]) at = { ...at, universe: m[2] };
    else at = null;
  }
  return at;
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

export class RobloxWatcher {
  #file?: string;
  #read = 0;
  #rest = "";
  #at: Joined = null;
  #since = 0;

  constructor(private folder = join(process.env.LOCALAPPDATA ?? "", "Roblox", "logs")) {}

  reset() {
    this.#file = undefined;
    this.#read = 0;
    this.#rest = "";
    this.#at = null;
    this.#since = 0;
  }

  /** Name of the experience being played, or null in the Roblox menu */
  async current(): Promise<string | null> {
    this.#since ||= Date.now();
    try {
      await this.#readLog();
    } catch {
      return null; // no log folder, or the file was rotated away
    }
    return this.#at ? nameOf(this.#at) : null;
  }

  async #readLog() {
    let newest: { path: string; at: number } | undefined;
    for (const name of await readdir(this.folder)) {
      if (!name.includes("Player") || !name.endsWith(".log")) continue;
      const path = join(this.folder, name);
      const { mtimeMs } = await stat(path);
      // a log that stopped before Roblox started belongs to an earlier session
      if (path !== this.#file && mtimeMs < this.#since - 60_000) continue;
      if (!newest || mtimeMs > newest.at) newest = { path, at: mtimeMs };
    }
    if (!newest) return;
    if (newest.path !== this.#file) {
      this.#file = newest.path;
      this.#read = 0;
      this.#rest = "";
      this.#at = null;
    }
    const handle = await open(newest.path, "r");
    try {
      const { size } = await handle.stat();
      const from = Math.max(this.#read, size - MAX_FIRST_READ);
      if (size <= from) return;
      const buffer = Buffer.alloc(size - from);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, from);
      this.#read = from + bytesRead;
      // keep the unfinished last line for the next read
      const text = this.#rest + buffer.toString("latin1", 0, bytesRead);
      const end = text.lastIndexOf("\n") + 1;
      this.#rest = text.slice(end);
      this.#at = follow(text.slice(0, end), this.#at);
    } finally {
      await handle.close();
    }
  }
}
