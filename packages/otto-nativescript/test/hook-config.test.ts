import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { OTTO_ERROR_CODES, OttoError, upsertPlistStringKey } from '../src/index.js';
import { injectEmbeddedOttoConfig } from '../hooks/after-prepare/otto-nativescript.mjs';
import vectors from '../../otto-protocol/test/vectors.json' with { type: 'json' };

const SAMPLE_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
\t<key>CFBundleVersion</key>
\t<string>1</string>
</dict>
</plist>
`;

describe('NativeScript CLI after-prepare config injection hook (#10)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('upserts plist keys idempotently', () => {
    const once = upsertPlistStringKey(SAMPLE_PLIST, 'CortexOtaRuntimeContract', 'ios-rc-1');
    expect(once).toContain('<key>CortexOtaRuntimeContract</key>');
    expect(once).toContain('<string>ios-rc-1</string>');

    const twice = upsertPlistStringKey(once, 'CortexOtaRuntimeContract', 'ios-rc-2');
    expect(twice.match(/CortexOtaRuntimeContract/g)).toHaveLength(1);
    expect(twice).toContain('<string>ios-rc-2</string>');
  });

  it('embeds validated config into iOS Info.plist and Android assets with per-platform overrides', () => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-hook-'));
    tempDirs.push(projectDir);

    const iosPlistPath = path.join(projectDir, 'platforms/ios/myapp/myapp-Info.plist');
    fs.mkdirSync(path.dirname(iosPlistPath), { recursive: true });
    fs.writeFileSync(iosPlistPath, SAMPLE_PLIST);

    fs.writeFileSync(
      path.join(projectDir, 'otto.config.json'),
      JSON.stringify({
        appId: 'com.getcortexlabs.myapp',
        endpoint: 'https://updates.example.com/check',
        channel: 'production',
        publicKeys: {
          [vectors.testKey.keyId]: vectors.testKey.publicKeyRawBase64,
        },
        platforms: {
          ios: { runtimeContract: 'ios-rc-42' },
          android: { runtimeContract: 'android-rc-42' },
        },
      }),
    );

    const iosResult = injectEmbeddedOttoConfig({
      projectDir,
      platform: 'ios',
      projectName: 'myapp',
    });
    expect(iosResult.injected).toBe(true);

    const updatedPlist = fs.readFileSync(iosPlistPath, 'utf8');
    expect(updatedPlist).toContain('<string>ios-rc-42</string>');
    const match = updatedPlist.match(
      /<key>CortexOtaConfigBase64<\/key>\s*<string>([^<]+)<\/string>/,
    );
    expect(match).not.toBeNull();
    const decodedIos = JSON.parse(Buffer.from(match![1]!, 'base64').toString('utf8'));
    expect(decodedIos.runtimeContract).toBe('ios-rc-42');
    expect(decodedIos.publicKeys[vectors.testKey.keyId]).toBe(vectors.testKey.publicKeyRawBase64);

    const androidResult = injectEmbeddedOttoConfig({
      projectDir,
      platform: 'android',
      projectName: 'myapp',
    });
    expect(androidResult.injected).toBe(true);
    const androidConfig = JSON.parse(
      fs.readFileSync(
        path.join(projectDir, 'platforms/android/app/src/main/assets/cortex_ota_config.json'),
        'utf8',
      ),
    );
    expect(androidConfig.runtimeContract).toBe('android-rc-42');
  });

  it('refuses the build if otto.config.json accidentally includes private signing keys', () => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-hook-secret-'));
    tempDirs.push(projectDir);

    fs.writeFileSync(
      path.join(projectDir, 'otto.config.json'),
      JSON.stringify({
        appId: 'com.getcortexlabs.myapp',
        endpoint: 'https://updates.example.com/check',
        channel: 'production',
        runtimeContract: 'ios-rc-1',
        publicKeys: {
          [vectors.testKey.keyId]: vectors.testKey.publicKeyRawBase64,
        },
        privateKey: 'NEVER_SHIP_THIS',
      }),
    );

    try {
      injectEmbeddedOttoConfig({ projectDir, platform: 'android' });
      expect.unreachable('Should have rejected privateKey in otto.config.json');
    } catch (err) {
      expect(err).toBeInstanceOf(OttoError);
      expect((err as OttoError).code).toBe(OTTO_ERROR_CODES.CONFIG_INVALID);
    }
  });
});
