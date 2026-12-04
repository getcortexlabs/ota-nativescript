declare const __OTA_SPIKE_VARIANT__: string;

if (__OTA_SPIKE_VARIANT__ === 'ota-crash') {
  throw new Error('OTA_SPIKE_DELIBERATE_TOP_LEVEL_CRASH');
}

import {
  Application,
  Frame,
  Image,
  ImageSource,
  Label,
  Page,
  StackLayout,
  knownFolders,
} from '@nativescript/core';
import {
  createNativeCryptoProvider,
  createNativeStorageProvider,
  encodeManifestSigningPayload,
  getBootInfo,
  getEmbeddedConfig,
  updates,
  type OttoLifecycleEvent,
  type ReleaseManifest,
} from '@getcortexlabs/otto-nativescript';

// RFC 8032 golden vector from packages/otto-protocol/test/vectors.json (test key ONLY).
const GOLDEN_PUB_KEY_B64 = '11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=';
const GOLDEN_MANIFEST: ReleaseManifest = {
  protocolVersion: 1,
  appId: 'com.getcortexlabs.example',
  platform: 'ios',
  targetBuild: '42',
  runtimeContract: 'ios-rc-8f4e2a1b',
  releaseId: 'ota-105',
  entry: 'bundle.js',
  createdAt: '2026-12-01T12:00:00Z',
  files: [
    {
      path: 'assets/logo.png',
      size: 2048,
      sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    },
    {
      path: 'bundle.js',
      size: 65536,
      sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    },
  ],
};
const GOLDEN_SIG_B64 =
  '71395PMcwbn4rxAjUpI+d1kPF+xZLkPtQ/AiL8T8Ylz4xP35bLDUUItWCt9YvM6L95fhBNj4/WDNEftlnrddDg==';

function runWorkerCheck(): Promise<{ marker: string; echo: unknown }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('worker timeout')), 8000);
    try {
      const worker = new Worker('./spike.worker');
      worker.onmessage = (msg) => {
        clearTimeout(timer);
        worker.terminate();
        resolve(msg.data as { marker: string; echo: unknown });
      };
      worker.onerror = (err) => {
        clearTimeout(timer);
        worker.terminate();
        reject(new Error(`worker error: ${String(err?.message ?? err)}`));
      };
      worker.postMessage('ping');
    } catch (err) {
      clearTimeout(timer);
      reject(err);
    }
  });
}

function logNative(tag: string, msg: string): void {
  console.log(`[${tag}] ${msg}`);
  const g = globalThis as unknown as {
    android?: { util?: { Log?: { i(t: string, m: string): number } } };
  };
  g.android?.util?.Log?.i(tag, msg);
}

