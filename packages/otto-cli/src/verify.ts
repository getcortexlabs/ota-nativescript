import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  OTTO_ERROR_CODES,
  OttoError,
  assertManifestCompatible,
  encodeManifestSigningPayload,
  validateSignedManifest,
  type Platform,
  type ReleaseManifest,
  type SignedManifest,
} from '@getcortexlabs/otto-protocol';
import type { RuntimeFingerprint } from './fingerprint.js';
import { loadEd25519PublicKey } from './keygen.js';

export interface VerifyPackedBundleOptions {
  bundleDir: string;
  publicKey?: string;
  configPath?: string;
  expectedKeyId?: string;
  baselinePath?: string;
  appId?: string;
  platform?: Platform;
  targetBuild?: string;
  runtimeContract?: string;
}

export interface VerifyPackedBundleResult {
  valid: true;
  manifest: ReleaseManifest;
  keyId: string;
  fileCount: number;
  totalBytes: number;
}

function walkFilesAudit(
  dir: string,
  prefix = '',
): Array<{ relPath: string; fullPath: string; size: number; isSymlink: boolean }> {
  if (!fs.existsSync(dir)) return [];
  const results: Array<{ relPath: string; fullPath: string; size: number; isSymlink: boolean }> =
    [];
  for (const name of fs.readdirSync(dir).sort()) {
    const fullPath = path.join(dir, name);
    const relPath = prefix ? `${prefix}/${name}` : name;
    const st = fs.lstatSync(fullPath);
    if (st.isSymbolicLink()) {
      results.push({ relPath, fullPath, size: 0, isSymlink: true });
    } else if (st.isDirectory()) {
      results.push(...walkFilesAudit(fullPath, relPath));
    } else if (st.isFile()) {
      results.push({ relPath, fullPath, size: st.size, isSymlink: false });
    }
  }
  return results;
}

function resolvePublicKeyFromConfig(configPath: string, keyId: string): string {
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Record<string, unknown>;
  const keys = raw.publicKeys as Record<string, unknown> | undefined;
  const found = keys?.[keyId];
  if (typeof found !== 'string' || found.trim().length === 0) {
    throw new OttoError(
      OTTO_ERROR_CODES.UNKNOWN_KEY_ID,
      `Key "${keyId}" not found in ${configPath}`,
      { keyId },
    );
  }
  return found;
}

export function verifyPackedBundle(options: VerifyPackedBundleOptions): VerifyPackedBundleResult {
  const bundleDir = path.resolve(options.bundleDir);
  const manifestPath = path.join(bundleDir, 'manifest.json');
  const filesDir = path.join(bundleDir, 'files');

  if (!fs.existsSync(manifestPath)) {
    throw new OttoError(
      OTTO_ERROR_CODES.MANIFEST_INVALID,
      `Missing manifest.json in packed bundle directory: ${bundleDir}`,
    );
  }

  const rawManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const signed: SignedManifest = validateSignedManifest(rawManifest);
  const { manifest, signature } = signed;

  if (options.expectedKeyId && signature.keyId !== options.expectedKeyId) {
    throw new OttoError(
      OTTO_ERROR_CODES.UNKNOWN_KEY_ID,
      `Manifest signed by keyId "${signature.keyId}", expected "${options.expectedKeyId}"`,
    );
  }

  let publicKeyInput = options.publicKey;
  if (!publicKeyInput && options.configPath) {
    publicKeyInput = resolvePublicKeyFromConfig(path.resolve(options.configPath), signature.keyId);
  }
  if (!publicKeyInput) {
    throw new OttoError(
      OTTO_ERROR_CODES.CONFIG_INVALID,
      'Provide --public-key (base64 or PEM file) or --config (otto.config.json) to verify signature',
    );
  }

  const publicKey = loadEd25519PublicKey(publicKeyInput);
  const payloadBytes = encodeManifestSigningPayload(manifest);
  const sigBytes = Buffer.from(signature.signature, 'base64');
  const signatureOk = crypto.verify(null, payloadBytes, publicKey, sigBytes);
  if (!signatureOk) {
    throw new OttoError(
      OTTO_ERROR_CODES.SIGNATURE_INVALID,
      `Ed25519 signature verification failed for release "${manifest.releaseId}"`,
    );
  }

  // Optional compatibility checks against baseline and/or explicit flags.
  let expectedPlatform = options.platform;
  let expectedTargetBuild = options.targetBuild;
  let expectedRuntimeContract = options.runtimeContract;

  if (options.baselinePath) {
    const baseline = JSON.parse(
      fs.readFileSync(path.resolve(options.baselinePath), 'utf8'),
    ) as RuntimeFingerprint;
    expectedPlatform = expectedPlatform ?? baseline.platform;
    expectedTargetBuild = expectedTargetBuild ?? baseline.targetBuild ?? undefined;
    expectedRuntimeContract = expectedRuntimeContract ?? baseline.runtimeContract;
  }

  assertManifestCompatible(manifest, {
    appId: options.appId ?? manifest.appId,
    platform: expectedPlatform ?? manifest.platform,
    targetBuild: expectedTargetBuild ?? manifest.targetBuild,
    runtimeContract: expectedRuntimeContract ?? manifest.runtimeContract,
  });

  // Full directory inventory audit over files/.
  const discovered = walkFilesAudit(filesDir);
  const byPath = new Map<string, { fullPath: string; size: number }>();

  for (const item of discovered) {
    if (item.isSymlink) {
      throw new OttoError(
        OTTO_ERROR_CODES.UNSAFE_PATH,
        `Refusing symbolic link inside packed bundle: ${item.relPath}`,
      );
    }
    byPath.set(item.relPath, { fullPath: item.fullPath, size: item.size });
  }

  const expectedPaths = new Set<string>();
  let totalBytes = 0;

  for (const expected of manifest.files) {
    expectedPaths.add(expected.path);
    const actual = byPath.get(expected.path);
    if (!actual) {
      throw new OttoError(
        OTTO_ERROR_CODES.MISSING_FILE,
        `Missing file declared in manifest: ${expected.path}`,
      );
    }
    if (actual.size !== expected.size) {
      throw new OttoError(
        OTTO_ERROR_CODES.SIZE_MISMATCH,
        `Byte size mismatch for "${expected.path}" (expected ${expected.size}, got ${actual.size})`,
      );
    }
    const actualSha = crypto
      .createHash('sha256')
      .update(fs.readFileSync(actual.fullPath))
      .digest('hex');
    if (actualSha !== expected.sha256) {
      throw new OttoError(
        OTTO_ERROR_CODES.HASH_MISMATCH,
        `SHA-256 mismatch for "${expected.path}"`,
      );
    }
    totalBytes += actual.size;
  }

  for (const actualPath of byPath.keys()) {
    if (!expectedPaths.has(actualPath)) {
      throw new OttoError(
        OTTO_ERROR_CODES.UNEXPECTED_FILE,
        `Unexpected extra file inside packed bundle: ${actualPath}`,
      );
    }
  }

  return {
    valid: true,
    manifest,
    keyId: signature.keyId,
    fileCount: manifest.files.length,
    totalBytes,
  };
}
