# @getcortexlabs/ota-cli

CLI (`ota-ns`) for Ed25519 key generation, per-platform NativeScript runtime compatibility fingerprinting (including Android V8 snapshot & `codeCache` checks), Webpack 5 and `@nativescript/vite` bundle packaging, offline CI verification, and local fault-injection testing.

- Documentation: https://ota-ns.getcortexlabs.com/guide/cli
- Fingerprinting guide: https://ota-ns.getcortexlabs.com/guide/fingerprinting
- Repository: https://github.com/getcortexlabs/ota-nativescript

## Install

```sh
npm install -D @getcortexlabs/ota-cli
```

## Commands

```sh
ota-ns keygen --key-id prod-2026 --out-dir ~/.ota-keys
ota-ns fingerprint --platform ios --project . --write-baseline ./ota.baseline.ios.json
ota-ns pack --platform ios --project . --baseline ./ota.baseline.ios.json --release-id ota-105 --private-key ~/.ota-keys/prod-2026.private.pem --key-id prod-2026 --out ./dist-ota/ota-105
ota-ns verify --bundle ./dist-ota/ota-105 --config ./ota.config.json --baseline ./ota.baseline.ios.json
ota-ns serve --bundle ./dist-ota/ota-105 --private-key ~/.ota-keys/prod-2026.private.pem --key-id prod-2026 --port 18787
```

## License

MIT
