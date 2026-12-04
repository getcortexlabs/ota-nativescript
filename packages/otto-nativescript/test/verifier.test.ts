import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  OTTO_ERROR_CODES,
  OttoError,
  encodeDirectiveSigningPayload,
  encodeManifestSigningPayload,
  verifySignedDirectivePayload,
  verifySignedManifestPayload,
  verifyStagedBundleDirectory,
  type OttoCryptoProvider,
  type OttoStorageProvider,
  type ReleaseManifest,
  type UpdateDirective,
} from '../src/index.js';
import vectors from '../../otto-protocol/test/vectors.json' with { type: 'json' };

const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function createNodeCryptoProvider(): OttoCryptoProvider {
  return {
    verifyEd25519(publicKeyBase64, signatureBase64, messageBytes) {
      const raw = Buffer.from(publicKeyBase64, 'base64');
      if (raw.length !== 32) return false;
      const pubKey = crypto.createPublicKey({
        key: Buffer.concat([SPKI_ED25519_PREFIX, raw]),
        format: 'der',
        type: 'spki',
      });
      return crypto.verify(null, messageBytes, pubKey, Buffer.from(signatureBase64, 'base64'));
    },
    sha256File(filePath) {
      return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
    },
  };
}

function createNodeStorageProvider(root: string): OttoStorageProvider {
  const walk = (
    dir: string,
    prefix = '',
  ): Array<{ path: string; size: number; isSymlink: boolean }> => {
    const out: Array<{ path: string; size: number; isSymlink: boolean }> = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      const rel = prefix ? `${prefix}/${entry}` : entry;
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) {
        out.push({ path: rel, size: 0, isSymlink: true });
      } else if (st.isDirectory()) {
        out.push(...walk(full, rel));
      } else {
        out.push({ path: rel, size: st.size, isSymlink: false });
      }
    }
    return out;
  };

  return {
    getOtaRootPath: () => root,
    readStateJson: () => '',
    writeStateJsonAtomic: () => true,
    inspectDirectory: (dir) => walk(dir),
    moveDirectoryAtomic: (src, dst) => {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.renameSync(src, dst);
      return true;
    },
    removePath: (p) => {
      fs.rmSync(p, { recursive: true, force: true });
      return true;
    },
    listDirectories: (dir) =>
      fs.existsSync(dir)
        ? fs
            .readdirSync(dir, { withFileTypes: true })
            .filter((e) => e.isDirectory())
            .map((e) => e.name)
        : [],
  };
}

function expectOtaError(fn: () => unknown, code: string): void {
  try {
    fn();
    expect.unreachable(`Expected OttoError ${code}`);
  } catch (err) {
    expect(err).toBeInstanceOf(OttoError);
    expect((err as OttoError).code).toBe(code);
  }
}

