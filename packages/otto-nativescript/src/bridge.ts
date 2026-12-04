import {
  OTTO_ERROR_CODES,
  OttoError,
  validateEmbeddedOttoConfig,
  type BootSource,
  type EmbeddedOttoConfig,
  type Platform,
  type RecoveryInfo,
} from '@getcortexlabs/otto-protocol';

export interface NativeBootInfo {
  source: BootSource;
  releaseId: string | null;
  bundlePath: string;
  binaryVersion: string;
  targetBuild: string;
  runtimeContract: string;
  pendingConfirmation: boolean;
  launchAttempts: number;
  lastRecovery: RecoveryInfo | null;
  v8SnapshotDetected?: boolean;
}

export interface InspectedFileEntry {
  path: string;
  size: number;
  isSymlink: boolean;
}

export interface OttoCryptoProvider {
  verifyEd25519(
    publicKeyBase64: string,
    signatureBase64: string,
    messageBytes: Uint8Array,
  ): boolean;
  sha256File(filePath: string): string;
}

export interface OttoStorageProvider {
  getOtaRootPath(): string;
  getEmbeddedAppPath?(): string;
  readStateJson(): string;
  writeStateJsonAtomic(json: string): boolean;
  inspectDirectory(dirPath: string): InspectedFileEntry[];
  copyFile?(srcPath: string, dstPath: string): boolean;
  moveDirectoryAtomic(srcPath: string, dstPath: string): boolean;
  removePath(path: string): boolean;
  listDirectories(dirPath: string): string[];
}

export interface FileDownloadOptions {
  timeoutMs: number;
  maxBytes: number;
  signal?: AbortSignal;
}

export interface OttoFileDownloader {
  downloadFile(url: string, destinationPath: string, options: FileDownloadOptions): Promise<void>;
}

interface IosBootstrapperGlobal {
  getBootInfoJson(): string;
  markReady(): boolean;
  otaRootPath?(): string;
  embeddedAppPath?(): string;
  getEmbeddedConfigJson?(): string;
  readStateJson?(): string;
  writeStateJsonAtomic?(json: string): boolean;
  inspectDirectoryJson?(dirPath: string): string;
  copyFileTo?(srcPath: string, dstPath: string): boolean;
  moveDirectoryAtomicTo?(srcPath: string, dstPath: string): boolean;
  removePath?(path: string): boolean;
  listDirectoriesJson?(dirPath: string): string;
}

interface IosCryptoGlobal {
  verifyEd25519SignatureMessage(
    publicKeyBase64: string,
    signatureBase64: string,
    messageBase64: string,
  ): boolean;
  sha256File(path: string): string;
  startDownloadDestinationPathTimeoutMsMaxBytesOnComplete(
    url: string,
    destinationPath: string,
    timeoutMs: number,
    maxBytes: number,
    onComplete: (errorJson: string) => void,
  ): string;
  cancelDownload(taskId: string): void;
}

interface AndroidBootstrapperGlobal {
  getBootInfoJson(): string;
  markReady(): boolean;
  getOtaRootPath?(): string;
  getEmbeddedAppPath?(): string;
  getEmbeddedConfigJson?(): string;
  readStateJson?(): string;
  writeStateJsonAtomic?(json: string): boolean;
  inspectDirectoryJson?(dirPath: string): string;
  copyFile?(srcPath: string, dstPath: string): boolean;
  moveDirectoryAtomic?(srcPath: string, dstPath: string): boolean;
  removePath?(path: string): boolean;
  listDirectoriesJson?(dirPath: string): string;
}

interface AndroidCryptoGlobal {
  verifyEd25519(publicKeyBase64: string, signatureBase64: string, messageBase64: string): boolean;
  sha256File(filePath: string): string;
}

interface AndroidDownloaderGlobal {
  DownloadCallback: new (impl: { onComplete(errorJson: string): void }) => unknown;
  startDownload(
    url: string,
    destinationPath: string,
    timeoutMs: number,
    maxBytes: number,
    callback: unknown,
  ): string;
  cancelDownload(taskId: string): void;
}

declare const globalThis: {
  CortexOtaBootstrapper?: IosBootstrapperGlobal;
  CortexOtaCrypto?: IosCryptoGlobal;
  com?: {
    getcortexlabs?: {
      ota?: {
        OtaBootstrapper?: AndroidBootstrapperGlobal;
        OtaCrypto?: AndroidCryptoGlobal;
        OtaDownloader?: AndroidDownloaderGlobal;
      };
    };
  };
};

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1]! : 0;
    const b2 = has2 ? bytes[i + 2]! : 0;

    out += BASE64_CHARS[b0 >> 2]!;
    out += BASE64_CHARS[((b0 & 0x03) << 4) | (b1 >> 4)]!;
    out += has1 ? BASE64_CHARS[((b1 & 0x0f) << 2) | (b2 >> 6)]! : '=';
    out += has2 ? BASE64_CHARS[b2 & 0x3f]! : '=';
  }
  return out;
}