Application.run({
  create: () => {
    const frame = new Frame();
    frame.navigate({
      create: () => {
        const page = new Page();
        const layout = new StackLayout();
        layout.padding = 24;

        const title = new Label();
        title.text = `OTA Boot Spike (${__OTA_SPIKE_VARIANT__})`;
        title.fontSize = 20;

        const status = new Label();
        status.text = 'Running startup checks...';
        status.textWrap = true;

        const badge = new Image();
        badge.src = '~/assets/badge.png';
        badge.width = 64;
        badge.height = 64;

        layout.addChild(title);
        layout.addChild(badge);
        layout.addChild(status);
        page.content = layout;

        page.once('loaded', () => {
          void (async () => {
            const events: OttoLifecycleEvent[] = [];
            updates.onEvent((ev) => events.push(ev));

            const bootBeforeReady = getBootInfo();
            let lazyMarker = 'error';
            let workerResult: unknown = 'error';
            let assetInfo: Record<string, unknown> = {};
            let embeddedConfigSummary: Record<string, unknown> | null = null;
            let nativeCryptoCheck: Record<string, unknown> = {};
            let releasesBeforeCheck: string[] = [];
            let releasesAfterCheck: string[] = [];
            let checkAndStageResult: unknown = null;

            try {
              const cfg = getEmbeddedConfig();
              if (cfg) {
                embeddedConfigSummary = {
                  appId: cfg.appId,
                  endpoint: cfg.endpoint,
                  channel: cfg.channel,
                  runtimeContract: cfg.runtimeContract,
                  keyIds: Object.keys(cfg.publicKeys),
                };
              }
            } catch (err) {
              embeddedConfigSummary = { error: String(err) };
            }

            try {
              const mod = await import(/* webpackChunkName: "ota-lazy" */ '../lazy/ota-lazy-chunk');
              lazyMarker = mod.getLazyChunkMarker();
            } catch (err) {
              lazyMarker = `error:${String(err)}`;
            }

            try {
              workerResult = await runWorkerCheck();
            } catch (err) {
              workerResult = `error:${String(err)}`;
            }

            try {
              const appPath = knownFolders.currentApp().path;
              const img = ImageSource.fromFileSync('~/assets/badge.png');
              assetInfo = {
                currentAppPath: appPath,
                badgeLoaded: Boolean(img),
                badgeWidth: img?.width ?? 0,
                badgeHeight: img?.height ?? 0,
              };

              const nativeCrypto = createNativeCryptoProvider();
              const validPayload = encodeManifestSigningPayload(GOLDEN_MANIFEST);
              const tamperedPayload = new Uint8Array(validPayload);
              tamperedPayload[tamperedPayload.length - 1] =
                (tamperedPayload[tamperedPayload.length - 1] ?? 0) ^ 0xff;
              const pkgHash = nativeCrypto.sha256File(`${appPath}/package.json`);

              nativeCryptoCheck = {
                goldenValid: nativeCrypto.verifyEd25519(
                  GOLDEN_PUB_KEY_B64,
                  GOLDEN_SIG_B64,
                  validPayload,
                ),
                goldenTampered: nativeCrypto.verifyEd25519(
                  GOLDEN_PUB_KEY_B64,
                  GOLDEN_SIG_B64,
                  tamperedPayload,
                ),
                pkgSha256Len: pkgHash.length,
                pkgSha256Sample: pkgHash.slice(0, 12),
              };
            } catch (err) {
              nativeCryptoCheck = { error: String(err) };
            }

            const readyConfirmed = updates.markReady();
            const bootAfterReady = getBootInfo();

            try {
              const storage = createNativeStorageProvider();
              const root = storage.getOtaRootPath();
              releasesBeforeCheck = storage.listDirectories(`${root}/releases`);
              checkAndStageResult = await updates.checkAndStage({ timeoutMs: 5000 });
              releasesAfterCheck = storage.listDirectories(`${root}/releases`);
            } catch (err) {
              const e = err as { code?: string; message?: string };
              checkAndStageResult = {
                errorCode: e?.code ?? 'UNKNOWN',
                message: e?.message ?? String(err),
              };
              try {
                const storage = createNativeStorageProvider();
                releasesAfterCheck = storage.listDirectories(
                  `${storage.getOtaRootPath()}/releases`,
                );
              } catch {
                // ignore
              }
            }

            const report = {
              variant: __OTA_SPIKE_VARIANT__,
              lazyMarker,
              workerResult,
              assetInfo,
              embeddedConfigSummary,
              nativeCryptoCheck,
              readyConfirmed,
              bootBeforeReady,
              bootAfterReady,
              releasesBeforeCheck,
              releasesAfterCheck,
              checkAndStageResult,
              eventTypes: events.map((e) => e.type),
            };

            const json = JSON.stringify(report);
            status.text = json;
            logNative('OTA_SPIKE', `[OTA_SPIKE_REPORT] ${json}`);

            try {
              await knownFolders.documents().getFile('ota-spike-report.json').writeText(json);
            } catch (err) {
              logNative('OTA_SPIKE', `[OTA_SPIKE_WRITE_ERR] ${String(err)}`);
            }
          })();
        });

        return page;
      },
    });
    return frame;
  },
});
