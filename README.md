# ota-nativescript

Over-the-air (OTA) update SDK and packaging tooling for NativeScript. Designed for signed JavaScript and asset bundles, per-platform runtime compatibility checks, and automatic offline rollback on failed startup.

## Workspace layout

| Package                                                         | Role                                                                                                                 |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `packages/protocol` (`@getcortexlabs/ota-protocol`)             | Versioned manifest and directive schemas, canonical JSON serialization, validators, boot state types and error codes |
| `packages/ota-nativescript` (`@getcortexlabs/ota-nativescript`) | NativeScript plugin containing the native iOS/Android boot selectors, TypeScript SDK API and CLI build hooks         |
| `packages/ota-cli` (`@getcortexlabs/ota-cli`)                   | Key generation, runtime contract fingerprinting, bundle packaging, signing, verification and local fixture server    |

## Initial support target

See [SUPPORT_MATRIX.md](./SUPPORT_MATRIX.md) for the exact pinned runtime, bundler and platform scope for v0.1.

## Development

Requires Node.js >= 22.

```bash
npm install
npm run check
```

## Status

In active development. See [#1](https://github.com/getcortexlabs/ota-nativescript/issues/1) for the roadmap and release gates.
