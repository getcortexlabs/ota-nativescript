# Moving to Otto 0.2

The public project is now [Otto SDK](https://github.com/getcortexlabs/otto-sdk). The hosted console and documentation are at [otto.getcortexlabs.com](https://otto.getcortexlabs.com).

| Previous name                                | Otto 0.2                                       |
| -------------------------------------------- | ---------------------------------------------- |
| `@getcortexlabs/ota-nativescript`            | `@getcortexlabs/otto-nativescript`             |
| `@getcortexlabs/ota-cli`                     | `@getcortexlabs/otto-cli`                      |
| `@getcortexlabs/ota-protocol`                | `@getcortexlabs/otto-protocol`                 |
| `ota-ns`                                     | `otto`                                         |
| `ota.config.json`                            | `otto.config.json`                             |
| `createOtaUpdates`                           | `createOttoUpdates`                            |
| `Ota*` public types and `OTA_ERROR_CODES`    | `Otto*` public types and `OTTO_ERROR_CODES`    |
| `packOtaBundle`, `validateEmbeddedOtaConfig` | `packOttoBundle`, `validateEmbeddedOttoConfig` |

Remove the old packages before installing their replacements. Update imports, CI commands and the project configuration filename. Remove the generated `hooks/after-prepare/ota-nativescript-config.mjs` shim if it remains after uninstall, then install the new SDK's hook with `node node_modules/@getcortexlabs/otto-nativescript/hooks/postinstall.mjs .`. Its generated shim is `otto-nativescript-config.mjs`.

Regenerate the existing `platforms/ios` and `platforms/android` projects after replacing the package: cached native projects can retain paths to the previous SDK. Rebuild the native application and generate a fresh per-platform fingerprint baseline before publishing new updates. The package identity participates in the runtime fingerprint, so a package rename is not a JavaScript-only update for an already installed binary. Existing signing keys and Otto workspaces can be reused.

Protocol version 1, its signature domains, error-code values, native bridge identifiers and on-device state layout are unchanged. Existing signed manifests and server directives remain cryptographically valid. Older published packages remain available with deprecation notices pointing to Otto.

Documentation is maintained only in this public repository. `@getcortexlabs/otto-docs` contains the built `/docs/` site and records its source commit in `build-info.json`. The private service pins an exact version; it has no separately maintained documentation source tree.
