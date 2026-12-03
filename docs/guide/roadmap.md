# Roadmap & deferred scope

All four v0.1 milestones (**M0** through **M3**) are delivered and proven on iOS and physical Android release builds.

## Completed milestones

| Milestone                                  | Scope                                                                                                                                                                          | Status                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| **M0: Feasibility & Contract** (#2–#5)     | Workspace setup, signed wire protocol + RFC 8032 vectors, native iOS & Android boot spikes                                                                                     | <StatusBadge status="verified" label="Done" /> |
| **M1: Core On-Device SDK** (#6–#10)        | Shared boot state machine, CryptoKit & Google Tink verification, streaming downloader, atomic staging + GC, store binary upgrades, public `updates` API + `after-prepare` hook | <StatusBadge status="verified" label="Done" /> |
| **M2: Compatibility & Tooling** (#11–#12)  | Per-platform 5-section runtime fingerprinting, native drift diffing, `ota-ns` CLI (`keygen`, `fingerprint`, `pack`, `verify`, `serve`)                                         | <StatusBadge status="verified" label="Done" /> |
| **M3: Device Validation & v0.1** (#13–#14) | 8/8 release validation on NativeScript-Vue 3 + Mavis + Jolt (iOS 26.2 + physical Android 16 R8) and full operational documentation                                             | <StatusBadge status="verified" label="Done" /> |

## Explicitly deferred (`stage:later`)

Tracked as open follow-up issues before v1.0:

- <StatusBadge status="beta" label="Beta" /> **NativeScript 9.1 Vite / Rollup production layouts ([#15](https://github.com/getcortexlabs/ota-nativescript/issues/15))** — verify entry resolution, chunk discovery and worker emission under Vite production builds.
- <StatusBadge status="beta" label="Beta" /> **Android V8 heap snapshots ([#16](https://github.com/getcortexlabs/ota-nativescript/issues/16))** — evaluate compatibility when Android apps ship prebuilt V8 heap snapshots alongside OTA JS bundles.
- <StatusBadge status="beta" label="Beta" /> **Content-addressed incremental asset reuse ([#17](https://github.com/getcortexlabs/ota-nativescript/issues/17))** — avoid re-downloading unchanged large assets (such as fonts or images) across releases while preserving per-release atomic isolation.
- <StatusBadge status="beta" label="Beta" /> **Orbit control plane & Mavis CLI integration** — hosted channels, gradual percentage rollouts, release history dashboard, telemetry aggregation and one-command Mavis CLI setup built on top of `@getcortexlabs/ota-protocol`.
