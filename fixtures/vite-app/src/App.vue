<script setup lang="ts">
import { onMounted, reactive, ref } from 'nativescript-vue';
import { File, ImageSource, knownFolders, path as nsPath } from '@nativescript/core';
import {
  OttoError,
  createNativeStorageProvider,
  updates,
  validateBootState,
  type BootState,
  type NativeBootInfo,
} from '@getcortexlabs/otto-nativescript';
import { logProof, writeProofFile } from './log';
import { validateReleaseVoucher } from './validation';

const variant = __OTA_APP_VARIANT__;
const isOtaV2 = variant === 'ota-v2';

const info = ref<NativeBootInfo | null>(null);
const bootState = ref<BootState | null>(null);
const checkStatus = ref<string>('idle');
const lastError = ref<string>('none');
let lastBootPayload: Record<string, unknown> | null = null;

const proof = reactive({
  variant,
  validationOk: false,
  validationRule: '',
  imageExists: false,
  imageWidth: 0,
  imageHeight: 0,
  fontExists: false,
  fontBytes: 0,
  lazyMarker: 'pending',
  lazyChecksum: 0,
  lazyMetaUrl: '',
  requireEsmMarker: 'pending',
  nsBuiltinOk: false,
  nsBuiltinDetail: 'pending',
  workerMarker: 'pending',
  codeCacheFilesCount: 0,
  v8SnapshotDetected: false,
});

function readBootState(): BootState | null {
  try {
    const raw = createNativeStorageProvider().readStateJson();
    if (!raw) return null;
    return validateBootState(JSON.parse(raw));
  } catch {
    return null;
  }
}

function runWorkerCheck(): Promise<string> {
  return new Promise((resolve) => {
    try {
      const worker = new Worker(new URL('./ota.worker.ts', import.meta.url));
      const timer = setTimeout(() => {
        try {
          worker.terminate();
        } catch {
          // ignore
        }
        resolve('worker:timeout');
      }, 4000);
      worker.onmessage = (msg) => {
        clearTimeout(timer);
        const data = msg.data as { marker?: string } | undefined;
        try {
          worker.terminate();
        } catch {
          // ignore
        }
        resolve(data?.marker ?? 'worker:empty');
      };
      worker.onerror = (err) => {
        clearTimeout(timer);
        resolve(`worker:error:${err?.message ?? 'unknown'}`);
      };
      worker.postMessage({ ping: variant });
    } catch (err) {
      resolve(`worker:throw:${err instanceof Error ? err.message : String(err)}`);
    }
  });
}

async function checkNsBuiltin(): Promise<{ ok: boolean; detail: string }> {
  try {
    const specifier = 'ns:util';
    const mod = (await import(/* @vite-ignore */ specifier)) as Record<string, unknown>;
    const hasFormat = typeof mod?.format === 'function' || typeof (mod?.default as Record<string, unknown>)?.format === 'function';
    const keys = Object.keys(mod ?? {}).slice(0, 5).join(',');
    return { ok: true, detail: `ns:util(${hasFormat ? 'format' : keys || 'loaded'})` };
  } catch (err) {
    return { ok: false, detail: `ns:util:err:${err instanceof Error ? err.message : String(err)}` };
  }
}

