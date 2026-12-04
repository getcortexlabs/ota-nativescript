# Inicialização nativa (Pre-Boot)

`otto-nativescript` conecta-se aos hooks oficiais de boot do NativeScript 9.1 em iOS e Android para selecionar o bundle, checar upgrades de loja e contabilizar falhas **antes do V8 inicializar**.

<OttoPipelineLab />

## Comparação entre plataformas

| Eixo                   | iOS (`@nativescript/ios` 9.1.1)                                                                                                                                  | Android (`@nativescript/android` 9.1.3)                                                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Hook nativo**        | `NS_SWIFTUI_BOOT = 1` em `build.xcconfig` suprime `internal/main.m`; `CortexOtaMain.m` chama `CortexOtaBootstrapper` antes de `NativeScript.runMainApplication`. | `OtaAndroidPlugin` registrado via `<meta-data android:name="com.tns.internal.Plugin" />`, chamado por `RuntimeHelper.initRuntime` antes da extração e do V8. |
| **Armazenamento**      | `Library/Application Support/com.getcortexlabs.ota` (`NSURLIsExcludedFromBackupKey`).                                                                            | `context.getFilesDir()/ota` (armazenamento interno privado; `allowBackup="false"`).                                                                          |
| **Fallback embarcado** | `Bundle.main.resourcePath` imutável dentro do `.app` assinado.                                                                                                   | Extraído do APK `assets/app` para `files/ota/embedded/app` uma vez por build.                                                                                |
| **Troca de bundle**    | Passa o diretório selecionado em `Config.BaseDir`.                                                                                                               | Troca `files/app` via symlink POSIX atômico (`Os.symlink` + `Os.rename`).                                                                                    |
| **Criptografia**       | Apple `CryptoKit` (`CortexOtaCrypto.swift`).                                                                                                                     | Google Tink `1.15.0` (`OtaCrypto.java`).                                                                                                                     |

Por alinhar `Config.BaseDir` (iOS) e o symlink `files/app` (Android) com `knownFolders.currentApp()`, módulos `.mjs`/`.js`, chunks lazy do Webpack, web workers, fontes (`~/fonts/...`) e imagens (`~/assets/...`) sempre carregam do mesmo snapshot atômico.
