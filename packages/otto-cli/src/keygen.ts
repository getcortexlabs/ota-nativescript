import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface GenerateKeypairOptions {
  keyId: string;
  outDir: string;
  force?: boolean;
}

export interface GeneratedKeypairResult {
  keyId: string;
  privateKeyPath: string;
  publicKeyRawBase64: string;
  publicKeyPemPath: string;
}

const APP_SOURCE_SEGMENTS = new Set(['src', 'app', 'App_Resources', 'platforms']);

function isInsideAppSourceDir(outDir: string): boolean {
  const parts = path.resolve(outDir).split(path.sep);
  return parts.some((segment) => APP_SOURCE_SEGMENTS.has(segment));
}

export function generateEd25519Keypair(options: GenerateKeypairOptions): GeneratedKeypairResult {
  const keyId = options.keyId.trim();
  if (!keyId || !/^[A-Za-z0-9._-]+$/.test(keyId)) {
    throw new Error(
      `Invalid keyId "${options.keyId}": use alphanumeric, '.', '_' or '-' characters`,
    );
  }

  const outDir = path.resolve(options.outDir);
  if (!options.force && isInsideAppSourceDir(outDir)) {
    throw new Error(
      `Refusing to write private signing key inside app source path "${outDir}". Choose an out-of-tree directory (e.g. ~/.otto-keys) or pass --force.`,
    );
  }

  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const privatePem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const publicPem = publicKey.export({ format: 'pem', type: 'spki' }).toString();
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' });
  const rawPublicKey = spkiDer.subarray(spkiDer.length - 32);
  const publicKeyRawBase64 = rawPublicKey.toString('base64');

  fs.mkdirSync(outDir, { recursive: true });
  const privateKeyPath = path.join(outDir, `${keyId}.private.pem`);
  const publicKeyPemPath = path.join(outDir, `${keyId}.public.pem`);

  if (!options.force && (fs.existsSync(privateKeyPath) || fs.existsSync(publicKeyPemPath))) {
    throw new Error(
      `Key files for "${keyId}" already exist in ${outDir}. Use a new --key-id or pass --force to overwrite.`,
    );
  }

  fs.writeFileSync(privateKeyPath, privatePem, { encoding: 'utf8', mode: 0o600 });
  fs.writeFileSync(publicKeyPemPath, publicPem, { encoding: 'utf8', mode: 0o644 });

  return {
    keyId,
    privateKeyPath,
    publicKeyRawBase64,
    publicKeyPemPath,
  };
}

export function loadEd25519PrivateKey(pemPath: string): crypto.KeyObject {
  const pem = fs.readFileSync(pemPath, 'utf8');
  const key = crypto.createPrivateKey(pem);
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error(`Expected Ed25519 private key in ${pemPath} (got ${key.asymmetricKeyType})`);
  }
  return key;
}

const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export function loadEd25519PublicKey(keyInput: string): crypto.KeyObject {
  const trimmed = keyInput.trim();
  if (trimmed.includes('BEGIN PUBLIC KEY')) {
    return crypto.createPublicKey(trimmed);
  }
  if (fs.existsSync(trimmed) && fs.statSync(trimmed).isFile()) {
    const content = fs.readFileSync(trimmed, 'utf8').trim();
    if (content.includes('BEGIN PUBLIC KEY')) {
      return crypto.createPublicKey(content);
    }
    return loadEd25519PublicKey(content);
  }
  const raw = Buffer.from(trimmed, 'base64');
  if (raw.length !== 32) {
    throw new Error(
      `Expected 32-byte raw base64 Ed25519 public key or PEM file (got ${raw.length} bytes)`,
    );
  }
  return crypto.createPublicKey({
    key: Buffer.concat([SPKI_ED25519_PREFIX, raw]),
    format: 'der',
    type: 'spki',
  });
}
