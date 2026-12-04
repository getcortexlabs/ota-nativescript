import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { canonicalizeJson, type Platform } from '@getcortexlabs/otto-protocol';

export const FINGERPRINT_SCHEMA_VERSION = 1 as const;

export type FingerprintSectionName =
  'runtime' | 'nativePlugins' | 'nativeConfigAndResources' | 'generatedMetadata' | 'staticBindings';

export interface FingerprintSection {
  hash: string;
  entries: Record<string, string>;
}

export interface RuntimeFingerprint {
  schemaVersion: typeof FINGERPRINT_SCHEMA_VERSION;
  platform: Platform;
  runtimeContract: string;
  binaryVersion: string | null;
  targetBuild: string | null;
  metadataSource: 'build-artifacts' | 'static-only';
  sections: Record<FingerprintSectionName, FingerprintSection>;
  createdAt: string;
}

export interface SectionDriftItem {
  section: FingerprintSectionName;
  key: string;
  kind: 'added' | 'removed' | 'changed';
  baselineValue?: string;
  currentValue?: string;
}

export interface FingerprintDiff {
  compatible: boolean;
  baselineContract: string;
  currentContract: string;
  changes: SectionDriftItem[];
}

export interface ComputeFingerprintOptions {
  projectDir: string;
  platform: Platform;
  platformsDir?: string;
  appResourcesDir?: string;
  bundleDir?: string;
  now?: () => string;
}

export interface AndroidV8SnapshotInspection {
  detected: boolean;
  artifacts: string[];
  configSignals: string[];
  codeCacheEnabled: boolean;
  v8Flags: string | null;
}

export interface DetectAndroidSnapshotOptions {
  projectDir?: string;
  platformsDir?: string;
  appResourcesDir?: string;
  bundleDir?: string;
}

const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db', 'ota_nativescript.aar']);

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hashFile(filePath: string): string {
  return sha256Hex(fs.readFileSync(filePath));
}

function readJsonIfExists(filePath: string): Record<string, unknown> | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function walkFilesSorted(dir: string, prefix = ''): Array<{ rel: string; full: string }> {
  if (!fs.existsSync(dir)) return [];
  const results: Array<{ rel: string; full: string }> = [];
  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  for (const entry of entries) {
    if (IGNORED_NAMES.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      continue;
    }
    if (entry.isDirectory()) {
      results.push(...walkFilesSorted(full, rel));
    } else if (entry.isFile()) {
      results.push({ rel, full });
    }
  }
  return results;
}

function finalizeSection(entries: Record<string, string>): FingerprintSection {
  const sorted: Record<string, string> = {};
  for (const key of Object.keys(entries).sort()) {
    sorted[key] = entries[key]!;
  }
  return {
    hash: sha256Hex(canonicalizeJson(sorted)),
    entries: sorted,
  };
}

/**
 * Normalizes volatile build-number and self-referential OTA keys out of Info.plist
 * while keeping all permissions, entitlements, URL schemes and platform config intact.
 */
export function normalizeIosInfoPlist(xml: string): string {
  const volatileKeys = [
    'CFBundleVersion',
    'CFBundleShortVersionString',
    'CortexOtaConfigBase64',
    'CortexOtaRuntimeContract',
  ];
  let out = xml.replace(/\r\n/g, '\n');
  for (const key of volatileKeys) {
    const re = new RegExp(`<key>${key}</key>\\s*<string>[\\s\\S]*?</string>`, 'g');
    out = out.replace(re, `<key>${key}</key><string>__NORMALIZED__</string>`);
  }
  return out.trim();
}

/**
 * Normalizes volatile versionCode / versionName lines in app.gradle while keeping
 * minSdkVersion, targetSdkVersion, dependencies, minifyEnabled and ProGuard rules intact.
 */
export function normalizeAndroidAppGradle(gradle: string): string {
  return gradle
    .replace(/\r\n/g, '\n')
    .replace(/^\s*versionCode\s+\d+.*$/gm, '    versionCode __NORMALIZED__')
    .replace(/^\s*versionName\s+["'][^"']*["'].*$/gm, '    versionName "__NORMALIZED__"')
    .trim();
}

