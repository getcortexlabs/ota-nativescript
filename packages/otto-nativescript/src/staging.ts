import {
  OTTO_ERROR_CODES,
  OttoError,
  assertUrlAllowed,
  computeRetainedReleaseIds,
  stageReleaseCandidate,
  stageRollbackToEmbedded,
  validateBootState,
  type BootState,
  type ManifestFileEntry,
  type ReleaseManifest,
} from '@getcortexlabs/otto-protocol';
import type { OttoCryptoProvider, OttoFileDownloader, OttoStorageProvider } from './bridge.js';
import { verifyStagedBundleDirectory } from './verifier.js';

export interface DownloadProgress {
  filesCompleted: number;
  totalFiles: number;
  bytesReceived: number;
  totalBytes: number;
  currentFile: string;
  reused?: boolean;
  bytesDownloaded?: number;
  bytesReused?: number;
}

export interface StageBundleOptions {
  timeoutMs?: number;
  maxBundleBytes?: number;
  allowInsecureHttp?: boolean;
  reuseFromDirs?: string[];
  signal?: AbortSignal;
  onProgress?: (progress: DownloadProgress) => void;
}

export interface StageBundleResult {
  releaseId: string;
  bytesDownloaded: number;
  bytesReused: number;
  fileCount: number;
  reusedFileCount: number;
  durationMs: number;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_BUNDLE_BYTES = 100 * 1024 * 1024; // 100 MiB
const MAX_BY_SIZE_CANDIDATES_PER_FILE = 16;

interface LocalFileCandidate {
  fullPath: string;
  size: number;
}

interface LocalReuseIndex {
  byPath: Map<string, LocalFileCandidate[]>;
  bySize: Map<number, LocalFileCandidate[]>;
}

function normalizeSlashPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

function joinUrl(baseUrl: string, relativePath: string): string {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return new URL(
    relativePath.split('/').map(encodeURIComponent).join('/'),
    normalizedBase,
  ).toString();
}

export class StagingManager {
  private queue: Promise<unknown> = Promise.resolve();
  private activeTempId: string | null = null;

  constructor(
    private readonly storage: OttoStorageProvider,
    private readonly crypto: OttoCryptoProvider,
    private readonly downloader: OttoFileDownloader,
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
      throw new OttoError(
        OTTO_ERROR_CODES.STORAGE_ERROR,
        'Boot state file state.json is missing or empty',
      );
    }
    return validateBootState(JSON.parse(raw));
  }

