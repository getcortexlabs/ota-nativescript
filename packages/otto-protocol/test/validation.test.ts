import { describe, expect, it } from 'vitest';
import {
  OTTO_ERROR_CODES,
  OttoError,
  assertDirectiveFreshness,
  assertManifestCompatible,
  validateBootState,
  validateLifecycleEvent,
  validateRelativeBundlePath,
  validateReleaseManifest,
  validateSignatureEnvelope,
  validateSignedDirective,
  validateSignedManifest,
  validateUpdateCheckRequest,
  validateUpdateCheckResponse,
  type ReleaseManifest,
  type UpdateDirective,
} from '../src/index.js';
import vectors from './vectors.json' with { type: 'json' };

function expectOtaError(fn: () => unknown, code: string): void {
  try {
    fn();
    expect.unreachable(`Expected OttoError with code ${code}`);
  } catch (err) {
    expect(err).toBeInstanceOf(OttoError);
    expect((err as OttoError).code).toBe(code);
  }
}

describe('validateRelativeBundlePath', () => {
  it('accepts clean relative POSIX paths', () => {
    expect(validateRelativeBundlePath('bundle.js')).toBe('bundle.js');
    expect(validateRelativeBundlePath('chunks/home.0a1b.js')).toBe('chunks/home.0a1b.js');
    expect(validateRelativeBundlePath('assets/icons/logo@2x.png')).toBe('assets/icons/logo@2x.png');
  });

  it('rejects absolute, traversal, backslash, drive and control-character paths', () => {
    const badPaths = [
      '',
      '/bundle.js',
      'assets/',
      '../secret.js',
      'chunks/../../etc/passwd',
      './bundle.js',
      'chunks/./a.js',
      'chunks//a.js',
      'assets\\logo.png',
      'C:/bundle.js',
      'bundle.js\0.png',
      'bundle\n.js',
    ];

    for (const bad of badPaths) {
      expectOtaError(() => validateRelativeBundlePath(bad), OTTO_ERROR_CODES.UNSAFE_PATH);
    }
  });
});

describe('manifest and signature validation', () => {
  it('accepts valid signed manifest from golden vector', () => {
    const signed = validateSignedManifest({
      manifest: vectors.manifest.input,
      signature: {
        algorithm: 'ed25519',
        keyId: vectors.testKey.keyId,
        signature: vectors.manifest.signatureBase64,
      },
    });
    expect(signed.manifest.releaseId).toBe('ota-105');
    expect(signed.signature.keyId).toBe('test-ed25519-v1');
  });

  it('rejects duplicate paths, missing entry file, bad sha256 and unsupported protocolVersion', () => {
    const base = vectors.manifest.input;

    expectOtaError(
      () =>
        validateReleaseManifest({
          ...base,
          protocolVersion: 2,
        }),
      OTTO_ERROR_CODES.PROTOCOL_VERSION_UNSUPPORTED,
    );

    expectOtaError(
      () =>
        validateReleaseManifest({
          ...base,
          files: [...base.files, base.files[0]],
        }),
      OTTO_ERROR_CODES.MANIFEST_INVALID,
    );

    expectOtaError(
      () =>
        validateReleaseManifest({
          ...base,
          entry: 'missing.js',
        }),
      OTTO_ERROR_CODES.MANIFEST_INVALID,
    );

    expectOtaError(
      () =>
        validateReleaseManifest({
          ...base,
          files: [
            {
              path: 'bundle.js',
              size: 10,
              sha256: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
            },
          ],
        }),
      OTTO_ERROR_CODES.MANIFEST_INVALID,
    );
  });

  it('rejects malformed or non-64-byte Ed25519 signatures', () => {
    expectOtaError(
      () =>
        validateSignatureEnvelope({
          algorithm: 'rsa',
          keyId: 'k1',
          signature: vectors.manifest.signatureBase64,
        }),
      OTTO_ERROR_CODES.SIGNATURE_INVALID,
    );

    expectOtaError(
      () =>
        validateSignatureEnvelope({
          algorithm: 'ed25519',
          keyId: 'k1',
          signature: Buffer.from('too-short').toString('base64'),
        }),
      OTTO_ERROR_CODES.SIGNATURE_INVALID,
    );
  });

  it('checks compatibility fields with distinct error codes', () => {
    const manifest = validateReleaseManifest(vectors.manifest.input) as ReleaseManifest;
    const expected = {
      appId: 'com.getcortexlabs.example',
      platform: 'ios' as const,
      targetBuild: '42',
      runtimeContract: 'ios-rc-8f4e2a1b',
    };

    expect(() => assertManifestCompatible(manifest, expected)).not.toThrow();
    expectOtaError(
      () => assertManifestCompatible(manifest, { ...expected, appId: 'com.other.app' }),
      OTTO_ERROR_CODES.APP_ID_MISMATCH,
    );
    expectOtaError(
      () => assertManifestCompatible(manifest, { ...expected, platform: 'android' }),
      OTTO_ERROR_CODES.PLATFORM_MISMATCH,
    );
    expectOtaError(
      () => assertManifestCompatible(manifest, { ...expected, targetBuild: '43' }),
      OTTO_ERROR_CODES.TARGET_BUILD_MISMATCH,
    );
    expectOtaError(
      () => assertManifestCompatible(manifest, { ...expected, runtimeContract: 'ios-rc-other' }),
      OTTO_ERROR_CODES.RUNTIME_CONTRACT_MISMATCH,
    );
  });
});

