export { PROTOCOL_VERSION } from '@getcortexlabs/otto-protocol';

export {
  FINGERPRINT_SCHEMA_VERSION,
  computeRuntimeFingerprint,
  detectAndroidV8SnapshotConfig,
  diffRuntimeFingerprints,
  extractBundleNativeRegistrations,
  formatFingerprintDiff,
  normalizeAndroidAppGradle,
  normalizeAndroidSbgBindings,
  normalizeIosInfoPlist,
} from './fingerprint.js';
export type {
  AndroidV8SnapshotInspection,
  ComputeFingerprintOptions,
  DetectAndroidSnapshotOptions,
  FingerprintDiff,
  FingerprintSection,
  FingerprintSectionName,
  RuntimeFingerprint,
  SectionDriftItem,
} from './fingerprint.js';

export { generateEd25519Keypair, loadEd25519PrivateKey, loadEd25519PublicKey } from './keygen.js';
export type { GenerateKeypairOptions, GeneratedKeypairResult } from './keygen.js';

export { isForbiddenNativeBinaryAsset, packOttoBundle } from './pack.js';
export type { PackBundleOptions, PackBundleResult } from './pack.js';

export { verifyPackedBundle } from './verify.js';
export type { VerifyPackedBundleOptions, VerifyPackedBundleResult } from './verify.js';

export { FIXTURE_SERVER_MODES, createFixtureRequestHandler, startFixtureServer } from './serve.js';
export type {
  FixtureHandlerState,
  FixtureHttpResponse,
  FixtureServerMode,
  FixtureServerOptions,
  RunningFixtureServer,
} from './serve.js';
