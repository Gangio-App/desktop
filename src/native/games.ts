import { execFile } from "node:child_process";

import type { BrowserWindow } from "electron";
import { ipcMain } from "electron";

/**
 * Running-game detection for activity status. Looks at the process list every
 * few seconds and matches executable names against a list of well known games.
 * Only the matched game's display name ever leaves this file.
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
};

const INTERVAL = 20_000;

function listProcesses(): Promise<string[]> {
  return new Promise((resolve) => {
    const done = (out: string) => resolve(out.split(/\r?\n/).filter(Boolean));
    if (process.platform === "win32") {
      execFile("tasklist", ["/FO", "CSV", "/NH"], { windowsHide: true, timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (err, out) =>
        done(err ? "" : out.split(/\r?\n/).map((l) => l.match(/^"([^"]+)"/)?.[1] ?? "").join("\n")),
      );
    } else {
      execFile("ps", ["-axo", "comm="], { timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (err, out) =>
        done(err ? "" : out.split(/\r?\n/).map((l) => l.split("/").pop() ?? "").join("\n")),
      );
    }
  });
}

export function attachGameDetection(owner: BrowserWindow) {
  let current: string | null = null;
  let timer: NodeJS.Timeout | undefined;
  let enabled = true;

  const send = () => {
    if (!owner.isDestroyed()) owner.webContents.send("gangio:game", current);
  };

  async function scan() {
    const names = enabled ? await listProcesses() : [];
    let found: string | null = null;
    for (const name of names) {
      const hit = GAMES[name.toLowerCase()];
      if (hit) {
        // keep the game we already reported while it is still running
        if (hit === current) { found = hit; break; }
        found ??= hit;
      }
    }
    if (found !== current) {
      current = found;
      send();
    }
  }

  function start() {
    if (timer) return;
    void scan();
    timer = setInterval(() => void scan(), INTERVAL);
    timer.unref();
  }

  const onToggle = (_e: Electron.IpcMainEvent, on: unknown) => {
    enabled = on !== false;
    if (!enabled && current !== null) { current = null; send(); }
    if (enabled) void scan();
  };
  const onAsk = () => { start(); send(); };
  ipcMain.on("gangio:game-enable", onToggle);
  ipcMain.on("gangio:game-ask", onAsk);
  owner.once("closed", () => {
    ipcMain.removeListener("gangio:game-enable", onToggle);
    ipcMain.removeListener("gangio:game-ask", onAsk);
    if (timer) clearInterval(timer);
  });
}
