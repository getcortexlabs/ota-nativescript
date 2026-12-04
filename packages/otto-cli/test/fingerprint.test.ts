import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  computeRuntimeFingerprint,
  detectAndroidV8SnapshotConfig,
  diffRuntimeFingerprints,
  formatFingerprintDiff,
  normalizeAndroidAppGradle,
  normalizeAndroidSbgBindings,
  normalizeIosInfoPlist,
} from '../src/index.js';

function write(filePath: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function scaffoldMockNsProject(root: string): void {
  write(
    path.join(root, 'package.json'),
    JSON.stringify({
      name: 'demo-app',
      dependencies: {
        '@nativescript/core': '9.1.4',
        '@getcortexlabs/otto-nativescript': '0.1.0-alpha.0',
      },
      devDependencies: {
        '@nativescript/ios': '9.1.1',
        '@nativescript/android': '9.1.3',
      },
    }),
  );
  write(
    path.join(root, 'nativescript.config.ts'),
    `export default { id: 'com.example.demo', android: { markingMode: 'none' } };\n`,
  );

  // Mock installed runtimes + core + ota plugin
  write(
    path.join(root, 'node_modules/@nativescript/ios/package.json'),
    JSON.stringify({ name: '@nativescript/ios', version: '9.1.1' }),
  );
  write(
    path.join(root, 'node_modules/@nativescript/android/package.json'),
    JSON.stringify({ name: '@nativescript/android', version: '9.1.3' }),
  );
  write(
    path.join(root, 'node_modules/@nativescript/core/package.json'),
    JSON.stringify({
      name: '@nativescript/core',
      version: '9.1.4',
      nativescript: { platforms: { ios: '9.0.0', android: '9.0.0' } },
    }),
  );
  write(
    path.join(root, 'node_modules/@nativescript/core/platforms/ios/native-api-usage.json'),
    '{"uses":["UIKit"]}',
  );
  write(
    path.join(root, 'node_modules/@nativescript/core/platforms/android/native-api-usage.json'),
    '{"uses":["android.view.*"]}',
  );
  write(
    path.join(root, 'node_modules/@getcortexlabs/otto-nativescript/package.json'),
    JSON.stringify({ name: '@getcortexlabs/otto-nativescript', version: '0.1.0-alpha.0' }),
  );
  write(
    path.join(
      root,
      'node_modules/@getcortexlabs/otto-nativescript/platforms/ios/src/CortexOtaMain.m',
    ),
    '// ios bootstrapper v1',
  );
  write(
    path.join(
      root,
      'node_modules/@getcortexlabs/otto-nativescript/platforms/android/native-src/java/com/getcortexlabs/ota/OtaBootstrapper.java',
    ),
    '// android bootstrapper v1',
  );

  // App_Resources
  write(
    path.join(root, 'App_Resources/iOS/Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
\t<key>CFBundleShortVersionString</key>
\t<string>1.0.0</string>
\t<key>CFBundleVersion</key>
\t<string>1</string>
\t<key>CortexOtaRuntimeContract</key>
\t<string>ios-rc-old</string>
</dict>
</plist>
`,
  );
  write(path.join(root, 'App_Resources/iOS/build.xcconfig'), 'IPHONEOS_DEPLOYMENT_TARGET = 15.0\n');

  write(
    path.join(root, 'App_Resources/Android/app.gradle'),
    `android {\n  defaultConfig {\n    minSdkVersion 24\n    versionCode 1\n    versionName "1.0.0"\n  }\n}\n`,
  );
  write(
    path.join(root, 'App_Resources/Android/src/main/AndroidManifest.xml'),
    `<manifest><uses-permission android:name="android.permission.INTERNET"/></manifest>\n`,
  );

  // Prepared iOS artifacts
  write(path.join(root, 'platforms/ios/demoapp/app/package.json'), '{"main":"bundle"}\n');
  write(path.join(root, 'platforms/ios/demoapp/app/bundle.mjs'), 'console.log("v1");\n');
  write(path.join(root, 'platforms/ios/demoapp/app/assets/logo.png'), Buffer.from('PNG_V1'));
  write(
    path.join(root, 'platforms/ios/build/Release-iphoneos/metadata-arm64.bin'),
    Buffer.from('META_IOS_1'),
  );

  // Prepared Android artifacts
  write(
    path.join(root, 'platforms/android/app/src/main/assets/app/package.json'),
    '{"main":"bundle"}\n',
  );
  write(
    path.join(root, 'platforms/android/app/src/main/assets/app/bundle.mjs'),
    'console.log("v1");\n',
  );
  write(
    path.join(root, 'platforms/android/app/src/main/assets/metadata/treeNodeStream.dat'),
    Buffer.from('META_ANDROID_1'),
  );
  write(
    path.join(root, 'platforms/android/build-tools/sbg-bindings.txt'),
    [
      'android.view.View.OnClickListener*vendor*2*10042**onClick***',
      'java.lang.Runnable*bundle*1*555**run***',
    ].join('\n'),
  );
}

describe('runtime compatibility fingerprinting (#11)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('normalizes volatile Info.plist, app.gradle and sbg-bindings.txt fields', () => {
    const plistA = `<dict><key>CFBundleVersion</key><string>1</string><key>CortexOtaConfigBase64</key><string>AAA</string><key>LSRequiresIPhoneOS</key><true/></dict>`;
    const plistB = `<dict><key>CFBundleVersion</key><string>99</string><key>CortexOtaConfigBase64</key><string>ZZZ</string><key>LSRequiresIPhoneOS</key><true/></dict>`;
    expect(normalizeIosInfoPlist(plistA)).toBe(normalizeIosInfoPlist(plistB));

    const gradleA = `android {\n  defaultConfig {\n    minSdkVersion 24\n    versionCode 1\n    versionName "1.0.0"\n  }\n}`;
    const gradleB = `android {\n  defaultConfig {\n    minSdkVersion 24\n    versionCode 7\n    versionName "1.2.3"\n  }\n}`;
    expect(normalizeAndroidAppGradle(gradleA)).toBe(normalizeAndroidAppGradle(gradleB));

    const sbgA = [
      'java.lang.Runnable*bundle*1*100**run***',
      'android.view.View.OnClickListener*vendor*2*900**onClick***',
      'androidx.appcompat.app.AppCompatActivity*****onCreate,onDestroy*com.tns.NativeScriptActivity*vendor.mjs*',
      'java.lang.Object*vendor*2*217104*ClickListenerImpl*onClick***android.view.View.OnClickListener',
    ].join('\n');
    const sbgB = [
      'java.lang.Object*vendor*2*999999*ClickListenerImpl*onClick***android.view.View.OnClickListener',
      'androidx.appcompat.app.AppCompatActivity*****onDestroy,onCreate*com.tns.NativeScriptActivity*other-chunk.mjs*',
      'android.view.View.OnClickListener*vendor*2*99999**onClick***',
      'java.lang.Runnable*bundle*1*4200**run***',
    ].join('\n');
    expect(normalizeAndroidSbgBindings(sbgA)).toEqual(normalizeAndroidSbgBindings(sbgB));
    expect(normalizeAndroidSbgBindings(sbgA)).toContain(
      'androidx.appcompat.app.AppCompatActivity|com.tns.NativeScriptActivity|onCreate,onDestroy|',
    );
    expect(normalizeAndroidSbgBindings(sbgA)).toContain(
      'java.lang.Object|ClickListenerImpl|onClick|android.view.View.OnClickListener',
    );
    // Adding an implemented Java interface must change the normalized signature.
    const sbgWithExtraInterface = `${sbgA}\njava.lang.Object*vendor*2*217104*ClickListenerImpl*onClick***android.view.View.OnClickListener,android.view.View.OnLongClickListener`;
    expect(normalizeAndroidSbgBindings(sbgWithExtraInterface)).not.toEqual(
      normalizeAndroidSbgBindings(sbgA),
    );
  });

  it('produces identical per-platform hashes across clean runs and stays stable across pure JS/asset edits', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-fp-'));
    tempDirs.push(root);
    scaffoldMockNsProject(root);

    const ios1 = computeRuntimeFingerprint({ projectDir: root, platform: 'ios' });
    const ios2 = computeRuntimeFingerprint({ projectDir: root, platform: 'ios' });
    expect(ios1.runtimeContract).toBe(ios2.runtimeContract);
    expect(ios1.metadataSource).toBe('build-artifacts');
    expect(ios1.targetBuild).toBe('1');

    const and1 = computeRuntimeFingerprint({ projectDir: root, platform: 'android' });
    const and2 = computeRuntimeFingerprint({ projectDir: root, platform: 'android' });
    expect(and1.runtimeContract).toBe(and2.runtimeContract);
    expect(and1.metadataSource).toBe('build-artifacts');

    // Pure JS, asset, build number, and SBG column-offset edits must NOT trigger drift.
    write(
      path.join(root, 'platforms/ios/demoapp/app/bundle.mjs'),
      'console.log("v2 fixed bug");\n',
    );
    write(
      path.join(root, 'platforms/ios/demoapp/app/assets/logo.png'),
      Buffer.from('PNG_V2_BIGGER'),
    );
    write(
      path.join(root, 'platforms/android/app/src/main/assets/app/bundle.mjs'),
      'console.log("v2 fixed bug");\n',
    );
    write(
      path.join(root, 'platforms/android/build-tools/sbg-bindings.txt'),
      [
        'android.view.View.OnClickListener*vendor*2*555555**onClick***',
        'java.lang.Runnable*bundle*1*88888**run***',
      ].join('\n'),
    );

    const iosAfterJs = computeRuntimeFingerprint({ projectDir: root, platform: 'ios' });
    const andAfterJs = computeRuntimeFingerprint({ projectDir: root, platform: 'android' });
    expect(diffRuntimeFingerprints(ios1, iosAfterJs).compatible).toBe(true);
    expect(diffRuntimeFingerprints(and1, andAfterJs).compatible).toBe(true);
  });

  it('detects native plugin, permission, runtime version, metadata and static binding drift with clear diffs', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-fp-drift-'));
    tempDirs.push(root);
    scaffoldMockNsProject(root);

    const iosBase = computeRuntimeFingerprint({ projectDir: root, platform: 'ios' });
    const andBase = computeRuntimeFingerprint({ projectDir: root, platform: 'android' });

    // 1. Add camera permission to Info.plist & AndroidManifest.xml
    write(
      path.join(root, 'App_Resources/iOS/Info.plist'),
      `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
\t<key>CFBundleShortVersionString</key>
\t<string>1.0.0</string>
\t<key>CFBundleVersion</key>
\t<string>1</string>
\t<key>NSCameraUsageDescription</key>
\t<string>Camera access</string>
</dict>
</plist>
`,
    );
    write(
      path.join(root, 'App_Resources/Android/src/main/AndroidManifest.xml'),
      `<manifest><uses-permission android:name="android.permission.INTERNET"/><uses-permission android:name="android.permission.CAMERA"/></manifest>\n`,
    );

    // 2. Add a native plugin
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    pkg.dependencies['@nativescript/camera'] = '5.1.0';
    write(path.join(root, 'package.json'), JSON.stringify(pkg));
    write(
      path.join(root, 'node_modules/@nativescript/camera/package.json'),
      JSON.stringify({ name: '@nativescript/camera', version: '5.1.0' }),
    );
    write(
      path.join(root, 'node_modules/@nativescript/camera/platforms/ios/Podfile'),
      'pod "CameraKit"\n',
    );
    write(
      path.join(root, 'node_modules/@nativescript/camera/platforms/android/include.gradle'),
      'dependencies { implementation "androidx.camera:camera-core:1.4.0" }\n',
    );

    // 3. Bump @nativescript/ios runtime version
    write(
      path.join(root, 'node_modules/@nativescript/ios/package.json'),
      JSON.stringify({ name: '@nativescript/ios', version: '9.2.0' }),
    );

    // 4. Add a new static native binding on Android & ObjC protocol on iOS
    write(
      path.join(root, 'platforms/android/build-tools/sbg-bindings.txt'),
      [
        'android.view.View.OnClickListener*vendor*2*10042**onClick***',
        'java.lang.Runnable*bundle*1*555**run***',
        'android.content.BroadcastReceiver*bundle*1*900*com.example.MyReceiver*onReceive***',
      ].join('\n'),
    );
    write(
      path.join(root, 'platforms/ios/demoapp/app/bundle.mjs'),
      'class MyDelegate extends NSObject {} MyDelegate.ObjCProtocols = [UNUserNotificationCenterDelegate];\n',
    );

    // 5. Mutate generated metadata binary on Android
    write(
      path.join(root, 'platforms/android/app/src/main/assets/metadata/treeNodeStream.dat'),
      Buffer.from('META_ANDROID_2_NEW_APIS'),
    );

    const iosDrift = diffRuntimeFingerprints(
      iosBase,
      computeRuntimeFingerprint({ projectDir: root, platform: 'ios' }),
    );
    expect(iosDrift.compatible).toBe(false);
    expect(new Set(iosDrift.changes.map((c) => c.section))).toEqual(
      new Set(['runtime', 'nativePlugins', 'nativeConfigAndResources', 'staticBindings']),
    );
    const iosReport = formatFingerprintDiff(iosDrift);
    expect(iosReport).toContain('[runtime]');
    expect(iosReport).toContain('[nativePlugins]');
    expect(iosReport).toContain('[nativeConfigAndResources]');
    expect(iosReport).toContain('[staticBindings]');

    const andDrift = diffRuntimeFingerprints(
      andBase,
      computeRuntimeFingerprint({ projectDir: root, platform: 'android' }),
    );
    expect(andDrift.compatible).toBe(false);
    expect(new Set(andDrift.changes.map((c) => c.section))).toEqual(
      new Set(['nativePlugins', 'nativeConfigAndResources', 'generatedMetadata', 'staticBindings']),
    );
    const andReport = formatFingerprintDiff(andDrift);
    expect(andReport).toContain('[generatedMetadata]');
    expect(andReport).toContain('android.content.BroadcastReceiver');
  });

  it('captures Android V8 heap snapshot artifacts and V8 codeCache config in the runtime fingerprint (#16)', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-fp-snapshot-'));
    tempDirs.push(root);
    scaffoldMockNsProject(root);

    const baseInspect = detectAndroidV8SnapshotConfig({ projectDir: root });
    expect(baseInspect.detected).toBe(false);
    expect(baseInspect.codeCacheEnabled).toBe(false);
    expect(baseInspect.artifacts).toEqual([]);

    const baseFp = computeRuntimeFingerprint({ projectDir: root, platform: 'android' });
    expect(baseFp.sections.runtime.entries['android:v8Snapshot']).toBe('disabled');
    expect(baseFp.sections.runtime.entries['android:v8CodeCache']).toBe('disabled');

    // Enabling android.codeCache: true (NativeScript 9.x replacement) updates runtime fingerprint
    // without flagging legacy V8 heap snapshots.
    write(
      path.join(root, 'nativescript.config.ts'),
      `export default { id: 'com.example.demo', android: { markingMode: 'none', codeCache: true, v8Flags: '--expose_gc' } };\n`,
    );
    const codeCacheInspect = detectAndroidV8SnapshotConfig({ projectDir: root });
    expect(codeCacheInspect.detected).toBe(false);
    expect(codeCacheInspect.codeCacheEnabled).toBe(true);
    expect(codeCacheInspect.v8Flags).toBe('--expose_gc');

    const codeCacheFp = computeRuntimeFingerprint({ projectDir: root, platform: 'android' });
    expect(codeCacheFp.sections.runtime.entries['android:v8CodeCache']).toBe('enabled');
    expect(codeCacheFp.sections.runtime.entries['android:v8Flags']).toBe('--expose_gc');
    expect(diffRuntimeFingerprints(baseFp, codeCacheFp).compatible).toBe(false);

    // Adding a V8 heap snapshot shared library triggers snapshot detection and runtime drift.
    write(
      path.join(
        root,
        'platforms/android/app/snapshot-build/build/ndk-build/libs/arm64-v8a/libsnapshot.so',
      ),
      Buffer.from('ELF_SNAPSHOT'),
    );
    const snapInspect = detectAndroidV8SnapshotConfig({ projectDir: root });
    expect(snapInspect.detected).toBe(true);
    expect(snapInspect.artifacts).toContain(
      'platforms/android/app/snapshot-build/build/ndk-build/libs/arm64-v8a/libsnapshot.so',
    );

    const snapFp = computeRuntimeFingerprint({ projectDir: root, platform: 'android' });
    expect(snapFp.sections.runtime.entries['android:v8Snapshot']).toMatch(/^enabled:[0-9a-f]{64}$/);
    const snapDiff = diffRuntimeFingerprints(codeCacheFp, snapFp);
    expect(snapDiff.compatible).toBe(false);
    expect(snapDiff.changes.some((c) => c.key === 'android:v8Snapshot')).toBe(true);
  });
});
