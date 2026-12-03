# Support Matrix

`ota-nativescript` only claims support for runtime and bundler combinations that are verified on release builds.

## v0.1 target baseline

| Axis                  | Supported in v0.1                                                                                                                | Status                                      |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Platforms             | iOS and Android release builds                                                                                                   | Proven 8/8 through M3 (#4–#13)              |
| NativeScript Core     | `@nativescript/core` 9.1.4                                                                                                       | Proven in M0–M3 release builds              |
| iOS Runtime           | `@nativescript/ios` 9.1.1 (Xcode 27.2, iOS 26.2 Simulator release)                                                               | Proven 8/8 in #13                           |
| Android Runtime       | `@nativescript/android` 9.1.3 (Physical Xiaomi `M2103K19PG`, Android 16 / API 36, R8 release)                                    | Proven 8/8 in #13                           |
| Bundler               | Webpack 5 (`@nativescript/webpack` 5.0.43) production `.mjs` output                                                              | Proven in M0–M3 release builds              |
| Cryptography          | Ed25519 + streaming SHA-256 (`CryptoKit` on iOS; Google Tink `1.15.0` on Android API 24+)                                        | Proven against RFC 8032 vectors in #7       |
| Activation model      | Background streaming download, verification, atomic staging, activation on next cold launch                                      | Proven over HTTP in #8, #10, #13            |
| Local recovery        | Last confirmed OTA release and original embedded bundle, offline                                                                 | Proven in #4, #5, #6, #13                   |
| Store binary upgrades | Higher build code or changed runtime contract resets OTA baseline and cleans up prior releases                                   | Proven in-place in #9, #13                  |
| Compatibility gate    | Per-platform runtime contract fingerprinting across runtime, plugins, config, metadata and SBG                                   | Proven on iOS & Android builds in #11       |
| Release CLI           | `ota-ns` (`keygen`, `fingerprint`, `pack`, `verify`, `serve` with 9 fault-injection modes)                                       | Proven end-to-end in #12, #13               |
| Reference consumer    | NativeScript-Vue `3.1.3` + `@getcortexlabs/mavis` `0.1.0-rc.19` + `@rafaelaugusto/jolt` `0.1.0-rc.20` (`fixtures/vue-mavis-app`) | Proven 8/8 on iOS & physical Android in #13 |

## Native integration hooks verified in M0–M1

- **iOS (`@nativescript/ios` 9.1.1):** Plugin sets `NS_SWIFTUI_BOOT = 1` in `platforms/ios/build.xcconfig`, suppressing `internal/main.m` so `CortexOtaMain.m` selects `config.BaseDir` via `CortexOtaBootstrapper` before V8 starts. `CortexOtaCrypto.swift` provides `CryptoKit` Ed25519 + streaming SHA-256 and `URLSession` disk downloads. The `after-prepare` hook embeds validated `ota.config.json` into `Info.plist` (`CortexOtaConfigBase64` + `CortexOtaRuntimeContract`).
- **Android (`@nativescript/android` 9.1.3):** Plugin registers `com.getcortexlabs.ota.OtaAndroidPlugin` via `<meta-data android:name="com.tns.internal.Plugin" ... />` in `platforms/android/AndroidManifest.xml` and compiles `native-src/java` (`OtaBootstrapper`, `OtaCrypto` using Google Tink `Ed25519Verify`, `OtaDownloader`) + `proguard-rules.pro` into `:app` via `include.gradle`. Embedded assets extract to `files/ota/embedded/app`, OTA releases live in `files/ota/releases/<id>/app`, `files/app` switches via an atomic POSIX symlink (`Os.symlink` + `Os.rename`), and the `after-prepare` hook writes validated config to APK `assets/cortex_ota_config.json`.

## Explicitly out of scope for v0.1

These are tracked as follow-up issues and must not be assumed to work until validated on release builds:

- NativeScript 9.1 Vite / Rollup production bundle layouts ([#15](https://github.com/getcortexlabs/ota-nativescript/issues/15))
- Android V8 heap snapshots ([#16](https://github.com/getcortexlabs/ota-nativescript/issues/16))
- Content-addressed incremental asset reuse ([#17](https://github.com/getcortexlabs/ota-nativescript/issues/17))
- Mid-session hot code swap without process restart
- Automatic rollback of local persisted data or SQLite schema changes
