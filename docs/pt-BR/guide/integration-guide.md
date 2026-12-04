# Guia de integração

Integre `@getcortexlabs/otto-nativescript` em um app NativeScript 9.1 com Webpack 5 em seis passos.

## 1. Instale os pacotes

```sh
npm install @getcortexlabs/otto-nativescript
npm install -D @getcortexlabs/otto-cli
```

::: tip Atenção para usuários do npm 11+
O npm 11 desativa scripts `postinstall` de terceiros por padrão. Confira se `hooks/after-prepare/otto-nativescript-config.mjs` foi criado na raiz do projeto; caso contrário, execute uma vez:

```sh
node node_modules/@getcortexlabs/otto-nativescript/hooks/postinstall.mjs .
```

:::

## 2. Gere um par de chaves Ed25519

Mantenha chaves privadas **fora** do repositório do app (`~/.otto-keys` localmente ou secret store na CI). `otto keygen` recusa gravar chaves dentro de `src/`, `app/`, `App_Resources/` ou `platforms/`:

```sh
npx otto keygen --key-id prod-2026 --out-dir ~/.otto-keys
```

## 3. Configure `otto.config.json`

Crie `otto.config.json` na raiz do app contendo apenas chaves **públicas**:

```json
{
  "appId": "com.example.myapp",
  "channel": "production",
  "maxLaunchAttempts": 1,
  "publicKeys": {
    "prod-2026": "<chave-publica-ed25519-raw-32-bytes-base64>"
  },
  "platforms": {
    "ios": {
      "endpoint": "https://updates.example.com/check",
      "runtimeContract": "ios-rc-pending"
    },
    "android": {
      "endpoint": "https://updates.example.com/check",
      "runtimeContract": "android-rc-pending"
    }
  }
}
```

O hook `after-prepare` valida e embute a configuração automaticamente em `Info.plist` (iOS) e `assets/cortex_ota_config.json` (Android).

## 4. Chame `updates.markReady()` na primeira tela utilizável

Chame `updates.markReady()` assim que a primeira tela utilizável montar. **Nunca condicione `markReady()` a conectividade de rede, login ou chamada HTTP** — caso contrário aberturas offline parecerão crashes e acionarão rollback.

```ts
import { onMounted } from 'nativescript-vue';
import { updates } from '@getcortexlabs/otto-nativescript';

onMounted(() => {
  updates.markReady();

  void updates.checkAndStage().catch((error) => {
    console.warn('[OTA] Verificação em segundo plano ignorada:', error);
  });
});
```

## 5. Gere os binários de loja e salve os baselines

```sh
ns build ios --release --env.production
npx otto fingerprint --platform ios --project . \
  --write-baseline ./otto.baseline.ios.json --write-config

ns build android --release --env.production --key-store-path ./release.keystore ...
npx otto fingerprint --platform android --project . \
  --write-baseline ./otto.baseline.android.json --write-config
```

Recompile uma vez após `--write-config` atualizar o `runtimeContract` em `otto.config.json` para que o binário da loja embuta exatamente o contrato calculado.

## 6. Empacote e verifique releases OTA

```sh
ns prepare ios --release --env.production

npx otto pack \
  --platform ios --project . \
  --baseline ./otto.baseline.ios.json \
  --release-id ota-105 \
  --private-key ~/.otto-keys/prod-2026.private.pem \
  --key-id prod-2026 \
  --out ./dist-otto/ota-105

npx otto verify \
  --bundle ./dist-otto/ota-105 \
  --config ./otto.config.json \
  --baseline ./otto.baseline.ios.json
```
