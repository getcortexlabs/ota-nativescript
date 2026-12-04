# Protocolo assinado

`@getcortexlabs/otto-protocol` define o contrato HTTP agnóstico de servidor compartilhado pela CLI, pelo SDK embarcado e por qualquer servidor de releases (como `otto serve` e o Otto).

## Três conceitos separados

1. **Manifesto de release (`ReleaseManifest`)** — inventário imutável e assinado de todos os arquivos da release (`protocolVersion`, `appId`, `platform`, `targetBuild`, `runtimeContract`, `releaseId`, `entry`, `createdAt`, `files`).
2. **Diretiva de atualização (`UpdateDirective`)** — decisão assinada do servidor (`update` ou `rollback_to_embedded`) com `directiveSeq` estritamente monotônico.
3. **Ativação local (`BootState`)** — estado persistido atomicamente em `state.json` no dispositivo.

## Rollback sem enfraquecer proteção anti-replay

Para voltar de `ota-105` (`directiveSeq: 12`) para `ota-104`, o servidor emite uma **nova** diretiva assinada com `directiveSeq: 13` apontando para `ota-104` (ou `action: "rollback_to_embedded"`). Assim o cliente nunca precisa aceitar diretivas antigas.

## Separação de domínio e JSON canônico (RFC 8785)

- Manifestos: `ota-nativescript:manifest:v1\n` + `canonicalizeJson(manifest)`
- Diretivas: `ota-nativescript:directive:v1\n` + `canonicalizeJson(directive)`

Vetores dourados RFC 8032 em `packages/otto-protocol/test/vectors.json` são validados de forma idêntica em Node.js, Apple `CryptoKit` e Google Tink.

## Campos opcionais de observação

`UpdateCheckRequest` pode incluir `installId`, `timestamp` UTC e IDs anuláveis `confirmedReleaseId` e `stagedReleaseId`. Eventos podem incluir o mesmo `installId` por app; recuperações podem incluir a data nativa `recoveredAt`. Campos ausentes ficam desconhecidos. Essas extensões não alteram manifestos/diretivas assinados nem a versão 1 do protocolo. Relatos de clientes são observações não confiáveis para atestação.

O Otto expõe o contrato em `/api/check?app=<id-do-app-no-console>` e `/api/events?app=<id-do-app-no-console>`. Os caminhos do protocolo são portáveis; use os endpoints gerados para seu app. Os eventos são `download_completed`, `validation_failed`, `staged`, `startup_confirmed` e `recovered_fallback`.
