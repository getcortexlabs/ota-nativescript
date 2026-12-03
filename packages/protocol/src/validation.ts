import { OTA_ERROR_CODES, OtaError, type OtaErrorCode } from './errors.js';
import {
  BOOT_STATE_SCHEMA_VERSION,
  PROTOCOL_VERSION,
  type BinaryIdentity,
  type BootSource,
  type BootState,
  type EmbeddedOtaConfig,
  type ManifestFileEntry,
  type OtaLifecycleEvent,
  type PendingLaunch,
  type Platform,
  type RecoveryInfo,
  type ReleaseManifest,
  type SignatureEnvelope,
  type SignedDirective,
  type SignedManifest,
  type UpdateCheckRequest,
  type UpdateCheckResponse,
  type UpdateDirective,
} from './types.js';

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;
const RELEASE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const VALID_ERROR_CODES = new Set<string>(Object.values(OTA_ERROR_CODES));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(code: OtaErrorCode, message: string, details?: Record<string, unknown>): never {
  throw new OtaError(code, message, details);
}

function assertRecord(value: unknown, code: OtaErrorCode, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    fail(code, `${label} must be an object`);
  }
  return value;
}

function assertNonEmptyString(value: unknown, code: OtaErrorCode, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail(code, `${field} must be a non-empty string`);
  }
  return value;
}

function assertNonNegativeInt(value: unknown, code: OtaErrorCode, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    fail(code, `${field} must be a non-negative safe integer`);
  }
  return value;
}

function assertPositiveInt(value: unknown, code: OtaErrorCode, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    fail(code, `${field} must be a positive safe integer`);
  }
  return value;
}

function assertProtocolVersion(value: unknown): typeof PROTOCOL_VERSION {
  if (value !== PROTOCOL_VERSION) {
    fail(
      OTA_ERROR_CODES.PROTOCOL_VERSION_UNSUPPORTED,
      `Unsupported protocolVersion: ${String(value)}`,
      { expected: PROTOCOL_VERSION, actual: value },
    );
  }
  return PROTOCOL_VERSION;
}

function assertPlatform(value: unknown, code: OtaErrorCode, field = 'platform'): Platform {
  if (value !== 'ios' && value !== 'android') {
    fail(code, `${field} must be "ios" or "android"`);
  }
  return value;
}

function assertBootSource(value: unknown, code: OtaErrorCode, field: string): BootSource {
  if (value !== 'embedded' && value !== 'ota') {
    fail(code, `${field} must be "embedded" or "ota"`);
  }
  return value;
}

function assertIsoUtcTimestamp(value: unknown, code: OtaErrorCode, field: string): string {
  const text = assertNonEmptyString(value, code, field);
  if (!ISO_UTC_RE.test(text) || Number.isNaN(Date.parse(text))) {
    fail(code, `${field} must be an ISO-8601 UTC timestamp ending in Z`);
  }
  return text;
}

function assertReleaseId(value: unknown, code: OtaErrorCode, field = 'releaseId'): string {
  const text = assertNonEmptyString(value, code, field);
  if (!RELEASE_ID_RE.test(text)) {
    fail(code, `${field} contains invalid characters: ${text}`);
  }
  return text;
}

function assertHttpUrl(value: unknown, code: OtaErrorCode, field: string): string {
  const text = assertNonEmptyString(value, code, field);
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    fail(code, `${field} must be a valid URL`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    fail(code, `${field} must use https or http`);
  }
  return text;
}

function decodedBase64ByteLength(encoded: string): number | null {
  if (encoded.length === 0 || encoded.length % 4 !== 0 || !BASE64_RE.test(encoded)) {
    return null;
  }
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
  return (encoded.length / 4) * 3 - padding;
}

/**
 * Validates that a manifest inventory path is a clean relative POSIX path
 * without traversal, backslashes, drive prefixes, control chars or leading slashes.
 */
