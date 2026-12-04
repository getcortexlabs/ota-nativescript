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
  workerMarker: 'pending',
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
      const worker = new Worker('./ota.worker');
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

async function runDiagnostics(): Promise<void> {
  const currentInfo = updates.getBootInfo();
  const currentState = readBootState();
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

  // 4. Dynamic lazy chunk proof
  try {
    const lazyMod = await import(/* webpackChunkName: "ota-vue-lazy" */ '../lazy/ota-vue-lazy');
    const lazyRes = lazyMod.getLazyDiagnostics();
    proof.lazyMarker = lazyRes.marker;
    proof.lazyChecksum = lazyRes.checksum;
  } catch (err) {
    proof.lazyMarker = `lazy:error:${err instanceof Error ? err.message : String(err)}`;
  }

  // 5. Web worker proof
  proof.workerMarker = await runWorkerCheck();

  const bootPayload = {
    variant,
    source: currentInfo?.source ?? null,
    releaseId: currentInfo?.releaseId ?? null,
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
    workerMarker: proof.workerMarker,
  };
  lastBootPayload = bootPayload;
  logProof('BOOT_PROOF', bootPayload);
  writeProofFile('ota-vue-report.json', { phase: 'boot', boot: bootPayload, check: null });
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
      stagedReleaseId: bootState.value?.stagedReleaseId ?? null,
      confirmedReleaseId: bootState.value?.confirmedReleaseId ?? null,
    };
    logProof('CHECK_PROOF', checkPayload);
    writeProofFile('ota-vue-report.json', {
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
    writeProofFile('ota-vue-report.json', {
      phase: 'complete',
      boot: lastBootPayload,
      check: checkPayload,
    });
  }
}

onMounted(async () => {
  // Confirm boot unconditionally as soon as the first usable screen has mounted.
  updates.markReady();
  await runDiagnostics();
  await runCheckAndStage();
});
</script>

<template>
  <Frame>
    <Page actionBarHidden="true">
      <ScrollView>
        <MColumn :gap="14" :padding="18">
          <MRow :gap="12" verticalAlignment="center">
            <Image src="~/assets/badge.png" width="36" height="36" borderRadius="8" />
            <MColumn :gap="2">
              <MText
                variant="titleLarge"
                :text="isOtaV2 ? 'OTA Vue + Mavis (v2 Live)' : 'OTA Vue + Mavis (Embedded v1)'"
              />
              <MText
                variant="bodySmall"
                :text="
                  isOtaV2
                    ? 'Updated over the air via @getcortexlabs/otto-nativescript'
                    : 'Running original store-shipped embedded bundle'
                "
              />
            </MColumn>
          </MRow>

          <MRow :gap="8">
            <MBadge :text="`variant: ${variant}`" :tone="isOtaV2 ? 'success' : 'neutral'" />
            <MBadge :text="`source: ${info?.source ?? '...'}`" tone="info" />
            <MBadge :text="`build: ${info?.targetBuild ?? '...'}`" tone="neutral" />
          </MRow>

          <MCard>
            <MColumn :gap="6" :padding="14">
              <MText variant="titleMedium" text="Boot Diagnostics" />
              <MSeparator />
              <MText :text="`Release ID: ${info?.releaseId ?? 'embedded'}`" />
              <MText :text="`Runtime contract: ${info?.runtimeContract ?? '—'}`" />
              <MText :text="`Confirmed: ${bootState?.confirmedReleaseId ?? 'none'}`" />
              <MText :text="`Staged: ${bootState?.stagedReleaseId ?? 'none'}`" />
              <MText
                :text="`Last recovery: ${bootState?.lastRecovery ? `${bootState.lastRecovery.failedReleaseId} -> ${bootState.lastRecovery.recoveredTo}` : 'none'}`"
              />
              <MText :text="`Check status: ${checkStatus}`" />
              <MText :text="`Last error: ${lastError}`" />
            </MColumn>
          </MCard>

          <MCard>
            <MColumn :gap="6" :padding="14">
              <MText variant="titleMedium" text="Runtime & Asset Proofs" />
              <MSeparator />
              <MText
                :text="`Validation (OTA-V2-OK): ${proof.validationOk ? 'PASS' : 'FAIL'} (${proof.validationRule})`"
              />
              <MText
                :text="`Image ~/assets/badge.png: ${proof.imageExists ? `${proof.imageWidth}x${proof.imageHeight}` : 'MISSING'}`"
              />
              <MText
                :text="`Font ~/fonts/lucide.ttf: ${proof.fontExists ? `${proof.fontBytes} bytes` : 'MISSING'}`"
              />
              <MText :text="`Lazy chunk: ${proof.lazyMarker} (#${proof.lazyChecksum})`" />
              <MText :text="`Web worker: ${proof.workerMarker}`" />
            </MColumn>
          </MCard>

          <MRow :gap="10">
            <MButton text="Check & Stage" @tap="runCheckAndStage" />
            <MButton text="Reload Diagnostics" variant="secondary" @tap="runDiagnostics" />
          </MRow>
        </MColumn>
      </ScrollView>
    </Page>
  </Frame>
</template>