async function runDiagnostics(): Promise<void> {
  const currentInfo = updates.getBootInfo();
  const currentState = readBootState();
  const storage = createNativeStorageProvider();
  info.value = currentInfo;
  bootState.value = currentState;

  // 1. Client-side validation logic proof
  const val = validateReleaseVoucher('OTA-V2-OK');
  proof.validationOk = val.valid;
  proof.validationRule = val.ruleVersion;

  // 2. Local ~/assets/badge.png proof
  const appRoot = knownFolders.currentApp().path;
  const imgPath = nsPath.join(appRoot, 'assets', 'badge.png');
  proof.imageExists = File.exists(imgPath);
  if (proof.imageExists) {
    const imgSrc = ImageSource.fromFileSync(imgPath);
    proof.imageWidth = imgSrc?.width ?? 0;
    proof.imageHeight = imgSrc?.height ?? 0;
  }

  // 3. Local ~/fonts/lucide.ttf proof
  const fontPath = nsPath.join(appRoot, 'fonts', 'lucide.ttf');
  proof.fontExists = File.exists(fontPath);
  if (proof.fontExists) {
    proof.fontBytes = File.fromPath(fontPath).size;
  }

  // 4. Dynamic lazy Rollup/Vite chunk proof + require(esm) proof
  try {
    const lazyMod = await import('./lazy/ota-vite-lazy');
    const lazyRes = lazyMod.getLazyDiagnostics();
    proof.lazyMarker = lazyRes.marker;
    proof.lazyChecksum = lazyRes.checksum;
    proof.lazyMetaUrl = lazyRes.esmMetaUrl;

    // Exercise NativeScript 9.1 require(esm) against the emitted Rollup .mjs chunk in OTA/embedded storage.
    const gReq = (globalThis as unknown as { require?: (id: string) => Record<string, unknown> })
      .require;
    if (typeof gReq === 'function') {
      const mjsFile = lazyRes.esmMetaUrl.split('/').pop() ?? '';
      if (mjsFile.endsWith('.mjs')) {
        try {
          const reqMod = gReq(`~/${mjsFile}`) as {
            getLazyDiagnostics?: () => { marker: string; checksum: number };
          };
          const reqRes = reqMod?.getLazyDiagnostics?.();
          proof.requireEsmMarker = reqRes
            ? `require-esm:${reqRes.marker}`
            : `require-esm:loaded(${Object.keys(reqMod ?? {}).join(',')})`;
        } catch (reqErr) {
          proof.requireEsmMarker = `require-esm:err:${reqErr instanceof Error ? reqErr.message : String(reqErr)}`;
        }
      } else {
        proof.requireEsmMarker = `require-esm:no-file(${lazyRes.esmMetaUrl})`;
      }
    } else {
      proof.requireEsmMarker = 'require-esm:no-global-require';
    }
  } catch (err) {
    proof.lazyMarker = `lazy:error:${err instanceof Error ? err.message : String(err)}`;
  }

  // 5. NativeScript ns: builtin ESM check
  const builtin = await checkNsBuiltin();
  proof.nsBuiltinOk = builtin.ok;
  proof.nsBuiltinDetail = builtin.detail;

  // 6. Web worker proof
  proof.workerMarker = await runWorkerCheck();

  // 7. Android V8 snapshot & codeCache inspection (#16)
  proof.v8SnapshotDetected = Boolean(currentInfo?.v8SnapshotDetected);
  try {
    const activeFiles = currentInfo?.bundlePath ? storage.inspectDirectory(currentInfo.bundlePath) : [];
    proof.codeCacheFilesCount = activeFiles.filter((f) => f.path.endsWith('.cache')).length;
  } catch {
    proof.codeCacheFilesCount = 0;
  }

  const bootPayload = {
    bundler: 'vite',
    variant,
    source: currentInfo?.source ?? null,
    releaseId: currentInfo?.releaseId ?? null,
    bundlePath: currentInfo?.bundlePath ?? null,
    binaryBuild: currentInfo?.targetBuild ?? null,
    runtimeContract: currentInfo?.runtimeContract ?? null,
    confirmedReleaseId: currentState?.confirmedReleaseId ?? null,
    stagedReleaseId: currentState?.stagedReleaseId ?? null,
    lastRecovery: currentInfo?.lastRecovery ?? currentState?.lastRecovery ?? null,
    failedReleaseIds: currentState?.failedReleaseIds ?? [],
    validationOk: proof.validationOk,
    validationRule: proof.validationRule,
    imageExists: proof.imageExists,
    imageSize: `${proof.imageWidth}x${proof.imageHeight}`,
    fontExists: proof.fontExists,
    fontBytes: proof.fontBytes,
    lazyMarker: proof.lazyMarker,
    lazyChecksum: proof.lazyChecksum,
    lazyMetaUrl: proof.lazyMetaUrl,
    requireEsmMarker: proof.requireEsmMarker,
    nsBuiltinOk: proof.nsBuiltinOk,
    nsBuiltinDetail: proof.nsBuiltinDetail,
    workerMarker: proof.workerMarker,
    v8SnapshotDetected: proof.v8SnapshotDetected,
    codeCacheFilesCount: proof.codeCacheFilesCount,
  };
  lastBootPayload = bootPayload;
  logProof('BOOT_PROOF', bootPayload);
  writeProofFile('ota-vite-report.json', { phase: 'boot', boot: bootPayload, check: null });
}