export function validateRelativeBundlePath(rawPath: unknown): string {
  if (typeof rawPath !== 'string' || rawPath.length === 0) {
    fail(OTA_ERROR_CODES.UNSAFE_PATH, 'Bundle file path must be a non-empty string');
  }
  if (rawPath.includes('\0') || /[\r\n\t]/.test(rawPath)) {
    fail(OTA_ERROR_CODES.UNSAFE_PATH, `Bundle file path contains control characters: ${rawPath}`);
  }
  if (rawPath.includes('\\')) {
    fail(OTA_ERROR_CODES.UNSAFE_PATH, `Bundle file path must not contain backslashes: ${rawPath}`);
  }
  if (rawPath.startsWith('/') || rawPath.endsWith('/')) {
    fail(
      OTA_ERROR_CODES.UNSAFE_PATH,
      `Bundle file path must be relative without leading or trailing slash: ${rawPath}`,
    );
  }
  if (/^[A-Za-z]:/.test(rawPath)) {
    fail(
      OTA_ERROR_CODES.UNSAFE_PATH,
      `Bundle file path must not start with a drive letter: ${rawPath}`,
    );
  }

  const segments = rawPath.split('/');
  for (const segment of segments) {
    if (segment.length === 0 || segment === '.' || segment === '..') {
      fail(OTA_ERROR_CODES.UNSAFE_PATH, `Bundle file path contains unsafe segment: ${rawPath}`);
    }
  }

  return rawPath;
}

export function validateReleaseManifest(input: unknown): ReleaseManifest {
  const obj = assertRecord(input, OTA_ERROR_CODES.MANIFEST_INVALID, 'manifest');
  const protocolVersion = assertProtocolVersion(obj.protocolVersion);
  const appId = assertNonEmptyString(obj.appId, OTA_ERROR_CODES.MANIFEST_INVALID, 'appId');
  const platform = assertPlatform(obj.platform, OTA_ERROR_CODES.MANIFEST_INVALID);
  const targetBuild = assertNonEmptyString(
    obj.targetBuild,
    OTA_ERROR_CODES.MANIFEST_INVALID,
    'targetBuild',
  );
  const runtimeContract = assertNonEmptyString(
    obj.runtimeContract,
    OTA_ERROR_CODES.MANIFEST_INVALID,
    'runtimeContract',
  );
  const releaseId = assertReleaseId(obj.releaseId, OTA_ERROR_CODES.MANIFEST_INVALID);
  const entry = validateRelativeBundlePath(obj.entry);
  const createdAt = assertIsoUtcTimestamp(
    obj.createdAt,
    OTA_ERROR_CODES.MANIFEST_INVALID,
    'createdAt',
  );

  if (!Array.isArray(obj.files) || obj.files.length === 0) {
    fail(OTA_ERROR_CODES.MANIFEST_INVALID, 'files must be a non-empty array');
  }

  const seenPaths = new Set<string>();
  const files: ManifestFileEntry[] = [];
  for (let i = 0; i < obj.files.length; i += 1) {
    const rawFile = assertRecord(obj.files[i], OTA_ERROR_CODES.MANIFEST_INVALID, `files[${i}]`);
    const path = validateRelativeBundlePath(rawFile.path);
    if (seenPaths.has(path)) {
      fail(OTA_ERROR_CODES.MANIFEST_INVALID, `Duplicate file path in manifest: ${path}`);
    }
    seenPaths.add(path);

    const size = assertNonNegativeInt(
      rawFile.size,
      OTA_ERROR_CODES.MANIFEST_INVALID,
      `files[${i}].size`,
    );
    const sha256 = assertNonEmptyString(
      rawFile.sha256,
      OTA_ERROR_CODES.MANIFEST_INVALID,
      `files[${i}].sha256`,
    );
    if (!SHA256_HEX_RE.test(sha256)) {
      fail(
        OTA_ERROR_CODES.MANIFEST_INVALID,
        `files[${i}].sha256 must be a 64-character lowercase hex digest`,
      );
    }

    files.push({ path, size, sha256 });
  }

  if (!seenPaths.has(entry)) {
    fail(
      OTA_ERROR_CODES.MANIFEST_INVALID,
      `Manifest entry "${entry}" must be present in files inventory`,
    );
  }

  return {
    protocolVersion,
    appId,
    platform,
    targetBuild,
    runtimeContract,
    releaseId,
    entry,
    createdAt,
    files,
  };
}