/**
 * Normalizes NativeScript Android Static Binding Generator output (sbg-bindings.txt)
 * by stripping bundle filename and line/column offsets while keeping the exact set of
 * extended Java classes, custom subclass / @JavaProxy names, overridden methods,
 * and implemented Java interfaces.
 *
 * Real NS 9.1 format (9 `*`-separated fields):
 *   0: baseClass
 *   1: jsFile (volatile)
 *   2: line (volatile)
 *   3: col (volatile)
 *   4: extendName (e.g. ClickListenerImpl)
 *   5: methods (comma-separated)
 *   6: javaProxyClassName (e.g. com.tns.NativeScriptActivity)
 *   7: javaProxySourceFile (volatile, e.g. vendor.mjs)
 *   8: interfaces (comma-separated, e.g. android.view.View.OnClickListener)
 */
export function normalizeAndroidSbgBindings(rawText: string): string[] {
  const normalized = new Set<string>();
  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split('*');
    const baseClass = (parts[0] ?? '').trim();
    if (!baseClass) continue;
    const extendName = (parts[4] ?? '').trim();
    const methods = (parts[5] ?? '')
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean)
      .sort()
      .join(',');
    const javaProxyClass = (parts[6] ?? '').trim();
    const interfaces = (parts[8] ?? '')
      .split(',')
      .map((i) => i.trim())
      .filter(Boolean)
      .sort()
      .join(',');
    const className = javaProxyClass || extendName;
    normalized.add(`${baseClass}|${className}|${methods}|${interfaces}`);
  }
  return [...normalized].sort();
}

/**
 * Extracts JS-to-native class/protocol registration markers from compiled bundle JS
 * so adding a new @NativeClass / ObjCClass / JavaProxy / .extend(...) triggers drift
 * even before native build tools re-run.
 */
export function extractBundleNativeRegistrations(bundleDir: string, platform: Platform): string[] {
  if (!fs.existsSync(bundleDir)) return [];
  const registrations = new Set<string>();

  for (const { rel, full } of walkFilesSorted(bundleDir)) {
    if (!rel.endsWith('.js') && !rel.endsWith('.mjs')) continue;
    // Skip vendor.mjs only? No — scan app chunks & bundle; scanning all JS files is fast (<20ms)
    // and catches any newly added plugin or user native class registration.
    const content = fs.readFileSync(full, 'utf8');

    if (platform === 'ios') {
      for (const m of content.matchAll(/ObjCProtocols\s*=\s*\[([^\]]+)\]/g)) {
        registrations.add(`ios:protocols:${m[1]!.replace(/\s+/g, '')}`);
      }
      for (const m of content.matchAll(/ObjCExposedMethods\s*=\s*\{([^}]{1,500})\}/g)) {
        const keys = [...m[1]!.matchAll(/([A-Za-z0-9_$]+)\s*:/g)]
          .map((k) => k[1]!)
          .sort()
          .join(',');
        if (keys) registrations.add(`ios:exposed:${keys}`);
      }
      for (const m of content.matchAll(/([A-Z][A-Za-z0-9_]+)\.extend\s*\(/g)) {
        registrations.add(`ios:extend:${m[1]!}`);
      }
    } else {
      for (const m of content.matchAll(/JavaProxy\(\s*["']([^"']+)["']\s*\)/g)) {
        registrations.add(`android:javaproxy:${m[1]!}`);
      }
      for (const m of content.matchAll(
        /((?:android|androidx|java|javax|com|org)\.[A-Za-z0-9_$.]+)\.extend\s*\(\s*["']([^"']+)["']/g,
      )) {
        registrations.add(`android:extend:${m[1]!}->${m[2]!}`);
      }
    }
  }

  return [...registrations].sort();
}

function readIosBinaryVersionInfo(infoPlistPath: string): {
  binaryVersion: string | null;
  targetBuild: string | null;
} {
  if (!fs.existsSync(infoPlistPath)) {
    return { binaryVersion: null, targetBuild: null };
  }
  const xml = fs.readFileSync(infoPlistPath, 'utf8');
  const shortMatch = xml.match(
    /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/,
  );
  const buildMatch = xml.match(/<key>CFBundleVersion<\/key>\s*<string>([^<]+)<\/string>/);
  return {
    binaryVersion: shortMatch?.[1]?.trim() ?? null,
    targetBuild: buildMatch?.[1]?.trim() ?? null,
  };
}

