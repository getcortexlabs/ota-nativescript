import {
  OTA_ERROR_CODES,
  OtaError,
  assertUrlAllowed,
  computeRetainedReleaseIds,
  stageReleaseCandidate,
  stageRollbackToEmbedded,
  validateBootState,
  type BootState,
  type ReleaseManifest,
} from '@getcortexlabs/ota-protocol';
import type { OtaCryptoProvider, OtaFileDownloader, OtaStorageProvider } from './bridge.js';
import { verifyStagedBundleDirectory } from './verifier.js';

export interface DownloadProgress {
  filesCompleted: number;
  totalFiles: number;
  bytesReceived: number;
  totalBytes: number;
  currentFile: string;
}

export interface StageBundleOptions {
  timeoutMs?: number;
  maxBundleBytes?: number;
  allowInsecureHttp?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: DownloadProgress) => void;
}

export interface StageBundleResult {
  releaseId: string;
  bytesDownloaded: number;
  fileCount: number;
  durationMs: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_BUNDLE_BYTES = 100 * 1024 * 1024; // 100 MiB

function joinUrl(baseUrl: string, relativePath: string): string {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return new URL(relativePath, normalizedBase).toString();
}

export class StagingManager {
  private queue: Promise<unknown> = Promise.resolve();
  private activeTempId: string | null = null;

  constructor(
    private readonly storage: OtaStorageProvider,
    private readonly crypto: OtaCryptoProvider,
    private readonly downloader: OtaFileDownloader,
  ) {}

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  readState(): BootState {
    const raw = this.storage.readStateJson();
    if (!raw || raw.trim().length === 0) {
      throw new OtaError(
        OTA_ERROR_CODES.STORAGE_ERROR,
        'Boot state file state.json is missing or empty',
      );
    }
    return validateBootState(JSON.parse(raw));
  }

  private writeState(state: BootState): void {
    const ok = this.storage.writeStateJsonAtomic(JSON.stringify(state));
    if (!ok) {
      throw new OtaError(OTA_ERROR_CODES.STORAGE_ERROR, 'Failed to persist state.json atomically');
    }
  }

