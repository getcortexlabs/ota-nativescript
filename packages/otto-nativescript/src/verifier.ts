import {
  OTTO_ERROR_CODES,
  OttoError,
  assertDirectiveFreshness,
  assertManifestCompatible,
  encodeDirectiveSigningPayload,
  encodeManifestSigningPayload,
  validateSignedDirective,
  validateSignedManifest,
  type ExpectedBinaryContract,
  type ReleaseManifest,
  type SignatureEnvelope,
  type UpdateDirective,
} from '@getcortexlabs/otto-protocol';
import type { OttoCryptoProvider, OttoStorageProvider } from './bridge.js';

export function verifyEd25519Envelope(
  payloadBytes: Uint8Array,
  signature: SignatureEnvelope,
  trustedPublicKeys: Record<string, string>,
  crypto: OttoCryptoProvider,
): void {
  const publicKey = trustedPublicKeys[signature.keyId];
  if (!publicKey) {
    throw new OttoError(
      OTTO_ERROR_CODES.UNKNOWN_KEY_ID,
      `Unknown signing keyId "${signature.keyId}"`,
      { keyId: signature.keyId },
    );
  }

  const valid = crypto.verifyEd25519(publicKey, signature.signature, payloadBytes);
  if (!valid) {
    throw new OttoError(
      OTTO_ERROR_CODES.SIGNATURE_INVALID,
      `Ed25519 signature verification failed for keyId "${signature.keyId}"`,
      { keyId: signature.keyId },
    );
  }
}

export interface ExpectedDirectiveContract extends ExpectedBinaryContract {
  channel: string;
}

export function verifySignedDirectivePayload(
  rawSignedDirective: unknown,
  expected: ExpectedDirectiveContract,
  lastDirectiveSeq: number,
  trustedPublicKeys: Record<string, string>,
  crypto: OttoCryptoProvider,
): UpdateDirective {
  const { directive, signature } = validateSignedDirective(rawSignedDirective);

  if (directive.appId !== expected.appId) {
    throw new OttoError(
      OTTO_ERROR_CODES.APP_ID_MISMATCH,
      `Directive appId "${directive.appId}" does not match "${expected.appId}"`,
    );
  }
  if (directive.platform !== expected.platform) {
    throw new OttoError(
      OTTO_ERROR_CODES.PLATFORM_MISMATCH,
      `Directive platform "${directive.platform}" does not match "${expected.platform}"`,
    );
  }
  if (directive.targetBuild !== expected.targetBuild) {
    throw new OttoError(
      OTTO_ERROR_CODES.TARGET_BUILD_MISMATCH,
      `Directive targetBuild "${directive.targetBuild}" does not match "${expected.targetBuild}"`,
    );
  }
  if (directive.runtimeContract !== expected.runtimeContract) {
    throw new OttoError(
      OTTO_ERROR_CODES.RUNTIME_CONTRACT_MISMATCH,
      `Directive runtimeContract "${directive.runtimeContract}" does not match "${expected.runtimeContract}"`,
    );
  }
  if (directive.channel !== expected.channel) {
    throw new OttoError(
      OTTO_ERROR_CODES.DIRECTIVE_INVALID,
      `Directive channel "${directive.channel}" does not match "${expected.channel}"`,
    );
  }

  const payloadBytes = encodeDirectiveSigningPayload(directive);
  verifyEd25519Envelope(payloadBytes, signature, trustedPublicKeys, crypto);
  assertDirectiveFreshness(directive, lastDirectiveSeq);

  return directive;
}

export function verifySignedManifestPayload(
  rawSignedManifest: unknown,
  expected: ExpectedBinaryContract,
  trustedPublicKeys: Record<string, string>,
  crypto: OttoCryptoProvider,
  expectedReleaseId?: string,
): ReleaseManifest {
  const { manifest, signature } = validateSignedManifest(rawSignedManifest);

  assertManifestCompatible(manifest, expected);

  if (expectedReleaseId !== undefined && manifest.releaseId !== expectedReleaseId) {
    throw new OttoError(
      OTTO_ERROR_CODES.DIRECTIVE_RELEASE_MISMATCH,
      `Manifest releaseId "${manifest.releaseId}" does not match directive releaseId "${expectedReleaseId}"`,
      { expected: expectedReleaseId, actual: manifest.releaseId },
    );
  }

  const payloadBytes = encodeManifestSigningPayload(manifest);
  verifyEd25519Envelope(payloadBytes, signature, trustedPublicKeys, crypto);

  return manifest;
}

function normalizeSlashPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Verifies the complete staged directory on disk against the signed manifest inventory:
 * - No symlinks
 * - No unexpected extra files
 * - Every declared file exists, matches exact byte size and matches SHA-256 digest
 */
export function verifyStagedBundleDirectory(
  appDirPath: string,
  manifest: ReleaseManifest,
  storage: OttoStorageProvider,
  crypto: OttoCryptoProvider,
): void {
  const discovered = storage.inspectDirectory(appDirPath);
  const discoveredMap = new Map<string, { size: number; isSymlink: boolean }>();

  for (const entry of discovered) {
    const rel = normalizeSlashPath(entry.path);
    if (entry.isSymlink) {
      throw new OttoError(
        OTTO_ERROR_CODES.UNSAFE_PATH,
        `Refusing symbolic link inside staged release: ${rel}`,
        { path: rel },
      );
    }
    discoveredMap.set(rel, { size: entry.size, isSymlink: entry.isSymlink });
  }

  const expectedPaths = new Set<string>();
  for (const expectedFile of manifest.files) {
    expectedPaths.add(expectedFile.path);
    const actual = discoveredMap.get(expectedFile.path);
    if (!actual) {
      throw new OttoError(
        OTTO_ERROR_CODES.MISSING_FILE,
        `Missing declared file in staged release: ${expectedFile.path}`,
        { path: expectedFile.path },
      );
    }
    if (actual.size !== expectedFile.size) {
      throw new OttoError(
        OTTO_ERROR_CODES.SIZE_MISMATCH,
        `Byte size mismatch for "${expectedFile.path}" (expected ${expectedFile.size}, got ${actual.size})`,
        { path: expectedFile.path, expected: expectedFile.size, actual: actual.size },
      );
    }

    const fullPath = `${appDirPath}/${expectedFile.path}`;
    const actualHash = crypto.sha256File(fullPath).toLowerCase();
    if (actualHash !== expectedFile.sha256) {
      throw new OttoError(
        OTTO_ERROR_CODES.HASH_MISMATCH,
        `SHA-256 mismatch for "${expectedFile.path}"`,
        { path: expectedFile.path, expected: expectedFile.sha256, actual: actualHash },
      );
    }
  }

  for (const actualPath of discoveredMap.keys()) {
    if (!expectedPaths.has(actualPath)) {
      throw new OttoError(
        OTTO_ERROR_CODES.UNEXPECTED_FILE,
        `Unexpected extra file inside staged release: ${actualPath}`,
        { path: actualPath },
      );
    }
  }
}