function readAndroidBinaryVersionInfo(appGradlePath: string): {
  binaryVersion: string | null;
  targetBuild: string | null;
} {
  if (!fs.existsSync(appGradlePath)) {
    return { binaryVersion: null, targetBuild: null };
  }
  const text = fs.readFileSync(appGradlePath, 'utf8');
  const nameMatch = text.match(/versionName\s+["']([^"']+)["']/);
  const codeMatch = text.match(/versionCode\s+(\d+)/);
  return {
    binaryVersion: nameMatch?.[1]?.trim() ?? null,
    targetBuild: codeMatch?.[1]?.trim() ?? null,
  };
}

const SNAPSHOT_FILE_RE = /^(?:lib(?:tns)?snapshot\.so|(?:tns)?snapshot\.blob|snapshot\.js)$/i;

/**
 * Inspects an Android NativeScript project / prepared bundle for legacy V8 heap snapshot
 * artifacts or configuration (libsnapshot.so, TNSSnapshot.blob, snapshot-build/, useV8Snapshot)
 * as well as NativeScript 9.x V8 codeCache and v8Flags configuration.
 */
export function detectAndroidV8SnapshotConfig(
  options: DetectAndroidSnapshotOptions,
): AndroidV8SnapshotInspection {
  const projectDir = options.projectDir ? path.resolve(options.projectDir) : undefined;
  const platformsDir = options.platformsDir
    ? path.resolve(options.platformsDir)
    : projectDir
      ? path.join(projectDir, 'platforms')
      : undefined;
  const appResourcesDir = options.appResourcesDir
    ? path.resolve(options.appResourcesDir)
    : projectDir
      ? path.join(projectDir, 'App_Resources', 'Android')
      : undefined;
  const bundleDir = options.bundleDir
    ? path.resolve(options.bundleDir)
    : platformsDir
      ? path.join(platformsDir, 'android', 'app', 'src', 'main', 'assets', 'app')
      : undefined;

  const artifacts = new Set<string>();
  const configSignals = new Set<string>();
  let codeCacheEnabled = false;
  let v8Flags: string | null = null;

  const scanDirForSnapshots = (
    dir: string | undefined,
    labelPrefix: string,
    matchAllSo = false,
  ) => {
    if (!dir || !fs.existsSync(dir)) return;
    for (const { rel } of walkFilesSorted(dir)) {
      const base = path.posix.basename(rel);
      const lower = base.toLowerCase();
      if (
        SNAPSHOT_FILE_RE.test(base) ||
        lower.endsWith('.blob') ||
        (matchAllSo && lower.endsWith('.so'))
      ) {
        artifacts.add(`${labelPrefix}/${rel}`);
      }
    }
  };

  if (platformsDir) {
    const androidAppDir = path.join(platformsDir, 'android', 'app');
    scanDirForSnapshots(
      path.join(androidAppDir, 'snapshot-build'),
      'platforms/android/app/snapshot-build',
      true,
    );
    scanDirForSnapshots(
      path.join(androidAppDir, 'src', 'main', 'jniLibs'),
      'platforms/android/app/src/main/jniLibs',
    );
    scanDirForSnapshots(path.join(androidAppDir, 'libs', 'jni'), 'platforms/android/app/libs/jni');
  }
  if (appResourcesDir) {
    scanDirForSnapshots(path.join(appResourcesDir, 'libs'), 'App_Resources/Android/libs');
  }
  if (bundleDir) {
    scanDirForSnapshots(bundleDir, 'bundle');
  }

  const inspectPkgAndroidSection = (pkgPath: string, label: string) => {
    const pkg = readJsonIfExists(pkgPath);
    if (!pkg) return;
    const androidCfg =
      pkg.android && typeof pkg.android === 'object'
        ? (pkg.android as Record<string, unknown>)
        : null;
    if (!androidCfg) return;
    for (const flagKey of ['useV8Snapshot', 'v8Snapshot', 'snapshot'] as const) {
      if (androidCfg[flagKey] === true) {
        configSignals.add(`${label}:android.${flagKey}=true`);
      }
    }
    if (androidCfg.codeCache === true) {
      codeCacheEnabled = true;
    }
    if (typeof androidCfg.v8Flags === 'string' && androidCfg.v8Flags.trim().length > 0) {
      v8Flags = androidCfg.v8Flags.trim();
    }
  };

  if (projectDir) {
    inspectPkgAndroidSection(path.join(projectDir, 'package.json'), 'package.json');

    for (const cfgName of ['nativescript.config.ts', 'nativescript.config.js']) {
      const cfgPath = path.join(projectDir, cfgName);
      if (!fs.existsSync(cfgPath)) continue;
      const content = fs.readFileSync(cfgPath, 'utf8');
      if (/\b(?:useV8Snapshot|v8Snapshot|snapshot)\s*:\s*true\b/.test(content)) {
        configSignals.add(`${cfgName}:snapshot=true`);
      }
      if (/\bcodeCache\s*:\s*true\b/.test(content)) {
        codeCacheEnabled = true;
      }
      const flagsMatch = content.match(/\bv8Flags\s*:\s*["']([^"']+)["']/);
      if (flagsMatch?.[1]?.trim()) {
        v8Flags = flagsMatch[1].trim();
      }
    }

    const webpackCfgPath = path.join(projectDir, 'webpack.config.js');
    if (fs.existsSync(webpackCfgPath)) {
      const content = fs.readFileSync(webpackCfgPath, 'utf8');
      if (/\bNativeScriptSnapshotPlugin\b/.test(content)) {
        configSignals.add('webpack.config.js:NativeScriptSnapshotPlugin');
      }
      if (/\buseV8Snapshot\s*:\s*true\b/.test(content)) {
        configSignals.add('webpack.config.js:useV8Snapshot=true');
      }
    }
  }

  if (bundleDir) {
    inspectPkgAndroidSection(path.join(bundleDir, 'package.json'), 'bundle/package.json');
  }

  const sortedArtifacts = [...artifacts].sort();
  const sortedConfigSignals = [...configSignals].sort();

  return {
    detected: sortedArtifacts.length > 0 || sortedConfigSignals.length > 0,
    artifacts: sortedArtifacts,
    configSignals: sortedConfigSignals,
    codeCacheEnabled,
    v8Flags,
  };
}

