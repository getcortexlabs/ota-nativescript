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
import { getBootInfo, markReady } from '@getcortexlabs/ota-nativescript';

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
            const bootBeforeReady = getBootInfo();
            let lazyMarker = 'error';
            let workerResult: unknown = 'error';
            let assetInfo: Record<string, unknown> = {};

            try {
              const mod = await import(
                /* webpackChunkName: "ota-lazy" */ '../lazy/ota-lazy-chunk'
              );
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
            } catch (err) {
              assetInfo = { error: String(err) };
            }

            const readyConfirmed = markReady();
            const bootAfterReady = getBootInfo();

            const report = {
              variant: __OTA_SPIKE_VARIANT__,
              lazyMarker,
              workerResult,
              assetInfo,
              readyConfirmed,
              bootBeforeReady,
              bootAfterReady,
            };

            const json = JSON.stringify(report);
            status.text = json;
            console.log(`[OTA_SPIKE_REPORT] ${json}`);

            try {
              const outFile = knownFolders.documents().getFile('ota-spike-report.json');
              await outFile.writeText(json);
            } catch (err) {
              console.log(`[OTA_SPIKE_WRITE_ERR] ${String(err)}`);
            }

            // Android unrooted release-build test harness: mirror report to app-specific
            // external files dir and process any test seed request into private filesDir/ota.
            const g = globalThis as unknown as {
              android?: {
                util?: { Log?: { i(tag: string, msg: string): number } };
              };
              com?: {
                getcortexlabs?: {
                  ota?: {
                    OtaBootstrapper?: { getOtaRootPath(): string };
                  };
                };
              };
              java?: {
                io?: {
                  File: new (path: string, child?: string) => {
                    exists(): boolean;
                    isDirectory(): boolean;
                    mkdirs(): boolean;
                    delete(): boolean;
                    listFiles(): Array<{
                      getName(): string;
                      isDirectory(): boolean;
                      getAbsolutePath(): string;
                    }> | null;
                    getAbsolutePath(): string;
                  };
                  FileInputStream: new (path: string) => {
                    read(buf: unknown): number;
                    close(): void;
                  };
                  FileOutputStream: new (path: string) => {
                    write(buf: unknown, off: number, len: number): void;
                    flush(): void;
                    close(): void;
                  };
                };
                lang?: {
                  reflect?: { Array?: { newInstance(cls: unknown, len: number): unknown } };
                  Byte?: { TYPE: unknown };
                };
              };
            };

            if (g.android?.util?.Log) {
              g.android.util.Log.i('OTA_SPIKE', `[OTA_SPIKE_REPORT] ${json}`);
              try {
                const extDocs = knownFolders.externalDocuments();
                await extDocs.getFile('ota-spike-report.json').writeText(json);

                const reqPath = `${extDocs.path}/stage-request.json`;
                const otaRoot = g.com?.getcortexlabs?.ota?.OtaBootstrapper?.getOtaRootPath();
                if (otaRoot && g.java?.io && g.java.lang?.reflect?.Array && g.java.lang.Byte) {
                  const jFile = new g.java.io.File(reqPath);
                  if (jFile.exists()) {
                    const reqFile = extDocs.getFile('stage-request.json');
                    const reqText = (await reqFile.readText()).trim();
                    if (reqText.length === 0) {
                      jFile.delete();
                      return;
                    }
                    const req = JSON.parse(reqText) as { releaseId: string };
                    const copyTree = (srcPath: string, dstPath: string) => {
                      const src = new g.java!.io!.File(srcPath);
                      const dst = new g.java!.io!.File(dstPath);
                      if (src.isDirectory()) {
                        dst.mkdirs();
                        const children = src.listFiles();
                        if (children) {
                          for (let i = 0; i < children.length; i += 1) {
                            const child = children[i]!;
                            copyTree(
                              child.getAbsolutePath(),
                              `${dstPath}/${child.getName()}`,
                            );
                          }
                        }
                      } else {
                        const fis = new g.java!.io!.FileInputStream(srcPath);
                        const fos = new g.java!.io!.FileOutputStream(dstPath);
                        const buf = g.java!.lang!.reflect!.Array!.newInstance(
                          g.java!.lang!.Byte!.TYPE,
                          8192,
                        );
                        try {
                          let n = fis.read(buf);
                          while (n !== -1) {
                            fos.write(buf, 0, n);
                            n = fis.read(buf);
                          }
                          fos.flush();
                        } finally {
                          fis.close();
                          fos.close();
                        }
                      }
                    };

                    const srcBundle = `${extDocs.path}/seed/${req.releaseId}/app`;
                    const dstBundle = `${otaRoot}/releases/${req.releaseId}/app`;
                    copyTree(srcBundle, dstBundle);

                    const stateFile = knownFolders
                      .documents()
                      .getFolder('ota')
                      .getFile('state.json');
                    const state = JSON.parse(await stateFile.readText()) as Record<string, unknown>;
                    state.stagedReleaseId = req.releaseId;
                    await stateFile.writeText(JSON.stringify(state));
                    jFile.delete();
                    await extDocs
                      .getFile('stage-done.json')
                      .writeText(JSON.stringify({ staged: req.releaseId }));
                    g.android.util.Log.i('OTA_SPIKE', `[OTA_SPIKE_STAGED] ${req.releaseId}`);
                  }
                }
              } catch (err) {
                g.android.util.Log.i('OTA_SPIKE', `[OTA_SPIKE_EXT_ERR] ${String(err)}`);
              }
            }
          })();
        });

        return page;
      },
    });
    return frame;
  },
});
