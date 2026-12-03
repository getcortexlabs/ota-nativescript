# Support Matrix

`ota-nativescript` only claims support for runtime and bundler combinations that are verified on release builds.

## v0.1 target baseline

| Axis               | Supported in v0.1                                                                    | Status                             |
| ------------------ | ------------------------------------------------------------------------------------ | ---------------------------------- |
| Platforms          | iOS and Android release builds                                                       | Boot spikes proven in M0 (#4, #5)  |
| NativeScript Core  | `@nativescript/core` 9.1.4                                                           | Proven in M0 boot spikes           |
| iOS Runtime        | `@nativescript/ios` 9.1.1 (Xcode 27.2, iOS 26.2 Simulator release)                   | Proven in #4                       |
| Android Runtime    | `@nativescript/android` 9.1.3 (Android 16 / API 36, R8 `minifyEnabled true` release) | Proven in #5                       |
| Bundler            | Webpack 5 (`@nativescript/webpack` 5.0.43) production `.mjs` output                  | Proven in M0 boot spikes           |
| Activation model   | Background download, activation on next full process launch                          | Boot path proven; downloader in M1 |
| Local recovery     | Last confirmed OTA release and original embedded bundle, offline                     | Proven in #4, #5                   |
| Reference consumer | NativeScript-Vue 3 (+ Mavis) release app                                             | Scheduled in M3 (#13)              |

## Native integration hooks verified in M0

- **iOS (`@nativescript/ios` 9.1.1):** Plugin sets `NS_SWIFTUI_BOOT = 1` in `platforms/ios/build.xcconfig`, suppressing `internal/main.m` so `CortexOtaMain.m` selects `config.BaseDir` via `CortexOtaBootstrapper` before V8 starts. OTA storage lives under `Library/Application Support/com.getcortexlabs.ota` with `NSURLIsExcludedFromBackupKey`.
- **Android (`@nativescript/android` 9.1.3):** Plugin registers `com.getcortexlabs.ota.OtaAndroidPlugin` via `<meta-data android:name="com.tns.internal.Plugin" ... />` in `platforms/android/AndroidManifest.xml` and compiles `native-src/java` + `proguard-rules.pro` into `:app` via `include.gradle`. Embedded assets extract to `files/ota/embedded/app`, OTA releases live in `files/ota/releases/<id>/app`, and `files/app` switches via an atomic POSIX symlink (`Os.symlink` + `Os.rename`).

## Explicitly out of scope for v0.1

These are tracked as follow-up issues and must not be assumed to work until validated on release builds:

- NativeScript 9.1 Vite / Rollup production bundle layouts ([#15](https://github.com/getcortexlabs/ota-nativescript/issues/15))
- Android V8 heap snapshots ([#16](https://github.com/getcortexlabs/ota-nativescript/issues/16))
- Content-addressed incremental asset reuse ([#17](https://github.com/getcortexlabs/ota-nativescript/issues/17))
- Mid-session hot code swap without process restart
- Automatic rollback of local persisted data or SQLite schema changes
