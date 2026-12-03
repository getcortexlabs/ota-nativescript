# @getcortexlabs/ota-nativescript

Signed over-the-air (OTA) JavaScript and asset updates for NativeScript 9.1+ release builds (Webpack 5 and `@nativescript/vite`) — native pre-boot bundle selection before V8 starts, Ed25519 + streaming SHA-256 verification (Apple `CryptoKit` / Google Tink), content-addressed local asset reuse across releases, per-platform runtime compatibility contracts, and offline crash rollback.

- Documentation: https://ota-ns.getcortexlabs.com/guide/
- Integration guide: https://ota-ns.getcortexlabs.com/guide/integration-guide
- Support matrix: https://ota-ns.getcortexlabs.com/guide/support-matrix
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

## License

MIT
