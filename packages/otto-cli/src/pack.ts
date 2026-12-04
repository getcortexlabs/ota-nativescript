import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  OTTO_ERROR_CODES,
  OttoError,
  PROTOCOL_VERSION,
  encodeManifestSigningPayload,
  validateRelativeBundlePath,
  validateReleaseManifest,
  type ManifestFileEntry,
  type Platform,
  type ReleaseManifest,
  type SignedManifest,
} from '@getcortexlabs/otto-protocol';
import {
  computeRuntimeFingerprint,
  detectAndroidV8SnapshotConfig,
  diffRuntimeFingerprints,
  formatFingerprintDiff,
  type RuntimeFingerprint,
} from './fingerprint.js';
import { loadEd25519PrivateKey } from './keygen.js';

const FORBIDDEN_BINARY_EXTENSIONS = new Set([
  '.dex',
  '.jar',
  '.aar',
  '.so',
  '.dylib',
  '.apk',
  '.aab',
  '.ipa',
  '.class',
  '.o',
  '.a',
  '.blob',
  '.xcframework',
  '.framework',
  '.storyboardc',
  '.nib',
  '.car',
]);

const FORBIDDEN_BINARY_FILENAMES = new Set([
  'AndroidManifest.xml',
  'Info.plist',
  'treeNodeStream.dat',
  'treeStringsStream.dat',
  'treeValueStream.dat',
  'TNSSnapshot.blob',
  'snapshot.blob',
]);

const SKIPPED_OS_FILES = new Set(['.DS_Store', 'Thumbs.db']);

export interface PackBundleOptions {
  platform: Platform;
  releaseId: string;
  outDir: string;
  privateKeyPath: string;
  keyId: string;
  projectDir?: string;
  bundleDir?: string;
  baselinePath?: string;
  appId?: string;
  targetBuild?: string;
  runtimeContract?: string;
  allowDrift?: boolean;
  allowSnapshot?: boolean;
  now?: () => string;
}

export interface PackBundleResult {
  outDir: string;
  manifestPath: string;
  filesDir: string;
  signedManifest: SignedManifest;
  totalBytes: number;
  fileCount: number;
}

export function isForbiddenNativeBinaryAsset(relativePath: string): boolean {
  const base = path.posix.basename(relativePath);
  if (FORBIDDEN_BINARY_FILENAMES.has(base)) return true;
  if (/^metadata-[A-Za-z0-9_]+\.bin$/.test(base)) return true;
  for (const segment of relativePath.split('/')) {
    const ext = path.posix.extname(segment).toLowerCase();
    if (FORBIDDEN_BINARY_EXTENSIONS.has(ext)) {
      return true;
    }
  }
  return false;
}

