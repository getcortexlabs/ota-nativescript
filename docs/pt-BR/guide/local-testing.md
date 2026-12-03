# Teste local ponta a ponta

Valide download, assinatura Ed25519, ativação em cold start, rejeição de falhas e rollback offline localmente com `ota-ns serve` sem precisar subir backend.

## Pré-requisitos

- Configure `allowInsecureHttp: true` e `endpoint: "http://127.0.0.1:18787/check"` no `ota.config.json` local.
- No **Android** (aparelho físico USB ou emulador), redirecione a porta `18787`:

```sh
adb reverse tcp:18787 tcp:18787
```

- No **iOS Simulator**, habilite `NSAppTransportSecurity -> NSAllowsLocalNetworking = true` apenas no `Info.plist` de teste local.

## Fluxo completo

1. Edite um texto ou regra de validação em TypeScript, rode `ns prepare <ios|android> --release --env.production` e empacote com `ota-ns pack`.
2. Suba o servidor local:

```sh
npx ota-ns serve \
  --bundle /tmp/ota-local-2 \
  --private-key ~/.ota-keys/dev.private.pem \
  --key-id dev \
  --port 18787 \
  --mode update \
  --directive-seq 1
```

3. Abra o app release uma vez para baixar e preparar (`status: "staged"`).
4. Pare o servidor (`Ctrl+C`), encerre o processo do app e abra novamente **offline** — `updates.getBootInfo()` mostrará `source: "ota"` e `releaseId: "ota-local-2"`.
5. Teste rejeições trocando `--mode` (`bad-directive-sig`, `bad-manifest-sig`, `tampered-file`, `wrong-contract`, `wrong-build`, `drop-mid-download`) com um `--directive-seq` maior.
