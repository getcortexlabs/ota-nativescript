# Matriz de suporte

`ota-nativescript` só declara suporte às combinações de runtime, bundler e plataforma comprovadas em builds release reais.

## Linha de base comprovada na v0.1

| Eixo                   | Comprovado na v0.1                                                                                                                  | Evidência                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| **NativeScript Core**  | `@nativescript/core` `9.1.4`                                                                                                        | Validado em release (#4–#13)          |
| **Runtime iOS**        | `@nativescript/ios` `9.1.1` (Xcode 27.2, iOS 26.2 Simulator release)                                                                | 8/8 cenários em #13                   |
| **Runtime Android**    | `@nativescript/android` `9.1.3` (Xiaomi físico `M2103K19PG`, Android 16 / API 36, APK release assinado com R8 `minifyEnabled true`) | 8/8 cenários em #13                   |
| **Bundler**            | Webpack 5 (`@nativescript/webpack` `5.0.43`) saída `.mjs` de produção                                                               | Validado em iOS e Android (#13)       |
| **App de referência**  | `nativescript-vue` `3.1.3` + `@getcortexlabs/mavis` `0.1.0-rc.19` + `@rafaelaugusto/jolt` `0.1.0-rc.20`                             | 8/8 em `fixtures/vue-mavis-app` (#13) |
| **Criptografia**       | Ed25519 + SHA-256 em streaming (`CryptoKit` no iOS; Google Tink `1.15.0` no Android API 24+)                                        | Vetores RFC 8032 (#7, #13)            |
| **Recuperação local**  | Última OTA confirmada e bundle embarcado imutável, 100% offline                                                                     | Validado em #4, #5, #6, #13           |
| **Upgrade de binário** | Build maior ou contrato alterado reseta ponteiros OTA e limpa `releases/` antigas                                                   | Validado in-place (#9, #13)           |
| **CLI e Fingerprint**  | `ota-ns` (`keygen`, `fingerprint`, `pack`, `verify`, `serve` com 9 modos)                                                           | Validado em #11, #12, #13             |

## Explicitamente fora de escopo na v0.1

- Layouts de produção Vite / Rollup do NativeScript 9.1 ([#15](https://github.com/getcortexlabs/ota-nativescript/issues/15))
- V8 heap snapshots no Android ([#16](https://github.com/getcortexlabs/ota-nativescript/issues/16))
- Reúso incremental de assets por hash entre releases ([#17](https://github.com/getcortexlabs/ota-nativescript/issues/17))
- Troca a quente no meio da sessão sem reinício do processo
- Rollback automático de schemas SQLite ou preferências persistidas