export function validateSignatureEnvelope(input: unknown): SignatureEnvelope {
  const obj = assertRecord(input, OTA_ERROR_CODES.SIGNATURE_INVALID, 'signature');
  if (obj.algorithm !== 'ed25519') {
    fail(
      OTA_ERROR_CODES.SIGNATURE_INVALID,
      `Unsupported signature algorithm: ${String(obj.algorithm)}`,
    );
  }
  const keyId = assertNonEmptyString(obj.keyId, OTA_ERROR_CODES.SIGNATURE_INVALID, 'keyId');
  const signature = assertNonEmptyString(
    obj.signature,
    OTA_ERROR_CODES.SIGNATURE_INVALID,
    'signature',
  );

  const decodedLen = decodedBase64ByteLength(signature);
  if (decodedLen !== 64) {
    fail(
      OTA_ERROR_CODES.SIGNATURE_INVALID,
      `Ed25519 signature must decode to 64 bytes (got ${String(decodedLen)})`,
    );
  }

  return {
    algorithm: 'ed25519',
    keyId,
    signature,
  };
}

export function validateSignedManifest(input: unknown): SignedManifest {
  const obj = assertRecord(input, OTA_ERROR_CODES.MANIFEST_INVALID, 'signedManifest');
  return {
    manifest: validateReleaseManifest(obj.manifest),
    signature: validateSignatureEnvelope(obj.signature),
  };
}

export function validateUpdateDirective(input: unknown): UpdateDirective {
  const obj = assertRecord(input, OTA_ERROR_CODES.DIRECTIVE_INVALID, 'directive');
  const protocolVersion = assertProtocolVersion(obj.protocolVersion);
  const directiveId = assertNonEmptyString(
    obj.directiveId,
    OTA_ERROR_CODES.DIRECTIVE_INVALID,
    'directiveId',
  );
  const directiveSeq = assertPositiveInt(
    obj.directiveSeq,
    OTA_ERROR_CODES.DIRECTIVE_INVALID,
    'directiveSeq',
  );
  const issuedAt = assertIsoUtcTimestamp(
    obj.issuedAt,
    OTA_ERROR_CODES.DIRECTIVE_INVALID,
    'issuedAt',
  );
  const appId = assertNonEmptyString(obj.appId, OTA_ERROR_CODES.DIRECTIVE_INVALID, 'appId');
  const platform = assertPlatform(obj.platform, OTA_ERROR_CODES.DIRECTIVE_INVALID);
  const targetBuild = assertNonEmptyString(
    obj.targetBuild,
    OTA_ERROR_CODES.DIRECTIVE_INVALID,
    'targetBuild',
  );
  const runtimeContract = assertNonEmptyString(
    obj.runtimeContract,
    OTA_ERROR_CODES.DIRECTIVE_INVALID,
    'runtimeContract',
  );
  const channel = assertNonEmptyString(obj.channel, OTA_ERROR_CODES.DIRECTIVE_INVALID, 'channel');

  if (obj.action === 'update') {
    const releaseId = assertReleaseId(obj.releaseId, OTA_ERROR_CODES.DIRECTIVE_INVALID);
    const manifestUrl = assertHttpUrl(
      obj.manifestUrl,
      OTA_ERROR_CODES.DIRECTIVE_INVALID,
      'manifestUrl',
    );
    const assetBaseUrl = assertHttpUrl(
      obj.assetBaseUrl,
      OTA_ERROR_CODES.DIRECTIVE_INVALID,
      'assetBaseUrl',
    );
    return {
      protocolVersion,
      directiveId,
      directiveSeq,
      issuedAt,
      appId,
      platform,
      targetBuild,
      runtimeContract,
      channel,
      action: 'update',
      releaseId,
      manifestUrl,
      assetBaseUrl,
    };
  }

  if (obj.action === 'rollback_to_embedded') {
    return {
      protocolVersion,
      directiveId,
      directiveSeq,
      issuedAt,
      appId,
      platform,
      targetBuild,
      runtimeContract,
      channel,
      action: 'rollback_to_embedded',
    };
  }

  fail(OTA_ERROR_CODES.DIRECTIVE_INVALID, `Unsupported directive action: ${String(obj.action)}`);
}

export function validateSignedDirective(input: unknown): SignedDirective {
  const obj = assertRecord(input, OTA_ERROR_CODES.DIRECTIVE_INVALID, 'signedDirective');
  return {
    directive: validateUpdateDirective(obj.directive),
    signature: validateSignatureEnvelope(obj.signature),
  };
}

