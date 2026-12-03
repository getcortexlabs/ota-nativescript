# @getcortexlabs/ota-cli

CLI (`ota-ns`) for Ed25519 key generation, per-platform NativeScript runtime compatibility fingerprinting (including Android V8 snapshot & `codeCache` checks), Webpack 5 and `@nativescript/vite` bundle packaging, offline CI verification, and local fault-injection testing.

- Documentation: https://otto.getcortexlabs.com/docs/guide/cli
- Fingerprinting guide: https://otto.getcortexlabs.com/docs/guide/fingerprinting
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

## Publish to Otto Console

Register your app in Otto Console, pin the public key used by `pack` and save the app publishing token as `OTTO_TOKEN` in your local environment or CI secret store. Keep the private release key on the machine that signs the bundle.

```sh
ota-ns publish --bundle ./dist-ota --endpoint https://otto.getcortexlabs.com/api/publish --channel beta
```

Use the publishing endpoint for your installation. A successful upload activates the release on the chosen channel for its platform, target build and runtime fingerprint. Retrying the same signed release and channel is idempotent. The Console can promote the release to production, pause delivery or issue a rollback directive.