export function detectNativePlatform(): Platform | null {
  if (typeof globalThis.CortexOtaBootstrapper?.getBootInfoJson === 'function') {
    return 'ios';
  }
  if (typeof globalThis.com?.getcortexlabs?.ota?.OtaBootstrapper?.getBootInfoJson === 'function') {
    return 'android';
  }
  return null;
}

function getIosBridge(): IosBootstrapperGlobal | undefined {
  return typeof globalThis.CortexOtaBootstrapper?.getBootInfoJson === 'function'
    ? globalThis.CortexOtaBootstrapper
    : undefined;
}

function getAndroidBridge(): AndroidBootstrapperGlobal | undefined {
  const b = globalThis.com?.getcortexlabs?.ota?.OtaBootstrapper;
  return typeof b?.getBootInfoJson === 'function' ? b : undefined;
}

export function getBootInfo(): NativeBootInfo | null {
  const ios = getIosBridge();
  if (ios) {
    return JSON.parse(ios.getBootInfoJson()) as NativeBootInfo;
  }
  const android = getAndroidBridge();
  if (android) {
    return JSON.parse(android.getBootInfoJson()) as NativeBootInfo;
  }
  return null;
}

export function markReady(): boolean {
  const ios = getIosBridge();
  if (ios) {
    return Boolean(ios.markReady());
  }
  const android = getAndroidBridge();
  if (android) {
    return Boolean(android.markReady());
  }
  return false;
}

export function getEmbeddedConfig(): EmbeddedOttoConfig | null {
  const raw =
    getIosBridge()?.getEmbeddedConfigJson?.() ??
    getAndroidBridge()?.getEmbeddedConfigJson?.() ??
    '';
  if (!raw || raw.trim().length === 0) {
    return null;
  }
  return validateEmbeddedOttoConfig(JSON.parse(raw));
}

export function createNativeCryptoProvider(): OttoCryptoProvider {
  return {
    verifyEd25519(publicKeyBase64, signatureBase64, messageBytes) {
      const msgBase64 = uint8ArrayToBase64(messageBytes);
      if (typeof globalThis.CortexOtaCrypto?.verifyEd25519SignatureMessage === 'function') {
        return Boolean(
          globalThis.CortexOtaCrypto.verifyEd25519SignatureMessage(
            publicKeyBase64,
            signatureBase64,
            msgBase64,
          ),
        );
      }
      const androidCrypto = globalThis.com?.getcortexlabs?.ota?.OtaCrypto;
      if (typeof androidCrypto?.verifyEd25519 === 'function') {
        return Boolean(androidCrypto.verifyEd25519(publicKeyBase64, signatureBase64, msgBase64));
      }
      throw new OttoError(
        OTTO_ERROR_CODES.SIGNATURE_INVALID,
        'Native Ed25519 crypto bridge is unavailable in this runtime',
      );
    },

    sha256File(filePath) {
      if (typeof globalThis.CortexOtaCrypto?.sha256File === 'function') {
        return String(globalThis.CortexOtaCrypto.sha256File(filePath));
      }
      const androidCrypto = globalThis.com?.getcortexlabs?.ota?.OtaCrypto;
      if (typeof androidCrypto?.sha256File === 'function') {
        return String(androidCrypto.sha256File(filePath));
      }
      throw new OttoError(
        OTTO_ERROR_CODES.STORAGE_ERROR,
        'Native SHA-256 crypto bridge is unavailable in this runtime',
      );
    },
  };
}