describe('check request, directive freshness and rollback semantics', () => {
  it('validates update check requests and responses', () => {
    const req = validateUpdateCheckRequest({
      protocolVersion: 1,
      appId: 'com.getcortexlabs.example',
      platform: 'ios',
      binaryVersion: '1.0.0',
      targetBuild: '42',
      runtimeContract: 'ios-rc-8f4e2a1b',
      channel: 'production',
      currentReleaseId: null,
      currentDirectiveSeq: 0,
    });
    expect(req.currentReleaseId).toBeNull();

    const noneRes = validateUpdateCheckResponse({ protocolVersion: 1, status: 'none' });
    expect(noneRes.status).toBe('none');

    const updateRes = validateUpdateCheckResponse({
      protocolVersion: 1,
      status: 'directive',
      signedDirective: {
        directive: vectors.updateDirective.input,
        signature: {
          algorithm: 'ed25519',
          keyId: vectors.testKey.keyId,
          signature: vectors.updateDirective.signatureBase64,
        },
      },
    });
    expect(updateRes.status).toBe('directive');
  });

  it('allows rolling back to an older releaseId via a newer directiveSeq while rejecting replays', () => {
    // Device currently runs ota-105 applied at directiveSeq 12.
    // Server rolls back to ota-104 using a newer directiveSeq 13.
    const rollbackToOlder = validateSignedDirective({
      directive: vectors.updateDirective.input,
      signature: {
        algorithm: 'ed25519',
        keyId: vectors.testKey.keyId,
        signature: vectors.updateDirective.signatureBase64,
      },
    }).directive;

    expect(rollbackToOlder.action).toBe('update');
    if (rollbackToOlder.action === 'update') {
      expect(rollbackToOlder.releaseId).toBe('ota-104');
    }
    expect(() => assertDirectiveFreshness(rollbackToOlder, 12)).not.toThrow();

    // Replaying directiveSeq 13 (or an older directiveSeq) is rejected.
    expectOtaError(
      () => assertDirectiveFreshness(rollbackToOlder, 13),
      OTTO_ERROR_CODES.DIRECTIVE_REPLAY,
    );
    expectOtaError(
      () => assertDirectiveFreshness(rollbackToOlder, 15),
      OTTO_ERROR_CODES.DIRECTIVE_REPLAY,
    );

    // Explicit rollback_to_embedded uses an even higher directiveSeq 14.
    const toEmbedded = vectors.rollbackDirective.input as UpdateDirective;
    expect(() => assertDirectiveFreshness(toEmbedded, 13)).not.toThrow();
  });
});

