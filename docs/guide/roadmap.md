# Roadmap & deferred scope

All four v0.1 milestones (**M0** through **M3**) are delivered and proven on iOS and physical Android release builds.

## Completed milestones

| Milestone                                                | Scope                                                                                                                                                                                        | Status                                         |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| **M0: Feasibility & Contract** (#2–#5)                   | Workspace setup, signed wire protocol + RFC 8032 vectors, native iOS & Android boot spikes                                                                                                   | <StatusBadge status="verified" label="Done" /> |
| **M1: Core On-Device SDK** (#6–#10)                      | Shared boot state machine, CryptoKit & Google Tink verification, streaming downloader, atomic staging + GC, store binary upgrades, public `updates` API + `after-prepare` hook               | <StatusBadge status="verified" label="Done" /> |
| **M2: Compatibility & Tooling** (#11–#12)                | Per-platform 5-section runtime fingerprinting, native drift diffing, `ota-ns` CLI (`keygen`, `fingerprint`, `pack`, `verify`, `serve`)                                                       | <StatusBadge status="verified" label="Done" /> |
| **M3: Device Validation & v0.1** (#13–#14)               | 8/8 release validation on NativeScript-Vue 3 + Mavis + Jolt (iOS 26.2 + physical Android 16 R8) and full operational documentation                                                           | <StatusBadge status="verified" label="Done" /> |
| **Vite 8, Android V8 Snapshots & Asset Reuse** (#15–#17) | `@nativescript/vite` 8.0.24 production ESM 8/8 validation, Android V8 snapshot pack guard & `codeCache: true` verification, and content-addressed local asset reuse (>99% bandwidth savings) | <StatusBadge status="verified" label="Done" /> |

## Next ecosystem integrations

- <StatusBadge status="beta" label="Beta" /> **Otto Console** — workspaces, teams, channels, immutable publishing, gradual rollouts, delivery diagnosis, native fingerprints, reports and observed installations. Optional protection and guarded cleanup live in app settings. Domain and SMTP acceptance depend on the hosting environment being configured. See [Operating Otto](./otto).
- <StatusBadge status="beta" label="Beta" /> **Mavis CLI guided setup (`getcortexlabs/mavis-ui#493`)** — `init` / `publish` commands wrapping `ota-ns keygen`, `fingerprint`, `pack`, `verify` and direct upload to Otto.
