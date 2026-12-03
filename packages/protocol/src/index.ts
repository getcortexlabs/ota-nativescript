export { OTA_ERROR_CODES, OtaError } from './errors.js';
export type { OtaErrorCode } from './errors.js';

export { BOOT_STATE_SCHEMA_VERSION, PROTOCOL_VERSION } from './types.js';
export type {
  ApplyReleaseDirective,
  BaseDirective,
  BinaryIdentity,
  BootSource,
  BootState,
  DownloadCompletedEvent,
  EmbeddedOtaConfig,
  ManifestFileEntry,
  OtaLifecycleEvent,
  OtaLifecycleEventType,
  PendingLaunch,
  Platform,
  ProtocolVersion,
  RecoveredFallbackEvent,
  RecoveryInfo,
  ReleaseManifest,
  RollbackToEmbeddedDirective,
  SignatureAlgorithm,
  SignatureEnvelope,
  SignedDirective,
  SignedManifest,
  StagedEvent,
  StartupConfirmedEvent,
  UpdateCheckRequest,
  UpdateCheckResponse,
  UpdateDirective,
  ValidationFailedEvent,
} from './types.js';

export {
  DIRECTIVE_SIGNING_DOMAIN,
  MANIFEST_SIGNING_DOMAIN,
  canonicalizeJson,
  encodeDirectiveSigningPayload,
  encodeManifestSigningPayload,
} from './canonical.js';

export {
  assertDirectiveFreshness,
  assertManifestCompatible,
  assertUrlAllowed,
  validateBootState,
  validateEmbeddedOtaConfig,
  validateLifecycleEvent,
  validateRelativeBundlePath,
  validateReleaseManifest,
  validateSignatureEnvelope,
  validateSignedDirective,
  validateSignedManifest,
  validateUpdateCheckRequest,
  validateUpdateCheckResponse,
  validateUpdateDirective,
} from './validation.js';
export type { ExpectedBinaryContract } from './validation.js';

export {
  applyMarkReady,
  computeRetainedReleaseIds,
  createDefaultBootState,
  resolveBootDecision,
  stageReleaseCandidate,
  stageRollbackToEmbedded,
} from './state-machine.js';
export type { BootDecision, BootResolutionResult } from './state-machine.js';
