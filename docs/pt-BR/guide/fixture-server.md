# Servidor local de falhas (`ota-ns serve`)

`ota-ns serve` implementa o contrato completo `@getcortexlabs/ota-protocol` (`/health`, `POST /check`, `GET /manifest.json`, `GET /files/*`, `POST /events`) com suporte opcional a TLS (`--tls-cert` / `--tls-key`) e nove modos de teste.

```sh
ota-ns serve \
  --bundle ./dist-ota/ota-105 \
  --private-key ~/.ota-keys/dev.private.pem \
  --key-id dev \
  --port 18787 \
  --mode update \
  --directive-seq 1
```

## Os 9 modos disponíveis

| Modo                | Comportamento                                              | Resultado esperado no SDK                                  |
| ------------------- | ---------------------------------------------------------- | ---------------------------------------------------------- |
| `update`            | Assina e serve diretiva `update` apontando para `--bundle` | Baixa, verifica e faz staging (`status: "staged"`)         |
| `none`              | Retorna `{ protocolVersion: 1, status: "none" }`           | Nenhuma ação (`status: "none"`)                            |
| `rollback-embedded` | Assina diretiva `rollback_to_embedded`                     | Prepara retorno limpo ao bundle embarcado                  |
| `bad-directive-sig` | Corrompe a assinatura Ed25519 da diretiva                  | Rejeita antes do download (`SIGNATURE_INVALID`)            |
| `bad-manifest-sig`  | Corrompe a assinatura Ed25519 do `manifest.json`           | Rejeita antes de baixar arquivos (`SIGNATURE_INVALID`)     |
| `tampered-file`     | Altera o primeiro byte do arquivo de entrada no download   | Rejeita no SHA-256 em streaming (`HASH_MISMATCH`)          |
| `wrong-contract`    | Assina diretiva com `runtimeContract` incompatível         | Rejeita antes do download (`RUNTIME_CONTRACT_MISMATCH`)    |
| `wrong-build`       | Assina diretiva com `targetBuild` incompatível             | Rejeita antes do download (`TARGET_BUILD_MISMATCH`)        |
| `drop-mid-download` | Derruba o socket TCP no meio da transferência              | Falha com `DOWNLOAD_FAILED` mantendo bundle ativo intocado |
