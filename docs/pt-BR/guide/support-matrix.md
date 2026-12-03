# Matriz de suporte

`ota-nativescript` só declara suporte às combinações de runtime, bundler e plataforma comprovadas em builds release reais.

## Linha de base comprovada na v0.1

| Eixo                   | Comprovado na v0.1                                                                                                                                              | Evidência                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| **NativeScript Core**  | `@nativescript/core` `9.1.4`                                                                                                                                    | Validado em release (#4–#13)                      |
| **Runtime iOS**        | `@nativescript/ios` `9.1.1` (Xcode 27.2, iOS 26.2 Simulator release)                                                                                            | 8/8 cenários em #13                               |
| **Runtime Android**    | `@nativescript/android` `9.1.3` (Xiaomi físico `M2103K19PG`, Android 16 / API 36, APK release assinado com R8 `minifyEnabled true`)                             | 8/8 cenários em #13                               |
| **Bundlers**           | Webpack 5 (`@nativescript/webpack` `5.0.43`) e Vite 8 (`@nativescript/vite` `8.0.24` / Rolldown ESM nativo) saída `.mjs` de produção                            | 8/8 em iOS e Android (#13, #15)                   |
| **Apps de referência** | Webpack 5: `fixtures/vue-mavis-app` (Vue 3 + Mavis + Jolt); Vite 8: `fixtures/vite-app` (Vue 3 + ESM + `require(esm)` + `ns:util` + Worker)                     | 8/8 em iOS e Android físico (#13, #15)            |
| **Cache V8 Android**   | `android.codeCache: true` (arquivos `.cache` isolados por release via symlink `files/app`); snapshots V8 legados (`libsnapshot.so`) bloqueados no `ota-ns pack` | Validado em Android 16 físico (#16)               |
| **Reúso de assets**    | Reúso local endereçado por conteúdo (`sha256` + `size`, APFS CoW no iOS e cópia isolada no Android) com revalidação total e fallback HTTP                       | Validado no iOS (99,45%) e Android (99,41%) (#17) |
| **Criptografia**       | Ed25519 + SHA-256 em streaming (`CryptoKit` no iOS; Google Tink `1.15.0` no Android API 24+)                                                                    | Vetores RFC 8032 (#7, #13)                        |
| **Recuperação local**  | Última OTA confirmada e bundle embarcado imutável, 100% offline                                                                                                 | Validado em #4, #5, #6, #13, #15                  |
| **Upgrade de binário** | Build maior ou contrato alterado reseta ponteiros OTA e limpa `releases/` antigas                                                                               | Validado in-place (#9, #13, #15)                  |
| **CLI e Fingerprint**  | `ota-ns` (`keygen`, `fingerprint` com checagens V8/codeCache, `pack`, `verify`, `serve` com 9 modos)                                                            | Validado em #11, #12, #13, #15, #16               |

## Explicitamente fora de escopo

- V8 heap snapshots legados no Android (`libsnapshot.so` / `TNSSnapshot.blob`) — removidos no NativeScript 7 e bloqueados por padrão no `ota-ns pack` ([#16](https://github.com/getcortexlabs/ota-nativescript/issues/16))
- Troca a quente no meio da sessão sem reinício do processo
- Rollback automático de schemas SQLite ou preferências persistidas
