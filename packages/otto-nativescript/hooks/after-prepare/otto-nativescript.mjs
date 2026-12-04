import fs from 'node:fs';
import path from 'node:path';
import { prepareEmbeddedConfigPayload, upsertPlistStringKey } from '../../dist/hook-config.js';

export const OTTO_CONFIG_FILENAME = 'otto.config.json';

function findIosInfoPlist(iosDir, projectName) {
  if (projectName) {
    const direct = path.join(iosDir, projectName, `${projectName}-Info.plist`);
    if (fs.existsSync(direct)) {
      return direct;
    }
  }
  if (!fs.existsSync(iosDir)) {
    return null;
  }
  for (const entry of fs.readdirSync(iosDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(iosDir, entry.name, `${entry.name}-Info.plist`);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Reads `otto.config.json` from a NativeScript project root, validates it (rejecting any
 * private keys/secrets or insecure HTTP endpoints unless explicitly opted in), and embeds
 * the build-time config into the prepared iOS or Android platform output.
 */
export function injectEmbeddedOttoConfig({
  projectDir,
  platform,
  platformsDir = path.join(projectDir, 'platforms'),
  projectName,
  logger,
}) {
  const normalizedPlatform = String(platform || '').toLowerCase();
  const configPath = path.join(projectDir, OTTO_CONFIG_FILENAME);

  if (!fs.existsSync(configPath)) {
    logger?.info?.(
      `[otto-nativescript] No ${OTTO_CONFIG_FILENAME} found; skipping config injection.`,
    );
    return { injected: false, reason: 'no-config' };
  }

  const rawJson = JSON.parse(fs.readFileSync(configPath, 'utf8'));

  // Allow either a single flat config or per-platform overrides under `platforms.ios` / `platforms.android`.
  let merged = rawJson;
  if (
    rawJson &&
    typeof rawJson === 'object' &&
    rawJson.platforms &&
    typeof rawJson.platforms === 'object' &&
    rawJson.platforms[normalizedPlatform] &&
    typeof rawJson.platforms[normalizedPlatform] === 'object'
  ) {
    const { platforms: _platforms, ...common } = rawJson;
    merged = {
      ...common,
      ...rawJson.platforms[normalizedPlatform],
    };
  }

  const { config, canonicalJson, base64Json } = prepareEmbeddedConfigPayload(merged);

  if (normalizedPlatform === 'ios') {
    const iosDir = path.join(platformsDir, 'ios');
    const plistPath = findIosInfoPlist(iosDir, projectName);
    if (!plistPath) {
      throw new Error(`[otto-nativescript] Could not locate generated Info.plist under ${iosDir}`);
    }
    let plistXml = fs.readFileSync(plistPath, 'utf8');
    plistXml = upsertPlistStringKey(plistXml, 'CortexOtaConfigBase64', base64Json);
    plistXml = upsertPlistStringKey(plistXml, 'CortexOtaRuntimeContract', config.runtimeContract);
    fs.writeFileSync(plistPath, plistXml, 'utf8');
    logger?.info?.(`[otto-nativescript] Embedded OTA config into ${plistPath}`);
    return { injected: true, targetPath: plistPath, config };
  }

  if (normalizedPlatform === 'android') {
    const assetsDir = path.join(platformsDir, 'android', 'app', 'src', 'main', 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    const targetPath = path.join(assetsDir, 'cortex_ota_config.json');
    fs.writeFileSync(targetPath, canonicalJson, 'utf8');
    logger?.info?.(`[otto-nativescript] Embedded OTA config into ${targetPath}`);
    return { injected: true, targetPath, config };
  }

  return { injected: false, reason: `unsupported-platform:${normalizedPlatform}` };
}

export default function otaAfterPrepareHook($logger, hookArgs) {
  const prepareData = hookArgs?.prepareData ?? {};
  const projectData = hookArgs?.projectData ?? {};
  const projectDir = projectData.projectDir;
  const platform = prepareData.platform;

  if (!projectDir || !platform) {
    return;
  }

  injectEmbeddedOttoConfig({
    projectDir,
    platform,
    platformsDir: projectData.platformsDir || path.join(projectDir, 'platforms'),
    projectName: projectData.projectName,
    logger: $logger,
  });
}
