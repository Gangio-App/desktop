// Yayınlanmamış web değişikliklerini masaüstü uygulamasında görmek için:
//   pnpm start:yerel
// 1) yerel-web.mjs köprüsünü başlatır (web dist + canlı API aktarımı)
// 2) masaüstünü GANGIO_ORIGIN_OVERRIDE ile bu köprüye bağlar.
// Ayrı profil kullanır; kurulu Gangio'ya dokunmaz.
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

const port = process.env.GANGIO_YEREL_PORT || "4180";
const dist =
  process.env.GANGIO_WEB_DIST ||
  "../gangio-web-entegrasyon/packages/client/dist";

const kopru = spawn(process.execPath, ["scripts/yerel-web.mjs", dist, port], {
  stdio: "inherit",
});

const env = {
  ...process.env,
  GANGIO_ORIGIN_OVERRIDE: `http://127.0.0.1:${port}`,
  GANGIO_PROFILE_DIR:
    process.env.GANGIO_PROFILE_DIR ||
    path.join(os.homedir(), "AppData", "Roaming", "Gangio-yerel"),
  GANGIO_DEBUG_PORT: process.env.GANGIO_DEBUG_PORT || "9334",
};
const uygulama = spawn("pnpm", ["start"], { stdio: "inherit", env, shell: true });

const kapat = () => {
  kopru.kill();
  uygulama.kill();
  process.exit();
};
uygulama.on("exit", kapat);
process.on("SIGINT", kapat);
