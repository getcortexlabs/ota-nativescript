# Store policy boundaries

Technical eligibility for over-the-air delivery is separate from Apple App Store and Google Play review rules. `ota-nativescript` enforces technical guardrails (blocking compiled native artifacts and native runtime drift), while publishers remain responsible for ensuring the **content** of each OTA release complies with store policies.

## Apple App Store (Section 2.5.2)

Apple's App Review Guidelines Section 2.5.2 permits downloading interpreted scripts (such as JavaScript) and updatable assets provided that:

- The downloaded code **does not change the primary purpose of the app** or introduce unreviewed features materially outside the reviewed store binary.
- Updates use only native APIs and capabilities already compiled into the reviewed binary (never downloading executable native Mach-O binaries, frameworks or dynamic libraries).
- Updates do not bypass In-App Purchase rules, privacy disclosures or App Tracking Transparency declarations made in the store listing.

Use OTA on iOS for bug fixes, copy/layout adjustments, validation updates and incremental UI fixes consistent with your reviewed app. Submit a new App Store build whenever you add major new features, permissions, entitlements, native SDKs or runtime upgrades.

## Google Play policies

Google Play's Device and Network Abuse policy prohibits apps from downloading executable native code (such as `.dex`, `.jar`, `.aar`, `.so` or APKs) from sources other than Google Play. Interpreted JavaScript executed inside the app's existing V8 runtime and static assets (`~/assets/...`, `~/fonts/...`, CSS) are permitted when they keep the app's declared purpose and privacy behavior intact.

### Hard guardrails enforced by `ota-ns pack`

`ota-ns pack` refuses to package any bundle directory containing compiled native binary or metadata artifacts, including:

- Android native code & archives: `.dex`, `.jar`, `.aar`, `.so`, `.apk`, `.aab`, `.class`, `AndroidManifest.xml`, `treeNodeStream.dat`, `treeStringsStream.dat`, `treeValueStream.dat`
- iOS native code & archives: `.dylib`, `.a`, `.o`, `.ipa`, `.framework`, `.xcframework`, `.storyboardc`, `.nib`, `.car`, `Info.plist`, `metadata-*.bin`

## Quick decision checklist

| Change                                                                          | Ship via OTA?               | Ship via Store Build? |
| ------------------------------------------------------------------------------- | --------------------------- | --------------------- |
| Fix JS/TS bug, validation rule or state edge case                               | Yes                         | Optional              |
| Update copy, CSS styling, images or updatable fonts                             | Yes                         | Optional              |
| Change app's primary purpose or introduce major unreviewed feature              | No                          | Required              |
| Add a new permission (`NSCameraUsageDescription`, `AndroidManifest.xml`)        | No (blocked by fingerprint) | Required              |
| Add/upgrade a native plugin, Pod, SPM or Gradle dependency                      | No (blocked by fingerprint) | Required              |
| Upgrade `@nativescript/ios`, `@nativescript/android` or OTA native bootstrapper | No (blocked by fingerprint) | Required              |
