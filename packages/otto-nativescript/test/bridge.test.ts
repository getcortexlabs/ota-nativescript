import { afterEach, describe, expect, it } from 'vitest';
import { createNativeStorageProvider, getBootInfo, markReady } from '../src/index.js';

describe('native bridge wrapper', () => {
  const g = globalThis as Record<string, unknown>;

  afterEach(() => {
    delete g.CortexOtaBootstrapper;
    delete g.com;
  });

  it('returns null / false safely when no native bootstrapper is present', () => {
    expect(getBootInfo()).toBeNull();
    expect(markReady()).toBe(false);
  });

  it('reads boot info and marks ready via iOS global bridge', () => {
    let confirmed = false;
    g.CortexOtaBootstrapper = {
      getBootInfoJson: () =>
        JSON.stringify({
          source: 'ota',
          releaseId: 'ota-105',
          bundlePath: '/var/mobile/ApplicationSupport/ota/releases/ota-105',
          binaryVersion: '1.0.0',
          targetBuild: '42',
          runtimeContract: 'ios-rc-1',
          pendingConfirmation: true,
          launchAttempts: 1,
          lastRecovery: null,
        }),
      markReady: () => {
        confirmed = true;
        return true;
      },
      embeddedAppPath: () => '/var/containers/Bundle/App.app/app',
      copyFileTo: (src: string, dst: string) => src.endsWith('a.png') && dst.endsWith('a.png'),
    };

    const info = getBootInfo();
    expect(info?.source).toBe('ota');
    expect(info?.releaseId).toBe('ota-105');
    expect(markReady()).toBe(true);
    expect(confirmed).toBe(true);

    const storage = createNativeStorageProvider();
    expect(storage.getEmbeddedAppPath?.()).toBe('/var/containers/Bundle/App.app/app');
    expect(storage.copyFile?.('/src/a.png', '/dst/a.png')).toBe(true);
  });

  it('reads boot info and marks ready via Android global bridge', () => {
    let confirmed = false;
    g.com = {
      getcortexlabs: {
        ota: {
          OtaBootstrapper: {
            getBootInfoJson: () =>
              JSON.stringify({
                source: 'embedded',
                releaseId: null,
                bundlePath: '/data/user/0/com.example/files/app',
                binaryVersion: '1.0.0',
                targetBuild: '42',
                runtimeContract: 'android-rc-1',
                pendingConfirmation: false,
                launchAttempts: 0,
                lastRecovery: null,
              }),
            markReady: () => {
              confirmed = true;
              return true;
            },
            getEmbeddedAppPath: () => '/data/user/0/com.example/files/ota/embedded/app',
            copyFile: (src: string, dst: string) => src.endsWith('b.ttf') && dst.endsWith('b.ttf'),
          },
        },
      },
    };

    const info = getBootInfo();
    expect(info?.source).toBe('embedded');
    expect(markReady()).toBe(true);
    expect(confirmed).toBe(true);

    const storage = createNativeStorageProvider();
    expect(storage.getEmbeddedAppPath?.()).toBe('/data/user/0/com.example/files/ota/embedded/app');
    expect(storage.copyFile?.('/src/b.ttf', '/dst/b.ttf')).toBe(true);
  });
});
