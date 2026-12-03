# Support matrix

`ota-nativescript` only claims support for runtime, bundler and platform combinations verified on real release builds.

## Verified v0.1 baseline

| Axis                      | Verified in v0.1                                                                                                                | Evidence                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **NativeScript Core**     | `@nativescript/core` `9.1.4`                                                                                                    | Proven in release builds (#4–#13)            |
| **iOS Runtime**           | `@nativescript/ios` `9.1.1` (Xcode 27.2, iOS 26.2 Simulator release)                                                            | Proven 8/8 in #13                            |
| **Android Runtime**       | `@nativescript/android` `9.1.3` (Physical Xiaomi `M2103K19PG`, Android 16 / API 36, signed R8 `minifyEnabled true` release APK) | Proven 8/8 in #13                            |
| **Bundler**               | Webpack 5 (`@nativescript/webpack` `5.0.43`) production `.mjs` output                                                           | Proven on iOS & Android in #13               |
| **Reference App Stack**   | `nativescript-vue` `3.1.3` + `@getcortexlabs/mavis` `0.1.0-rc.19` + `@rafaelaugusto/jolt` `0.1.0-rc.20`                         | Proven 8/8 in #13 (`fixtures/vue-mavis-app`) |
| **Cryptography**          | Ed25519 + streaming SHA-256 (`CryptoKit` on iOS; Google Tink `1.15.0` on Android API 24+)                                       | Verified against RFC 8032 vectors (#7, #13)  |
| **Activation model**      | Background streaming download, 3-gate verification, atomic staging, activation on next cold launch                              | Proven over HTTP in #10, #13                 |
| **Local recovery**        | Last confirmed OTA release and immutable embedded bundle, 100% offline                                                          | Proven in #4, #5, #6, #13                    |
| **Store binary upgrades** | Higher build number or changed runtime contract resets OTA pointers and cleans obsolete `releases/`                             | Proven in-place on iOS & Android in #9, #13  |
| **Compatibility gate**    | Per-platform 5-section runtime contract fingerprinting (`ota-ns fingerprint` / `pack`)                                          | Proven on real release builds in #11, #13    |
| **Release CLI**           | `@getcortexlabs/ota-cli` (`keygen`, `fingerprint`, `pack`, `verify`, `serve` with 9 modes)                                      | Proven end-to-end in #12, #13                |

## Known platform & bundler notes uncovered during validation

- **Extensionless `main: "bundle"` in Webpack 5 `.mjs` output:** NativeScript 9.1 writes `"main": "bundle"` in prepared `app/package.json` while emitting `bundle.mjs`. Both native bootstrappers and `ota-ns pack` resolve `main`, `${main}.mjs` and `${main}.js`.
- **iOS release console logging:** `CortexOtaMain.m` mirrors upstream `@nativescript/ios` by setting `config.LogToSystemConsole = false` in Release builds (`#ifndef DEBUG`). Use structured files or remote telemetry (`POST /events`) rather than expecting JS `console.log` in iOS release console output.
- **npm 11 `postinstall` script blocking:** npm 11 skips third-party `postinstall` hooks by default unless approved; verify `hooks/after-prepare/ota-nativescript-config.mjs` exists or run `node node_modules/@getcortexlabs/ota-nativescript/hooks/postinstall.mjs .` once.
- **Android R8 keep rules:** Plugin Java sources compile into `:app` via `include.gradle` alongside the plugin's own `proguard-rules.pro` keeping `com.getcortexlabs.ota.*` and Tink classes; app-level `App_Resources/Android/proguard-rules.pro` only needs standard `com.tns.**`, `org.nativescript.**`, `androidx.**` rules.

## Explicitly out of scope for v0.1

These capabilities are **not supported** in v0.1 and must not be assumed to work until validated on release builds:

- NativeScript 9.1 Vite / Rollup production bundle layouts ([#15](https://github.com/getcortexlabs/ota-nativescript/issues/15))
- Android V8 heap snapshots ([#16](https://github.com/getcortexlabs/ota-nativescript/issues/16))
- Content-addressed incremental asset reuse across releases ([#17](https://github.com/getcortexlabs/ota-nativescript/issues/17))
- Mid-session hot code swap without process restart
- Automatic rollback of local SQLite schemas, `ApplicationSettings` or persisted data
