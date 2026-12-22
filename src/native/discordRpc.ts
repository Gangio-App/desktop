import type { Client } from "discord-rpc";

import { config } from "./config";
import { GANGIO_ORIGIN } from "./domain";

const CLIENT_ID = "1489984407849799732";

// internal state
let rpc: Client | undefined;
let reconnectTimer: NodeJS.Timeout | undefined;
let attempt = 0;
let activityName = "Gangio";

/**
 * Connect to a running Discord client and show "Chatting on Gangio".
 *
 * Only one client exists at a time. If Discord is not running we retry with
 * a growing delay (30s → 10 min) instead of opening a new connection every
 * 10 seconds forever, which leaked a client object each time.
 */
export async function initDiscordRpc(name?: string) {
  if (name) activityName = name;
  clearTimeout(reconnectTimer);
  reconnectTimer = undefined;
  if (!config.discordRpc) return;

  await teardown();

  // loaded on use: people who turned this off never pay for it
  const { Client } = await import("discord-rpc");
  if (!config.discordRpc || rpc) return;
  const client = new Client({ transport: "ipc" });
  rpc = client;

  client.on("ready", () => {
    attempt = 0;
    client
      .setActivity({
        state: new URL(GANGIO_ORIGIN).host,
        details: "Chatting with others",
        largeImageKey: "qr",
        largeImageText: `Join ${activityName}!`,
        buttons: [{ label: `Join ${activityName}`, url: `${GANGIO_ORIGIN}/` }],
      })
      .catch((): undefined => undefined);
  });

  client.on("disconnected", () => {
    if (rpc === client) scheduleReconnect();
  });

  try {
    await client.login({ clientId: CLIENT_ID });
  } catch {
    // Discord is not running (or not installed)
    if (rpc === client) scheduleReconnect();
  }
}

function scheduleReconnect() {
  if (!config.discordRpc || reconnectTimer) return;
  const delay = Math.min(30_000 * 2 ** attempt, 10 * 60_000);
  attempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined;
    initDiscordRpc();
  }, delay);
}

async function teardown() {
  const old = rpc;
  rpc = undefined;
  if (!old) return;
  old.removeAllListeners();
  try {
    await old.destroy();
  } catch {
    // already closed
  }
}

export async function destroyDiscordRpc() {
  clearTimeout(reconnectTimer);
  reconnectTimer = undefined;
  attempt = 0;
  await teardown();
}
