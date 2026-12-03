# Support Matrix

`ota-nativescript` only claims support for runtime and bundler combinations that are verified on release builds.

## v0.1 target baseline

| Axis                  | Supported in v0.1                                                                                                                                                  | Status                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| Platforms             | iOS and Android release builds                                                                                                                                     | Proven 8/8 through M3 (#4–#13)                  |
| NativeScript Core     | `@nativescript/core` 9.1.4                                                                                                                                         | Proven in M0–M3 release builds                  |
| iOS Runtime           | `@nativescript/ios` 9.1.1 (Xcode 27.2, iOS 26.2 Simulator release)                                                                                                 | Proven 8/8 in #13                               |
| Android Runtime       | `@nativescript/android` 9.1.3 (Physical Xiaomi `M2103K19PG`, Android 16 / API 36, R8 release)                                                                      | Proven 8/8 in #13                               |
| Bundlers              | Webpack 5 (`@nativescript/webpack` 5.0.43) and Vite (`@nativescript/vite` 8.0.24 / Vite 8.4.1 Rolldown native ESM) production `.mjs` output                        | Proven 8/8 on iOS & Android (#13, #15)          |
| Android V8 caching    | `android.codeCache: true` (isolated per-release `.cache` files via `files/app` symlink); legacy V8 heap snapshots (`libsnapshot.so`) blocked by `ota-ns pack`      | Proven on physical Android 16 (#16)             |
| Asset deduplication   | Content-addressed (`sha256` + `size`) local file reuse across releases (APFS CoW on iOS; byte copy on Android) with full inventory re-verification & HTTP fallback | Proven on iOS (99.45%) & Android (99.41%) (#17) |
| Cryptography          | Ed25519 + streaming SHA-256 (`CryptoKit` on iOS; Google Tink `1.15.0` on Android API 24+)                                                                          | Proven against RFC 8032 vectors in #7           |
| Activation model      | Background streaming download with local reuse, verification, atomic staging, activation on next cold launch                                                       | Proven over HTTP in #8, #10, #13, #15, #17      |
| Local recovery        | Last confirmed OTA release and original embedded bundle, offline                                                                                                   | Proven in #4, #5, #6, #13, #15                  |
| Store binary upgrades | Higher build code or changed runtime contract resets OTA baseline and cleans up prior releases                                                                     | Proven in-place in #9, #13, #15                 |
| Compatibility gate    | Per-platform runtime contract fingerprinting across runtime (incl. V8 snapshot/codeCache), plugins, config, metadata and SBG                                       | Proven on iOS & Android builds in #11, #16      |
| Release CLI           | `ota-ns` (`keygen`, `fingerprint`, `pack`, `verify`, `serve` with 9 fault-injection modes)                                                                         | Proven end-to-end in #12, #13, #15, #16         |
| Reference consumers   | Webpack 5: `fixtures/vue-mavis-app` (Vue 3 + Mavis + Jolt); Vite 8: `fixtures/vite-app` (Vue 3 + ESM + `require(esm)` + `ns:util` + Worker)                        | Proven 8/8 on iOS & physical Android (#13, #15) |

## Native integration hooks verified in M0–M1

- **iOS (`@nativescript/ios` 9.1.1):** Plugin sets `NS_SWIFTUI_BOOT = 1` in `platforms/ios/build.xcconfig`, suppressing `internal/main.m` so `CortexOtaMain.m` selects `config.BaseDir` via `CortexOtaBootstrapper` before V8 starts. `CortexOtaCrypto.swift` provides `CryptoKit` Ed25519 + streaming SHA-256 and `URLSession` disk downloads. `CortexOtaBootstrapper.copyFile:to:` reuses verified local files via APFS copy-on-write cloning. The `after-prepare` hook embeds validated `ota.config.json` into `Info.plist` (`CortexOtaConfigBase64` + `CortexOtaRuntimeContract`).
- **Android (`@nativescript/android` 9.1.3):** Plugin registers `com.getcortexlabs.ota.OtaAndroidPlugin` via `<meta-data android:name="com.tns.internal.Plugin" ... />` in `platforms/android/AndroidManifest.xml` and compiles `native-src/java` (`OtaBootstrapper`, `OtaCrypto` using Google Tink `Ed25519Verify`, `OtaDownloader`) + `proguard-rules.pro` into `:app` via `include.gradle`. Embedded assets extract to `files/ota/embedded/app`, OTA releases live in `files/ota/releases/<id>/app`, `files/app` switches via an atomic POSIX symlink (`Os.symlink` + `Os.rename`) which also isolates V8 `codeCache` `.cache` files per release, and the `after-prepare` hook writes validated config to APK `assets/cortex_ota_config.json`.

## Explicitly out of scope

- Legacy Android V8 heap snapshots (`libsnapshot.so` / `TNSSnapshot.blob`) — removed upstream in NativeScript 7 (`NativeScript/android#8926`) and explicitly refused by `ota-ns pack` on Android unless overridden with `--allow-snapshot` ([#16](https://github.com/getcortexlabs/ota-nativescript/issues/16))
- Mid-session hot code swap without process restart
- Automatic rollback of local persisted data or SQLite schema changes
