# Fingerprint de compatibilidade nativa

Alterar apenas TypeScript não garante compatibilidade OTA no NativeScript. `otto fingerprint` gera um `runtimeContract` determinístico por plataforma (`ios-rc-...` / `android-rc-...`) cobrindo cinco seções:

| Seção                      | O que entra no hash                                                                                                                                                                                                                                      | O que detecta                                                                              |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `runtime`                  | `@nativescript/ios` ou `@nativescript/android`, `@nativescript/core`, `@getcortexlabs/otto-nativescript` + arquivos nativos do bootstrapper, `nativescript.config.*`, além de `android:v8Snapshot`, `android:v8CodeCache` e `android:v8Flags` no Android | Upgrades de runtime, mudanças no bootstrapper nativo ou config de V8/snapshots/`codeCache` |
| `nativePlugins`            | Plugins nativos resolvidos (`dependencies.json` + `package.json`) e arquivos de `platforms/<platform>/`                                                                                                                                                  | Adição, remoção ou atualização de plugins Swift/ObjC/Java/Kotlin/Pod/Gradle                |
| `nativeConfigAndResources` | `App_Resources/iOS/` ou `App_Resources/Android/` normalizados                                                                                                                                                                                            | Novas permissões, entitlements, ProGuard, `minSdkVersion`, deployment target               |
| `generatedMetadata`        | `metadata-*.bin` + `.mdg` + `plugins-release.xcconfig` (iOS); `assets/metadata/*.dat` (Android)                                                                                                                                                          | Alterações na superfície de APIs nativas expostas ao JS                                    |
| `staticBindings`           | `sbg-bindings.txt` normalizado (formato real de 9 campos do NativeScript 9.1 preservando `@JavaProxy`, subclasses `.extend`, métodos e interfaces Java) + registros JS-nativo                                                                            | Novas subclasses/delegates nativos ausentes dos bindings compilados                        |

## Gate automático na CI

```sh
# Salvar baseline junto com o binário de loja
npx otto fingerprint --platform ios --project . --write-baseline ./otto.baseline.ios.json

# Comparar antes de publicar OTA (exit 0 = compatível, exit 2 = drift nativo)
npx otto fingerprint --platform ios --project . --baseline ./otto.baseline.ios.json
```

`otto pack --baseline <path>` executa essa checagem automaticamente e recusa empacotar em caso de drift nativo (a menos que `--allow-drift` seja informado explicitamente).