export function validateUpdateCheckRequest(input: unknown): UpdateCheckRequest {
  const obj = assertRecord(input, OTA_ERROR_CODES.CHECK_REQUEST_INVALID, 'checkRequest');
  const protocolVersion = assertProtocolVersion(obj.protocolVersion);
  const appId = assertNonEmptyString(obj.appId, OTA_ERROR_CODES.CHECK_REQUEST_INVALID, 'appId');
  const platform = assertPlatform(obj.platform, OTA_ERROR_CODES.CHECK_REQUEST_INVALID);
  const binaryVersion = assertNonEmptyString(
    obj.binaryVersion,
    OTA_ERROR_CODES.CHECK_REQUEST_INVALID,
    'binaryVersion',
  );
  const targetBuild = assertNonEmptyString(
    obj.targetBuild,
    OTA_ERROR_CODES.CHECK_REQUEST_INVALID,
    'targetBuild',
  );
  const runtimeContract = assertNonEmptyString(
    obj.runtimeContract,
    OTA_ERROR_CODES.CHECK_REQUEST_INVALID,
    'runtimeContract',
  );
  const channel = assertNonEmptyString(
    obj.channel,
    OTA_ERROR_CODES.CHECK_REQUEST_INVALID,
    'channel',
  );

  let currentReleaseId: string | null;
  if (obj.currentReleaseId === null) {
    currentReleaseId = null;
  } else {
    currentReleaseId = assertReleaseId(
      obj.currentReleaseId,
      OTA_ERROR_CODES.CHECK_REQUEST_INVALID,
      'currentReleaseId',
    );
  }

  const result: UpdateCheckRequest = {
    protocolVersion,
    appId,
    platform,
    binaryVersion,
    targetBuild,
    runtimeContract,
    channel,
    currentReleaseId,
  };

  if (obj.currentDirectiveSeq !== undefined) {
    result.currentDirectiveSeq = assertNonNegativeInt(
      obj.currentDirectiveSeq,
      OTA_ERROR_CODES.CHECK_REQUEST_INVALID,
      'currentDirectiveSeq',
    );
  }
  if (obj.installId !== undefined) {
    result.installId = assertNonEmptyString(
      obj.installId,
      OTA_ERROR_CODES.CHECK_REQUEST_INVALID,
      'installId',
    );
  }

  if (obj.timestamp !== undefined)
    result.timestamp = assertIsoUtcTimestamp(
      obj.timestamp,
      OTA_ERROR_CODES.CHECK_REQUEST_INVALID,
      'timestamp',
    );
  for (const key of ['confirmedReleaseId', 'stagedReleaseId'] as const) {
    if (obj[key] !== undefined)
      result[key] =
        obj[key] === null
          ? null
          : assertReleaseId(obj[key], OTA_ERROR_CODES.CHECK_REQUEST_INVALID, key);
  }
  return result;
}

export function validateUpdateCheckResponse(input: unknown): UpdateCheckResponse {
  const obj = assertRecord(input, OTA_ERROR_CODES.CHECK_RESPONSE_INVALID, 'checkResponse');
  const protocolVersion = assertProtocolVersion(obj.protocolVersion);

  if (obj.status === 'none') {
    return { protocolVersion, status: 'none' };
  }

  if (obj.status === 'directive') {
    return {
      protocolVersion,
      status: 'directive',
      signedDirective: validateSignedDirective(obj.signedDirective),
    };
  }

  fail(
    OTA_ERROR_CODES.CHECK_RESPONSE_INVALID,
    `Unsupported check response status: ${String(obj.status)}`,
  );
}

function validateBinaryIdentity(input: unknown): BinaryIdentity {
  const obj = assertRecord(input, OTA_ERROR_CODES.STATE_INVALID, 'binary');
  return {
    binaryVersion: assertNonEmptyString(
      obj.binaryVersion,
      OTA_ERROR_CODES.STATE_INVALID,
      'binary.binaryVersion',
    ),
    targetBuild: assertNonEmptyString(
      obj.targetBuild,
      OTA_ERROR_CODES.STATE_INVALID,
      'binary.targetBuild',
    ),
    runtimeContract: assertNonEmptyString(
      obj.runtimeContract,
      OTA_ERROR_CODES.STATE_INVALID,
      'binary.runtimeContract',
    ),
  };
}