export function createNativeStorageProvider(): OttoStorageProvider {
  return {
    getOtaRootPath() {
      const ios = getIosBridge();
      if (ios?.otaRootPath) return String(ios.otaRootPath());
      const android = getAndroidBridge();
      if (android?.getOtaRootPath) return String(android.getOtaRootPath());
      throw new OttoError(
        OTTO_ERROR_CODES.STORAGE_ERROR,
        'Native OTA storage bridge is unavailable',
      );
    },
    getEmbeddedAppPath() {
      const ios = getIosBridge();
      if (ios?.embeddedAppPath) return String(ios.embeddedAppPath());
      const android = getAndroidBridge();
      if (android?.getEmbeddedAppPath) return String(android.getEmbeddedAppPath());
      return '';
    },
    readStateJson() {
      const ios = getIosBridge();
      if (ios?.readStateJson) return String(ios.readStateJson());
      const android = getAndroidBridge();
      if (android?.readStateJson) return String(android.readStateJson());
      return '';
    },
    writeStateJsonAtomic(json) {
      const ios = getIosBridge();
      if (ios?.writeStateJsonAtomic) return Boolean(ios.writeStateJsonAtomic(json));
      const android = getAndroidBridge();
      if (android?.writeStateJsonAtomic) return Boolean(android.writeStateJsonAtomic(json));
      return false;
    },
    inspectDirectory(dirPath) {
      const raw =
        getIosBridge()?.inspectDirectoryJson?.(dirPath) ??
        getAndroidBridge()?.inspectDirectoryJson?.(dirPath) ??
        '{"files":[]}';
      const parsed = JSON.parse(raw) as { files?: InspectedFileEntry[] };
      return parsed.files ?? [];
    },
    copyFile(srcPath, dstPath) {
      const ios = getIosBridge();
      if (ios?.copyFileTo) return Boolean(ios.copyFileTo(srcPath, dstPath));
      const android = getAndroidBridge();
      if (android?.copyFile) return Boolean(android.copyFile(srcPath, dstPath));
      return false;
    },
    moveDirectoryAtomic(srcPath, dstPath) {
      const ios = getIosBridge();
      if (ios?.moveDirectoryAtomicTo) return Boolean(ios.moveDirectoryAtomicTo(srcPath, dstPath));
      const android = getAndroidBridge();
      if (android?.moveDirectoryAtomic)
        return Boolean(android.moveDirectoryAtomic(srcPath, dstPath));
      return false;
    },
    removePath(path) {
      const ios = getIosBridge();
      if (ios?.removePath) return Boolean(ios.removePath(path));
      const android = getAndroidBridge();
      if (android?.removePath) return Boolean(android.removePath(path));
      return false;
    },
    listDirectories(dirPath) {
      const raw =
        getIosBridge()?.listDirectoriesJson?.(dirPath) ??
        getAndroidBridge()?.listDirectoriesJson?.(dirPath) ??
        '[]';
      return JSON.parse(raw) as string[];
    },
  };
}

function parseNativeDownloadError(errorJson: string): OttoError {
  try {
    const parsed = JSON.parse(errorJson) as { code?: string; message?: string };
    const code =
      parsed.code && parsed.code in OTTO_ERROR_CODES
        ? (parsed.code as keyof typeof OTTO_ERROR_CODES)
        : OTTO_ERROR_CODES.DOWNLOAD_FAILED;
    return new OttoError(OTTO_ERROR_CODES[code], parsed.message ?? 'Download failed');
  } catch {
    return new OttoError(OTTO_ERROR_CODES.DOWNLOAD_FAILED, errorJson || 'Download failed');
  }
}

export function createNativeFileDownloader(): OttoFileDownloader {
  return {
    downloadFile(url, destinationPath, options) {
      if (options.signal?.aborted) {
        return Promise.reject(
          new OttoError(OTTO_ERROR_CODES.DOWNLOAD_ABORTED, 'Download aborted before start'),
        );
      }

      const iosCrypto = globalThis.CortexOtaCrypto;
      if (
        typeof iosCrypto?.startDownloadDestinationPathTimeoutMsMaxBytesOnComplete === 'function'
      ) {
        return new Promise<void>((resolve, reject) => {
          let taskId = '';
          const onAbort = () => {
            if (taskId) iosCrypto.cancelDownload(taskId);
          };
          options.signal?.addEventListener('abort', onAbort, { once: true });

          taskId = iosCrypto.startDownloadDestinationPathTimeoutMsMaxBytesOnComplete(
            url,
            destinationPath,
            options.timeoutMs,
            options.maxBytes,
            (errorJson: string) => {
              options.signal?.removeEventListener('abort', onAbort);
              if (!errorJson) {
                resolve();
              } else {
                reject(parseNativeDownloadError(errorJson));
              }
            },
          );
        });
      }

      const androidDownloader = globalThis.com?.getcortexlabs?.ota?.OtaDownloader;
      if (typeof androidDownloader?.startDownload === 'function') {
        return new Promise<void>((resolve, reject) => {
          let taskId = '';
          const onAbort = () => {
            if (taskId) androidDownloader.cancelDownload(taskId);
          };
          options.signal?.addEventListener('abort', onAbort, { once: true });

          const cb = new androidDownloader.DownloadCallback({
            onComplete(errorJson: string) {
              options.signal?.removeEventListener('abort', onAbort);
              if (!errorJson) {
                resolve();
              } else {
                reject(parseNativeDownloadError(errorJson));
              }
            },
          });

          taskId = androidDownloader.startDownload(
            url,
            destinationPath,
            options.timeoutMs,
            options.maxBytes,
            cb,
          );
        });
      }

      return Promise.reject(
        new OttoError(
          OTTO_ERROR_CODES.DOWNLOAD_FAILED,
          'Native file downloader bridge is unavailable in this runtime',
        ),
      );
    },
  };
}
