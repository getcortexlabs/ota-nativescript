# Visão geral

`@getcortexlabs/otto-nativescript` entrega atualizações over-the-air assinadas de JavaScript e assets para builds release de NativeScript 9.1+ sem fazer fork de `@nativescript/ios` nem `@nativescript/android`.

## Por que o NativeScript exige inicialização nativa

Tratar OTA no NativeScript como cópia de arquivos em JavaScript falha em três pontos concretos:

1. **Um bundle quebrado não consegue se recuperar sozinho.** Se a nova versão lançar exceção no primeiro import, nenhum código JS de rollback executa. A seleção de bundle e o controle de tentativas precisam rodar em código nativo antes do V8 iniciar.
2. **Assets e extração do runtime colidem no Android.** `knownFolders.currentApp()` resolve para `files/app`, enquanto o `RuntimeHelper` sobrescreve `files/app` quando o APK muda. Sobrescrever `files/app` destrói o fallback embarcado; carregar JS de outra pasta sem alinhar `files/app` mistura assets antigos com código novo.
3. **"Só alterei TypeScript" não garante compatibilidade.** O NativeScript gera metadados nativos (`metadata-*.bin`, `*.dat`) e bindings estáticos (`sbg-bindings.txt`) durante o build do binário. Um bundle que chama APIs ou subclasses ausentes do binário instalado quebra em tempo de execução.

## Pacotes

| Pacote                             | Responsabilidade                                                                                                                                                    | Status                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `@getcortexlabs/otto-protocol`     | Schemas de manifesto/diretiva/estado, serialização canônica RFC 8785, segurança de paths e códigos de erro                                                          | <StatusBadge status="verified" label="Validado" /> |
| `@getcortexlabs/otto-nativescript` | Bootstrappers nativos iOS/Android, verificação Ed25519 + SHA-256 (CryptoKit / Tink), downloader em streaming, staging atômico, SDK `updates` e hook `after-prepare` | <StatusBadge status="verified" label="Validado" /> |
| `@getcortexlabs/otto-cli`          | CLI `otto`: `keygen`, `fingerprint` por plataforma, `pack` Webpack, `verify` offline e servidor `serve` com 9 modos de falha                                        | <StatusBadge status="new" label="Novo" />          |

## O que pode ir por OTA

| Mudança                                                                     | Elegível para OTA?                                             |
| --------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Correções de lógica, validações e estado em TypeScript/JS                   | Sim, se compatível com metadados e bindings nativos existentes |
| Ajustes de layout, CSS, textos, imagens e fontes atualizáveis (`~/...`)     | Sim                                                            |
| Novo Pod, SPM, dependência Gradle ou permissão nativa                       | Não — exige novo binário na loja                               |
| Upgrade de `@nativescript/ios`, `@nativescript/android` ou bootstrapper OTA | Não — exige novo binário na loja                               |
| Chamar API nativa ou nova subclasse ausente dos metadados do build          | Não — barrado por `otto fingerprint` / `pack`                  |