function validatePendingLaunch(input: unknown): PendingLaunch {
  const obj = assertRecord(input, OTA_ERROR_CODES.STATE_INVALID, 'pendingLaunch');
  return {
    releaseId: assertReleaseId(
      obj.releaseId,
      OTA_ERROR_CODES.STATE_INVALID,
      'pendingLaunch.releaseId',
    ),
    attempts: assertPositiveInt(
      obj.attempts,
      OTA_ERROR_CODES.STATE_INVALID,
      'pendingLaunch.attempts',
    ),
    startedAt: assertIsoUtcTimestamp(
      obj.startedAt,
      OTA_ERROR_CODES.STATE_INVALID,
      'pendingLaunch.startedAt',
    ),
  };
}

function validateRecoveryInfo(input: unknown): RecoveryInfo {
  const obj = assertRecord(input, OTA_ERROR_CODES.STATE_INVALID, 'lastRecovery');
  const recoveredTo = assertBootSource(
    obj.recoveredTo,
    OTA_ERROR_CODES.STATE_INVALID,
    'lastRecovery.recoveredTo',
  );
  let recoveredReleaseId: string | null;
  if (obj.recoveredReleaseId === null) {
    recoveredReleaseId = null;
  } else {
    recoveredReleaseId = assertReleaseId(
      obj.recoveredReleaseId,
      OTA_ERROR_CODES.STATE_INVALID,
      'lastRecovery.recoveredReleaseId',
    );
  }
  return {
    failedReleaseId: assertReleaseId(
      obj.failedReleaseId,
      OTA_ERROR_CODES.STATE_INVALID,
      'lastRecovery.failedReleaseId',
    ),
    recoveredTo,
    recoveredReleaseId,
    attempts: assertPositiveInt(
      obj.attempts,
      OTA_ERROR_CODES.STATE_INVALID,
      'lastRecovery.attempts',
    ),
    recoveredAt: assertIsoUtcTimestamp(
      obj.recoveredAt,
      OTA_ERROR_CODES.STATE_INVALID,
      'lastRecovery.recoveredAt',
    ),
  };
}

export function validateBootState(input: unknown): BootState {
  const obj = assertRecord(input, OTA_ERROR_CODES.STATE_INVALID, 'bootState');
  if (obj.schemaVersion !== BOOT_STATE_SCHEMA_VERSION) {
    fail(
      OTA_ERROR_CODES.STATE_INVALID,
      `Unsupported boot state schemaVersion: ${String(obj.schemaVersion)}`,
    );
  }

  const confirmedReleaseId =
    obj.confirmedReleaseId === null
      ? null
      : assertReleaseId(
          obj.confirmedReleaseId,
          OTA_ERROR_CODES.STATE_INVALID,
          'confirmedReleaseId',
        );
  const stagedReleaseId =
    obj.stagedReleaseId === null
      ? null
      : assertReleaseId(obj.stagedReleaseId, OTA_ERROR_CODES.STATE_INVALID, 'stagedReleaseId');
  const pendingLaunch =
    obj.pendingLaunch === null ? null : validatePendingLaunch(obj.pendingLaunch);
  const lastRecovery = obj.lastRecovery === null ? null : validateRecoveryInfo(obj.lastRecovery);

  if (!Array.isArray(obj.failedReleaseIds)) {
    fail(OTA_ERROR_CODES.STATE_INVALID, 'failedReleaseIds must be an array');
  }
  const failedReleaseIds = obj.failedReleaseIds.map((id, i) =>
    assertReleaseId(id, OTA_ERROR_CODES.STATE_INVALID, `failedReleaseIds[${i}]`),
  );

  const stagedRollbackToEmbedded =
    obj.stagedRollbackToEmbedded === undefined
      ? false
      : typeof obj.stagedRollbackToEmbedded === 'boolean'
        ? obj.stagedRollbackToEmbedded
        : fail(
            OTA_ERROR_CODES.STATE_INVALID,
            'stagedRollbackToEmbedded must be a boolean when provided',
          );

  return {
    schemaVersion: BOOT_STATE_SCHEMA_VERSION,
    binary: validateBinaryIdentity(obj.binary),
    confirmedReleaseId,
    stagedReleaseId,
    stagedRollbackToEmbedded,
    pendingLaunch,
    maxLaunchAttempts: assertPositiveInt(
      obj.maxLaunchAttempts,
      OTA_ERROR_CODES.STATE_INVALID,
      'maxLaunchAttempts',
    ),
    lastDirectiveSeq: assertNonNegativeInt(
      obj.lastDirectiveSeq,
      OTA_ERROR_CODES.STATE_INVALID,
      'lastDirectiveSeq',
    ),
    failedReleaseIds,
    lastRecovery,
  };
}

