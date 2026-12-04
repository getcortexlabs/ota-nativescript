export * from '@getcortexlabs/otto-protocol';

export {
  createNativeCryptoProvider,
  createNativeFileDownloader,
  createNativeStorageProvider,
  detectNativePlatform,
  getBootInfo,
  getEmbeddedConfig,
  markReady,
  uint8ArrayToBase64,
} from './bridge.js';
export type {
  FileDownloadOptions,
  InspectedFileEntry,
  NativeBootInfo,
  OttoCryptoProvider,
  OttoFileDownloader,
  OttoStorageProvider,
} from './bridge.js';

export {
  verifyEd25519Envelope,
  verifySignedDirectivePayload,
  verifySignedManifestPayload,
  verifyStagedBundleDirectory,
} from './verifier.js';
export type { ExpectedDirectiveContract } from './verifier.js';

export { StagingManager } from './staging.js';
export type { DownloadProgress, StageBundleOptions, StageBundleResult } from './staging.js';

export { HttpUpdateClient } from './http-client.js';
export type { HttpUpdateClientOptions, RequestOptions, UpdateClient } from './http-client.js';

export { createOttoUpdates, updates } from './client.js';
export type {
  CheckAndStageResult,
  CheckResult,
  DownloadAndStageOptions,
  OttoEventListener,
  OttoUpdatesApi,
  OttoUpdatesOptions,
  StageResult,
} from './client.js';

export { prepareEmbeddedConfigPayload, upsertPlistStringKey } from './hook-config.js';
export type { PreparedEmbeddedConfig } from './hook-config.js';
