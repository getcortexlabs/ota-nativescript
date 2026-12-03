# @getcortexlabs/ota-nativescript

Signed over-the-air (OTA) JavaScript and asset updates for NativeScript 9.1+ release builds (Webpack 5 and `@nativescript/vite`) — native pre-boot bundle selection before V8 starts, Ed25519 + streaming SHA-256 verification (Apple `CryptoKit` / Google Tink), content-addressed local asset reuse across releases, per-platform runtime compatibility contracts, and offline crash rollback.

- Documentation: https://otto.getcortexlabs.com/docs/guide/
- Integration guide: https://otto.getcortexlabs.com/docs/guide/integration-guide
- Support matrix: https://otto.getcortexlabs.com/docs/guide/support-matrix
- Repository: https://github.com/getcortexlabs/ota-nativescript

## Install

```sh
npm install @getcortexlabs/ota-nativescript
npm install -D @getcortexlabs/ota-cli
```

## Quick usage

```ts
import { updates } from '@getcortexlabs/ota-nativescript';

export function onFirstUsableScreen() {
  updates.markReady();
  void updates.checkAndStage();
}
```

## Observed installations

To connect lifecycle reports to an installation in Otto Console, use `createOtaUpdates({ installId })` with a persistent random app-scoped UUID. Never use an email or advertising/hardware identifier. See the [operations guide](https://otto.getcortexlabs.com/docs/guide/otto#observed-installations) for the persistence example and observation limits.

## License

MIT