  private writeState(state: BootState): void {
    const ok = this.storage.writeStateJsonAtomic(JSON.stringify(state));
    if (!ok) {
      throw new OttoError(
        OTTO_ERROR_CODES.STORAGE_ERROR,
        'Failed to persist state.json atomically',
      );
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
        throw new OttoError(
          OTTO_ERROR_CODES.SIZE_MISMATCH,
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
        const reuseIndex = this.buildLocalReuseIndex(
          otaRoot,
          currentState,
          activeReleaseId,
          tempAppDir,
          options.reuseFromDirs,
        );
        const shaCache = new Map<string, string | null>();

        let bytesDownloaded = 0;
        let bytesReused = 0;
        let reusedFileCount = 0;
        const totalFiles = manifest.files.length;

        for (let i = 0; i < totalFiles; i += 1) {
          if (options.signal?.aborted) {
            throw new OttoError(OTTO_ERROR_CODES.DOWNLOAD_ABORTED, 'Download aborted');
          }

          const file = manifest.files[i]!;
          const destPath = `${tempAppDir}/${file.path}`;
          const reused = this.tryReuseLocalFile(file, destPath, reuseIndex, shaCache);

          if (reused) {
            bytesReused += file.size;
            reusedFileCount += 1;
          } else {
            const fileUrl = joinUrl(assetBaseUrl, file.path);
            assertUrlAllowed(fileUrl, allowInsecureHttp);

            await this.downloader.downloadFile(fileUrl, destPath, {
              timeoutMs,
              maxBytes: Math.max(file.size, 1),
              signal: options.signal,
            });
            bytesDownloaded += file.size;
          }

          options.onProgress?.({
            filesCompleted: i + 1,
            totalFiles,
            bytesReceived: bytesDownloaded + bytesReused,
            totalBytes,
            currentFile: file.path,
            reused,
            bytesDownloaded,
            bytesReused,
          });
        }

        // Full integrity check over the isolated staging folder before atomic promotion.
        verifyStagedBundleDirectory(tempAppDir, manifest, this.storage, this.crypto);

        // If the target release folder is currently running, avoid overwriting it in place;
        // otherwise promote atomically into releases/<releaseId>.
        if (activeReleaseId !== manifest.releaseId) {
          const moved = this.storage.moveDirectoryAtomic(tempDir, finalReleaseDir);
          if (!moved) {
            throw new OttoError(
              OTTO_ERROR_CODES.STORAGE_ERROR,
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
          bytesDownloaded,
          bytesReused,
          fileCount: totalFiles,
          reusedFileCount,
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

  private buildLocalReuseIndex(
    otaRoot: string,
    state: BootState,
    activeReleaseId: string | null,
    tempAppDir: string,
    explicitDirs?: string[],
  ): LocalReuseIndex | null {
    if (typeof this.storage.copyFile !== 'function') {
      return null;
    }

    const candidateDirs = new Set<string>();
    const addDir = (dirPath: string | null | undefined) => {
      if (!dirPath) return;
      const trimmed = dirPath.replace(/\/+$/, '');
      if (trimmed.length === 0 || trimmed === tempAppDir) return;
      candidateDirs.add(trimmed);
    };

    if (explicitDirs) {
      for (const dir of explicitDirs) addDir(dir);
    }
    if (activeReleaseId) {
      addDir(`${otaRoot}/releases/${activeReleaseId}/app`);
    }
    if (state.confirmedReleaseId) {
      addDir(`${otaRoot}/releases/${state.confirmedReleaseId}/app`);
    }
    if (state.stagedReleaseId) {
      addDir(`${otaRoot}/releases/${state.stagedReleaseId}/app`);
    }
    if (typeof this.storage.getEmbeddedAppPath === 'function') {
      addDir(this.storage.getEmbeddedAppPath());
    }

    const byPath = new Map<string, LocalFileCandidate[]>();
    const bySize = new Map<number, LocalFileCandidate[]>();
    const seenFullPaths = new Set<string>();

    for (const dir of candidateDirs) {
      let entries;
      try {
        entries = this.storage.inspectDirectory(dir);
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (entry.isSymlink) continue;
        const rel = normalizeSlashPath(entry.path);
        const fullPath = `${dir}/${rel}`;
        if (seenFullPaths.has(fullPath)) continue;
        seenFullPaths.add(fullPath);

        const candidate: LocalFileCandidate = { fullPath, size: entry.size };
        const pathList = byPath.get(rel);
        if (pathList) {
          pathList.push(candidate);
        } else {
          byPath.set(rel, [candidate]);
        }

        const sizeList = bySize.get(entry.size);
        if (sizeList) {
          sizeList.push(candidate);
        } else {
          bySize.set(entry.size, [candidate]);
        }
      }
    }

    if (seenFullPaths.size === 0) {
      return null;
    }
    return { byPath, bySize };
  }

  private getCachedCandidateSha256(
    filePath: string,
    shaCache: Map<string, string | null>,
  ): string | null {
    if (shaCache.has(filePath)) {
      return shaCache.get(filePath) ?? null;
    }
    try {
      const digest = this.crypto.sha256File(filePath).toLowerCase();
      shaCache.set(filePath, digest);
      return digest;
    } catch {
      shaCache.set(filePath, null);
      return null;
    }
  }

  private tryReuseLocalFile(
    file: ManifestFileEntry,
    destPath: string,
    index: LocalReuseIndex | null,
    shaCache: Map<string, string | null>,
  ): boolean {
    if (!index || typeof this.storage.copyFile !== 'function') {
      return false;
    }

    const triedPaths = new Set<string>();

    const tryCandidate = (candidate: LocalFileCandidate): boolean => {
      if (candidate.size !== file.size || triedPaths.has(candidate.fullPath)) {
        return false;
      }
      triedPaths.add(candidate.fullPath);

      const digest = this.getCachedCandidateSha256(candidate.fullPath, shaCache);
      if (digest !== file.sha256) {
        return false;
      }

      try {
        return this.storage.copyFile!(candidate.fullPath, destPath);
      } catch {
        return false;
      }
    };

    const samePathCandidates = index.byPath.get(file.path);
    if (samePathCandidates) {
      for (const candidate of samePathCandidates) {
        if (tryCandidate(candidate)) {
          return true;
        }
      }
    }

    const sameSizeCandidates = index.bySize.get(file.size);
    if (sameSizeCandidates) {
      let checked = 0;
      for (const candidate of sameSizeCandidates) {
        if (triedPaths.has(candidate.fullPath)) continue;
        if (checked >= MAX_BY_SIZE_CANDIDATES_PER_FILE) break;
        checked += 1;
        if (tryCandidate(candidate)) {
          return true;
        }
      }
    }

    return false;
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