function findIosAppBundleDir(iosPlatformsDir: string): string | null {
  if (!fs.existsSync(iosPlatformsDir)) return null;
  for (const entry of fs.readdirSync(iosPlatformsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const appDir = path.join(iosPlatformsDir, entry.name, 'app');
    if (fs.existsSync(path.join(appDir, 'package.json'))) {
      return appDir;
    }
  }
  return null;
}

function resolvePackageDir(projectDir: string, pkgName: string): string | null {
  const direct = path.join(projectDir, 'node_modules', ...pkgName.split('/'));
  if (fs.existsSync(path.join(direct, 'package.json'))) {
    return fs.realpathSync(direct);
  }
  return null;
}

function discoverNativePlugins(
  projectDir: string,
  platform: Platform,
  platformsDir: string,
): Array<{ name: string; version: string; dir: string }> {
  const seen = new Map<string, { name: string; version: string; dir: string }>();

  const registerIfNative = (pkgDir: string) => {
    const pkgJson = readJsonIfExists(path.join(pkgDir, 'package.json'));
    if (!pkgJson || typeof pkgJson.name !== 'string') return;
    const name = pkgJson.name;
    if (seen.has(name)) return;
    const version = typeof pkgJson.version === 'string' ? pkgJson.version : '0.0.0';
    const platformNativeDir = path.join(pkgDir, 'platforms', platform);
    const hasPlatformDir = fs.existsSync(platformNativeDir);
    const hasNsMeta = Boolean(pkgJson.nativescript);
    if (hasPlatformDir || hasNsMeta) {
      seen.set(name, { name, version, dir: pkgDir });
    }
  };

  // 1. Check platforms/android/dependencies.json if present (exact resolved plugin graph).
  if (platform === 'android') {
    const depsJsonPath = path.join(platformsDir, 'android', 'dependencies.json');
    if (fs.existsSync(depsJsonPath)) {
      try {
        const list = JSON.parse(fs.readFileSync(depsJsonPath, 'utf8')) as Array<{
          name?: string;
          directory?: string;
        }>;
        for (const item of list) {
          if (item.directory) {
            const abs = path.resolve(platformsDir, 'android', item.directory);
            if (fs.existsSync(abs)) registerIfNative(fs.realpathSync(abs));
          }
        }
      } catch {
        // Fall through to node_modules discovery.
      }
    }
  }

  // 2. Check all direct dependencies declared in the app's package.json.
  const appPkg = readJsonIfExists(path.join(projectDir, 'package.json'));
  const depNames = new Set<string>();
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies'] as const) {
    const deps = appPkg?.[field];
    if (deps && typeof deps === 'object') {
      for (const name of Object.keys(deps as Record<string, unknown>)) {
        depNames.add(name);
      }
    }
  }

  for (const name of depNames) {
    if (name === '@nativescript/ios' || name === '@nativescript/android') continue;
    const dir = resolvePackageDir(projectDir, name);
    if (dir) registerIfNative(dir);
  }

  return [...seen.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export function computeRuntimeFingerprint(options: ComputeFingerprintOptions): RuntimeFingerprint {
  const projectDir = path.resolve(options.projectDir);
  const platform = options.platform;
  const platformsDir = path.resolve(options.platformsDir ?? path.join(projectDir, 'platforms'));
  const appResourcesDir = path.resolve(
    options.appResourcesDir ??
      path.join(projectDir, 'App_Resources', platform === 'ios' ? 'iOS' : 'Android'),
  );
  const now = options.now ?? (() => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'));

  const appPkg = readJsonIfExists(path.join(projectDir, 'package.json'));
  const allAppDeps: Record<string, unknown> = {
    ...((appPkg?.devDependencies as Record<string, unknown> | undefined) ?? {}),
    ...((appPkg?.dependencies as Record<string, unknown> | undefined) ?? {}),
  };

  // 1. Runtime & OTA bootstrapper native version
  const runtimeEntries: Record<string, string> = {};
  const runtimePkgName = platform === 'ios' ? '@nativescript/ios' : '@nativescript/android';
  const runtimeDir = resolvePackageDir(projectDir, runtimePkgName);
  const runtimePkg = runtimeDir ? readJsonIfExists(path.join(runtimeDir, 'package.json')) : null;
  runtimeEntries[`pkg:${runtimePkgName}`] =
    (typeof runtimePkg?.version === 'string' ? runtimePkg.version : null) ??
    (typeof allAppDeps[runtimePkgName] === 'string' ? allAppDeps[runtimePkgName] : 'unknown');

  const coreDir = resolvePackageDir(projectDir, '@nativescript/core');
  const corePkg = coreDir ? readJsonIfExists(path.join(coreDir, 'package.json')) : null;
  runtimeEntries['pkg:@nativescript/core'] =
    (typeof corePkg?.version === 'string' ? corePkg.version : null) ??
    (typeof allAppDeps['@nativescript/core'] === 'string'
      ? allAppDeps['@nativescript/core']
      : 'unknown');

  const otaSdkDir = resolvePackageDir(projectDir, '@getcortexlabs/otto-nativescript');
  if (otaSdkDir) {
    const otaPkg = readJsonIfExists(path.join(otaSdkDir, 'package.json'));
    runtimeEntries['pkg:@getcortexlabs/otto-nativescript'] =
      typeof otaPkg?.version === 'string' ? otaPkg.version : 'unknown';
    const otaNativeDir = path.join(otaSdkDir, 'platforms', platform);
    for (const { rel, full } of walkFilesSorted(otaNativeDir)) {
      runtimeEntries[`ota-native:${rel}`] = hashFile(full);
    }
  }

  for (const nsCfgName of ['nativescript.config.ts', 'nativescript.config.js', 'nsconfig.json']) {
    const nsCfgPath = path.join(projectDir, nsCfgName);
    if (fs.existsSync(nsCfgPath)) {
      runtimeEntries[`ns-config:${nsCfgName}`] = hashFile(nsCfgPath);
    }
  }

  const bundleDir =
    options.bundleDir !== undefined
      ? path.resolve(options.bundleDir)
      : platform === 'ios'
        ? findIosAppBundleDir(path.join(platformsDir, 'ios'))
        : path.join(platformsDir, 'android', 'app', 'src', 'main', 'assets', 'app');

  if (platform === 'android') {
    const snapshotInfo = detectAndroidV8SnapshotConfig({
      projectDir,
      platformsDir,
      appResourcesDir,
      bundleDir: bundleDir ?? undefined,
    });
    runtimeEntries['android:v8Snapshot'] = snapshotInfo.detected
      ? `enabled:${sha256Hex(
          canonicalizeJson({
            artifacts: snapshotInfo.artifacts,
            configSignals: snapshotInfo.configSignals,
          }),
        )}`
      : 'disabled';
    runtimeEntries['android:v8CodeCache'] = snapshotInfo.codeCacheEnabled ? 'enabled' : 'disabled';
    runtimeEntries['android:v8Flags'] = snapshotInfo.v8Flags ?? 'default';
  }

  // 2. Resolved native plugins & native dependencies
  const pluginEntries: Record<string, string> = {};
  const plugins = discoverNativePlugins(projectDir, platform, platformsDir);
  for (const plugin of plugins) {
    if (plugin.name === '@getcortexlabs/otto-nativescript') continue;
    pluginEntries[`plugin:${plugin.name}@version`] = plugin.version;
    const platDir = path.join(plugin.dir, 'platforms', platform);
    for (const { rel, full } of walkFilesSorted(platDir)) {
      pluginEntries[`plugin:${plugin.name}/${rel}`] = hashFile(full);
    }
  }

  // 3. App_Resources native config, permissions, entitlements and compiled native resources
  const configEntries: Record<string, string> = {};
  for (const { rel, full } of walkFilesSorted(appResourcesDir)) {
    if (platform === 'ios' && rel === 'Info.plist') {
      configEntries[`App_Resources/${rel}`] = sha256Hex(
        normalizeIosInfoPlist(fs.readFileSync(full, 'utf8')),
      );
    } else if (platform === 'android' && rel === 'app.gradle') {
      configEntries[`App_Resources/${rel}`] = sha256Hex(
        normalizeAndroidAppGradle(fs.readFileSync(full, 'utf8')),
      );
    } else {
      configEntries[`App_Resources/${rel}`] = hashFile(full);
    }
  }

  // 4. NativeScript-generated native API metadata
  const metadataEntries: Record<string, string> = {};
  let hasBuildMetadata = false;

  if (platform === 'ios') {
    const iosBuildDir = path.join(platformsDir, 'ios', 'build');
    if (fs.existsSync(iosBuildDir)) {
      for (const configDir of fs
        .readdirSync(iosBuildDir, { withFileTypes: true })
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
        if (!configDir.isDirectory() || !configDir.name.startsWith('Release')) continue;
        const fullConfigDir = path.join(iosBuildDir, configDir.name);
        for (const file of fs.readdirSync(fullConfigDir).sort()) {
          if (/^metadata-[A-Za-z0-9_]+\.bin$/.test(file)) {
            metadataEntries[`ios-metadata:${configDir.name}/${file}`] = hashFile(
              path.join(fullConfigDir, file),
            );
            hasBuildMetadata = true;
          }
        }
      }
    }
    for (const filterFile of ['whitelist.mdg', 'blacklist.mdg']) {
      const p = path.join(platformsDir, 'ios', filterFile);
      if (fs.existsSync(p)) {
        metadataEntries[`ios-filter:${filterFile}`] = hashFile(p);
      }
    }
    const pluginsXcconfig = path.join(platformsDir, 'ios', 'plugins-release.xcconfig');
    if (fs.existsSync(pluginsXcconfig)) {
      metadataEntries['ios:plugins-release.xcconfig'] = hashFile(pluginsXcconfig);
    }
  } else {
    const androidMetaDir = path.join(
      platformsDir,
      'android',
      'app',
      'src',
      'main',
      'assets',
      'metadata',
    );
    for (const { rel, full } of walkFilesSorted(androidMetaDir)) {
      if (rel.endsWith('.dat')) {
        metadataEntries[`android-metadata:${rel}`] = hashFile(full);
        hasBuildMetadata = true;
      }
    }
  }

  // 5. Static bindings & native class/delegate registrations
  const bindingEntries: Record<string, string> = {};

  if (platform === 'android') {
    const sbgPath = path.join(platformsDir, 'android', 'build-tools', 'sbg-bindings.txt');
    if (fs.existsSync(sbgPath)) {
      const normalized = normalizeAndroidSbgBindings(fs.readFileSync(sbgPath, 'utf8'));
      for (const sig of normalized) {
        bindingEntries[`sbg:${sig}`] = '1';
      }
    }
    if (bundleDir) {
      const tnsJavaClasses = path.join(bundleDir, 'tns-java-classes.js');
      if (fs.existsSync(tnsJavaClasses)) {
        bindingEntries['android:tns-java-classes.js'] = hashFile(tnsJavaClasses);
      }
    }
  }

  if (bundleDir && fs.existsSync(bundleDir)) {
    const regs = extractBundleNativeRegistrations(bundleDir, platform);
    for (const reg of regs) {
      bindingEntries[`bundle-reg:${reg}`] = '1';
    }
  }

  const sections: Record<FingerprintSectionName, FingerprintSection> = {
    runtime: finalizeSection(runtimeEntries),
    nativePlugins: finalizeSection(pluginEntries),
    nativeConfigAndResources: finalizeSection(configEntries),
    generatedMetadata: finalizeSection(metadataEntries),
    staticBindings: finalizeSection(bindingEntries),
  };

  const compositeHash = sha256Hex(
    canonicalizeJson({
      schemaVersion: FINGERPRINT_SCHEMA_VERSION,
      platform,
      runtime: sections.runtime.hash,
      nativePlugins: sections.nativePlugins.hash,
      nativeConfigAndResources: sections.nativeConfigAndResources.hash,
      generatedMetadata: sections.generatedMetadata.hash,
      staticBindings: sections.staticBindings.hash,
    }),
  );

  const versionInfo =
    platform === 'ios'
      ? readIosBinaryVersionInfo(path.join(appResourcesDir, 'Info.plist'))
      : readAndroidBinaryVersionInfo(path.join(appResourcesDir, 'app.gradle'));

  return {
    schemaVersion: FINGERPRINT_SCHEMA_VERSION,
    platform,
    runtimeContract: `${platform}-rc-${compositeHash.slice(0, 16)}`,
    binaryVersion: versionInfo.binaryVersion,
    targetBuild: versionInfo.targetBuild,
    metadataSource: hasBuildMetadata ? 'build-artifacts' : 'static-only',
    sections,
    createdAt: now(),
  };
}

const SECTION_ORDER: FingerprintSectionName[] = [
  'runtime',
  'nativePlugins',
  'nativeConfigAndResources',
  'generatedMetadata',
  'staticBindings',
];

export function diffRuntimeFingerprints(
  baseline: RuntimeFingerprint,
  current: RuntimeFingerprint,
): FingerprintDiff {
  const changes: SectionDriftItem[] = [];

  for (const sectionName of SECTION_ORDER) {
    const baseEntries = baseline.sections[sectionName]?.entries ?? {};
    const currEntries = current.sections[sectionName]?.entries ?? {};
    const allKeys = new Set([...Object.keys(baseEntries), ...Object.keys(currEntries)]);

    for (const key of [...allKeys].sort()) {
      const bVal = baseEntries[key];
      const cVal = currEntries[key];
      if (bVal === undefined && cVal !== undefined) {
        changes.push({ section: sectionName, key, kind: 'added', currentValue: cVal });
      } else if (bVal !== undefined && cVal === undefined) {
        changes.push({ section: sectionName, key, kind: 'removed', baselineValue: bVal });
      } else if (bVal !== cVal) {
        changes.push({
          section: sectionName,
          key,
          kind: 'changed',
          baselineValue: bVal,
          currentValue: cVal,
        });
      }
    }
  }

  const compatible =
    baseline.platform === current.platform &&
    baseline.runtimeContract === current.runtimeContract &&
    changes.length === 0;

  return {
    compatible,
    baselineContract: baseline.runtimeContract,
    currentContract: current.runtimeContract,
    changes,
  };
}

export function formatFingerprintDiff(diff: FingerprintDiff): string {
  if (diff.compatible) {
    return `Compatible: runtimeContract ${diff.currentContract} matches baseline.`;
  }

  const lines = [
    `Native drift detected: baseline ${diff.baselineContract} != current ${diff.currentContract}.`,
    'A new store binary build is required before shipping OTA updates for these changes:',
  ];

  const bySection = new Map<FingerprintSectionName, SectionDriftItem[]>();
  for (const item of diff.changes) {
    const list = bySection.get(item.section) ?? [];
    list.push(item);
    bySection.set(item.section, list);
  }

  for (const section of SECTION_ORDER) {
    const items = bySection.get(section);
    if (!items || items.length === 0) continue;
    lines.push(`  [${section}]`);
    for (const item of items) {
      const symbol = item.kind === 'added' ? '+' : item.kind === 'removed' ? '-' : '~';
      lines.push(`    ${symbol} ${item.key} (${item.kind})`);
    }
  }

  return lines.join('\n');
}