const FORBIDDEN_CONFIG_KEYS = new Set([
  'privateKey',
  'privateKeys',
  'signingKey',
  'signingPrivateKey',
  'publishToken',
  'apiSecret',
  'secret',
]);

export function assertUrlAllowed(url: string, allowInsecureHttp = false): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    fail(OTA_ERROR_CODES.CONFIG_INVALID, `Invalid URL: ${url}`);
  }
  if (parsed.protocol === 'https:') {
    return;
  }
  if (parsed.protocol === 'http:' && allowInsecureHttp) {
    return;
  }
  fail(
    OTA_ERROR_CODES.INSECURE_URL,
    `Refusing non-HTTPS URL "${url}" (set allowInsecureHttp: true only for local testing)`,
    { url },
  );
}

export function validateEmbeddedOtaConfig(input: unknown): EmbeddedOtaConfig {
  const obj = assertRecord(input, OTA_ERROR_CODES.CONFIG_INVALID, 'otaConfig');

  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_CONFIG_KEYS.has(key)) {
      fail(
        OTA_ERROR_CODES.CONFIG_INVALID,
        `Embedded OTA config must never contain secret field "${key}"`,
      );
    }
  }

  const allowInsecureHttp =
    obj.allowInsecureHttp === undefined
      ? false
      : typeof obj.allowInsecureHttp === 'boolean'
        ? obj.allowInsecureHttp
        : fail(OTA_ERROR_CODES.CONFIG_INVALID, 'allowInsecureHttp must be a boolean');

  const appId = assertNonEmptyString(obj.appId, OTA_ERROR_CODES.CONFIG_INVALID, 'appId');
  const endpoint = assertHttpUrl(obj.endpoint, OTA_ERROR_CODES.CONFIG_INVALID, 'endpoint');
  assertUrlAllowed(endpoint, allowInsecureHttp);

  let eventsEndpoint: string | undefined;
  if (obj.eventsEndpoint !== undefined) {
    eventsEndpoint = assertHttpUrl(
      obj.eventsEndpoint,
      OTA_ERROR_CODES.CONFIG_INVALID,
      'eventsEndpoint',
    );
    assertUrlAllowed(eventsEndpoint, allowInsecureHttp);
  }

  const channel = assertNonEmptyString(obj.channel, OTA_ERROR_CODES.CONFIG_INVALID, 'channel');
  const runtimeContract = assertNonEmptyString(
    obj.runtimeContract,
    OTA_ERROR_CODES.CONFIG_INVALID,
    'runtimeContract',
  );

  const rawKeys = assertRecord(obj.publicKeys, OTA_ERROR_CODES.CONFIG_INVALID, 'publicKeys');
  const keyIds = Object.keys(rawKeys);
  if (keyIds.length === 0) {
    fail(
      OTA_ERROR_CODES.CONFIG_INVALID,
      'publicKeys must contain at least one trusted Ed25519 key',
    );
  }
  const publicKeys: Record<string, string> = {};
  for (const keyId of keyIds) {
    if (keyId.trim().length === 0) {
      fail(OTA_ERROR_CODES.CONFIG_INVALID, 'publicKeys keyId must be a non-empty string');
    }
    const rawVal = assertNonEmptyString(
      rawKeys[keyId],
      OTA_ERROR_CODES.CONFIG_INVALID,
      `publicKeys["${keyId}"]`,
    );
    const decodedLen = decodedBase64ByteLength(rawVal);
    if (decodedLen !== 32) {
      fail(
        OTA_ERROR_CODES.CONFIG_INVALID,
        `publicKeys["${keyId}"] must be a base64-encoded 32-byte raw Ed25519 public key (got ${String(decodedLen)} bytes)`,
      );
    }
    publicKeys[keyId] = rawVal;
  }

  const maxLaunchAttempts =
    obj.maxLaunchAttempts === undefined
      ? 1
      : assertPositiveInt(
          obj.maxLaunchAttempts,
          OTA_ERROR_CODES.CONFIG_INVALID,
          'maxLaunchAttempts',
        );

  const config: EmbeddedOtaConfig = {
    appId,
    endpoint,
    channel,
    runtimeContract,
    publicKeys,
    allowInsecureHttp,
    maxLaunchAttempts,
  };
  if (eventsEndpoint !== undefined) {
    config.eventsEndpoint = eventsEndpoint;
  }
  return config;
}

