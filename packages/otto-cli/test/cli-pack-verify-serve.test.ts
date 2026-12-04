import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OTTO_ERROR_CODES,
  OttoError,
  encodeDirectiveSigningPayload,
  encodeManifestSigningPayload,
  validateSignedDirective,
  validateSignedManifest,
  validateUpdateCheckResponse,
} from '@getcortexlabs/otto-protocol';
import {
  createFixtureRequestHandler,
  generateEd25519Keypair,
  loadEd25519PublicKey,
  packOttoBundle,
  verifyPackedBundle,
} from '../src/index.js';
import { runCli } from '../src/cli.js';

function write(filePath: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function makeFakeProject(root: string): { bundleDir: string } {
  write(
    path.join(root, 'package.json'),
    JSON.stringify({
      name: 'cli-test-app',
      dependencies: { '@nativescript/core': '9.1.4' },
      devDependencies: { '@nativescript/ios': '9.1.1' },
    }),
  );
  write(
    path.join(root, 'node_modules/@nativescript/ios/package.json'),
    JSON.stringify({ name: '@nativescript/ios', version: '9.1.1' }),
  );
  write(
    path.join(root, 'node_modules/@nativescript/core/package.json'),
    JSON.stringify({ name: '@nativescript/core', version: '9.1.4' }),
  );
  write(
    path.join(root, 'App_Resources/iOS/Info.plist'),
    `<plist><dict><key>CFBundleShortVersionString</key><string>1.0.0</string><key>CFBundleVersion</key><string>7</string></dict></plist>`,
  );

  const bundleDir = path.join(root, 'platforms/ios/clitestapp/app');
  write(path.join(bundleDir, 'package.json'), '{"main":"bundle"}\n');
  write(path.join(bundleDir, 'bundle.mjs'), 'export const msg = "hello v2";\n');
  write(path.join(bundleDir, 'ota-lazy.mjs'), 'export const lazy = 2;\n');
  write(path.join(bundleDir, 'assets/badge.png'), Buffer.from('PNG_32X32'));
  return { bundleDir };
}

describe('CLI keygen, pack, verify and local fixture server (#12)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses writing private keys inside app source directories by default', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-keygen-'));
    tempDirs.push(root);

    expect(() =>
      generateEd25519Keypair({
        keyId: 'k1',
        outDir: path.join(root, 'src', 'keys'),
      }),
    ).toThrow(/Refusing to write private signing key inside app source path/);
  });

  it('runs keygen -> fingerprint -> pack -> verify end-to-end and rejects native drift by default', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-e2e-'));
    const keysDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-keys-'));
    const outDir = path.join(root, 'dist-otto/ota-105');
    tempDirs.push(root, keysDir);

    makeFakeProject(root);

    const logs: string[] = [];
    const errs: string[] = [];
    const io = {
      stdout: (s: string) => logs.push(s),
      stderr: (s: string) => errs.push(s),
    };

    // 1. keygen
    expect(
      await runCli(['keygen', '--key-id', 'prod-2026', '--out-dir', keysDir, '--json'], io),
    ).toBe(0);
    const keyInfo = JSON.parse(logs.pop()!) as {
      keyId: string;
      privateKeyPath: string;
      publicKeyRawBase64: string;
    };
    expect(fs.existsSync(keyInfo.privateKeyPath)).toBe(true);

    write(
      path.join(root, 'otto.config.json'),
      JSON.stringify({
        appId: 'com.getcortexlabs.clitest',
        endpoint: 'https://updates.example.com/check',
        channel: 'production',
        publicKeys: { [keyInfo.keyId]: keyInfo.publicKeyRawBase64 },
        platforms: { ios: { runtimeContract: 'placeholder' } },
      }),
    );

    // 2. fingerprint --write-baseline --write-config
    const baselinePath = path.join(root, 'otto.baseline.ios.json');
    expect(
      await runCli(
        [
          'fingerprint',
          '--platform',
          'ios',
          '--project',
          root,
          '--write-baseline',
          baselinePath,
          '--write-config',
        ],
        io,
      ),
    ).toBe(0);
    const updatedCfg = JSON.parse(fs.readFileSync(path.join(root, 'otto.config.json'), 'utf8'));
    const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
    expect(updatedCfg.platforms.ios.runtimeContract).toBe(baseline.runtimeContract);

    // 2b. fingerprint --baseline returns exit code 0 when compatible
    expect(
      await runCli(
        ['fingerprint', '--platform', 'ios', '--project', root, '--baseline', baselinePath],
        io,
      ),
    ).toBe(0);
    expect(logs.pop()).toContain('Compatible:');

    // 3. pack (compatible -> succeeds)
    expect(
      await runCli(
        [
          'pack',
          '--platform',
          'ios',
          '--project',
          root,
          '--baseline',
          baselinePath,
          '--release-id',
          'ota-105',
          '--private-key',
          keyInfo.privateKeyPath,
          '--key-id',
          keyInfo.keyId,
          '--out',
          outDir,
        ],
        io,
      ),
    ).toBe(0);

    // 4. verify via --config AND via --public-key + --baseline
    expect(
      await runCli(
        [
          'verify',
          '--bundle',
          outDir,
          '--config',
          path.join(root, 'otto.config.json'),
          '--baseline',
          baselinePath,
        ],
        io,
      ),
    ).toBe(0);

    vi.stubEnv('OTTO_TOKEN', 'test-token');
    const endpoint = 'https://updates.example.com/api/publish';
    const publish = vi.fn(async (url: URL, init: RequestInit) => {
      expect(url.href).toBe(endpoint);
      expect(init.redirect).toBe('error');
      expect(init.headers).toMatchObject({ authorization: 'Bearer test-token' });
      const payload = JSON.parse(String(init.body));
      expect(payload.files).toHaveLength(payload.signed.manifest.files.length);
      return Response.json({
        releaseId: payload.signed.manifest.releaseId,
        channel: payload.channel,
      });
    });
    vi.stubGlobal('fetch', publish);
    expect(
      await runCli(
        ['publish', '--bundle', outDir, '--endpoint', endpoint, '--channel', 'beta', '--json'],
        io,
      ),
    ).toBe(0);
    expect(JSON.parse(logs.pop()!)).toEqual({ releaseId: 'ota-105', channel: 'beta' });
    expect(publish).toHaveBeenCalledOnce();

    // Custom app channels and a verified native report travel with the publication.
    write(baselinePath, JSON.stringify({ ...baseline, unrelatedSecret: 'must-stay-local' }));
    expect(
      await runCli(
        [
          'publish',
          '--bundle',
          outDir,
          '--endpoint',
          endpoint,
          '--channel',
          'internal-qa',
          '--fingerprint',
          baselinePath,
          '--json',
        ],
        io,
      ),
    ).toBe(0);
    const attached = JSON.parse(String(publish.mock.calls.at(-1)![1].body));
    expect(attached.channel).toBe('internal-qa');
    expect(attached.fingerprint).toEqual(baseline);
    expect(attached.fingerprint).not.toHaveProperty('unrelatedSecret');
    expect(JSON.parse(logs.pop()!)).toEqual({ releaseId: 'ota-105', channel: 'internal-qa' });

    const calls = publish.mock.calls.length;
    for (const channel of ['all', 'UPPER', '../beta', 'a'.repeat(49)]) {
      expect(
        await runCli(
          ['publish', '--bundle', outDir, '--endpoint', endpoint, '--channel', channel],
          io,
        ),
      ).toBe(1);
    }
    for (const fingerprint of [
      { ...baseline, targetBuild: 'different-build' },
      { ...baseline, runtimeContract: 'wrong-contract' },
      {
        ...baseline,
        sections: {
          ...baseline.sections,
          runtime: { ...baseline.sections.runtime, hash: 'wrong' },
        },
      },
    ]) {
      write(baselinePath, JSON.stringify(fingerprint));
      expect(
        await runCli(
          [
            'publish',
            '--bundle',
            outDir,
            '--endpoint',
            endpoint,
            '--channel',
            'beta',
            '--fingerprint',
            baselinePath,
          ],
          io,
        ),
      ).toBe(1);
    }
    expect(publish).toHaveBeenCalledTimes(calls);
    write(baselinePath, JSON.stringify(baseline));

    // 5. Mutate a native permission -> fingerprint --baseline returns exit code 2, and pack MUST refuse by default
    write(
      path.join(root, 'App_Resources/iOS/Info.plist'),
      `<plist><dict><key>CFBundleShortVersionString</key><string>1.0.0</string><key>CFBundleVersion</key><string>7</string><key>NSLocationWhenInUseUsageDescription</key><string>Loc</string></dict></plist>`,
    );
    logs.length = 0;
    expect(
      await runCli(
        ['fingerprint', '--platform', 'ios', '--project', root, '--baseline', baselinePath],
        io,
      ),
    ).toBe(2);
    expect(logs.join('\n')).toContain('Native drift detected');
    expect(logs.join('\n')).toContain('[nativeConfigAndResources]');

    errs.length = 0;
    expect(
      await runCli(
        [
          'pack',
          '--platform',
          'ios',
          '--project',
          root,
          '--baseline',
          baselinePath,
          '--release-id',
          'ota-106',
          '--private-key',
          keyInfo.privateKeyPath,
          '--key-id',
          keyInfo.keyId,
          '--out',
          path.join(root, 'dist-otto/ota-106'),
        ],
        io,
      ),
    ).toBe(1);
    expect(errs.join('\n')).toContain('Native drift detected');
    expect(errs.join('\n')).toContain('[nativeConfigAndResources]');
  });

  it('rejects missing entry files, compiled binary resources, and tampered packed bundles', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-pack-guard-'));
    const keysDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-keys-guard-'));
    tempDirs.push(root, keysDir);

    const kp = generateEd25519Keypair({ keyId: 'k1', outDir: keysDir });
    const { bundleDir } = makeFakeProject(root);

    // Compiled .so / .dex inside bundle -> refused
    write(path.join(bundleDir, 'libnative.so'), Buffer.from('ELF'));
    try {
      packOttoBundle({
        platform: 'ios',
        releaseId: 'ota-bad-bin',
        privateKeyPath: kp.privateKeyPath,
        keyId: kp.keyId,
        bundleDir,
        outDir: path.join(root, 'out-bad'),
        appId: 'com.example.app',
        targetBuild: '7',
        runtimeContract: 'ios-rc-1',
      });
      expect.unreachable('Should refuse .so inside OTA bundle');
    } catch (err) {
      expect(err).toBeInstanceOf(OttoError);
      expect((err as OttoError).code).toBe(OTTO_ERROR_CODES.MANIFEST_INVALID);
    }
    fs.rmSync(path.join(bundleDir, 'libnative.so'));

    // Missing entry file -> refused
    fs.rmSync(path.join(bundleDir, 'bundle.mjs'));
    try {
      packOttoBundle({
        platform: 'ios',
        releaseId: 'ota-missing-entry',
        privateKeyPath: kp.privateKeyPath,
        keyId: kp.keyId,
        bundleDir,
        outDir: path.join(root, 'out-missing'),
        appId: 'com.example.app',
        targetBuild: '7',
        runtimeContract: 'ios-rc-1',
      });
      expect.unreachable('Should refuse missing entry file');
    } catch (err) {
      expect(err).toBeInstanceOf(OttoError);
      expect((err as OttoError).code).toBe(OTTO_ERROR_CODES.MISSING_FILE);
    }

    // Restore valid bundle, pack it, then tamper a file -> verify catches HASH_MISMATCH
    write(path.join(bundleDir, 'bundle.mjs'), 'export const msg = "ok";\n');
    const packed = packOttoBundle({
      platform: 'ios',
      releaseId: 'ota-good',
      privateKeyPath: kp.privateKeyPath,
      keyId: kp.keyId,
      bundleDir,
      outDir: path.join(root, 'out-good'),
      appId: 'com.example.app',
      targetBuild: '7',
      runtimeContract: 'ios-rc-1',
    });

    expect(
      verifyPackedBundle({
        bundleDir: packed.outDir,
        publicKey: kp.publicKeyRawBase64,
      }).valid,
    ).toBe(true);

    write(path.join(packed.filesDir, 'bundle.mjs'), 'export const msg = "XX";\n');
    expect(() =>
      verifyPackedBundle({
        bundleDir: packed.outDir,
        publicKey: kp.publicKeyRawBase64,
      }),
    ).toThrowError(OttoError);
  });

  it('serves normal updates, rollbacks, events and every fault injection mode in createFixtureRequestHandler', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-serve-'));
    const keysDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-keys-serve-'));
    tempDirs.push(root, keysDir);

    const kp = generateEd25519Keypair({ keyId: 'k1', outDir: keysDir });
    const pubKey = loadEd25519PublicKey(kp.publicKeyRawBase64);
    const { bundleDir } = makeFakeProject(root);
    const packed = packOttoBundle({
      platform: 'ios',
      releaseId: 'ota-300',
      privateKeyPath: kp.privateKeyPath,
      keyId: kp.keyId,
      bundleDir,
      outDir: path.join(root, 'packed'),
      appId: 'com.example.app',
      targetBuild: '7',
      runtimeContract: 'ios-rc-1',
    });

    const handler = createFixtureRequestHandler({
      bundleDir: packed.outDir,
      privateKeyPath: kp.privateKeyPath,
      keyId: kp.keyId,
      mode: 'update',
      directiveSeq: 4,
    });

    const checkBody = JSON.stringify({
      protocolVersion: 1,
      appId: 'com.example.app',
      platform: 'ios',
      binaryVersion: '1.0.0',
      targetBuild: '7',
      runtimeContract: 'ios-rc-1',
      channel: 'staging',
      currentReleaseId: null,
      currentDirectiveSeq: 0,
    });

    // 1. update mode: valid signed directive + valid manifest + intact file
    const checkRes = handler.handleRequest({ method: 'POST', url: '/check', bodyText: checkBody });
    expect(checkRes.status).toBe(200);
    const parsedCheck = validateUpdateCheckResponse(JSON.parse(checkRes.body.toString('utf8')));
    expect(parsedCheck.status).toBe('directive');
    if (parsedCheck.status === 'directive') {
      const ok = crypto.verify(
        null,
        encodeDirectiveSigningPayload(parsedCheck.signedDirective.directive),
        pubKey,
        Buffer.from(parsedCheck.signedDirective.signature.signature, 'base64'),
      );
      expect(ok).toBe(true);
    }

    const manRes = handler.handleRequest({ method: 'GET', url: '/manifest.json' });
    const parsedMan = validateSignedManifest(JSON.parse(manRes.body.toString('utf8')));
    expect(
      crypto.verify(
        null,
        encodeManifestSigningPayload(parsedMan.manifest),
        pubKey,
        Buffer.from(parsedMan.signature.signature, 'base64'),
      ),
    ).toBe(true);

    // 2. none mode
    handler.setMode('none');
    const noneRes = JSON.parse(
      handler
        .handleRequest({ method: 'POST', url: '/check', bodyText: checkBody })
        .body.toString('utf8'),
    );
    expect(noneRes.status).toBe('none');

    // 3. rollback-embedded mode
    handler.setMode('rollback-embedded');
    handler.setDirectiveSeq(5);
    const rbCheck = validateUpdateCheckResponse(
      JSON.parse(
        handler
          .handleRequest({ method: 'POST', url: '/check', bodyText: checkBody })
          .body.toString('utf8'),
      ),
    );
    expect(rbCheck.status).toBe('directive');
    if (rbCheck.status === 'directive') {
      expect(rbCheck.signedDirective.directive.action).toBe('rollback_to_embedded');
      expect(rbCheck.signedDirective.directive.directiveSeq).toBe(5);
    }

    // 4. bad-directive-sig & bad-manifest-sig modes
    handler.setMode('bad-directive-sig');
    const badDirRes = validateSignedDirective(
      JSON.parse(
        handler
          .handleRequest({ method: 'POST', url: '/check', bodyText: checkBody })
          .body.toString('utf8'),
      ).signedDirective,
    );
    expect(
      crypto.verify(
        null,
        encodeDirectiveSigningPayload(badDirRes.directive),
        pubKey,
        Buffer.from(badDirRes.signature.signature, 'base64'),
      ),
    ).toBe(false);

    handler.setMode('bad-manifest-sig');
    const badManRes = validateSignedManifest(
      JSON.parse(
        handler.handleRequest({ method: 'GET', url: '/manifest.json' }).body.toString('utf8'),
      ),
    );
    expect(
      crypto.verify(
        null,
        encodeManifestSigningPayload(badManRes.manifest),
        pubKey,
        Buffer.from(badManRes.signature.signature, 'base64'),
      ),
    ).toBe(false);

    // 5. tampered-file & drop-mid-download modes
    handler.setMode('tampered-file');
    const tamperedFile = handler.handleRequest({ method: 'GET', url: '/files/bundle.mjs' });
    expect(tamperedFile.body.toString('utf8')).not.toBe('export const msg = "hello v2";\n');

    handler.setMode('drop-mid-download');
    const dropped = handler.handleRequest({ method: 'GET', url: '/files/bundle.mjs' });
    expect(dropped.destroyAfterBytes).toBeGreaterThan(0);
    expect(dropped.destroyAfterBytes!).toBeLessThan(dropped.body.length);

    // 6. wrong-contract & wrong-build modes
    handler.setMode('wrong-contract');
    const wrongContract = JSON.parse(
      handler
        .handleRequest({ method: 'POST', url: '/check', bodyText: checkBody })
        .body.toString('utf8'),
    );
    expect(wrongContract.signedDirective.directive.runtimeContract).toBe('ios-rc-1-mismatch');

    handler.setMode('wrong-build');
    const wrongBuild = JSON.parse(
      handler
        .handleRequest({ method: 'POST', url: '/check', bodyText: checkBody })
        .body.toString('utf8'),
    );
    expect(wrongBuild.signedDirective.directive.targetBuild).toBe('7-mismatch');

    // 7. Path traversal rejected + events recorded
    expect(handler.handleRequest({ method: 'GET', url: '/files/..%2Fmanifest.json' }).status).toBe(
      400,
    );
    expect(
      handler.handleRequest({
        method: 'POST',
        url: '/events',
        bodyText: JSON.stringify({ type: 'staged' }),
      }).status,
    ).toBe(204);
    expect(handler.receivedEvents).toHaveLength(1);
  });

  it('refuses packing Android OTA bundles when V8 heap snapshots are configured or embedded (#16)', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-pack-snap-'));
    const keysDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-keys-snap-'));
    tempDirs.push(root, keysDir);

    const kp = generateEd25519Keypair({ keyId: 'k1', outDir: keysDir });
    write(
      path.join(root, 'package.json'),
      JSON.stringify({
        name: 'snap-app',
        dependencies: { '@nativescript/core': '9.1.4' },
        devDependencies: { '@nativescript/android': '9.1.3' },
      }),
    );
    write(
      path.join(root, 'nativescript.config.ts'),
      `export default { id: 'com.example.snap', android: { codeCache: true } };\n`,
    );
    const androidBundleDir = path.join(root, 'platforms/android/app/src/main/assets/app');
    write(
      path.join(androidBundleDir, 'package.json'),
      '{"main":"bundle","android":{"codeCache":true}}\n',
    );
    write(path.join(androidBundleDir, 'bundle.mjs'), 'export const v = 1;\n');

    // 1. V8 codeCache: true without V8 heap snapshots packs cleanly!
    const okPacked = packOttoBundle({
      platform: 'android',
      releaseId: 'ota-codecache-ok',
      privateKeyPath: kp.privateKeyPath,
      keyId: kp.keyId,
      projectDir: root,
      outDir: path.join(root, 'out-ok'),
      appId: 'com.example.snap',
      targetBuild: '1',
      runtimeContract: 'android-rc-1',
    });
    expect(okPacked.fileCount).toBe(2);

    // 2. Adding libsnapshot.so under snapshot-build refuses packing with clear guidance.
    write(
      path.join(
        root,
        'platforms/android/app/snapshot-build/build/ndk-build/libs/arm64-v8a/libsnapshot.so',
      ),
      Buffer.from('ELF_SNAPSHOT'),
    );
    const errs: string[] = [];
    const code = await runCli(
      [
        'pack',
        '--platform',
        'android',
        '--project',
        root,
        '--release-id',
        'ota-snap-blocked',
        '--private-key',
        kp.privateKeyPath,
        '--key-id',
        kp.keyId,
        '--app-id',
        'com.example.snap',
        '--target-build',
        '1',
        '--runtime-contract',
        'android-rc-1',
        '--out',
        path.join(root, 'out-blocked'),
      ],
      { stdout: () => undefined, stderr: (s) => errs.push(s) },
    );
    expect(code).toBe(1);
    expect(errs.join('\n')).toContain('Detected Android V8 heap snapshot');
    expect(errs.join('\n')).toContain('libsnapshot.so');
    expect(errs.join('\n')).toContain('android.codeCache');

    // 3. Explicit --allow-snapshot permits packing when intentionally overridden.
    const overrideCode = await runCli(
      [
        'pack',
        '--platform',
        'android',
        '--project',
        root,
        '--release-id',
        'ota-snap-override',
        '--private-key',
        kp.privateKeyPath,
        '--key-id',
        kp.keyId,
        '--app-id',
        'com.example.snap',
        '--target-build',
        '1',
        '--runtime-contract',
        'android-rc-1',
        '--allow-snapshot',
        '--out',
        path.join(root, 'out-override'),
      ],
      { stdout: () => undefined, stderr: () => undefined },
    );
    expect(overrideCode).toBe(0);

    // 4. Even with --allow-snapshot, TNSSnapshot.blob inside bundleDir itself is always forbidden.
    write(path.join(androidBundleDir, 'TNSSnapshot.blob'), Buffer.from('BLOB'));
    expect(() =>
      packOttoBundle({
        platform: 'android',
        releaseId: 'ota-blob-blocked',
        privateKeyPath: kp.privateKeyPath,
        keyId: kp.keyId,
        projectDir: root,
        allowSnapshot: true,
        outDir: path.join(root, 'out-blob'),
        appId: 'com.example.snap',
        targetBuild: '1',
        runtimeContract: 'android-rc-1',
      }),
    ).toThrowError(OttoError);
  });

  it('packs and verifies NativeScript Vite / Rollup ESM production bundle layouts (#15)', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-pack-vite-'));
    const keysDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-keys-vite-'));
    tempDirs.push(root, keysDir);

    const kp = generateEd25519Keypair({ keyId: 'vite-k1', outDir: keysDir });

    // Simulate standalone .ns-vite-build/android Rollup/Rolldown ESM output without platforms/ dir
    const viteOut = path.join(root, '.ns-vite-build', 'android');
    write(
      path.join(viteOut, 'package.json'),
      JSON.stringify({ name: 'vite-demo', bundler: 'vite', main: './bundle.mjs' }),
    );
    write(path.join(viteOut, 'bundle.mjs'), 'import "./vendor.mjs"; export const ok = 1;\n');
    write(path.join(viteOut, 'vendor.mjs'), 'export const ns = true;\n');
    write(path.join(viteOut, 'activity.android.mjs'), 'export const act = true;\n');
    write(path.join(viteOut, 'rolldown-runtime-B4JZcQaN.mjs'), 'export const rt = 1;\n');
    write(path.join(viteOut, 'ota-vite-lazy-DHwe5PU5.mjs'), 'export const lazy = 2;\n');
    write(path.join(viteOut, 'assets/ota.worker-DNBexF4e.js'), 'self.onmessage = () => {};\n');
    write(path.join(viteOut, 'assets/badge.png'), Buffer.from('PNG_VITE'));
    write(path.join(viteOut, 'fonts/lucide.ttf'), Buffer.from('TTF_VITE'));

    const packed = packOttoBundle({
      platform: 'android',
      releaseId: 'ota-vite-2',
      privateKeyPath: kp.privateKeyPath,
      keyId: kp.keyId,
      projectDir: root,
      outDir: path.join(root, 'out-vite'),
      appId: 'com.getcortexlabs.otavite',
      targetBuild: '1',
      runtimeContract: 'android-vite-v1',
    });

    expect(packed.signedManifest.manifest.entry).toBe('bundle.mjs');
    expect(packed.fileCount).toBe(9);
    expect(
      verifyPackedBundle({
        bundleDir: packed.outDir,
        publicKey: kp.publicKeyRawBase64,
        platform: 'android',
      }).valid,
    ).toBe(true);
  });
});
