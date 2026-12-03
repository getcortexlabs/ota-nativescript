import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  HttpUpdateClient,
  OTA_ERROR_CODES,
  OtaError,
  createDefaultBootState,
  createOtaUpdates,
  encodeDirectiveSigningPayload,
  encodeManifestSigningPayload,
  type NativeBootInfo,
  type OtaCryptoProvider,
  type OtaFileDownloader,
  type OtaLifecycleEvent,
  type OtaStorageProvider,
  type ReleaseManifest,
  type UpdateClient,
  type UpdateDirective,
} from '../src/index.js';

const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

type MockRouteHandler = (
  url: string,
  init?: RequestInit,
) =>
  | Promise<{ status?: number; body?: string | Uint8Array }>
  | { status?: number; body?: string | Uint8Array };

function createMockFetch(handler: MockRouteHandler): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (init?.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const res = await handler(url, init);
    const status = res.status ?? 200;
    const rawBody = res.body ?? '';
    const bytes = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : Buffer.from(rawBody);
    return new Response(bytes, {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
}

function createHarness(mockFetch: typeof fetch) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-sdk-test-'));
  const keyPair = crypto.generateKeyPairSync('ed25519');
  const spki = keyPair.publicKey.export({ format: 'der', type: 'spki' });
  const publicKeyRawBase64 = spki.subarray(spki.length - 32).toString('base64');
  const keyId = 'test-key-1';

  const statePath = path.join(root, 'state.json');
  const initialBinary = {
    binaryVersion: '1.0.0',
    targetBuild: '42',
    runtimeContract: 'ios-rc-1',
  };
  fs.writeFileSync(statePath, JSON.stringify(createDefaultBootState(initialBinary, 1)));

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

  const storage: OtaStorageProvider = {
    getOtaRootPath: () => root,
    readStateJson: () => (fs.existsSync(statePath) ? fs.readFileSync(statePath, 'utf8') : ''),
    writeStateJsonAtomic: (json) => {
      const tmp = `${statePath}.tmp`;
      fs.writeFileSync(tmp, json, 'utf8');
      fs.renameSync(tmp, statePath);
      return true;
    },
    inspectDirectory: (dir) => walk(dir),
    moveDirectoryAtomic: (src, dst) => {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      if (fs.existsSync(dst)) fs.rmSync(dst, { recursive: true, force: true });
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

  const nodeCrypto: OtaCryptoProvider = {
    verifyEd25519(pubBase64, sigBase64, msgBytes) {
      const raw = Buffer.from(pubBase64, 'base64');
      const pubKey = crypto.createPublicKey({
        key: Buffer.concat([SPKI_ED25519_PREFIX, raw]),
        format: 'der',
        type: 'spki',
      });
      return crypto.verify(null, msgBytes, pubKey, Buffer.from(sigBase64, 'base64'));
    },
    sha256File(filePath) {
      return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
    },
  };

  const downloader: OtaFileDownloader = {
    async downloadFile(url, destinationPath, options) {
      if (options.signal?.aborted) {
        throw new OtaError(OTA_ERROR_CODES.DOWNLOAD_ABORTED, 'Aborted');
      }
      const res = await mockFetch(url, { signal: options.signal });
      if (!res.ok) {
        throw new OtaError(OTA_ERROR_CODES.DOWNLOAD_FAILED, `HTTP ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (options.maxBytes > 0 && buf.length > options.maxBytes) {
        throw new OtaError(OTA_ERROR_CODES.SIZE_MISMATCH, 'Exceeds maxBytes');
      }
      fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
      fs.writeFileSync(destinationPath, buf);
    },
  };

  const signManifest = (manifest: ReleaseManifest) => ({
    manifest,
    signature: {
      algorithm: 'ed25519' as const,
      keyId,
      signature: crypto
        .sign(null, encodeManifestSigningPayload(manifest), keyPair.privateKey)
        .toString('base64'),
    },
  });

  const signDirective = (directive: UpdateDirective) => ({
    directive,
    signature: {
      algorithm: 'ed25519' as const,
      keyId,
      signature: crypto
        .sign(null, encodeDirectiveSigningPayload(directive), keyPair.privateKey)
        .toString('base64'),
    },
  });

  return {
    root,
    statePath,
    keyId,
    publicKeyRawBase64,
    storage,
    nodeCrypto,
    downloader,
    signManifest,
    signDirective,
  };
}

function makeBundleFiles(variant: string): Record<string, Buffer> {
  return {
    'package.json': Buffer.from('{"main":"bundle"}\n'),
    'bundle.mjs': Buffer.from(`export const variant = ${JSON.stringify(variant)};\n`),
    'assets/badge.png': Buffer.from(`PNG_${variant}`),
  };
}

function buildManifest(releaseId: string, files: Record<string, Buffer>): ReleaseManifest {
  return {
    protocolVersion: 1,
    appId: 'com.getcortexlabs.example',
    platform: 'ios',
    targetBuild: '42',
    runtimeContract: 'ios-rc-1',
    releaseId,
    entry: 'bundle.mjs',
    createdAt: '2026-12-03T00:00:00Z',
    files: Object.entries(files).map(([filePath, buf]) => ({
      path: filePath,
      size: buf.length,
      sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    })),
  };
}

describe('staging manager, HttpUpdateClient, GC and public SDK API (#8, #10)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('downloads, verifies, atomically stages a signed release, emits events and collects garbage', async () => {
    const baseUrl = 'https://updates.example.com';
    const files = makeBundleFiles('ota-105');
    const manifest = buildManifest('ota-105', files);
    const reportedEvents: unknown[] = [];

    let signDirectiveFn!: (d: UpdateDirective) => unknown;
    let signManifestFn!: (m: ReleaseManifest) => unknown;

    const mockFetch = createMockFetch((url, init) => {
      if (url === `${baseUrl}/check` && init?.method === 'POST') {
        const directive: UpdateDirective = {
          protocolVersion: 1,
          directiveId: 'dir-5',
          directiveSeq: 5,
          issuedAt: '2026-12-03T00:01:00Z',
          appId: 'com.getcortexlabs.example',
          platform: 'ios',
          targetBuild: '42',
          runtimeContract: 'ios-rc-1',
          channel: 'production',
          action: 'update',
          releaseId: 'ota-105',
          manifestUrl: `${baseUrl}/releases/ota-105/manifest.json`,
          assetBaseUrl: `${baseUrl}/releases/ota-105/files/`,
        };
        return {
          body: JSON.stringify({
            protocolVersion: 1,
            status: 'directive',
            signedDirective: signDirectiveFn(directive),
          }),
        };
      }

      if (url === `${baseUrl}/releases/ota-105/manifest.json`) {
        return { body: JSON.stringify(signManifestFn(manifest)) };
      }

      if (url.startsWith(`${baseUrl}/releases/ota-105/files/`)) {
        const rel = url.slice(`${baseUrl}/releases/ota-105/files/`.length);
        const data = files[rel];
        if (data) return { body: data };
      }

      if (url === `${baseUrl}/events` && init?.method === 'POST') {
        reportedEvents.push(JSON.parse(String(init.body)));
        return { status: 204 };
      }

      return { status: 404 };
    });

    const h = createHarness(mockFetch);
    tempDirs.push(h.root);
    signDirectiveFn = h.signDirective;
    signManifestFn = h.signManifest;

    // Seed obsolete release folders and orphaned staging folder to prove GC cleanup.
    fs.mkdirSync(path.join(h.root, 'releases/ota-obsolete-1/app'), { recursive: true });
    fs.mkdirSync(path.join(h.root, 'releases/ota-103/app'), { recursive: true });
    fs.mkdirSync(path.join(h.root, 'staging/killed-prev-download'), { recursive: true });
    const seedState = JSON.parse(fs.readFileSync(h.statePath, 'utf8'));
    seedState.confirmedReleaseId = 'ota-103';
    fs.writeFileSync(h.statePath, JSON.stringify(seedState));

    const bootInfo: NativeBootInfo = {
      source: 'ota',
      releaseId: 'ota-103',
      bundlePath: path.join(h.root, 'releases/ota-103/app'),
      binaryVersion: '1.0.0',
      targetBuild: '42',
      runtimeContract: 'ios-rc-1',
      pendingConfirmation: false,
      launchAttempts: 0,
      lastRecovery: null,
    };

    const httpClient = new HttpUpdateClient({
      endpoint: `${baseUrl}/check`,
      eventsEndpoint: `${baseUrl}/events`,
      fetchImpl: mockFetch,
    });

    const sdk = createOtaUpdates({
      platform: 'ios',
      config: {
        appId: 'com.getcortexlabs.example',
        endpoint: `${baseUrl}/check`,
        eventsEndpoint: `${baseUrl}/events`,
        channel: 'production',
        runtimeContract: 'ios-rc-1',
        publicKeys: { [h.keyId]: h.publicKeyRawBase64 },
      },
      client: httpClient,
      crypto: h.nodeCrypto,
      storage: h.storage,
      downloader: h.downloader,
      bootBridge: {
        getBootInfo: () => bootInfo,
        markReady: () => true,
      },
    });

    const localEvents: OtaLifecycleEvent[] = [];
    sdk.onEvent((ev) => localEvents.push(ev));

    const progressUpdates: number[] = [];
    const result = await sdk.checkAndStage({
      onProgress: (p) => progressUpdates.push(p.filesCompleted),
    });

    expect(result.status).toBe('staged');
    if (result.status === 'staged') {
      expect(result.releaseId).toBe('ota-105');
      expect(result.fileCount).toBe(3);
    }
    expect(progressUpdates).toEqual([1, 2, 3]);

    const nextState = JSON.parse(fs.readFileSync(h.statePath, 'utf8'));
    expect(nextState.stagedReleaseId).toBe('ota-105');
    expect(nextState.confirmedReleaseId).toBe('ota-103');
    expect(nextState.lastDirectiveSeq).toBe(5);
    expect(fs.existsSync(path.join(h.root, 'releases/ota-105/app/bundle.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(h.root, 'releases/ota-103/app'))).toBe(true);
    expect(fs.existsSync(path.join(h.root, 'releases/ota-obsolete-1'))).toBe(false);
    expect(fs.existsSync(path.join(h.root, 'staging/killed-prev-download'))).toBe(false);
    expect(localEvents.map((e) => e.type)).toEqual(['download_completed', 'staged']);
    expect(reportedEvents).toHaveLength(2);
  });

  it('discards temp dir and keeps active state untouched on tampered asset, dropped mid-download or abort', async () => {
    const baseUrl = 'https://updates.example.com';
    const files = makeBundleFiles('ota-bad');
    const manifest = buildManifest('ota-bad', files);

    let mode: 'tampered' | 'drop-midway' | 'ok' = 'tampered';
    let signManifestFn!: (m: ReleaseManifest) => unknown;

    const mockFetch = createMockFetch((url) => {
      if (url === `${baseUrl}/manifest.json`) {
        return { body: JSON.stringify(signManifestFn(manifest)) };
      }
      if (url.startsWith(`${baseUrl}/files/`)) {
        const rel = url.slice(`${baseUrl}/files/`.length);
        if (mode === 'tampered' && rel === 'bundle.mjs') {
          return { body: Buffer.from('X'.repeat(files['bundle.mjs']!.length)) };
        }
        if (mode === 'drop-midway' && rel === 'assets/badge.png') {
          return { status: 503 };
        }
        return { body: files[rel]! };
      }
      return { status: 404 };
    });

    const h = createHarness(mockFetch);
    tempDirs.push(h.root);
    signManifestFn = h.signManifest;

    const originalState = fs.readFileSync(h.statePath, 'utf8');
    const directive: UpdateDirective = {
      protocolVersion: 1,
      directiveId: 'dir-bad',
      directiveSeq: 2,
      issuedAt: '2026-12-03T00:01:00Z',
      appId: 'com.getcortexlabs.example',
      platform: 'ios',
      targetBuild: '42',
      runtimeContract: 'ios-rc-1',
      channel: 'production',
      action: 'update',
      releaseId: 'ota-bad',
      manifestUrl: `${baseUrl}/manifest.json`,
      assetBaseUrl: `${baseUrl}/files/`,
    };

    const sdk = createOtaUpdates({
      platform: 'ios',
      config: {
        appId: 'com.getcortexlabs.example',
        endpoint: `${baseUrl}/check`,
        channel: 'production',
        runtimeContract: 'ios-rc-1',
        publicKeys: { [h.keyId]: h.publicKeyRawBase64 },
      },
      client: new HttpUpdateClient({ endpoint: `${baseUrl}/check`, fetchImpl: mockFetch }),
      crypto: h.nodeCrypto,
      storage: h.storage,
      downloader: h.downloader,
      bootBridge: {
        getBootInfo: () => ({
          source: 'embedded',
          releaseId: null,
          bundlePath: '/embedded/app',
          binaryVersion: '1.0.0',
          targetBuild: '42',
          runtimeContract: 'ios-rc-1',
          pendingConfirmation: false,
          launchAttempts: 0,
          lastRecovery: null,
        }),
        markReady: () => true,
      },
    });

    const events: OtaLifecycleEvent[] = [];
    sdk.onEvent((e) => events.push(e));

    // 1. Tampered file -> HASH_MISMATCH
    await expect(sdk.downloadAndStage(directive)).rejects.toMatchObject({
      code: OTA_ERROR_CODES.HASH_MISMATCH,
    });
    expect(fs.readFileSync(h.statePath, 'utf8')).toBe(originalState);
    expect(h.storage.listDirectories(path.join(h.root, 'staging'))).toEqual([]);
    expect(fs.existsSync(path.join(h.root, 'releases/ota-bad'))).toBe(false);
    expect(events.at(-1)?.type).toBe('validation_failed');

    // 2. Network drops midway through downloading the third file -> DOWNLOAD_FAILED + cleanup
    mode = 'drop-midway';
    await expect(sdk.downloadAndStage(directive)).rejects.toMatchObject({
      code: OTA_ERROR_CODES.DOWNLOAD_FAILED,
    });
    expect(fs.readFileSync(h.statePath, 'utf8')).toBe(originalState);
    expect(h.storage.listDirectories(path.join(h.root, 'staging'))).toEqual([]);
    expect(fs.existsSync(path.join(h.root, 'releases/ota-bad'))).toBe(false);

    // 3. Aborted via AbortController -> DOWNLOAD_ABORTED + cleanup
    mode = 'ok';
    const ac = new AbortController();
    ac.abort();
    await expect(sdk.downloadAndStage(directive, { signal: ac.signal })).rejects.toMatchObject({
      code: OTA_ERROR_CODES.DOWNLOAD_ABORTED,
    });
    expect(fs.readFileSync(h.statePath, 'utf8')).toBe(originalState);
    expect(h.storage.listDirectories(path.join(h.root, 'staging'))).toEqual([]);
  });

  it('enforces HTTPS by default and keeps startup resilient when offline or receiving 5xx', async () => {
    expect(
      () => new HttpUpdateClient({ endpoint: 'http://insecure.example.com/check' }),
    ).toThrowError(OtaError);

    const offlineFetch = createMockFetch(() => ({ status: 503 }));
    const h = createHarness(offlineFetch);
    tempDirs.push(h.root);

    const sdk = createOtaUpdates({
      platform: 'ios',
      config: {
        appId: 'com.getcortexlabs.example',
        endpoint: 'https://updates.example.com/check',
        eventsEndpoint: 'https://updates.example.com/events',
        channel: 'production',
        runtimeContract: 'ios-rc-1',
        publicKeys: { [h.keyId]: h.publicKeyRawBase64 },
      },
      client: new HttpUpdateClient({
        endpoint: 'https://updates.example.com/check',
        eventsEndpoint: 'https://updates.example.com/events',
        fetchImpl: offlineFetch,
      }),
      crypto: h.nodeCrypto,
      storage: h.storage,
      downloader: h.downloader,
      bootBridge: {
        getBootInfo: () => ({
          source: 'embedded',
          releaseId: null,
          bundlePath: '/embedded/app',
          binaryVersion: '1.0.0',
          targetBuild: '42',
          runtimeContract: 'ios-rc-1',
          pendingConfirmation: false,
          launchAttempts: 0,
          lastRecovery: null,
        }),
        markReady: () => true,
      },
    });

    // markReady succeeds completely offline even when eventsEndpoint returns 503.
    expect(sdk.markReady()).toBe(true);
    await expect(sdk.checkAndStage()).rejects.toMatchObject({
      code: OTA_ERROR_CODES.DOWNLOAD_FAILED,
    });
  });

  it('supports server-directed rollback_to_embedded, recovery events, and custom UpdateClient', async () => {
    const noopFetch = createMockFetch(() => ({ status: 404 }));
    const h = createHarness(noopFetch);
    tempDirs.push(h.root);

    const rollbackDirective: UpdateDirective = {
      protocolVersion: 1,
      directiveId: 'dir-rollback',
      directiveSeq: 9,
      issuedAt: '2026-12-03T00:05:00Z',
      appId: 'com.getcortexlabs.example',
      platform: 'ios',
      targetBuild: '42',
      runtimeContract: 'ios-rc-1',
      channel: 'production',
      action: 'rollback_to_embedded',
    };

    const customClient: UpdateClient = {
      async check() {
        return {
          protocolVersion: 1,
          status: 'directive',
          signedDirective: h.signDirective(rollbackDirective),
        };
      },
      async fetchManifest() {
        throw new Error('fetchManifest should not be called for rollback_to_embedded');
      },
      async reportEvent() {
        throw new Error('simulated offline telemetry failure');
      },
    };

    const bootInfo: NativeBootInfo = {
      source: 'ota',
      releaseId: 'ota-104',
      bundlePath: path.join(h.root, 'releases/ota-104/app'),
      binaryVersion: '1.0.0',
      targetBuild: '42',
      runtimeContract: 'ios-rc-1',
      pendingConfirmation: false,
      launchAttempts: 0,
      lastRecovery: {
        failedReleaseId: 'ota-105',
        recoveredTo: 'ota',
        recoveredReleaseId: 'ota-104',
        attempts: 1,
        recoveredAt: '2026-12-03T00:04:00Z',
      },
    };

    const sdk = createOtaUpdates({
      platform: 'ios',
      config: {
        appId: 'com.getcortexlabs.example',
        endpoint: 'https://updates.example.com/check',
        channel: 'production',
        runtimeContract: 'ios-rc-1',
        publicKeys: { [h.keyId]: h.publicKeyRawBase64 },
      },
      client: customClient,
      crypto: h.nodeCrypto,
      storage: h.storage,
      downloader: h.downloader,
      reportEventsRemotely: true,
      bootBridge: {
        getBootInfo: () => bootInfo,
        markReady: () => true,
      },
    });

    const events: OtaLifecycleEvent[] = [];
    sdk.onEvent((e) => events.push(e));

    expect(sdk.markReady()).toBe(true);
    expect(sdk.getCurrentRelease()).toBe('ota-104');
    expect(events.map((e) => e.type)).toEqual(['recovered_fallback', 'startup_confirmed']);

    // Repeated markReady() does not emit a duplicate recovered_fallback event.
    expect(sdk.markReady()).toBe(true);
    expect(events.filter((e) => e.type === 'recovered_fallback')).toHaveLength(1);

    const stageRes = await sdk.checkAndStage();
    expect(stageRes).toEqual({ status: 'rollback_staged' });
    const nextState = JSON.parse(fs.readFileSync(h.statePath, 'utf8'));
    expect(nextState.stagedRollbackToEmbedded).toBe(true);
    expect(nextState.lastDirectiveSeq).toBe(9);
  });

  it('serializes concurrent downloadAndStage calls safely', async () => {
    const baseUrl = 'https://updates.example.com';
    const files1 = makeBundleFiles('ota-201');
    const files2 = makeBundleFiles('ota-202');
    const manifest1 = buildManifest('ota-201', files1);
    const manifest2 = buildManifest('ota-202', files2);

    let signManifestFn!: (m: ReleaseManifest) => unknown;
    const mockFetch = createMockFetch(async (url) => {
      if (url === `${baseUrl}/m1.json`) return { body: JSON.stringify(signManifestFn(manifest1)) };
      if (url === `${baseUrl}/m2.json`) return { body: JSON.stringify(signManifestFn(manifest2)) };
      if (url.startsWith(`${baseUrl}/f1/`)) {
        const rel = url.slice(`${baseUrl}/f1/`.length);
        await new Promise((r) => setTimeout(r, 15));
        return { body: files1[rel]! };
      }
      if (url.startsWith(`${baseUrl}/f2/`)) {
        const rel = url.slice(`${baseUrl}/f2/`.length);
        return { body: files2[rel]! };
      }
      return { status: 404 };
    });

    const h = createHarness(mockFetch);
    tempDirs.push(h.root);
    signManifestFn = h.signManifest;

    const sdk = createOtaUpdates({
      platform: 'ios',
      config: {
        appId: 'com.getcortexlabs.example',
        endpoint: `${baseUrl}/check`,
        channel: 'production',
        runtimeContract: 'ios-rc-1',
        publicKeys: { [h.keyId]: h.publicKeyRawBase64 },
      },
      client: new HttpUpdateClient({ endpoint: `${baseUrl}/check`, fetchImpl: mockFetch }),
      crypto: h.nodeCrypto,
      storage: h.storage,
      downloader: h.downloader,
      bootBridge: {
        getBootInfo: () => ({
          source: 'embedded',
          releaseId: null,
          bundlePath: '/embedded/app',
          binaryVersion: '1.0.0',
          targetBuild: '42',
          runtimeContract: 'ios-rc-1',
          pendingConfirmation: false,
          launchAttempts: 0,
          lastRecovery: null,
        }),
        markReady: () => true,
      },
    });

    const d1: UpdateDirective = {
      protocolVersion: 1,
      directiveId: 'd1',
      directiveSeq: 1,
      issuedAt: '2026-12-03T00:00:00Z',
      appId: 'com.getcortexlabs.example',
      platform: 'ios',
      targetBuild: '42',
      runtimeContract: 'ios-rc-1',
      channel: 'production',
      action: 'update',
      releaseId: 'ota-201',
      manifestUrl: `${baseUrl}/m1.json`,
      assetBaseUrl: `${baseUrl}/f1/`,
    };
    const d2: UpdateDirective = {
      ...d1,
      directiveId: 'd2',
      directiveSeq: 2,
      releaseId: 'ota-202',
      manifestUrl: `${baseUrl}/m2.json`,
      assetBaseUrl: `${baseUrl}/f2/`,
    };

    const [r1, r2] = await Promise.all([sdk.downloadAndStage(d1), sdk.downloadAndStage(d2)]);
    expect(r1.status).toBe('staged');
    expect(r2.status).toBe('staged');

    const finalState = JSON.parse(fs.readFileSync(h.statePath, 'utf8'));
    expect(finalState.stagedReleaseId).toBe('ota-202');
    expect(finalState.lastDirectiveSeq).toBe(2);
    expect(fs.existsSync(path.join(h.root, 'releases/ota-202/app/bundle.mjs'))).toBe(true);
  });
});