export function validateLifecycleEvent(input: unknown): OtaLifecycleEvent {
  const obj = assertRecord(input, OTA_ERROR_CODES.EVENT_INVALID, 'event');
  const base = {
    protocolVersion: assertProtocolVersion(obj.protocolVersion),
    timestamp: assertIsoUtcTimestamp(obj.timestamp, OTA_ERROR_CODES.EVENT_INVALID, 'timestamp'),
    appId: assertNonEmptyString(obj.appId, OTA_ERROR_CODES.EVENT_INVALID, 'appId'),
    platform: assertPlatform(obj.platform, OTA_ERROR_CODES.EVENT_INVALID),
    binaryVersion: assertNonEmptyString(
      obj.binaryVersion,
      OTA_ERROR_CODES.EVENT_INVALID,
      'binaryVersion',
    ),
    targetBuild: assertNonEmptyString(
      obj.targetBuild,
      OTA_ERROR_CODES.EVENT_INVALID,
      'targetBuild',
    ),
    runtimeContract: assertNonEmptyString(
      obj.runtimeContract,
      OTA_ERROR_CODES.EVENT_INVALID,
      'runtimeContract',
    ),
    channel: assertNonEmptyString(obj.channel, OTA_ERROR_CODES.EVENT_INVALID, 'channel'),
    ...(obj.installId === undefined
      ? {}
      : {
          installId: assertNonEmptyString(
            obj.installId,
            OTA_ERROR_CODES.EVENT_INVALID,
            'installId',
          ),
        }),
  };

  switch (obj.type) {
    case 'download_completed': {
      const event: Extract<OtaLifecycleEvent, { type: 'download_completed' }> = {
        ...base,
        type: 'download_completed',
        releaseId: assertReleaseId(obj.releaseId, OTA_ERROR_CODES.EVENT_INVALID),
        bytesDownloaded: assertNonNegativeInt(
          obj.bytesDownloaded,
          OTA_ERROR_CODES.EVENT_INVALID,
          'bytesDownloaded',
        ),
        fileCount: assertPositiveInt(obj.fileCount, OTA_ERROR_CODES.EVENT_INVALID, 'fileCount'),
        durationMs: assertNonNegativeInt(
          obj.durationMs,
          OTA_ERROR_CODES.EVENT_INVALID,
          'durationMs',
        ),
      };
      if (obj.reusedFileCount !== undefined) {
        event.reusedFileCount = assertNonNegativeInt(
          obj.reusedFileCount,
          OTA_ERROR_CODES.EVENT_INVALID,
          'reusedFileCount',
        );
      }
      if (obj.bytesReused !== undefined) {
        event.bytesReused = assertNonNegativeInt(
          obj.bytesReused,
          OTA_ERROR_CODES.EVENT_INVALID,
          'bytesReused',
        );
      }
      return event;
    }
    case 'validation_failed': {
      const errorCode = assertNonEmptyString(
        obj.errorCode,
        OTA_ERROR_CODES.EVENT_INVALID,
        'errorCode',
      );
      if (!VALID_ERROR_CODES.has(errorCode)) {
        fail(OTA_ERROR_CODES.EVENT_INVALID, `Unknown errorCode: ${errorCode}`);
      }
      const releaseId =
        obj.releaseId === null
          ? null
          : assertReleaseId(obj.releaseId, OTA_ERROR_CODES.EVENT_INVALID);
      return {
        ...base,
        type: 'validation_failed',
        releaseId,
        errorCode: errorCode as OtaErrorCode,
        message: assertNonEmptyString(obj.message, OTA_ERROR_CODES.EVENT_INVALID, 'message'),
      };
    }
    case 'staged': {
      const event: Extract<OtaLifecycleEvent, { type: 'staged' }> = {
        ...base,
        type: 'staged',
        releaseId: assertReleaseId(obj.releaseId, OTA_ERROR_CODES.EVENT_INVALID),
      };
      if (obj.directiveId !== undefined) {
        event.directiveId = assertNonEmptyString(
          obj.directiveId,
          OTA_ERROR_CODES.EVENT_INVALID,
          'directiveId',
        );
      }
      if (obj.directiveSeq !== undefined) {
        event.directiveSeq = assertPositiveInt(
          obj.directiveSeq,
          OTA_ERROR_CODES.EVENT_INVALID,
          'directiveSeq',
        );
      }
      return event;
    }
    case 'startup_confirmed': {
      const source = assertBootSource(obj.source, OTA_ERROR_CODES.EVENT_INVALID, 'source');
      const releaseId =
        obj.releaseId === null
          ? null
          : assertReleaseId(obj.releaseId, OTA_ERROR_CODES.EVENT_INVALID);
      return {
        ...base,
        type: 'startup_confirmed',
        source,
        releaseId,
        attempts: assertPositiveInt(obj.attempts, OTA_ERROR_CODES.EVENT_INVALID, 'attempts'),
      };
    }
    case 'recovered_fallback': {
      const recoveredTo = assertBootSource(
        obj.recoveredTo,
        OTA_ERROR_CODES.EVENT_INVALID,
        'recoveredTo',
      );
      const recoveredReleaseId =
        obj.recoveredReleaseId === null
          ? null
          : assertReleaseId(
              obj.recoveredReleaseId,
              OTA_ERROR_CODES.EVENT_INVALID,
              'recoveredReleaseId',
            );
      return {
        ...base,
        type: 'recovered_fallback',
        ...(obj.recoveredAt === undefined
          ? {}
          : {
              recoveredAt: assertIsoUtcTimestamp(
                obj.recoveredAt,
                OTA_ERROR_CODES.EVENT_INVALID,
                'recoveredAt',
              ),
            }),
        failedReleaseId: assertReleaseId(
          obj.failedReleaseId,
          OTA_ERROR_CODES.EVENT_INVALID,
          'failedReleaseId',
        ),
        recoveredTo,
        recoveredReleaseId,
        attempts: assertPositiveInt(obj.attempts, OTA_ERROR_CODES.EVENT_INVALID, 'attempts'),
      };
    }
    default:
      fail(OTA_ERROR_CODES.EVENT_INVALID, `Unsupported lifecycle event type: ${String(obj.type)}`);
  }
}

