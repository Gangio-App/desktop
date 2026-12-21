import { Client } from "discord-rpc";

import { config } from "./config";
import { GANGIO_ORIGIN } from "./domain";

let rpc: Client | undefined;
let retry: NodeJS.Timeout | undefined;

export function initDiscordRpc(name = "Gangio") {
  if (!config.discordRpc || rpc || retry) return;
  const client = new Client({ transport: "ipc" });
  rpc = client;

  // Failed logins and disconnect events may describe the same lost connection.
  function reconnect() {
    if (client !== rpc) return;
    destroyDiscordRpc();
    if (config.discordRpc) {
      retry = setTimeout(() => {
        retry = undefined;
        initDiscordRpc(name);
      }, 30_000);
      retry.unref();
    }
  }

  client.once("ready", () => {
    void client.setActivity({
      state: new URL(GANGIO_ORIGIN).host,
      details: "Chatting with others",
      largeImageKey: "qr",
      largeImageText: `Join ${name}!`,
      buttons: [{ label: `Join ${name}`, url: `${GANGIO_ORIGIN}/` }],
    }).catch(reconnect);
  });
  client.once("disconnected", reconnect);
  void client.login({ clientId: "1489984407849799732" }).catch(reconnect);
}

export function destroyDiscordRpc() {
  clearTimeout(retry);
  retry = undefined;
  const client = rpc;
  rpc = undefined;
  client?.removeAllListeners();
  void client?.destroy().catch(() => {});
}
