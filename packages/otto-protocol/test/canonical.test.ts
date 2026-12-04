import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  OTTO_ERROR_CODES,
  OttoError,
  canonicalizeJson,
  encodeDirectiveSigningPayload,
  encodeManifestSigningPayload,
  type ReleaseManifest,
  type UpdateDirective,
} from '../src/index.js';
import vectors from './vectors.json' with { type: 'json' };

describe('canonicalizeJson', () => {
  it('produces identical bytes regardless of object key order', () => {
    const a = {
      z: 1,
      a: {
        d: true,
        b: [3, { y: 'hi', x: null }, -0],
      },
      m: undefined,
    };
    const b = {
      a: {
        b: [3, { x: null, y: 'hi' }, 0],
        d: true,
      },
      z: 1,
    };

    expect(canonicalizeJson(a)).toBe(canonicalizeJson(b));
    expect(canonicalizeJson(a)).toBe('{"a":{"b":[3,{"x":null,"y":"hi"},0],"d":true},"z":1}');
  });

  it('rejects non-finite numbers and undefined array elements', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, undefined]) {
      expect(() => canonicalizeJson(bad)).toThrowError(OttoError);
      try {
        canonicalizeJson(bad);
      } catch (err) {
        expect((err as OttoError).code).toBe(OTTO_ERROR_CODES.CANONICALIZATION_FAILED);
      }
    }

    expect(() => canonicalizeJson([1, undefined])).toThrowError(OttoError);
  });
});

describe('golden Ed25519 signing vectors', () => {
  const publicKey = crypto.createPublicKey({
    key: Buffer.from(vectors.testKey.publicKeySpkiBase64, 'base64'),
    format: 'der',
    type: 'spki',
  });

  it('matches canonical manifest bytes and verifies the Ed25519 signature', () => {
    // Reorder keys deliberately to prove key-order invariance.
    const raw = vectors.manifest.input;
    const reordered: ReleaseManifest = {
      files: raw.files.map((f) => ({
        sha256: f.sha256,
        size: f.size,
        path: f.path,
      })),
      createdAt: raw.createdAt,
      entry: raw.entry,
      releaseId: raw.releaseId,
      runtimeContract: raw.runtimeContract,
      targetBuild: raw.targetBuild,
      platform: raw.platform as 'ios',
      appId: raw.appId,
      protocolVersion: 1,
    };

    expect(canonicalizeJson(reordered)).toBe(vectors.manifest.canonicalJson);
    const payload = encodeManifestSigningPayload(reordered);
    expect(Buffer.from(payload).toString('utf8')).toBe(vectors.manifest.signingPayloadUtf8);

    const valid = crypto.verify(
      null,
      payload,
      publicKey,
      Buffer.from(vectors.manifest.signatureBase64, 'base64'),
    );
    expect(valid).toBe(true);
  });

  it('matches canonical update directive bytes and verifies the Ed25519 signature', () => {
    const directive = vectors.updateDirective.input as UpdateDirective;
    expect(canonicalizeJson(directive)).toBe(vectors.updateDirective.canonicalJson);

    const payload = encodeDirectiveSigningPayload(directive);
    expect(Buffer.from(payload).toString('utf8')).toBe(vectors.updateDirective.signingPayloadUtf8);

    const valid = crypto.verify(
      null,
      payload,
      publicKey,
      Buffer.from(vectors.updateDirective.signatureBase64, 'base64'),
    );
    expect(valid).toBe(true);
  });

  it('matches canonical rollback_to_embedded directive bytes and verifies signature', () => {
    const directive = vectors.rollbackDirective.input as UpdateDirective;
    expect(canonicalizeJson(directive)).toBe(vectors.rollbackDirective.canonicalJson);

    const payload = encodeDirectiveSigningPayload(directive);
    expect(Buffer.from(payload).toString('utf8')).toBe(
      vectors.rollbackDirective.signingPayloadUtf8,
    );

    const valid = crypto.verify(
      null,
      payload,
      publicKey,
      Buffer.from(vectors.rollbackDirective.signatureBase64, 'base64'),
    );
    expect(valid).toBe(true);
  });

  it('separates manifest and directive signing domains', () => {
    const payload = encodeDirectiveSigningPayload(vectors.updateDirective.input as UpdateDirective);
    const manifestSig = Buffer.from(vectors.manifest.signatureBase64, 'base64');
    expect(crypto.verify(null, payload, publicKey, manifestSig)).toBe(false);
  });
});
