# Modelo de segurança

Todo pacote baixado precisa passar por três verificações independentes antes de se tornar elegível para o próximo boot.

<OtaSecurityLab />

## Três perguntas separadas

| Propriedade                   | Pergunta respondida                                            | Verificação                                                                                                                                                     |
| ----------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Autenticidade**             | Esta release foi autorizada pelo publicador?                   | Assinatura Ed25519 sobre JSON canônico verificada em Apple `CryptoKit` (iOS) ou Google Tink (Android) usando `publicKeys[keyId]` embutidas no binário.          |
| **Integridade**               | Todos os arquivos chegaram intactos, sem extras nem traversal? | Download isolado em `staging/<releaseId>`, conferência exata de tamanho em bytes e SHA-256 em streaming, recusando symlinks, `..`, arquivos faltando ou extras. |
| **Compatibilidade e frescor** | Esta release roda neste binário sem replay de diretiva antiga? | `protocolVersion`, `appId`, `platform`, `targetBuild` e `runtimeContract` precisam bater; `directiveSeq` precisa ser monotônico contra `lastDirectiveSeq`.      |

## Gestão e rotação de chaves

- **Chaves privadas nunca entram no app nem no repositório do app.** `ota-ns keygen` recusa gravar chaves dentro de `src/`, `app/`, `App_Resources/` ou `platforms/`.
- **Rotação sem downtime:** publique um binário com a chave atual e a próxima em `publicKeys` (`"prod-2026"` e `"prod-2027"`), migre a assinatura para `"prod-2027"` após a adoção e remova a chave antiga depois.

::: warning Tudo que está no binário é extraível
Qualquer URL de endpoint, canal ou token de leitura embutido no `.ipa` ou `.apk` pode ser extraído inspecionando o binário.

- Nunca substitua verificação Ed25519 por um token HTTP embutido.
- Nunca distribua segredos privados dentro de bundles JS OTA.
- Use HTTPS em produção (o SDK recusa HTTP plano com `OtaError(INSECURE_URL)` salvo com `allowInsecureHttp: true` em ambiente local).
  :::