describe('three-part client verification (#7)', () => {
  const tempDirs: string[] = [];
  const nodeCrypto = createNodeCryptoProvider();
  const trustedKeys = {
    [vectors.testKey.keyId]: vectors.testKey.publicKeyRawBase64,
  };
  const expectedContract = {
    appId: 'com.getcortexlabs.example',
    platform: 'ios' as const,
    targetBuild: '42',
    runtimeContract: 'ios-rc-8f4e2a1b',
  };

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('verifies golden Ed25519 manifest and directive vectors and supports multiple key IDs', () => {
    const secondKeyPair = crypto.generateKeyPairSync('ed25519');
    const spki = secondKeyPair.publicKey.export({ format: 'der', type: 'spki' });
    const rawSecondPub = spki.subarray(spki.length - 32).toString('base64');
    const rotatedKeys = {
      ...trustedKeys,
      'rotated-key-2': rawSecondPub,
    };

    const manifest = verifySignedManifestPayload(
      {
        manifest: vectors.manifest.input,
        signature: {
          algorithm: 'ed25519',
          keyId: vectors.testKey.keyId,
          signature: vectors.manifest.signatureBase64,
        },
      },
      expectedContract,
      rotatedKeys,
      nodeCrypto,
      'ota-105',
    );
    expect(manifest.releaseId).toBe('ota-105');

    // Sign a directive with the second rotated key and verify it passes.
    const directive = vectors.updateDirective.input as UpdateDirective;
    const sig2 = crypto
      .sign(null, encodeDirectiveSigningPayload(directive), secondKeyPair.privateKey)
      .toString('base64');

    const verifiedDir = verifySignedDirectivePayload(
      {
        directive,
        signature: { algorithm: 'ed25519', keyId: 'rotated-key-2', signature: sig2 },
      },
      { ...expectedContract, channel: 'production' },
      12,
      rotatedKeys,
      nodeCrypto,
    );
    expect(verifiedDir.directiveSeq).toBe(13);
  });

  it('rejects tampered manifests, unknown keyIds, mismatched contracts and replayed directives', () => {
    const signedManifest = {
      manifest: vectors.manifest.input,
      signature: {
        algorithm: 'ed25519' as const,
        keyId: vectors.testKey.keyId,
        signature: vectors.manifest.signatureBase64,
      },
    };

    // Unknown keyId
    expectOtaError(
      () =>
        verifySignedManifestPayload(
          { ...signedManifest, signature: { ...signedManifest.signature, keyId: 'unknown-key' } },
          expectedContract,
          trustedKeys,
          nodeCrypto,
        ),
      OTTO_ERROR_CODES.UNKNOWN_KEY_ID,
    );

    // Tampered manifest field (keeps valid contract, breaks signature)
    expectOtaError(
      () =>
        verifySignedManifestPayload(
          {
            ...signedManifest,
            manifest: { ...signedManifest.manifest, releaseId: 'ota-999' },
          },
          expectedContract,
          trustedKeys,
          nodeCrypto,
        ),
      OTTO_ERROR_CODES.SIGNATURE_INVALID,
    );

    // Mismatched runtimeContract
    expectOtaError(
      () =>
        verifySignedManifestPayload(
          signedManifest,
          { ...expectedContract, runtimeContract: 'ios-rc-other' },
          trustedKeys,
          nodeCrypto,
        ),
      OTTO_ERROR_CODES.RUNTIME_CONTRACT_MISMATCH,
    );

    // Mismatched expected releaseId from directive
    expectOtaError(
      () =>
        verifySignedManifestPayload(
          signedManifest,
          expectedContract,
          trustedKeys,
          nodeCrypto,
          'ota-104',
        ),
      OTTO_ERROR_CODES.DIRECTIVE_RELEASE_MISMATCH,
    );

    // Replayed directiveSeq
    expectOtaError(
      () =>
        verifySignedDirectivePayload(
          {
            directive: vectors.updateDirective.input,
            signature: {
              algorithm: 'ed25519',
              keyId: vectors.testKey.keyId,
              signature: vectors.updateDirective.signatureBase64,
            },
          },
          { ...expectedContract, channel: 'production' },
          13,
          trustedKeys,
          nodeCrypto,
        ),
      OTTO_ERROR_CODES.DIRECTIVE_REPLAY,
    );
  });

  it('verifies staged directory inventory and rejects missing, tampered, resized, extra or symlink files', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-verify-'));
    tempDirs.push(root);
    const appDir = path.join(root, 'app');
    fs.mkdirSync(path.join(appDir, 'assets'), { recursive: true });

    const bundleContent = Buffer.from('export const v = 2;\n');
    const pkgContent = Buffer.from('{"main":"bundle.mjs"}\n');
    const assetContent = Buffer.from('PNG_BYTES_1234');

    fs.writeFileSync(path.join(appDir, 'bundle.mjs'), bundleContent);
    fs.writeFileSync(path.join(appDir, 'package.json'), pkgContent);
    fs.writeFileSync(path.join(appDir, 'assets/logo.png'), assetContent);

    const sha = (buf: Buffer) => crypto.createHash('sha256').update(buf).digest('hex');
    const manifest: ReleaseManifest = {
      protocolVersion: 1,
      ...expectedContract,
      releaseId: 'ota-200',
      entry: 'bundle.mjs',
      createdAt: '2026-12-03T00:00:00Z',
      files: [
        { path: 'assets/logo.png', size: assetContent.length, sha256: sha(assetContent) },
        { path: 'bundle.mjs', size: bundleContent.length, sha256: sha(bundleContent) },
        { path: 'package.json', size: pkgContent.length, sha256: sha(pkgContent) },
      ],
    };

    // Ensure signing payload encodes cleanly for this manifest too.
    expect(encodeManifestSigningPayload(manifest).byteLength).toBeGreaterThan(0);

    const storage = createNodeStorageProvider(root);
    expect(() => verifyStagedBundleDirectory(appDir, manifest, storage, nodeCrypto)).not.toThrow();

    // 1. Tamper 1 byte (same size) -> HASH_MISMATCH
    fs.writeFileSync(path.join(appDir, 'bundle.mjs'), Buffer.from('export const v = 9;\n'));
    expectOtaError(
      () => verifyStagedBundleDirectory(appDir, manifest, storage, nodeCrypto),
      OTTO_ERROR_CODES.HASH_MISMATCH,
    );

    // 2. Wrong byte size -> SIZE_MISMATCH
    fs.writeFileSync(path.join(appDir, 'bundle.mjs'), Buffer.from('short'));
    expectOtaError(
      () => verifyStagedBundleDirectory(appDir, manifest, storage, nodeCrypto),
      OTTO_ERROR_CODES.SIZE_MISMATCH,
    );
    fs.writeFileSync(path.join(appDir, 'bundle.mjs'), bundleContent);

    // 3. Extra unexpected file -> UNEXPECTED_FILE
    fs.writeFileSync(path.join(appDir, 'evil.mjs'), Buffer.from('alert(1)'));
    expectOtaError(
      () => verifyStagedBundleDirectory(appDir, manifest, storage, nodeCrypto),
      OTTO_ERROR_CODES.UNEXPECTED_FILE,
    );
    fs.rmSync(path.join(appDir, 'evil.mjs'));

    // 4. Symbolic link inside staged bundle -> UNSAFE_PATH
    fs.symlinkSync('/etc/hosts', path.join(appDir, 'link.txt'));
    expectOtaError(
      () => verifyStagedBundleDirectory(appDir, manifest, storage, nodeCrypto),
      OTTO_ERROR_CODES.UNSAFE_PATH,
    );
    fs.rmSync(path.join(appDir, 'link.txt'));

    // 5. Missing declared file -> MISSING_FILE
    fs.rmSync(path.join(appDir, 'assets/logo.png'));
    expectOtaError(
      () => verifyStagedBundleDirectory(appDir, manifest, storage, nodeCrypto),
      OTTO_ERROR_CODES.MISSING_FILE,
    );
  });
});
