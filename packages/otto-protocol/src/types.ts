import type { OttoErrorCode } from './errors.js';

export const PROTOCOL_VERSION = 1 as const;
export const BOOT_STATE_SCHEMA_VERSION = 1 as const;

export type ProtocolVersion = typeof PROTOCOL_VERSION;
export type Platform = 'ios' | 'android';
export type SignatureAlgorithm = 'ed25519';
export type BootSource = 'embedded' | 'ota';

export interface ManifestFileEntry {
  path: string;
  size: number;
  sha256: string;
}

export interface ReleaseManifest {
  protocolVersion: ProtocolVersion;
  appId: string;
  platform: Platform;
  targetBuild: string;
  runtimeContract: string;
  releaseId: string;
  entry: string;
  createdAt: string;
  files: ManifestFileEntry[];
}

export interface SignatureEnvelope {
  algorithm: SignatureAlgorithm;
  keyId: string;
  signature: string;
}

export interface SignedManifest {
  manifest: ReleaseManifest;
  signature: SignatureEnvelope;
}

export interface UpdateCheckRequest {
  protocolVersion: ProtocolVersion;
  appId: string;
  platform: Platform;
  binaryVersion: string;
  targetBuild: string;
  runtimeContract: string;
  channel: string;
  currentReleaseId: string | null;
  currentDirectiveSeq?: number;
  installId?: string;
  /** Client observation time; optional for older clients. */
  timestamp?: string;
  confirmedReleaseId?: string | null;
  stagedReleaseId?: string | null;
}

export interface BaseDirective {
  protocolVersion: ProtocolVersion;
  directiveId: string;
  directiveSeq: number;
  issuedAt: string;
  appId: string;
  platform: Platform;
  targetBuild: string;
  runtimeContract: string;
  channel: string;
}

export interface ApplyReleaseDirective extends BaseDirective {
  action: 'update';
  releaseId: string;
  manifestUrl: string;
  assetBaseUrl: string;
}

export interface RollbackToEmbeddedDirective extends BaseDirective {
  action: 'rollback_to_embedded';
}

export type UpdateDirective = ApplyReleaseDirective | RollbackToEmbeddedDirective;

export interface SignedDirective {
  directive: UpdateDirective;
  signature: SignatureEnvelope;
}

export type UpdateCheckResponse =
  | {
      protocolVersion: ProtocolVersion;
      status: 'none';
    }
  | {
      protocolVersion: ProtocolVersion;
      status: 'directive';
      signedDirective: SignedDirective;
    };

export interface BinaryIdentity {
  binaryVersion: string;
  targetBuild: string;
  runtimeContract: string;
}

export interface PendingLaunch {
  releaseId: string;
  attempts: number;
  startedAt: string;
}

export interface RecoveryInfo {
  failedReleaseId: string;
  recoveredTo: BootSource;
  recoveredReleaseId: string | null;
  attempts: number;
  recoveredAt: string;
}

export interface BootState {
  schemaVersion: typeof BOOT_STATE_SCHEMA_VERSION;
  binary: BinaryIdentity;
  confirmedReleaseId: string | null;
  stagedReleaseId: string | null;
  stagedRollbackToEmbedded?: boolean;
  pendingLaunch: PendingLaunch | null;
  maxLaunchAttempts: number;
  lastDirectiveSeq: number;
  failedReleaseIds: string[];
  lastRecovery: RecoveryInfo | null;
}

export interface EmbeddedOttoConfig {
  appId: string;
  endpoint: string;
  eventsEndpoint?: string;
  channel: string;
  runtimeContract: string;
  publicKeys: Record<string, string>;
  allowInsecureHttp?: boolean;
  maxLaunchAttempts?: number;
}

export type OttoLifecycleEventType =
  | 'download_completed'
  | 'validation_failed'
  | 'staged'
  | 'startup_confirmed'
  | 'recovered_fallback';

interface BaseLifecycleEvent {
  /** App-scoped pseudonymous installation ID, supplied by the integrator. */
  installId?: string;
  protocolVersion: ProtocolVersion;
  timestamp: string;
  appId: string;
  platform: Platform;
  binaryVersion: string;
  targetBuild: string;
  runtimeContract: string;
  channel: string;
}

export interface DownloadCompletedEvent extends BaseLifecycleEvent {
  type: 'download_completed';
  releaseId: string;
  bytesDownloaded: number;
  fileCount: number;
  durationMs: number;
  reusedFileCount?: number;
  bytesReused?: number;
}

export interface ValidationFailedEvent extends BaseLifecycleEvent {
  type: 'validation_failed';
  releaseId: string | null;
  errorCode: OttoErrorCode;
  message: string;
}

export interface StagedEvent extends BaseLifecycleEvent {
  type: 'staged';
  releaseId: string;
  directiveId?: string;
  directiveSeq?: number;
}

export interface StartupConfirmedEvent extends BaseLifecycleEvent {
  type: 'startup_confirmed';
  source: BootSource;
  releaseId: string | null;
  attempts: number;
}

export interface RecoveredFallbackEvent extends BaseLifecycleEvent {
  recoveredAt?: string;
  type: 'recovered_fallback';
  failedReleaseId: string;
  recoveredTo: BootSource;
  recoveredReleaseId: string | null;
  attempts: number;
}

export type OttoLifecycleEvent =
  | DownloadCompletedEvent
  | ValidationFailedEvent
  | StagedEvent
  | StartupConfirmedEvent
  | RecoveredFallbackEvent;