export function assertDirectiveFreshness(
  directive: UpdateDirective,
  lastDirectiveSeq: number,
): void {
  if (directive.directiveSeq <= lastDirectiveSeq) {
    fail(
      OTA_ERROR_CODES.DIRECTIVE_REPLAY,
      `Directive sequence ${directive.directiveSeq} is not newer than last applied sequence ${lastDirectiveSeq}`,
      { directiveSeq: directive.directiveSeq, lastDirectiveSeq },
    );
  }
}

export interface ExpectedBinaryContract {
  appId: string;
  platform: Platform;
  targetBuild: string;
  runtimeContract: string;
}

export function assertManifestCompatible(
  manifest: ReleaseManifest,
  expected: ExpectedBinaryContract,
): void {
  if (manifest.appId !== expected.appId) {
    fail(
      OTA_ERROR_CODES.APP_ID_MISMATCH,
      `Manifest appId "${manifest.appId}" does not match "${expected.appId}"`,
      {
        expected: expected.appId,
        actual: manifest.appId,
      },
    );
  }
  if (manifest.platform !== expected.platform) {
    fail(
      OTA_ERROR_CODES.PLATFORM_MISMATCH,
      `Manifest platform "${manifest.platform}" does not match "${expected.platform}"`,
      { expected: expected.platform, actual: manifest.platform },
    );
  }
  if (manifest.targetBuild !== expected.targetBuild) {
    fail(
      OTA_ERROR_CODES.TARGET_BUILD_MISMATCH,
      `Manifest targetBuild "${manifest.targetBuild}" does not match "${expected.targetBuild}"`,
      { expected: expected.targetBuild, actual: manifest.targetBuild },
    );
  }
  if (manifest.runtimeContract !== expected.runtimeContract) {
    fail(
      OTA_ERROR_CODES.RUNTIME_CONTRACT_MISMATCH,
      `Manifest runtimeContract "${manifest.runtimeContract}" does not match "${expected.runtimeContract}"`,
      { expected: expected.runtimeContract, actual: manifest.runtimeContract },
    );
  }
}
