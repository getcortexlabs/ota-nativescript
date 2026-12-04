import {
  OTTO_ERROR_CODES,
  OttoError,
  PROTOCOL_VERSION,
  validateEmbeddedOttoConfig,
  validateUpdateCheckRequest,
  type ApplyReleaseDirective,
  type EmbeddedOttoConfig,
  type OttoLifecycleEvent,
  type Platform,
  type RollbackToEmbeddedDirective,
  type UpdateDirective,
} from '@getcortexlabs/otto-protocol';
import {
  createNativeCryptoProvider,
  createNativeFileDownloader,
  createNativeStorageProvider,
  detectNativePlatform,
  getBootInfo as nativeGetBootInfo,
  getEmbeddedConfig as nativeGetEmbeddedConfig,
  markReady as nativeMarkReady,
  type NativeBootInfo,
  type OttoCryptoProvider,
  type OttoFileDownloader,
  type OttoStorageProvider,
} from './bridge.js';
import { HttpUpdateClient, type RequestOptions, type UpdateClient } from './http-client.js';
import { StagingManager, type DownloadProgress } from './staging.js';
import { verifySignedDirectivePayload, verifySignedManifestPayload } from './verifier.js';

export type CheckResult =
  | { status: 'none' }
  | { status: 'update'; directive: ApplyReleaseDirective }
  | { status: 'rollback_to_embedded'; directive: RollbackToEmbeddedDirective };

export type StageResult =
  | {
      status: 'staged';
      releaseId: string;
      bytesDownloaded: number;
      bytesReused: number;
      fileCount: number;
      reusedFileCount: number;
      durationMs: number;
    }
  | { status: 'rollback_staged' };

export type CheckAndStageResult = { status: 'none' } | StageResult;

export type OttoEventListener = (event: OttoLifecycleEvent) => void;

export interface DownloadAndStageOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  maxBundleBytes?: number;
  onProgress?: (progress: DownloadProgress) => void;
}

export interface OttoUpdatesOptions {
  config?: EmbeddedOttoConfig;
  platform?: Platform;
  client?: UpdateClient;
  crypto?: OttoCryptoProvider;
  storage?: OttoStorageProvider;
  downloader?: OttoFileDownloader;
  bootBridge?: {
    getBootInfo(): NativeBootInfo | null;
    markReady(): boolean;
  };
  /** Persist an app-scoped random ID across launches. Never use an email or advertising ID. */
  installId?: string;
  timeoutMs?: number;
  maxBundleBytes?: number;
  reportEventsRemotely?: boolean;
  now?: () => string;
}

export interface OttoUpdatesApi {
  getBootInfo(): NativeBootInfo | null;
  getCurrentRelease(): string | null;
  markReady(): boolean;
  check(options?: RequestOptions): Promise<CheckResult>;
  downloadAndStage(
    directive: UpdateDirective,
    options?: DownloadAndStageOptions,
  ): Promise<StageResult>;
  checkAndStage(options?: DownloadAndStageOptions): Promise<CheckAndStageResult>;
  collectGarbage(): Promise<string[]>;
  onEvent(listener: OttoEventListener): () => void;
}