  stageRelease(
    manifest: ReleaseManifest,
    assetBaseUrl: string,
    activeReleaseId: string | null,
    directiveSeq?: number,
    options: StageBundleOptions = {},
  ): Promise<StageBundleResult> {
    return this.enqueue(async () => {
      const startedAt = Date.now();
      const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const maxBundleBytes = options.maxBundleBytes ?? DEFAULT_MAX_BUNDLE_BYTES;
      const allowInsecureHttp = Boolean(options.allowInsecureHttp);

      assertUrlAllowed(assetBaseUrl, allowInsecureHttp);

      // Fail fast before downloading if the release is blocklisted or directiveSeq is stale.
      const currentState = this.readState();
      const candidateNextState = stageReleaseCandidate(
        currentState,
        manifest.releaseId,
        directiveSeq,
      );

      const totalBytes = manifest.files.reduce((sum, f) => sum + f.size, 0);
      if (totalBytes > maxBundleBytes) {
        throw new OtaError(
          OTA_ERROR_CODES.SIZE_MISMATCH,
          `Declared bundle size (${totalBytes} bytes) exceeds limit (${maxBundleBytes} bytes)`,
          { totalBytes, maxBundleBytes },
        );
      }

      const otaRoot = this.storage.getOtaRootPath();
      const stagingRoot = `${otaRoot}/staging`;
      const tempId = `${manifest.releaseId}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
      const tempDir = `${stagingRoot}/${tempId}`;
      const tempAppDir = `${tempDir}/app`;
      const finalReleaseDir = `${otaRoot}/releases/${manifest.releaseId}`;

      this.activeTempId = tempId;
      // Clean any stale staging directories left behind by a prior killed process.
      this.cleanOrphanedStaging(stagingRoot, tempId);

      try {
        let bytesReceived = 0;
        const totalFiles = manifest.files.length;

        for (let i = 0; i < totalFiles; i += 1) {
          if (options.signal?.aborted) {
            throw new OtaError(OTA_ERROR_CODES.DOWNLOAD_ABORTED, 'Download aborted');
          }

          const file = manifest.files[i]!;
          const fileUrl = joinUrl(assetBaseUrl, file.path);
          assertUrlAllowed(fileUrl, allowInsecureHttp);

          const destPath = `${tempAppDir}/${file.path}`;
          await this.downloader.downloadFile(fileUrl, destPath, {
            timeoutMs,
            maxBytes: Math.max(file.size, 1),
            signal: options.signal,
          });

          bytesReceived += file.size;
          options.onProgress?.({
            filesCompleted: i + 1,
            totalFiles,
            bytesReceived,
            totalBytes,
            currentFile: file.path,
          });
        }

        // Full integrity check over the isolated staging folder before atomic promotion.
        verifyStagedBundleDirectory(tempAppDir, manifest, this.storage, this.crypto);

        // If the target release folder is currently running, avoid overwriting it in place;
        // otherwise promote atomically into releases/<releaseId>.
        if (activeReleaseId !== manifest.releaseId) {
          const moved = this.storage.moveDirectoryAtomic(tempDir, finalReleaseDir);
          if (!moved) {
            throw new OtaError(
              OTA_ERROR_CODES.STORAGE_ERROR,
              `Failed to promote staged release "${manifest.releaseId}" atomically`,
            );
          }
        } else {
          this.storage.removePath(tempDir);
        }

        // Persist updated state atomically only after verification and promotion succeed.
        this.writeState(candidateNextState);

        // Reclaim obsolete release folders while preserving active, confirmed, staged, pending.
        this.collectGarbageInternal(candidateNextState, activeReleaseId);

        return {
          releaseId: manifest.releaseId,
          bytesDownloaded: totalBytes,
          fileCount: totalFiles,
          durationMs: Math.max(0, Date.now() - startedAt),
        };
      } catch (err) {
        this.storage.removePath(tempDir);
        throw err;
      } finally {
        this.activeTempId = null;
        this.storage.removePath(tempDir);
      }
    });
  }

  stageRollbackToEmbedded(activeReleaseId: string | null, directiveSeq?: number): Promise<void> {
    return this.enqueue(async () => {
      const currentState = this.readState();
      const nextState = stageRollbackToEmbedded(currentState, directiveSeq);
      this.writeState(nextState);
      this.collectGarbageInternal(nextState, activeReleaseId);
    });
  }

  collectGarbage(activeReleaseId: string | null): Promise<string[]> {
    return this.enqueue(async () => {
      const state = this.readState();
      return this.collectGarbageInternal(state, activeReleaseId);
    });
  }

  private cleanOrphanedStaging(stagingRoot: string, keepTempId: string | null): void {
    const stagingEntries = this.storage.listDirectories(stagingRoot);
    for (const dirName of stagingEntries) {
      if (dirName !== keepTempId) {
        this.storage.removePath(`${stagingRoot}/${dirName}`);
      }
    }
  }

  private collectGarbageInternal(state: BootState, activeReleaseId: string | null): string[] {
    const otaRoot = this.storage.getOtaRootPath();
    this.cleanOrphanedStaging(`${otaRoot}/staging`, this.activeTempId);

    const releasesRoot = `${otaRoot}/releases`;
    const retained = computeRetainedReleaseIds(state, activeReleaseId);
    const existing = this.storage.listDirectories(releasesRoot);
    const removed: string[] = [];

    for (const releaseId of existing) {
      if (!retained.has(releaseId)) {
        if (this.storage.removePath(`${releasesRoot}/${releaseId}`)) {
          removed.push(releaseId);
        }
      }
    }
    return removed;
  }
}
