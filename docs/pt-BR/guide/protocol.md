# Protocolo assinado

`@getcortexlabs/ota-protocol` define o contrato HTTP agnóstico de servidor compartilhado pela CLI, pelo SDK embarcado e por qualquer servidor de releases (como `ota-ns serve` e a futura integração com o Orbit).

## Três conceitos separados

1. **Manifesto de release (`ReleaseManifest`)** — inventário imutável e assinado de todos os arquivos da release (`protocolVersion`, `appId`, `platform`, `targetBuild`, `runtimeContract`, `releaseId`, `entry`, `createdAt`, `files`).
2. **Diretiva de atualização (`UpdateDirective`)** — decisão assinada do servidor (`update` ou `rollback_to_embedded`) com `directiveSeq` estritamente monotônico.
3. **Ativação local (`BootState`)** — estado persistido atomicamente em `state.json` no dispositivo.

## Rollback sem enfraquecer proteção anti-replay

Para voltar de `ota-105` (`directiveSeq: 12`) para `ota-104`, o servidor emite uma **nova** diretiva assinada com `directiveSeq: 13` apontando para `ota-104` (ou `action: "rollback_to_embedded"`). Assim o cliente nunca precisa aceitar diretivas antigas.

## Separação de domínio e JSON canônico (RFC 8785)

- Manifestos: `ota-nativescript:manifest:v1\n` + `canonicalizeJson(manifest)`
- Diretivas: `ota-nativescript:directive:v1\n` + `canonicalizeJson(directive)`

Vetores dourados RFC 8032 em `packages/protocol/test/vectors.json` são validados de forma idêntica em Node.js, Apple `CryptoKit` e Google Tink.
