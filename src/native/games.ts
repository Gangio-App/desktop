import { execFile } from "node:child_process";

import type { BrowserWindow } from "electron";
import { ipcMain } from "electron";

import { RobloxWatcher } from "./roblox";
import { processList, visibleWindowPids, type ProcessInfo } from "./win32";

/**
 * Running-game detection for activity status. Looks at the process list every
 * few seconds and matches executable names against a list of well known games.
 * Only the matched game's display name ever leaves this file, and for Roblox the
 * name of the experience when the user shares it.
 */
const GAMES: Record<string, string> = {
  "valorant-win64-shipping.exe": "VALORANT",
  "leagueclientux.exe": "League of Legends",
  "league of legends.exe": "League of Legends",
  "cs2.exe": "Counter-Strike 2",
  "csgo.exe": "Counter-Strike",
  "dota2.exe": "Dota 2",
  "fortniteclient-win64-shipping.exe": "Fortnite",
  "gta5.exe": "Grand Theft Auto V",
  "gtav.exe": "Grand Theft Auto V",
  "r5apex.exe": "Apex Legends",
  "r5apex_dx12.exe": "Apex Legends",
  "overwatch.exe": "Overwatch 2",
  "rocketleague.exe": "Rocket League",
  "robloxplayerbeta.exe": "Roblox",
  "rustclient.exe": "Rust",
  "tslgame.exe": "PUBG: Battlegrounds",
  "rainbowsix.exe": "Rainbow Six Siege",
  "rainbowsix_vulkan.exe": "Rainbow Six Siege",
  "cod.exe": "Call of Duty",
  "modernwarfare.exe": "Call of Duty",
  "blackops6.exe": "Call of Duty: Black Ops 6",
  "genshinimpact.exe": "Genshin Impact",
  "starrail.exe": "Honkai: Star Rail",
  "zenlesszonezero.exe": "Zenless Zone Zero",
  "eldenring.exe": "ELDEN RING",
  "wow.exe": "World of Warcraft",
  "destiny2.exe": "Destiny 2",
  "marvel-win64-shipping.exe": "Marvel Rivals",
  "project8.exe": "Deadlock",
  "discovery.exe": "THE FINALS",
  "cyberpunk2077.exe": "Cyberpunk 2077",
  "bg3.exe": "Baldur's Gate 3",
  "bg3_dx11.exe": "Baldur's Gate 3",
  "escapefromtarkov.exe": "Escape from Tarkov",
  "diablo iv.exe": "Diablo IV",
  "hearthstone.exe": "Hearthstone",
  "pathofexile.exe": "Path of Exile",
  "pathofexile_x64.exe": "Path of Exile",
  "valheim.exe": "Valheim",
  "sot.exe": "Sea of Thieves",
  "osu!.exe": "osu!",
  "among us.exe": "Among Us",
  "terraria.exe": "Terraria",
  "helldivers2.exe": "Helldivers 2",
  "palworld-win64-shipping.exe": "Palworld",
  "phasmophobia.exe": "Phasmophobia",
  "lethal company.exe": "Lethal Company",
  "pokemmo.exe": "PokeMMO",
  pokemmo: "PokeMMO",
  "minecraft.windows.exe": "Minecraft",
  "minecraftlauncher.exe": "Minecraft",
  "stardew valley.exe": "Stardew Valley",
  "fallguys_client_game.exe": "Fall Guys",
  "dayz_x64.exe": "DayZ",
  "arma3_x64.exe": "Arma 3",
  "csgo_launcher.exe": "Counter-Strike",
  "warframe.x64.exe": "Warframe",
  "paladins.exe": "Paladins",
  "smite.exe": "SMITE",
  "ffxiv_dx11.exe": "FINAL FANTASY XIV",
  "gw2-64.exe": "Guild Wars 2",
  "eurotrucksimulator2.exe": "Euro Truck Simulator 2",
  "fifa23.exe": "EA SPORTS FIFA",
  "eafc24.exe": "EA SPORTS FC",
  "fc25.exe": "EA SPORTS FC",
  "nba2k24.exe": "NBA 2K",
  "wowclassic.exe": "World of Warcraft Classic",
  "tarkov.exe": "Escape from Tarkov",
  "squad_be.exe": "Squad",
  "kovaaks.exe": "KovaaK's",
  "aimlab_tb.exe": "Aim Lab",
  "mw2.exe": "Call of Duty",
  "mw3.exe": "Call of Duty",
  "pubg.exe": "PUBG: Battlegrounds",
  "gta5_enhanced.exe": "Grand Theft Auto V",
  "reddeadredemption2.exe": "Red Dead Redemption 2",
  "rdr2.exe": "Red Dead Redemption 2",
  "witcher3.exe": "The Witcher 3",
  "hogwartslegacy.exe": "Hogwarts Legacy",
  "sekiro.exe": "Sekiro",
  "monsterhunterworld.exe": "Monster Hunter: World",
  "monsterhunterwilds.exe": "Monster Hunter Wilds",
  "subnautica.exe": "Subnautica",
  "satisfactory.exe": "Satisfactory",
  "factorio.exe": "Factorio",
  "projectzomboid64.exe": "Project Zomboid",
  "pioneergame.exe": "Satisfactory",
  "football manager.exe": "Football Manager",
  "fm.exe": "Football Manager",
  "cities2.exe": "Cities: Skylines II",
  "cod24-cod.exe": "Call of Duty",
  "ready or not.exe": "Ready or Not",
  "readyornot-win64-shipping.exe": "Ready or Not",
  "dbd.exe": "Dead by Daylight",
  "deadbydaylight-win64-shipping.exe": "Dead by Daylight",
  "rainbow6.exe": "Rainbow Six Siege",
  "battlefield 2042.exe": "Battlefield 2042",
  "bf2042.exe": "Battlefield 2042",
  "bf1.exe": "Battlefield 1",
  "bfv.exe": "Battlefield V",
  "sc2.exe": "StarCraft II",
  "sc2_x64.exe": "StarCraft II",
  "age2_x1.exe": "Age of Empires II",
  "aoe2de_s.exe": "Age of Empires II",
  "cod_mw.exe": "Call of Duty",
  // more well known games (matched case-insensitively on the process name)
  "amtrucks.exe": "American Truck Simulator",
  "dyinglightgame.exe": "Dying Light",
  "dyinglightgame_x64_rwdi.exe": "Dying Light 2",
  "hollow_knight.exe": "Hollow Knight",
  "hollow knight.exe": "Hollow Knight",
  "hades.exe": "Hades",
  "hades2.exe": "Hades II",
  "darksoulsiii.exe": "DARK SOULS III",
  "nms.exe": "No Man's Sky",
  "raft.exe": "Raft",
  "rimworldwin64.exe": "RimWorld",
  "stellaris.exe": "Stellaris",
  "eu4.exe": "Europa Universalis IV",
  "hoi4.exe": "Hearts of Iron IV",
  "ck3.exe": "Crusader Kings III",
  "civilizationvi.exe": "Sid Meier's Civilization VI",
  "cuphead.exe": "Cuphead",
  "undertale.exe": "Undertale",
  "balatro.exe": "Balatro",
  "fsd-win64-shipping.exe": "Deep Rock Galactic",
  "repo.exe": "R.E.P.O.",
  "content warning.exe": "Content Warning",
  "ittakestwo.exe": "It Takes Two",
  "left4dead2.exe": "Left 4 Dead 2",
  "tf_win64.exe": "Team Fortress 2",
  "portal2.exe": "Portal 2",
  "7daystodie.exe": "7 Days to Die",
  "shootergame.exe": "ARK: Survival Evolved",
  "arkascended.exe": "ARK: Survival Ascended",
  "scum.exe": "SCUM",
  "insurgency-win64-shipping.exe": "Insurgency: Sandstorm",
  "hll-win64-shipping.exe": "Hell Let Loose",
  "payday2_win32_release.exe": "PAYDAY 2",
  "lostark.exe": "Lost Ark",
  "blackdesert64.exe": "Black Desert",
  "monsterhunterrise.exe": "Monster Hunter Rise",
  "gow.exe": "God of War",
  "gowr.exe": "God of War Ragnarök",
  "ghostoftsushima.exe": "Ghost of Tsushima",
  "re4.exe": "Resident Evil 4",
  "re8.exe": "Resident Evil Village",
  "forzahorizon4.exe": "Forza Horizon 4",
  "forzahorizon5.exe": "Forza Horizon 5",
  "nfsunbound.exe": "Need for Speed Unbound",
  "needforspeedheat.exe": "Need for Speed Heat",
  "acs.exe": "Assetto Corsa",
  "ac2-win64-shipping.exe": "Assetto Corsa Competizione",
  "beamng.drive.x64.exe": "BeamNG.drive",
  "deltaforceclient-win64-shipping.exe": "Delta Force",
  "knightonline.exe": "Knight Online",
  "wolfteam.exe": "Wolfteam",
  "zula.exe": "Zula",
  "metin2client.exe": "Metin2",
  "slaythespire.exe": "Slay the Spire",
  "vampire survivors.exe": "Vampire Survivors",
  "dontstarvetogether.exe": "Don't Starve Together",
  "dst_x64.exe": "Don't Starve Together",
  "oxygennotincluded.exe": "Oxygen Not Included",
  "deadcells.exe": "Dead Cells",
  "theforest.exe": "The Forest",
  "sonsoftheforest.exe": "Sons Of The Forest",
  "thesims4.exe": "The Sims 4",
  "sims4.exe": "The Sims 4",
  "remnant2-win64-shipping.exe": "Remnant II",
  "liesofp-win64-shipping.exe": "Lies of P",
  "wukong.exe": "Black Myth: Wukong",
  "b1-win64-shipping.exe": "Black Myth: Wukong",
  "hollowknightsilksong.exe": "Hollow Knight: Silksong",
  "outerwilds.exe": "Outer Wilds",
};

