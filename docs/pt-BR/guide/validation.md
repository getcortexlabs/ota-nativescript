# Relatório de validação em devices (8/8)

Todos os oito cenários de [#13](https://github.com/getcortexlabs/ota-nativescript/issues/13) foram executados no app de referência **NativeScript-Vue 3 + Mavis + Jolt** (`fixtures/vue-mavis-app`) contra o servidor local `ota-ns serve` em builds release reais de **iOS** e **Android físico**.

## Ambientes testados

| Plataforma  | Dispositivo e SO                                                                                       | Runtime NativeScript                                          | Build                                                | Baseline de fingerprint                                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **iOS**     | Simulador iOS 26.2 (`4A11CCBC-C29A-4838-AB47-0A691A5798C5`), Xcode 27.2                                | `@nativescript/ios` `9.1.1`, `@nativescript/core` `9.1.4`     | Release `--env.production` (`NS_SWIFTUI_BOOT = 1`)   | `ios-rc-16579a18516cbe4c` (`build-artifacts`: 244 arquivos de plugin, 3 metadados, 39 registros ObjC)                                |
| **Android** | **Xiaomi físico `M2103K19PG`** (Redmi Note 10 5G), Android 16 (API 36) via USB `adb reverse tcp:18787` | `@nativescript/android` `9.1.3`, `@nativescript/core` `9.1.4` | APK Release assinado com **R8 `minifyEnabled true`** | `android-rc-799a7959ff9a11bf` (`build-artifacts`: 68 arquivos de plugin Mavis + Jolt + Core, 3 `.dat`, 94 bindings SBG normalizados) |

## Resultado dos 8 cenários (8/8 PASS em ambas as plataformas)

| #     | Cenário                                         | iOS 26.2 Release                               | Android 16 Físico (R8)                         | Evidência registrada                                                                                                                |
| ----- | ----------------------------------------------- | ---------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **1** | Cold boot offline no bundle embarcado           | <StatusBadge status="verified" label="PASS" /> | <StatusBadge status="verified" label="PASS" /> | `source: "embedded"`, `v1-embedded`, `16x16`, `lucide.ttf` (970.712 B), `lazy:embedded`, `worker:embedded`                          |
| **2** | Download e staging assinado (`ota-vue-v2`)      | <StatusBadge status="verified" label="PASS" /> | <StatusBadge status="verified" label="PASS" /> | `status: "staged"`, `releaseId: "ota-vue-v2"` (11 arquivos)                                                                         |
| **3** | Cold restart offline ativa `ota-vue-v2`         | <StatusBadge status="verified" label="PASS" /> | <StatusBadge status="verified" label="PASS" /> | `source: "ota"`, `releaseId: "ota-vue-v2"`, `confirmedReleaseId: "ota-vue-v2"`                                                      |
| **4** | Assets, fonte, chunk, worker e lógica na OTA    | <StatusBadge status="verified" label="PASS" /> | <StatusBadge status="verified" label="PASS" /> | `validationOk: true (v2-ota)`, `16x16`, `970712 B`, `lazy:ota-v2 (#202)`, `worker:ota-v2`                                           |
| **5** | Rejeição de 5 falhas mantendo bundle ativo      | <StatusBadge status="verified" label="PASS" /> | <StatusBadge status="verified" label="PASS" /> | `SIGNATURE_INVALID` (diretiva & manifesto), `HASH_MISMATCH`, `RUNTIME_CONTRACT_MISMATCH`, `TARGET_BUILD_MISMATCH`                   |
| **6** | Crash antes de `markReady()` + rollback offline | <StatusBadge status="verified" label="PASS" /> | <StatusBadge status="verified" label="PASS" /> | `ota-vue-crash` lançou exceção; reabertura offline voltou a `ota-vue-v2` com `failedReleaseIds: ["ota-vue-crash"]` e `lastRecovery` |
| **7** | Queda no meio do download + retry limpo         | <StatusBadge status="verified" label="PASS" /> | <StatusBadge status="verified" label="PASS" /> | `DOWNLOAD_FAILED` sem afetar `ota-vue-v2`; retry seguinte fez staging OK                                                            |
| **8** | Upgrade in-place de binário da loja (Build 2)   | <StatusBadge status="verified" label="PASS" /> | <StatusBadge status="verified" label="PASS" /> | `source: "embedded"`, `binaryBuild: "2"`, ponteiros zerados e `releases/` antigas removidas                                         |

## Validação NativeScript 9.1 Vite 8 / Rolldown (`fixtures/vite-app`, #15, #16, #17)

Os mesmos oito cenários release foram executados em `@nativescript/vite` `8.0.24` (Vite `8.4.1` / Rolldown ESM nativo) com `android.codeCache: true` e reúso de arquivos por hash ativos:

| Plataforma  | Alvo e build                                                                                         | Baseline                      | Reúso `#17` (`ota-v2`)                                                                                       | `#16` V8 `codeCache` / Snapshot                                                                                                | ESM nativo e assets na OTA                                                                                                          | Resultado                                          |
| ----------- | ---------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| **iOS**     | Simulador iOS 26.2 Release (`@nativescript/ios` `9.1.1`)                                             | `ios-rc-b33e2dbc087bfb5c`     | **5/7 arquivos reutilizados** (`2.407.282 B` / **99,45%** economizados via APFS CoW; só `13.419 B` baixados) | N/A (`v8SnapshotDetected: false`)                                                                                              | `ota-vite-lazy-C_yMXjFC.mjs`, `require-esm:vite-lazy:ota-v2`, `ns:util(format)`, `vite-worker:ota-v2`, PNG `16x16`, TTF `970.712 B` | <StatusBadge status="verified" label="8/8 PASS" /> |
| **Android** | **Xiaomi físico `M2103K19PG`** Android 16 / API 36, APK release R8 (`@nativescript/android` `9.1.3`) | `android-rc-fd93f6a518dac292` | **6/8 arquivos reutilizados** (`2.319.114 B` / **99,41%** economizados; só `13.755 B` baixados)              | `v8SnapshotDetected: false`, `.cache` isolado por release (`codeCacheFilesCount: 1` em `embedded/app` e `releases/ota-v2/app`) | `ota-vite-lazy-C_yMXjFC.mjs`, `require-esm:vite-lazy:ota-v2`, `ns:util(format)`, `vite-worker:ota-v2`, PNG `16x16`, TTF `970.712 B` | <StatusBadge status="verified" label="8/8 PASS" /> |

## Aceitação da integração com Otto Console — 3 de dezembro de 2026

A aceitação usou um servidor Otto Node/SQLite isolado e um identificador de app separado. Complementa a matriz anterior de bundlers; não certifica hospedagem pública nem repete todos os cenários anteriores de injeção de falhas.

| Fluxo                                                                                      | Android físico              | Simulador iOS       |
| ------------------------------------------------------------------------------------------ | --------------------------- | ------------------- |
| Binário Release conecta e relata referência persistente de instalação                      | Passou, APK assinado com R8 | Passou, app Release |
| CLI publica release assinada; SDK verifica, reutiliza arquivos e prepara                   | Passou                      | Passou              |
| Abertura a frio ativa e confirma mudanças de JavaScript, asset, módulo lazy e worker       | Passou                      | Passou              |
| Falha intencional antes de `markReady()` recupera a última release confirmada sem servidor | Passou                      | Passou              |
| Reconexão relata a data nativa da recuperação e a mesma referência de instalação           | Passou                      | Passou              |
| Nova diretiva assinada de rollback ativa o bundle embutido na próxima abertura             | Passou                      | Passou              |

Versões: NativeScript Android 9.1.3, iOS 9.1.1, Core 9.1.4 e `@nativescript/vite` 8.0.24. Android no Xiaomi M2103K19PG físico (Android 16); iOS no Simulator 26.2. Não é aceitação em iPhone físico.

O Console observou exatamente duas referências e confirmou as duas releases boas antes do rollback. Nos quatro downloads (release boa e candidata com falha em cada plataforma), os relatos registraram 3.633.966 bytes baixados e 5.838.632 reutilizados, com 17 arquivos reutilizados de 28. São dados relatados pelo SDK, não medição de cobrança de rede. As datas de recuperação bateram com a evidência nativa mesmo com o servidor desligado durante o fallback.

Os testes do serviço cobrem migração legada, autorização por workspace, cotas, compatibilidade nativa, relatos fora de ordem, limites de observação, referências/carências de limpeza, planos desatualizados, IDs limpos imutáveis, limites por instalações distintas, pausa automática e modo só-alerta, fila local de e-mail, configuração e integridade do backup online. O navegador foi conferido em 1440/390/320 px, português, movimento reduzido, detalhes de recuperação e controles reversíveis de armazenamento. O contêiner Docker local preservou conta, workspace e sessão após reinício.

Ainda depende da hospedagem configurada: DNS/HTTPS, SMTP e caixa de entrada reais, rotina de backup fora do servidor e aceitação da persistência/restauração em produção. O teste de caixa local não envia e-mail externo.
