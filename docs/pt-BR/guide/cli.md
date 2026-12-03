# Referência da CLI (`ota-ns`)

`@getcortexlabs/ota-cli` expõe o binário `ota-ns` para gestão de chaves, fingerprint por plataforma, empacotamento Webpack 5, verificação offline e servidor local de testes. Todos os comandos aceitam `--json` e `--help`.

## `ota-ns keygen`

Gera chave privada Ed25519 PKCS8 (`0600`), chave pública PEM e snippet `publicKeys` para `ota.config.json`. Recusa gravar chaves dentro de `src/`, `app/`, `App_Resources/` ou `platforms/` por padrão.

```sh
ota-ns keygen --key-id prod-2026 --out-dir ~/.ota-keys
```

## `ota-ns fingerprint`

Calcula o contrato nativo por plataforma, grava baselines (`--write-baseline`), atualiza `ota.config.json` (`--write-config`) ou compara contra um baseline (`--baseline`, retornando código `2` em caso de drift).

```sh
ota-ns fingerprint --platform android --project . \
  --write-baseline ./ota.baseline.android.json --write-config
```

## `ota-ns pack`

Empacota um bundle Webpack 5 ou `@nativescript/vite` preparado (`platforms/.../app` ou fallback `.ns-vite-build/<platform>`), valida entrada (`main` / `.mjs` / `.js` / `.cjs`), bloqueia snapshots V8 legados no Android (`libsnapshot.so`, `TNSSnapshot.blob`, `useV8Snapshot: true`, exceto com `--allow-snapshot`), bloqueia symlinks e binários nativos (`.dex`, `.jar`, `.aar`, `.so`, `.blob`, `.framework`, `AndroidManifest.xml`, `Info.plist`, `metadata-*.bin`, `treeNodeStream.dat`), checa drift contra `--baseline` e assina `manifest.json` com Ed25519.

```sh
ota-ns pack --platform ios --project . --baseline ./ota.baseline.ios.json \
  --release-id ota-105 --private-key ~/.ota-keys/prod-2026.private.pem \
  --key-id prod-2026 --out ./dist-ota/ota-105
```

## `ota-ns verify`

Gate offline de CI que valida schema, assinatura Ed25519 (`--public-key` ou `--config`), compatibilidade contra `--baseline`, tamanhos exatos e SHA-256 de 100% dos arquivos em `<bundle>/files/`.

```sh
ota-ns verify --bundle ./dist-ota/ota-105 --config ./ota.config.json \
  --baseline ./ota.baseline.ios.json
```

## `ota-ns serve`

Inicia o servidor local HTTP/TLS com 9 modos de resposta e injeção de falha. Veja [Servidor local de falhas](/pt-BR/guide/fixture-server).

## `ota-ns publish`

No Otto Console, cadastre o identificador do app, fixe a chave pública de release exibida por `ota-ns keygen` e crie um token de publicação. Salve o token como `OTTO_TOKEN` no terminal ou nos secrets da CI. Envie um pacote gerado por `ota-ns pack`.

```sh
ota-ns publish --bundle ./dist-ota --endpoint https://otto.getcortexlabs.com/api/publish --channel beta
```

Escolha `beta` ou `production`. A CLI confere os arquivos do pacote antes do envio. O Otto verifica a assinatura do manifesto com a chave fixada. O servidor aceita até 32 MiB de arquivos por pacote. Repetir a mesma publicação preserva pausas e rollbacks feitos depois. Use `--json` para obter o recibo em JSON.