function findPreparedBundleDir(projectDir: string, platform: Platform): string {
  if (platform === 'android') {
    const candidate = path.join(
      projectDir,
      'platforms',
      'android',
      'app',
      'src',
      'main',
      'assets',
      'app',
    );
    if (fs.existsSync(candidate)) return candidate;
    const viteFallback = path.join(projectDir, '.ns-vite-build', 'android');
    if (fs.existsSync(path.join(viteFallback, 'package.json'))) return viteFallback;
    throw new Error(
      `Could not find prepared Android bundle at ${candidate} (or ${viteFallback}). Run "ns prepare android --release" or pass --bundle-dir.`,
    );
  }

  const iosDir = path.join(projectDir, 'platforms', 'ios');
  if (fs.existsSync(iosDir)) {
    for (const entry of fs.readdirSync(iosDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const appDir = path.join(iosDir, entry.name, 'app');
      if (fs.existsSync(path.join(appDir, 'package.json'))) {
        return appDir;
      }
    }
  }
  const viteFallback = path.join(projectDir, '.ns-vite-build', 'ios');
  if (fs.existsSync(path.join(viteFallback, 'package.json'))) return viteFallback;
  throw new Error(
    `Could not find prepared iOS bundle under ${iosDir} (or ${viteFallback}). Run "ns prepare ios --release" or pass --bundle-dir.`,
  );
}

function resolveEntryFile(bundleDir: string, fileSet: Set<string>): string {
  const pkgPath = path.join(bundleDir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    throw new OttoError(
      OTTO_ERROR_CODES.MANIFEST_INVALID,
      `Bundle directory is missing package.json: ${bundleDir}`,
    );
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as Record<string, unknown>;
  } catch {
    throw new OttoError(OTTO_ERROR_CODES.MANIFEST_INVALID, `Invalid JSON in ${pkgPath}`);
  }

  const mainRaw = typeof parsed.main === 'string' ? parsed.main.trim() : '';
  if (!mainRaw) {
    throw new OttoError(
      OTTO_ERROR_CODES.MANIFEST_INVALID,
      `Bundle package.json must declare a non-empty "main" entry`,
    );
  }

  const normalizedMain = mainRaw.replace(/^\.\//, '');
  const candidates = [
    normalizedMain,
    `${normalizedMain}.mjs`,
    `${normalizedMain}.js`,
    `${normalizedMain}.cjs`,
  ];
  for (const candidate of candidates) {
    if (fileSet.has(candidate)) {
      return candidate;
    }
  }

  throw new OttoError(
    OTTO_ERROR_CODES.MISSING_FILE,
    `Entry file for main="${mainRaw}" not found in bundle directory (checked ${candidates.join(', ')})`,
  );
}

function collectBundleFiles(
  rootDir: string,
  prefix = '',
): Array<{ relPath: string; fullPath: string; size: number; sha256: string }> {
  const results: Array<{ relPath: string; fullPath: string; size: number; sha256: string }> = [];
  const entries = fs.readdirSync(rootDir).sort();

  for (const name of entries) {
    if (SKIPPED_OS_FILES.has(name)) continue;
    const fullPath = path.join(rootDir, name);
    const relPath = prefix ? `${prefix}/${name}` : name;
    const stat = fs.lstatSync(fullPath);

    if (stat.isSymbolicLink()) {
      throw new OttoError(
        OTTO_ERROR_CODES.UNSAFE_PATH,
        `Refusing symbolic link inside bundle directory: ${relPath}`,
      );
    }

    if (isForbiddenNativeBinaryAsset(relPath)) {
      throw new OttoError(
        OTTO_ERROR_CODES.MANIFEST_INVALID,
        `Refusing compiled native binary artifact in OTA bundle: ${relPath}`,
        { path: relPath },
      );
    }

    if (stat.isDirectory()) {
      results.push(...collectBundleFiles(fullPath, relPath));
    } else if (stat.isFile()) {
      validateRelativeBundlePath(relPath);
      const data = fs.readFileSync(fullPath);
      results.push({
        relPath,
        fullPath,
        size: data.length,
        sha256: crypto.createHash('sha256').update(data).digest('hex'),
      });
    }
  }

  return results;
}

function readOttoConfigDefaults(
  projectDir: string | undefined,
  platform: Platform,
): { appId?: string; runtimeContract?: string } {
  if (!projectDir) return {};
  const cfgPath = path.join(projectDir, 'otto.config.json');
  if (!fs.existsSync(cfgPath)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Record<string, unknown>;
    const platOverrides =
      raw.platforms && typeof raw.platforms === 'object'
        ? ((raw.platforms as Record<string, unknown>)[platform] as
            Record<string, unknown> | undefined)
        : undefined;
    const merged = { ...raw, ...(platOverrides ?? {}) };
    return {
      appId: typeof merged.appId === 'string' ? merged.appId : undefined,
      runtimeContract:
        typeof merged.runtimeContract === 'string' ? merged.runtimeContract : undefined,
    };
  } catch {
    return {};
  }
}

export function packOttoBundle(options: PackBundleOptions): PackBundleResult {
  const projectDir = options.projectDir ? path.resolve(options.projectDir) : undefined;
  const bundleDir = options.bundleDir
    ? path.resolve(options.bundleDir)
    : projectDir
      ? findPreparedBundleDir(projectDir, options.platform)
      : (() => {
          throw new Error('Either --bundle-dir or --project must be specified');
        })();

  if (!fs.existsSync(bundleDir) || !fs.statSync(bundleDir).isDirectory()) {
    throw new Error(`Bundle directory does not exist: ${bundleDir}`);
  }

  // Refuse Android V8 heap snapshot builds unless explicitly overridden (#16).
  if (options.platform === 'android' && !options.allowSnapshot) {
    const snapshotInfo = detectAndroidV8SnapshotConfig({ projectDir, bundleDir });
    if (snapshotInfo.detected) {
      const reasons = [...snapshotInfo.artifacts, ...snapshotInfo.configSignals];
      throw new OttoError(
        OTTO_ERROR_CODES.CONFIG_INVALID,
        `Detected Android V8 heap snapshot artifacts or configuration (${reasons.join(', ')}). Embedded V8 snapshots bake pre-initialized JS module state into the native binary and conflict with OTA bundles (@nativescript/android 9.x replaced V8 heap snapshots with android.codeCache: true). Remove the V8 snapshot configuration/artifacts and rebuild the Android binary without --env.snapshot, or pass --allow-snapshot only if your custom runtime bypasses snapshot loading when OTA is active.`,
        {
          artifacts: snapshotInfo.artifacts,
          configSignals: snapshotInfo.configSignals,
        },
      );
    }
  }

  // Load and check baseline fingerprint if provided.
  let baseline: RuntimeFingerprint | null = null;
  if (options.baselinePath) {
    const absBaseline = path.resolve(options.baselinePath);
    baseline = JSON.parse(fs.readFileSync(absBaseline, 'utf8')) as RuntimeFingerprint;
    if (baseline.platform !== options.platform) {
      throw new OttoError(
        OTTO_ERROR_CODES.PLATFORM_MISMATCH,
        `Baseline platform "${baseline.platform}" does not match --platform "${options.platform}"`,
      );
    }

    if (projectDir) {
      const current = computeRuntimeFingerprint({
        projectDir,
        platform: options.platform,
        bundleDir,
      });
      const diff = diffRuntimeFingerprints(baseline, current);
      if (!diff.compatible && !options.allowDrift) {
        throw new OttoError(
          OTTO_ERROR_CODES.RUNTIME_CONTRACT_MISMATCH,
          formatFingerprintDiff(diff),
          {
            diff,
          },
        );
      }
    }
  }

  const cfgDefaults = readOttoConfigDefaults(projectDir, options.platform);
  const appId = options.appId ?? cfgDefaults.appId;
  if (!appId) {
    throw new OttoError(
      OTTO_ERROR_CODES.CONFIG_INVALID,
      'Missing appId (pass --app-id or configure otto.config.json)',
    );
  }

  const targetBuild = options.targetBuild ?? baseline?.targetBuild ?? undefined;
  if (!targetBuild) {
    throw new OttoError(
      OTTO_ERROR_CODES.CONFIG_INVALID,
      'Missing targetBuild (pass --target-build or provide a --baseline with targetBuild)',
    );
  }

  const runtimeContract =
    options.runtimeContract ?? baseline?.runtimeContract ?? cfgDefaults.runtimeContract;
  if (!runtimeContract) {
    throw new OttoError(
      OTTO_ERROR_CODES.CONFIG_INVALID,
      'Missing runtimeContract (pass --runtime-contract, --baseline, or configure otto.config.json)',
    );
  }

  const collected = collectBundleFiles(bundleDir);
  if (collected.length === 0) {
    throw new OttoError(
      OTTO_ERROR_CODES.MANIFEST_INVALID,
      `Bundle directory is empty: ${bundleDir}`,
    );
  }
  collected.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0));

  const fileSet = new Set(collected.map((f) => f.relPath));
  const entry = resolveEntryFile(bundleDir, fileSet);

  const now = options.now ?? (() => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'));
  const filesInventory: ManifestFileEntry[] = collected.map((f) => ({
    path: f.relPath,
    size: f.size,
    sha256: f.sha256,
  }));

  const manifest: ReleaseManifest = validateReleaseManifest({
    protocolVersion: PROTOCOL_VERSION,
    appId,
    platform: options.platform,
    targetBuild,
    runtimeContract,
    releaseId: options.releaseId,
    entry,
    createdAt: now(),
    files: filesInventory,
  });

  const privateKey = loadEd25519PrivateKey(path.resolve(options.privateKeyPath));
  const payloadBytes = encodeManifestSigningPayload(manifest);
  const signatureBase64 = crypto.sign(null, payloadBytes, privateKey).toString('base64');

  const signedManifest: SignedManifest = {
    manifest,
    signature: {
      algorithm: 'ed25519',
      keyId: options.keyId,
      signature: signatureBase64,
    },
  };

  const outDir = path.resolve(options.outDir);
  const filesDir = path.join(outDir, 'files');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(filesDir, { recursive: true });

  let totalBytes = 0;
  for (const file of collected) {
    const dest = path.join(filesDir, ...file.relPath.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(file.fullPath, dest);
    totalBytes += file.size;
  }

  const manifestPath = path.join(outDir, 'manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(signedManifest, null, 2)}\n`, 'utf8');

  return {
    outDir,
    manifestPath,
    filesDir,
    signedManifest,
    totalBytes,
    fileCount: collected.length,
  };
}
