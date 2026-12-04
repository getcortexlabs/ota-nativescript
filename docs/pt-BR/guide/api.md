# API do SDK TypeScript

Importe o singleton `updates` (ou crie uma instância configurada com `createOttoUpdates`) a partir de `@getcortexlabs/otto-nativescript`.

```ts
import { updates, OttoError, OTTO_ERROR_CODES } from '@getcortexlabs/otto-nativescript';
```

## Métodos principais

- **`updates.markReady(): boolean`** — confirma o boot atual de forma síncrona e offline, promovendo `pendingLaunch` para `confirmedReleaseId`.
- **`updates.getBootInfo(): NativeBootInfo | null`** — retorna `source`, `releaseId`, `bundlePath`, `binaryVersion`, `targetBuild`, `runtimeContract`, `pendingConfirmation`, `launchAttempts`, `lastRecovery` e `v8SnapshotDetected` (Android).
- **`updates.getCurrentRelease(): string | null`** — retorna o `releaseId` OTA ativo ou `null` no bundle embarcado.
- **`updates.check(options?): Promise<CheckResult>`** — consulta `POST /check`, valida Ed25519, compatibilidade e `directiveSeq`.
- **`updates.downloadAndStage(directive, options?): Promise<StageResult>`** — baixa o manifesto, reutiliza localmente arquivos inalterados com `sha256` + `size` idênticos (APFS CoW no iOS; cópia isolada no Android), baixa o delta restante em `staging/`, valida 100% do inventário, promove atomicamente para `releases/` e executa GC (retornando `bytesDownloaded`, `bytesReused`, `fileCount` e `reusedFileCount`).
- **`updates.checkAndStage(options?): Promise<CheckAndStageResult>`** — executa `check()` + `downloadAndStage()` com proteção single-flight.
- **`updates.collectGarbage(): Promise<string[]>`** — remove releases não referenciadas em disco.
- **`updates.onEvent(listener): () => void`** — assina eventos estruturados de telemetria (`download_completed`, `validation_failed`, `staged`, `startup_confirmed`, `recovered_fallback`).

## Referências de instalação e relatos remotos

Crie uma instância `createOttoUpdates({ installId })` com UUID aleatório por app, persistido entre aberturas, e use essa instância para `markReady()` e consultas. [Operando o Otto](./otto#instalacoes-observadas) traz o exemplo de persistência no NativeScript. O singleton padrão não inventa uma identidade de instalação.

O ID opcional acompanha consultas e eventos. As consultas também informam timestamp e IDs anuláveis de release confirmada/preparada. `recovered_fallback.recoveredAt` preserva a data nativa da recuperação; `timestamp` indica quando o relato foi emitido. Falha na telemetria não impede confirmação ou recuperação offline. Esses campos exigem uma versão do SDK que os contenha; relatos antigos continuam válidos e anônimos quando não há ID.

`download_completed` inclui bytes baixados/reutilizados, arquivos e duração. `validation_failed` traz o código estável do erro. `staged` identifica release/diretiva preparada. `startup_confirmed` informa origem e versão realmente inicializadas. `recovered_fallback` informa a release que falhou e o destino recuperado. Progresso de download é o callback `onProgress`, não um evento de ciclo de vida separado.
