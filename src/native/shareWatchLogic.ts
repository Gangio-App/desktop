/**
 * Pure logic for noticing shareable windows (no Electron imports, so it can
 * be tested on its own).
 *
 * While the user is in a voice call the shell lists the open windows every
 * few seconds and asks the page "share this?" when a window whose title
 * contains one of the keywords (YouTube, Twitch, a game...) opens, changes to
 * such a title, or comes to the front.
 */

/** Words looked for in window titles when the page sends none */
export const DEFAULT_SHARE_KEYWORDS = [
  "YouTube",
  "Twitch",
  "Netflix",
  "Disney+",
  "Prime Video",
  "Kick",
  "Minecraft",
  "VALORANT",
  "League of Legends",
  "Counter-Strike",
  "Fortnite",
  "Roblox",
];

/** Most keywords accepted from the page, and their longest length */
export const MAX_KEYWORDS = 50;
export const MAX_KEYWORD_LENGTH = 40;

export interface WindowInfo {
  /** desktopCapturer id, e.g. "window:1234:0" */
  id: string;
  /** Window title */
  name: string;
}

export interface ShareableWindow extends WindowInfo {
  /** The keyword found in the title, spelled as in the keyword list */
  keyword: string;
  /** "opened": new window or its title changed; "focused": came to the front */
  reason: "opened" | "focused";
}

export interface ShareWatchState {
  /** Whether a first listing has been taken */
  started: boolean;
  /** Keyword matched per window id in the last listing */
  seen: Map<string, string | undefined>;
  /** Front-most window (not ours) in the last listing */
  top?: string;
  /** "id|keyword" pairs already offered, each is offered once per call */
  offered: Set<string>;
}

export function createShareWatchState(): ShareWatchState {
  return { started: false, seen: new Map(), offered: new Set() };
}

/**
 * Keep keywords the page sent that are usable strings, without duplicates
 */
export function cleanKeywords(input: unknown): string[] {
  if (!Array.isArray(input)) return [...DEFAULT_SHARE_KEYWORDS];
  const out: string[] = [];
  const lower = new Set<string>();
  for (const value of input) {
    if (typeof value !== "string") continue;
    const word = value.trim();
    if (!word || word.length > MAX_KEYWORD_LENGTH) continue;
    if (lower.has(word.toLowerCase())) continue;
    lower.add(word.toLowerCase());
    out.push(word);
    if (out.length >= MAX_KEYWORDS) break;
  }
  return out;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The first keyword found in a title as a whole word (case ignored), so
 * "Kick" matches "Kick - Opera" but not "Kickstarter"
 */
export function matchKeyword(
  title: string,
  keywords: readonly string[],
): string | undefined {
  if (!title) return;
  for (const keyword of keywords) {
    const re = new RegExp(
      `(^|[^\\p{L}\\p{N}])${escape(keyword)}($|[^\\p{L}\\p{N}])`,
      "iu",
    );
    if (re.test(title)) return keyword;
  }
}

/**
 * Compare a new window listing (front-most first) with the last one and
 * return at most one window worth offering.
 *
 * - The first listing after watching starts only offers the front window,
 *   so joining a call with ten tabs open does not ask about all of them.
 * - Each window + keyword is offered once per call.
 * - Our own windows (`ownIds`) are never offered.
 */
export function nextShareable(
  state: ShareWatchState,
  windows: readonly WindowInfo[],
  keywords: readonly string[],
  ownIds: ReadonlySet<string> = new Set(),
): ShareableWindow | undefined {
  const seen = new Map<string, string | undefined>();
  let top: WindowInfo | undefined;
  let found: ShareableWindow | undefined;

  for (const win of windows) {
    if (ownIds.has(win.id) || !win.name) continue;
    top ??= win;
    const keyword = matchKeyword(win.name, keywords);
    seen.set(win.id, keyword);
    if (!keyword || found || !state.started) continue;
    if (state.offered.has(`${win.id}|${keyword}`)) continue;
    if (state.seen.get(win.id) !== keyword) {
      found = { id: win.id, name: win.name, keyword, reason: "opened" };
    }
  }

  if (!found && top && top.id !== state.top) {
    const keyword = seen.get(top.id);
    if (keyword && !state.offered.has(`${top.id}|${keyword}`)) {
      found = { id: top.id, name: top.name, keyword, reason: "focused" };
    }
  }

  state.started = true;
  state.seen = seen;
  state.top = top?.id;
  if (found) state.offered.add(`${found.id}|${found.keyword}`);
  return found;
}