async function runCheckAndStage(): Promise<void> {
  checkStatus.value = 'checking';
  lastError.value = 'none';
  try {
    const res = await updates.checkAndStage({ timeoutMs: 6000 });
    const stagedId = res.status === 'staged' ? res.releaseId : null;
    checkStatus.value = `${res.status}${stagedId ? `:${stagedId}` : ''}`;
    info.value = updates.getBootInfo();
    bootState.value = readBootState();
    const checkPayload = {
      ok: true,
      status: res.status,
      releaseId: stagedId,
      ...(res.status === 'staged'
        ? {
            fileCount: res.fileCount,
            reusedFileCount: res.reusedFileCount,
            bytesDownloaded: res.bytesDownloaded,
            bytesReused: res.bytesReused,
          }
        : {}),
      stagedReleaseId: bootState.value?.stagedReleaseId ?? null,
      confirmedReleaseId: bootState.value?.confirmedReleaseId ?? null,
    };
    logProof('CHECK_PROOF', checkPayload);
    writeProofFile('ota-vite-report.json', {
      phase: 'complete',
      boot: lastBootPayload,
      check: checkPayload,
    });
  } catch (err) {
    const code = err instanceof OttoError ? err.code : 'UNKNOWN';
    const message = err instanceof Error ? err.message : String(err);
    checkStatus.value = `rejected:${code}`;
    lastError.value = `${code}: ${message}`;
    bootState.value = readBootState();
    const checkPayload = {
      ok: false,
      errorCode: code,
      message,
      activeReleaseId: info.value?.releaseId ?? null,
      stagedReleaseId: bootState.value?.stagedReleaseId ?? null,
      confirmedReleaseId: bootState.value?.confirmedReleaseId ?? null,
    };
    logProof('CHECK_PROOF', checkPayload);
    writeProofFile('ota-vite-report.json', {
      phase: 'complete',
      boot: lastBootPayload,
      check: checkPayload,
    });
  }
}

onMounted(async () => {
  updates.markReady();
  await runDiagnostics();
  await runCheckAndStage();
});
</script>

<template>
  <Frame>
    <Page actionBarHidden="true">
      <ScrollView>
        <StackLayout padding="18">
          <StackLayout class="card">
            <Image src="~/assets/badge.png" width="36" height="36" horizontalAlignment="left" />
            <Label
              class="title"
              :text="isOtaV2 ? 'OTA Vite + ESM (v2 Live)' : 'OTA Vite + ESM (Embedded v1)'"
            />
            <Label
              class="subtitle"
              :text="
                isOtaV2
                  ? 'Updated over the air via @nativescript/vite production output'
                  : 'Running original store-shipped Vite embedded bundle'
              "
            />
          </StackLayout>

          <StackLayout class="card">
            <Label class="line" :text="`Variant: ${variant} | Source: ${info?.source ?? '...'}`" />
            <Label class="line" :text="`Release: ${info?.releaseId ?? 'embedded'} | Build: ${info?.targetBuild ?? '...'}`" />
            <Label class="line" :text="`Contract: ${info?.runtimeContract ?? '-'}`" />
            <Label class="line" :text="`Confirmed: ${bootState?.confirmedReleaseId ?? 'none'} | Staged: ${bootState?.stagedReleaseId ?? 'none'}`" />
            <Label class="line" :text="`Check: ${checkStatus}`" />
            <Label class="line" :text="`Error: ${lastError}`" />
          </StackLayout>

          <StackLayout class="card">
            <Label class="line" :text="`Validation: ${proof.validationOk ? 'PASS' : 'FAIL'} (${proof.validationRule})`" />
            <Label class="line" :text="`Image: ${proof.imageExists ? `${proof.imageWidth}x${proof.imageHeight}` : 'MISSING'}`" />
            <Label class="line" :text="`Font: ${proof.fontExists ? `${proof.fontBytes} bytes` : 'MISSING'}`" />
            <Label class="line" :text="`Lazy chunk: ${proof.lazyMarker} (#${proof.lazyChecksum})`" />
            <Label class="line" :text="`Builtin: ${proof.nsBuiltinDetail}`" />
            <Label class="line" :text="`Worker: ${proof.workerMarker}`" />
            <Label class="line" :text="`V8 Snapshot: ${proof.v8SnapshotDetected} | .cache files: ${proof.codeCacheFilesCount}`" />
          </StackLayout>

          <Button class="btn" text="Check & Stage" @tap="runCheckAndStage" />
        </StackLayout>
      </ScrollView>
    </Page>
  </Frame>
</template>
