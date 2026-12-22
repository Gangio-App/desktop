import { cpSync, existsSync } from "node:fs";
import { join } from "node:path";

import { MakerAppX } from "@electron-forge/maker-appx";
import { MakerDeb } from "@electron-forge/maker-deb";
import { MakerFlatpak } from "@electron-forge/maker-flatpak";
import { MakerFlatpakOptionsConfig } from "@electron-forge/maker-flatpak/dist/Config";
import { MakerSquirrel } from "@electron-forge/maker-squirrel";
import { MakerZIP } from "@electron-forge/maker-zip";
import { FusesPlugin } from "@electron-forge/plugin-fuses";
import { VitePlugin } from "@electron-forge/plugin-vite";
import { PublisherGithub } from "@electron-forge/publisher-github";
import type { ForgeConfig } from "@electron-forge/shared-types";
import { FuseV1Options, FuseVersion } from "@electron/fuses";

// import { globSync } from "node:fs";

const STRINGS = {
  author: "Gangio",
  name: "Gangio",
  execName: "gangio-desktop",
  description: "Open source user-first chat platform.",
};

const ASSET_DIR = "assets/desktop";

/**
 * Build targets for the desktop app
 */
const makers: ForgeConfig["makers"] = [
  ...(process.platform === "win32"
    ? [
        new MakerSquirrel({
          name: STRINGS.name,
          authors: "Gangio",
          // Icon used for the app entry in Windows "Apps & features"
          iconUrl: `https://raw.githubusercontent.com/Gangio-App/desktop/main/assets/desktop/icon.ico`,
          // Gangio icon on the setup.exe file and on the install window
          setupIcon: `${ASSET_DIR}/icon.ico`,
          description: STRINGS.description,
          exe: `${STRINGS.execName}.exe`,
          // keep this file name: the website links to it by name
          setupExe: `${STRINGS.execName}-setup.exe`,
          copyright: "Copyright (C) 2026 Gangio",
          // the MSI is not published and only slows the build down
          noMsi: true,
        }),
      ]
    : []),
  new MakerZIP({}, ["darwin", "win32"]),
  ...(process.platform === "linux"
    ? [
        new MakerDeb({
          options: {
            productName: STRINGS.name,
            productDescription: STRINGS.description,
            categories: ["Network"],
            icon: `${ASSET_DIR}/icon.png`,
          },
        }),
      ]
    : []),
];

// skip these makers in CI/CD
if (!process.env.PLATFORM) {
  // makers.push(
  //   // must be manually built (freezes CI process)
  //   // not much use in being published anyhow
  //   new MakerAppX({
  //     certPass: "",
  //     packageExecutable: `app\\${STRINGS.execName}.exe`,
  //     publisher: "CN=B040CC7E-0016-4AF5-957F-F8977A6CFA3B",
  //   }),
  //   // flatpak publishing should occur through flathub repos.
  //   // this is just for testing purposes
  //   new MakerFlatpak({
  //     options: {
  //       id: "pro.gangio.GangioDesktop",
  //       description: STRINGS.description,
  //       productName: STRINGS.name,
  //       productDescription: STRINGS.description,
  //       runtimeVersion: "25.08",
  //       icon: {
  //         "16x16": `${ASSET_DIR}/hicolor/16x16.png`,
  //         "32x32": `${ASSET_DIR}/hicolor/32x32.png`,
  //         "64x64": `${ASSET_DIR}/hicolor/64x64.png`,
  //         "128x128": `${ASSET_DIR}/hicolor/128x128.png`,
  //         "256x256": `${ASSET_DIR}/hicolor/256x256.png`,
  //         "512x512": `${ASSET_DIR}/hicolor/512x512.png`,
  //       } as unknown,
  //       categories: ["Network"],
  //       modules: [
  //         // use the latest zypak -- Electron sandboxing for Flatpak
  //         {
  //           name: "zypak",
  //           sources: [
  //             {
  //               type: "git",
  //               url: "https://github.com/refi64/zypak",
  //               tag: "v2025.09",
  //             },
  //           ],
  //         },
  //       ],
  //       finishArgs: [
  //         // default arguments found by running
  //         // DEBUG=electron-installer-flatpak* pnpm make
  //         "--socket=fallback-x11",
  //         "--share=ipc",
  //         "--device=dri",
  //         "--socket=pulseaudio",
  //         "--filesystem=home",
  //         "--env=TMPDIR=/var/tmp",
  //         "--share=network",
  //         "--talk-name=org.freedesktop.Notifications",
  //         // add Unity talk name for badges
  //         "--talk-name=com.canonical.Unity",
  //       ],
  //       // files: [
  //       //   // is this necessary?
  //       //   // https://stackoverflow.com/q/79745700
  //       //   ...[16, 32, 64, 128, 256, 512].map(
  //       //     (size) =>
  //       //       [
  //       //         `assets/desktop/hicolor/${size}x${size}.png`,
  //       //         `/app/share/icons/hicolor/${size}x${size}/apps/chat.stoat.stoat-desktop.png`,
  //       //       ] as [string, string],
  //       //   ),
  //       //   [
  //       //     `assets/desktop/icon.svg`,
  //       //     `/app/share/icons/hicolor/scalable/apps/chat.stoat.stoat-desktop.svg`,
  //       //   ] as [string, string],
  //       // ],
  //       files: [],
  //     } as MakerFlatpakOptionsConfig,
  //     /* as Omit<
  //       MakerFlatpakOptionsConfig,
  //       "files"
  //     > */
  //   }),
  // );
}

const config: ForgeConfig = {
  outDir: process.env.GANGIO_OUT_DIR || "out",
  packagerConfig: {
    // native modules can only be loaded from outside the archive
    asar: { unpack: "**/*.node" },
    name: STRINGS.name,
    executableName: STRINGS.execName,
    icon: `${ASSET_DIR}/icon`,
  },
  // every native module ships a ready-made Node-API file: compiling them again
  // only made each start and build minutes slower
  rebuildConfig: { onlyModules: [] },
  makers,
  hooks: {
    // The Vite plugin packages its own output only. Add koffi (Windows calls,
    // src/native/win32.ts) with nothing but the file for this processor.
    packageAfterCopy: async (_config, buildPath, _version, platform, arch) => {
      if (platform !== "win32") return;
      const native = `@koromix/koffi-win32-${arch}`;
      for (const name of ["koffi", native]) {
        const from = join(__dirname, "node_modules", name);
        if (!existsSync(from)) {
          // the app falls back to slower ways without it
          console.warn(`[forge] ${name} is not installed, leaving it out`);
          return;
        }
        cpSync(from, join(buildPath, "node_modules", name), {
          recursive: true,
          dereference: true,
          // sources and documentation are not needed to run
          filter: (path) => !/[\\/]koffi[\\/](doc|vendor|lib)([\\/]|$)|\.(md|cc|hh|h|inc|S|asm|d\.ts)$/.test(path),
        });
      }
    },
  },
  plugins: [
    new VitePlugin({
      // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
      // If you are familiar with Vite configuration, it will look really familiar.
      build: [
        {
          // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
          entry: "src/main.ts",
          config: "vite.main.config.ts",
          target: "main",
        },
        {
          entry: "src/preload.ts",
          config: "vite.preload.config.ts",
          target: "preload",
        },
      ],
      renderer: [],
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
  publishers: [
    new PublisherGithub({
      repository: {
        owner: "Gangio-App",
        name: "desktop",
      },
    }),
  ],
};

export default config;