describe('boot state and lifecycle events', () => {
  it('validates persisted boot state', () => {
    const state = validateBootState({
      schemaVersion: 1,
      binary: {
        binaryVersion: '1.0.0',
        targetBuild: '42',
        runtimeContract: 'ios-rc-8f4e2a1b',
      },
      confirmedReleaseId: 'ota-104',
      stagedReleaseId: 'ota-105',
      pendingLaunch: {
        releaseId: 'ota-105',
        attempts: 1,
        startedAt: '2026-12-01T12:15:00Z',
      },
      maxLaunchAttempts: 2,
      lastDirectiveSeq: 12,
      failedReleaseIds: ['ota-103'],
      lastRecovery: {
        failedReleaseId: 'ota-103',
        recoveredTo: 'ota',
        recoveredReleaseId: 'ota-102',
        attempts: 2,
        recoveredAt: '2026-11-30T10:00:00Z',
      },
    });
    expect(state.pendingLaunch?.attempts).toBe(1);
    expect(state.failedReleaseIds).toEqual(['ota-103']);
  });

  it('validates all five lifecycle event variants', () => {
    const base = {
      protocolVersion: 1,
      timestamp: '2026-12-01T12:20:00Z',
      appId: 'com.getcortexlabs.example',
      platform: 'android',
      binaryVersion: '1.0.0',
      targetBuild: '42',
      runtimeContract: 'android-rc-11aa22bb',
      channel: 'staging',
    };

    expect(
      validateLifecycleEvent({
        ...base,
        type: 'download_completed',
        releaseId: 'ota-105',
        bytesDownloaded: 123456,
        fileCount: 4,
        durationMs: 412,
      }).type,
    ).toBe('download_completed');

    expect(
      validateLifecycleEvent({
        ...base,
        type: 'validation_failed',
        releaseId: 'ota-105',
        errorCode: OTTO_ERROR_CODES.SIGNATURE_INVALID,
        message: 'Ed25519 signature check failed',
      }).type,
    ).toBe('validation_failed');

    expect(
      validateLifecycleEvent({
        ...base,
        type: 'staged',
        releaseId: 'ota-105',
        directiveId: 'dir-0013',
        directiveSeq: 13,
      }).type,
    ).toBe('staged');

    expect(
      validateLifecycleEvent({
        ...base,
        type: 'startup_confirmed',
        source: 'ota',
        releaseId: 'ota-105',
        attempts: 1,
      }).type,
    ).toBe('startup_confirmed');

    expect(
      validateLifecycleEvent({
        ...base,
        type: 'recovered_fallback',
        failedReleaseId: 'ota-105',
        recoveredTo: 'embedded',
        recoveredReleaseId: null,
        attempts: 2,
      }).type,
    ).toBe('recovered_fallback');

    expectOtaError(
      () =>
        validateLifecycleEvent({
          ...base,
          type: 'validation_failed',
          releaseId: 'ota-105',
          errorCode: 'NOT_A_REAL_CODE',
          message: 'bad',
        }),
      OTTO_ERROR_CODES.EVENT_INVALID,
    );
  });
});

describe('optional installation observation fields', () => {
  const request = {
    protocolVersion: 1,
    appId: 'com.example.app',
    platform: 'ios',
    binaryVersion: '1',
    targetBuild: '42',
    runtimeContract: 'ios-v1',
    channel: 'beta',
    currentReleaseId: null,
    currentDirectiveSeq: 0,
  };
  it('preserves legacy payloads without inventing observation data', () => {
    expect(validateUpdateCheckRequest(request)).toEqual(request);
  });
  it('retains identity, precise timestamps and nullable boot references', () => {
    const observed = {
      ...request,
      installId: 'random-local-id',
      timestamp: '2026-12-03T00:00:00.123Z',
      confirmedReleaseId: 'good',
      stagedReleaseId: null,
    };
    expect(validateUpdateCheckRequest(observed)).toEqual(observed);
    const event = {
      ...request,
      type: 'recovered_fallback',
      timestamp: '2026-12-03T00:01:00Z',
      recoveredAt: observed.timestamp,
      installId: observed.installId,
      failedReleaseId: 'bad',
      recoveredTo: 'embedded',
      recoveredReleaseId: null,
      attempts: 1,
    };
    expect(validateLifecycleEvent(event)).toMatchObject({
      installId: observed.installId,
      recoveredAt: observed.timestamp,
    });
  });
  it('rejects malformed timestamps and release references', () => {
    expect(() => validateUpdateCheckRequest({ ...request, timestamp: 'yesterday' })).toThrow();
    expect(() => validateUpdateCheckRequest({ ...request, stagedReleaseId: '../bad' })).toThrow();
    expect(() =>
      validateLifecycleEvent({
        ...request,
        type: 'startup_confirmed',
        releaseId: null,
        source: 'embedded',
        attempts: 0,
        timestamp: '2026-12-03T00:00:00Z',
        installId: '',
      }),
    ).toThrow();
  });
});