const INTERVAL = 10_000;
// starting tasklist costs over a second of CPU time: only a last resort
const TASKLIST_INTERVAL = 60_000;

let slow = false;

async function listProcesses(): Promise<ProcessInfo[]> {
  const list = await processList();
  if (list) return list;
  slow = process.platform === "win32";
  return new Promise((resolve) => {
    const done = (out: string) =>
      resolve(
        out
          .split(/\r?\n/)
          .filter(Boolean)
          .map((name) => ({ name, pid: 0, createdAt: 0 })),
      );
    if (process.platform === "win32") {
      execFile("tasklist", ["/FO", "CSV", "/NH"], { windowsHide: true, timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (err, out) =>
        done(err ? "" : out.split(/\r?\n/).map((l) => l.match(/^"([^"]+)"/)?.[1] ?? "").join("\n")),
      );
    } else {
      execFile("ps", ["-axo", "pid=,comm="], { timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (err, out) =>
        resolve(err ? [] : out.split(/\r?\n/).flatMap(line => {
          const m = line.match(/^\s*(\d+)\s+(.+)$/);
          return m ? [{ pid: Number(m[1]), name: m[2].split("/").pop() ?? "", createdAt: 0 }] : [];
        })),
      );
    }
  });
}

// Some PokeMMO installs run inside Java. Only the client class identifies
// the game. Cache by process lifetime so other Java apps cost one lookup.
let javaCache = { key: "", match: false, until: 0 };
async function pokeClient(procs: ProcessInfo[]): Promise<boolean> {
  const java = procs.filter(p => /^javaw?(?:\.exe)?$/i.test(p.name));
  if (!java.length) {
    javaCache.key = "";
    return false;
  }
  const key = java.map(p => p.pid + ":" + p.createdAt).sort().join(",");
  if (javaCache.key === key && Date.now() < javaCache.until) return javaCache.match;
  const windows = process.platform === "win32";
  const args = windows
    ? ["-NoProfile", "-NonInteractive", "-Command",
       "Get-CimInstance Win32_Process -Filter \"Name='java.exe' OR Name='javaw.exe'\" | Where-Object { $_.CommandLine -match '\\bcom\\.pokeemu\\.client\\.Client\\b' } | Select-Object -First 1 -ExpandProperty ProcessId"]
    : ["-ww", "-p", java.map(p => p.pid).join(","), "-o", "args="];
  return new Promise<boolean>(resolve => {
    execFile(windows ? "powershell.exe" : "ps", args,
      { windowsHide: true, timeout: 5000, maxBuffer: 1024 * 1024 }, (err, out) => {
        const match = !err && (windows ? /^\d+$/.test(out.trim()) : /\bcom\.pokeemu\.client\.Client\b/.test(out));
        const stable = !err && java.every(p => p.pid && p.createdAt);
        javaCache = { key, match, until: stable ? Infinity : Date.now() + 60_000 };
        resolve(match);
      });
  });
}

export function attachGameDetection(owner: BrowserWindow) {
  let current: string | null = null;
  let timer: NodeJS.Timeout | undefined;
  let enabled = true;
  let asked = false;
  let running = false;
  // the web app turns this on when the user shares their Roblox experience
  let detailed = false;
  let detail: string | null = null;
  let checking = false;
  let robloxStartedAt = 0;
  const roblox = new RobloxWatcher();

  const sendDetail = () => {
    if (!owner.isDestroyed()) owner.webContents.send("gangio:game-detail", detail);
  };

  async function scanDetail() {
    if (process.platform !== "win32" || checking) return;
    checking = true;
    try {
      let next: string | null = null;
      if (enabled && detailed && current === "Roblox") next = await roblox.current(robloxStartedAt);
      else if (current !== "Roblox") roblox.reset();
      // the switch or the game may have changed while the name was looked up
      if (!enabled || !detailed || current !== "Roblox") next = null;
      if (next !== detail) {
        detail = next;
        sendDetail();
      }
    } finally {
      checking = false;
    }
  }

  const send = () => {
    if (!owner.isDestroyed()) owner.webContents.send("gangio:game", current);
  };

  async function isRobloxActive(procs: ProcessInfo[]): Promise<boolean> {
    const robloxProcs = procs.filter((p) => p.name.toLowerCase() === "robloxplayerbeta.exe");
    if (!robloxProcs.length) {
      robloxStartedAt = 0;
      roblox.reset();
      return false;
    }
    // Background/zombie RobloxPlayerBeta.exe with no visible window is not an active game
    const visPids = process.platform === "win32" ? visibleWindowPids() : undefined;
    const activeProcs = visPids ? robloxProcs.filter((p) => p.pid > 0 && visPids.has(p.pid)) : robloxProcs;
    if (!activeProcs.length) {
      robloxStartedAt = 0;
      roblox.reset();
      return false;
    }
    robloxStartedAt = Math.min(...activeProcs.map((p) => p.createdAt).filter((t) => t > 0)) || 0;
    // Only report Roblox when actually inside an experience, not in the Home menu or idle
    return roblox.inGame(robloxStartedAt);
  }

  async function scan() {
    const procs = enabled ? await listProcesses() : [];
    // switched off while the list was being read
    if (!enabled) return;
    const hasRoblox = procs.some((p) => p.name.toLowerCase() === "robloxplayerbeta.exe");
    const robloxPlaying = hasRoblox ? await isRobloxActive(procs) : (robloxStartedAt = 0, roblox.reset(), false);
    if (!enabled) return;
    let found: string | null = null;
    for (const proc of procs) {
      const hit = GAMES[proc.name.toLowerCase()];
      if (!hit) continue;
      if (hit === "Roblox" && !robloxPlaying) continue;
      // keep the game we already reported while it is still running
      if (hit === current) { found = hit; break; }
      found ??= hit;
    }
    if ((!found || current === "PokeMMO") && found !== "PokeMMO" && await pokeClient(procs)) found = "PokeMMO";
    if (!enabled) return;
    if (found !== current) {
      current = found;
      send();
    }
    await scanDetail();
  }

  function stop() {
    clearTimeout(timer);
    timer = undefined;
    running = false;
  }

  // the next look is planned after the last one ended, so they never pile up
  async function loop() {
    await scan();
    if (!running) return;
    clearTimeout(timer);
    timer = setTimeout(() => void loop(), slow ? TASKLIST_INTERVAL : INTERVAL);
  }

  function start() {
    if (running || !asked || !enabled) return;
    running = true;
    void loop();
  }

  const onToggle = (_e: Electron.IpcMainEvent, on: unknown) => {
    enabled = on !== false;
    if (enabled) return start();
    // sharing is off: nothing to look for, so don't look at all
    stop();
    if (current !== null) { current = null; send(); }
    void scanDetail();
  };
  const onDetail = (_e: Electron.IpcMainEvent, on: unknown) => {
    detailed = on === true;
    if (!detailed && detail !== null) { detail = null; sendDetail(); }
    void scanDetail();
  };
  const onAsk = () => { asked = true; start(); send(); sendDetail(); };
  ipcMain.on("gangio:game-detail-enable", onDetail);
  ipcMain.on("gangio:game-enable", onToggle);
  ipcMain.on("gangio:game-ask", onAsk);
  owner.once("closed", () => {
    ipcMain.removeListener("gangio:game-enable", onToggle);
    ipcMain.removeListener("gangio:game-ask", onAsk);
    ipcMain.removeListener("gangio:game-detail-enable", onDetail);
    stop();
  });
}
