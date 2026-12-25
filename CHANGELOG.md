# Changelog

## [1.4.0](https://github.com/Gangio-App/desktop/compare/v1.3.0...v1.4.0) (2026-12-25)


### Features

* add automatic file logging and startup safety patch ([b9eeee4](https://github.com/Gangio-App/desktop/commit/b9eeee4c4ce711e6f3bff1fb079ae7c27740437a))
* bağlantı yok ekranı (beyaz sayfa yerine markalı hata ekranı) ([991c72e](https://github.com/Gangio-App/desktop/commit/991c72e24a46640a44d100ab9465e20470de71d4))
* **ekran-paylasimi:** görüşmedeyken paylaşılabilir pencereyi fark et ([0267c6f](https://github.com/Gangio-App/desktop/commit/0267c6fc6c324ae9f6dd9eb941e42dd94435a508))
* seamless background updates, branded splash, new domain (1.4.0) ([00841c1](https://github.com/Gangio-App/desktop/commit/00841c167fb2eba918ffc54a41c0d271aa4e5e25))
* ultra-high performance gaming capture & stability fixes ([82b7584](https://github.com/Gangio-App/desktop/commit/82b758477ed80e2004b9ec47ee1ac46dd4a05e2b))


### Bug Fixes

* add manual trigger for build ([605777d](https://github.com/Gangio-App/desktop/commit/605777da417ee827da2e638bd7fa67823ac2b74c))
* **bağlantı ekranı:** sunucu kapalı metninde doğrulanamayan "ekip üzerinde" ifadesi kaldırıldı ([91c6baf](https://github.com/Gangio-App/desktop/commit/91c6bafd7dd373d69b62a4e5abaac31819828561))
* **games:** only report Roblox when in an active game with a visible window ([c97b1f7](https://github.com/Gangio-App/desktop/commit/c97b1f716976f68147ffb88d783550105ffe179e))
* ignore frozen lockfile in CI ([dc18698](https://github.com/Gangio-App/desktop/commit/dc186984fef9cf9f5862d5516672dcd3aae3ab4c))
* include squirrel update files for windows ([2ec3a65](https://github.com/Gangio-App/desktop/commit/2ec3a657f590ec10ab5985c87e4936907a95bfa0))
* include squirrel update files for windows ([62c5e59](https://github.com/Gangio-App/desktop/commit/62c5e596b48879c20f3f07b7d313241877c22fce))
* **installer:** use the renamed repo for the installer icon, skip the MSI ([7457fa9](https://github.com/Gangio-App/desktop/commit/7457fa9bb38636aa4e972268899225836b1fd276))
* macOS icon generation format ([73537f7](https://github.com/Gangio-App/desktop/commit/73537f77318e4d838e6a9bddce49bd34c0bc81f2))
* prevent startup crash when syncing config ([d25695c](https://github.com/Gangio-App/desktop/commit/d25695c1230eb01efaabfbcb22b56cf8c573ae70))
* resolve background hang and startup crash loop ([72ef36b](https://github.com/Gangio-App/desktop/commit/72ef36b0c98d46d33a50375c23e625d643cea688))
* restore corrupted windows icon file ([89ac341](https://github.com/Gangio-App/desktop/commit/89ac341cde47eedc81f4a76a7c46c3d0ebb2fd0e))
* restore missing tray icon with robust loading ([d9293fd](https://github.com/Gangio-App/desktop/commit/d9293fd030a285550a310c86e65026eb123eef5f))
* **roblox:** require active server connection (open &gt; 0) before reporting Roblox ([2fe831a](https://github.com/Gangio-App/desktop/commit/2fe831a2c745d503ef2f6ed67aaee8eab220f78c))
* **screenshare:** use setDisplayMediaRequestHandler so desktop streams exclude Gangio audio ([a6b6b72](https://github.com/Gangio-App/desktop/commit/a6b6b726c43ee8d13111420a9e07c5f9bb9a22dc))
* show main window immediately, remove unsafe GPU flags ([f33a1a8](https://github.com/Gangio-App/desktop/commit/f33a1a83d72ba3fcdf2e62bb30b312f5213a3c10))
* use --no-frozen-lockfile in all CI workflows ([8650266](https://github.com/Gangio-App/desktop/commit/8650266fe814b7ab556484d8db0249a662e19b18))
* window not visible after splash & CI lockfile error ([66c82a0](https://github.com/Gangio-App/desktop/commit/66c82a0026331447fb3108e238d995375fd57716))


### Performance Improvements

* masaüstü 1.7.0, daha az işlemci, ekran kartı ve bellek kullanımı ([2232313](https://github.com/Gangio-App/desktop/commit/2232313fe0744350f1e6a0dea6cc99581fe1764c))
* masaüstü kabuğunda takılma, sızıntı ve GPU yükü düzeltmeleri ([47e9bb3](https://github.com/Gangio-App/desktop/commit/47e9bb3ece514577a2a91ef0751664ba1bb49513))

## [1.3.8](https://github.com/Gangio-App/for-desktop/compare/v1.3.7...v1.3.8) (2026-04-04)

### Bug Fixes

* fix tray menu getting permanently stuck on "Checking for updates...".
* ensure `updateStatus` correctly resets to `none` if the updater fails or times out.

## [1.3.7](https://github.com/Gangio-App/for-desktop/compare/v1.3.6...v1.3.7) (2026-04-04)

### Bug Fixes

* add 5-second safety timeout to splash screen to prevent hangs if update check doesn't respond.
* wrap auto-updater checks in try-catch to prevent startup crashes.

## [1.3.6](https://github.com/Gangio-App/for-desktop/compare/v1.3.5...v1.3.6) (2026-04-04)

### Bug Fixes

* fix critical startup crash when tray or main window is NOT yet initialized during update checks.

## [1.3.5](https://github.com/Gangio-App/for-desktop/compare/v1.3.2...v1.3.5) (2026-04-04)

### Features

* **Auto-Updater**: Implement Discord-style splash screen updater with progress bar and byte counter.
* **Branding**: Update all app icons and splash assets to the new premium Gangio logo.
* **Tray**: Show version prominently in the tray menu.

### Bug Fixes

* fix repository owner for update checks (Gangio-App).
* fix tray "Check for Updates" manual trigger.
* fix notification branding and app ID consistency.

## [1.3.2](https://github.com/Gangio-App/for-desktop/compare/v1.3.1...v1.3.2) (2026-04-04)

## [1.3.1](https://github.com/gangio/for-desktop/compare/v1.3.0...v1.3.1) (2026-04-04)


### Bug Fixes

* rename remaining Stoat references to Gangio.
* set full app ID for notifications.

## [1.3.0](https://github.com/stoatchat/for-desktop/compare/v1.2.0...v1.3.0) (2026-02-18)


### Features

* minimise-to-tray-on-startup ([#126](https://github.com/stoatchat/for-desktop/issues/126)) ([8284117](https://github.com/stoatchat/for-desktop/commit/8284117e76c0fcff4091de3ef623014e4594a593))
* Reload/Refresh shortcut ([#119](https://github.com/stoatchat/for-desktop/issues/119)) ([2e99b19](https://github.com/stoatchat/for-desktop/commit/2e99b19353fbd45d9fdf1d148bae3a8a19c788ed))


### Bug Fixes

* Add common zoom-reset shortcut. ([#112](https://github.com/stoatchat/for-desktop/issues/112)) ([def29f9](https://github.com/stoatchat/for-desktop/commit/def29f9b3c1205944aab58beb8000815d41633b5))
* allow CTRL+"+" to also zoom in. ([#108](https://github.com/stoatchat/for-desktop/issues/108)) ([2b962c5](https://github.com/stoatchat/for-desktop/commit/2b962c5d066787601223368ee7dcc1e46a345b8a))
* App-maximized-2nd-monitor ([897d706](https://github.com/stoatchat/for-desktop/commit/897d706983a347938a2fb42ba8e58e40794bba13))
* don't re-enable abutostart ([63b9ea8](https://github.com/stoatchat/for-desktop/commit/63b9ea818a9f32ca8535948e18752726c0f50a12))
* firstLaunch = false after initial setup ([#131](https://github.com/stoatchat/for-desktop/issues/131)) ([63b9ea8](https://github.com/stoatchat/for-desktop/commit/63b9ea818a9f32ca8535948e18752726c0f50a12))
* flatpak icons not building correctly and wayland support ([#132](https://github.com/stoatchat/for-desktop/issues/132)) ([ffe17ec](https://github.com/stoatchat/for-desktop/commit/ffe17ec2c54fca6967435b8a4ada7fa8d4da7b33))
* replace default dialog with notification ([#98](https://github.com/stoatchat/for-desktop/issues/98)) ([7d2f296](https://github.com/stoatchat/for-desktop/commit/7d2f296ca72bbd7ad694c66a917d47067f883fc5))
* toggle window visibility on tray click instead of always showing ([#103](https://github.com/stoatchat/for-desktop/issues/103)) ([742a95f](https://github.com/stoatchat/for-desktop/commit/742a95f3cb820c5b5398c815b7b45017b6b06053))
* try to restore maximised windows to correct display ([#92](https://github.com/stoatchat/for-desktop/issues/92)) ([897d706](https://github.com/stoatchat/for-desktop/commit/897d706983a347938a2fb42ba8e58e40794bba13))
* use template icon for macOS tray, use higher res icons for other platforms ([#130](https://github.com/stoatchat/for-desktop/issues/130)) ([58ccb63](https://github.com/stoatchat/for-desktop/commit/58ccb63d23541a03e05a48a37a98f883a2ba0d3f))

## [1.2.0](https://github.com/stoatchat/for-desktop/compare/v1.1.12...v1.2.0) (2026-02-14)


### Features

* new branding ([#87](https://github.com/stoatchat/for-desktop/issues/87)) ([8910dcb](https://github.com/stoatchat/for-desktop/commit/8910dcba923b55df789c0541b59a6a6321a28768))
* persist and restore window size and position ([#74](https://github.com/stoatchat/for-desktop/issues/74)) ([3bf697d](https://github.com/stoatchat/for-desktop/commit/3bf697d1a9aba739b6954c8469223f51093497cc))


### Bug Fixes

* App Autostart ([#68](https://github.com/stoatchat/for-desktop/issues/68)) ([127d143](https://github.com/stoatchat/for-desktop/commit/127d1430a9c630e0429c9cc50d57ee316a63ebe5))

## [1.1.12](https://github.com/stoatchat/for-desktop/compare/v1.1.11...v1.1.12) (2025-12-29)


### Bug Fixes

* add NixOS compatibility for electron startup ([#23](https://github.com/stoatchat/for-desktop/issues/23)) ([3eb9b8e](https://github.com/stoatchat/for-desktop/commit/3eb9b8e84bf05debf9843b80c468911fd095f4a0))
* correctly load badge count; expose to renderer ([#25](https://github.com/stoatchat/for-desktop/issues/25)) ([6817b55](https://github.com/stoatchat/for-desktop/commit/6817b554e57c5a65b7b4aca7d1cc4e05cd6f01b7))
* event listener accumulation from rpc client ([#26](https://github.com/stoatchat/for-desktop/issues/26)) ([96fa8cc](https://github.com/stoatchat/for-desktop/commit/96fa8cc647029cb53e5d619b94debc6cdfdf32f6))
* **macos:** tray icon size ([5eecab5](https://github.com/stoatchat/for-desktop/commit/5eecab59431cb4966eaa1fc907a8e5c16c813230))
* rpc should define largeImageText ([#21](https://github.com/stoatchat/for-desktop/issues/21)) ([cb373b6](https://github.com/stoatchat/for-desktop/commit/cb373b6dc62630147151039c3711aef74c8c2d88))
* use the correct argument for auto start ([#22](https://github.com/stoatchat/for-desktop/issues/22)) ([532af4a](https://github.com/stoatchat/for-desktop/commit/532af4a680069f72734148b0ccdacec6c435e640)), closes [#20](https://github.com/stoatchat/for-desktop/issues/20)