export function createOttoUpdates(options: OttoUpdatesOptions = {}): OttoUpdatesApi {
  const bootBridge = options.bootBridge ?? {
    getBootInfo: nativeGetBootInfo,
    markReady: nativeMarkReady,
  };
  const listeners = new Set<OttoEventListener>();
  const now = options.now ?? (() => new Date().toISOString());

  let resolvedConfig: EmbeddedOttoConfig | null = options.config
    ? validateEmbeddedOttoConfig(options.config)
    : null;
  let resolvedClient: UpdateClient | null = options.client ?? null;
  let resolvedStorage: OttoStorageProvider | null = options.storage ?? null;
  let resolvedCrypto: OttoCryptoProvider | null = options.crypto ?? null;
  let resolvedDownloader: OttoFileDownloader | null = options.downloader ?? null;
  let stagingManager: StagingManager | null = null;
  let recoveryReportedForTimestamp: string | null = null;

  function requireConfig(): EmbeddedOttoConfig {
    if (!resolvedConfig) {
      const embedded = nativeGetEmbeddedConfig();
      if (!embedded) {
        throw new OttoError(
          OTTO_ERROR_CODES.CONFIG_INVALID,
          'No OTA config provided or embedded in this binary',
        );
      }
      resolvedConfig = embedded;
    }
    return resolvedConfig;
  }

  function requirePlatform(): Platform {
    const p = options.platform ?? detectNativePlatform();
    if (!p) {
      throw new OttoError(
        OTTO_ERROR_CODES.CONFIG_INVALID,
        'Unable to detect NativeScript platform (ios or android)',
      );
    }
    return p;
  }

  function requireBootInfo(): NativeBootInfo {
    const info = bootBridge.getBootInfo();
    if (!info) {
      throw new OttoError(
        OTTO_ERROR_CODES.STORAGE_ERROR,
        'Native OTA bootstrapper info is unavailable',
      );
    }
    return info;
  }

  function requireClient(): UpdateClient {
    if (!resolvedClient) {
      const cfg = requireConfig();
      resolvedClient = new HttpUpdateClient({
        endpoint: cfg.endpoint,
        eventsEndpoint: cfg.eventsEndpoint,
        allowInsecureHttp: cfg.allowInsecureHttp,
        timeoutMs: options.timeoutMs,
      });
    }
    return resolvedClient;
  }

  function requireCrypto(): OttoCryptoProvider {
    if (!resolvedCrypto) {
      resolvedCrypto = createNativeCryptoProvider();
    }
    return resolvedCrypto;
  }

  function requireStaging(): StagingManager {
    if (!stagingManager) {
      if (!resolvedStorage) resolvedStorage = createNativeStorageProvider();
      if (!resolvedDownloader) resolvedDownloader = createNativeFileDownloader();
      stagingManager = new StagingManager(resolvedStorage, requireCrypto(), resolvedDownloader);
    }
    return stagingManager;
  }

  function emitEvent(event: OttoLifecycleEvent): void {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        // Listener errors must never disrupt SDK control flow.
      }
    }

    const shouldReportRemotely =
      options.reportEventsRemotely ?? Boolean(resolvedConfig?.eventsEndpoint);
    if (shouldReportRemotely) {
      // markReady() usually precedes the first update check on a cold launch.
      void Promise.resolve()
        .then(() => requireClient().reportEvent?.(event))
        .catch(() => undefined);
    }
  }

  function makeEventBase(bootInfo: NativeBootInfo): {
    protocolVersion: typeof PROTOCOL_VERSION;
    timestamp: string;
    appId: string;
    platform: Platform;
    binaryVersion: string;
    targetBuild: string;
    runtimeContract: string;
    channel: string;
    installId?: string;
  } {
    const cfg = (resolvedConfig ??= nativeGetEmbeddedConfig());
    return {
      protocolVersion: PROTOCOL_VERSION,
      timestamp: now(),
      appId: cfg?.appId ?? 'unknown',
      platform: options.platform ?? detectNativePlatform() ?? 'ios',
      binaryVersion: bootInfo.binaryVersion,
      targetBuild: bootInfo.targetBuild,
      runtimeContract: bootInfo.runtimeContract,
      channel: cfg?.channel ?? 'unknown',
      ...(options.installId ? { installId: options.installId } : {}),
    };
  }

  return {
    getBootInfo() {
      return bootBridge.getBootInfo();
    },

    getCurrentRelease() {
      return bootBridge.getBootInfo()?.releaseId ?? null;
    },

    markReady() {
      const before = bootBridge.getBootInfo();
      const ok = bootBridge.markReady();

      if (ok && before) {
        const base = makeEventBase(before);
        if (
          before.lastRecovery &&
          recoveryReportedForTimestamp !== before.lastRecovery.recoveredAt
        ) {
          recoveryReportedForTimestamp = before.lastRecovery.recoveredAt;
          emitEvent({
            ...base,
            type: 'recovered_fallback',
            failedReleaseId: before.lastRecovery.failedReleaseId,
            recoveredTo: before.lastRecovery.recoveredTo,
            recoveredReleaseId: before.lastRecovery.recoveredReleaseId,
            attempts: before.lastRecovery.attempts,
            recoveredAt: before.lastRecovery.recoveredAt,
          });
        }

        emitEvent({
          ...base,
          type: 'startup_confirmed',
          source: before.source,
          releaseId: before.releaseId,
          attempts: Math.max(1, before.launchAttempts || 1),
        });
      }

      return ok;
    },

    async check(reqOptions?: RequestOptions): Promise<CheckResult> {
      const cfg = requireConfig();
      const platform = requirePlatform();
      const bootInfo = requireBootInfo();
      const staging = requireStaging();
      const state = staging.readState();
      const client = requireClient();

      const request = validateUpdateCheckRequest({
        protocolVersion: PROTOCOL_VERSION,
        appId: cfg.appId,
        platform,
        binaryVersion: bootInfo.binaryVersion,
        targetBuild: bootInfo.targetBuild,
        runtimeContract: bootInfo.runtimeContract,
        channel: cfg.channel,
        currentReleaseId: bootInfo.releaseId,
        currentDirectiveSeq: state.lastDirectiveSeq,
        timestamp: now(),
        confirmedReleaseId: state.confirmedReleaseId,
        stagedReleaseId: state.stagedReleaseId,
        ...(options.installId ? { installId: options.installId } : {}),
      });

      const response = await client.check(request, reqOptions);
      if (response.status === 'none') {
        return { status: 'none' };
      }

      try {
        const directive = verifySignedDirectivePayload(
          response.signedDirective,
          {
            appId: cfg.appId,
            platform,
            targetBuild: bootInfo.targetBuild,
            runtimeContract: bootInfo.runtimeContract,
            channel: cfg.channel,
          },
          state.lastDirectiveSeq,
          cfg.publicKeys,
          requireCrypto(),
        );

        if (directive.action === 'rollback_to_embedded') {
          return { status: 'rollback_to_embedded', directive };
        }
        return { status: 'update', directive };
      } catch (err) {
        if (err instanceof OttoError) {
          emitEvent({
            ...makeEventBase(bootInfo),
            type: 'validation_failed',
            releaseId:
              response.signedDirective.directive.action === 'update'
                ? response.signedDirective.directive.releaseId
                : null,
            errorCode: err.code,
            message: err.message,
          });
        }
        throw err;
      }
    },

    async downloadAndStage(
      directive: UpdateDirective,
      stageOptions: DownloadAndStageOptions = {},
    ): Promise<StageResult> {
      const cfg = requireConfig();
      const platform = requirePlatform();
      const bootInfo = requireBootInfo();
      const staging = requireStaging();

      if (directive.action === 'rollback_to_embedded') {
        await staging.stageRollbackToEmbedded(bootInfo.releaseId, directive.directiveSeq);
        return { status: 'rollback_staged' };
      }

      const client = requireClient();
      const signedManifest = await client.fetchManifest(directive.manifestUrl, {
        signal: stageOptions.signal,
      });

      let manifest;
      try {
        manifest = verifySignedManifestPayload(
          signedManifest,
          {
            appId: cfg.appId,
            platform,
            targetBuild: bootInfo.targetBuild,
            runtimeContract: bootInfo.runtimeContract,
          },
          cfg.publicKeys,
          requireCrypto(),
          directive.releaseId,
        );
      } catch (err) {
        if (err instanceof OttoError) {
          emitEvent({
            ...makeEventBase(bootInfo),
            type: 'validation_failed',
            releaseId: directive.releaseId,
            errorCode: err.code,
            message: err.message,
          });
        }
        throw err;
      }

      try {
        const result = await staging.stageRelease(
          manifest,
          directive.assetBaseUrl,
          bootInfo.releaseId,
          directive.directiveSeq,
          {
            timeoutMs: stageOptions.timeoutMs ?? options.timeoutMs,
            maxBundleBytes: stageOptions.maxBundleBytes ?? options.maxBundleBytes,
            allowInsecureHttp: cfg.allowInsecureHttp,
            reuseFromDirs: bootInfo.bundlePath ? [bootInfo.bundlePath] : undefined,
            signal: stageOptions.signal,
            onProgress: stageOptions.onProgress,
          },
        );

        const base = makeEventBase(bootInfo);
        emitEvent({
          ...base,
          type: 'download_completed',
          releaseId: result.releaseId,
          bytesDownloaded: result.bytesDownloaded,
          fileCount: result.fileCount,
          durationMs: result.durationMs,
          reusedFileCount: result.reusedFileCount,
          bytesReused: result.bytesReused,
        });
        emitEvent({
          ...base,
          type: 'staged',
          releaseId: result.releaseId,
          directiveId: directive.directiveId,
          directiveSeq: directive.directiveSeq,
        });

        return {
          status: 'staged',
          ...result,
        };
      } catch (err) {
        if (err instanceof OttoError) {
          emitEvent({
            ...makeEventBase(bootInfo),
            type: 'validation_failed',
            releaseId: directive.releaseId,
            errorCode: err.code,
            message: err.message,
          });
        }
        throw err;
      }
    },

    async checkAndStage(stageOptions: DownloadAndStageOptions = {}): Promise<CheckAndStageResult> {
      const checkResult = await this.check({ signal: stageOptions.signal });
      if (checkResult.status === 'none') {
        return { status: 'none' };
      }
      return this.downloadAndStage(checkResult.directive, stageOptions);
    },

    async collectGarbage(): Promise<string[]> {
      const bootInfo = requireBootInfo();
      return requireStaging().collectGarbage(bootInfo.releaseId);
    },

    onEvent(listener: OttoEventListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const updates: OttoUpdatesApi = createOttoUpdates();
