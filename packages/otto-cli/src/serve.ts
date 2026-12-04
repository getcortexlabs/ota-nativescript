import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import {
  PROTOCOL_VERSION,
  encodeDirectiveSigningPayload,
  validateRelativeBundlePath,
  validateSignedManifest,
  validateUpdateCheckRequest,
  type OttoLifecycleEvent,
  type SignedDirective,
  type SignedManifest,
  type UpdateCheckResponse,
  type UpdateDirective,
} from '@getcortexlabs/otto-protocol';
import { loadEd25519PrivateKey } from './keygen.js';

export type FixtureServerMode =
  | 'update'
  | 'none'
  | 'rollback-embedded'
  | 'bad-directive-sig'
  | 'bad-manifest-sig'
  | 'tampered-file'
  | 'wrong-contract'
  | 'wrong-build'
  | 'drop-mid-download';

export const FIXTURE_SERVER_MODES: readonly FixtureServerMode[] = [
  'update',
  'none',
  'rollback-embedded',
  'bad-directive-sig',
  'bad-manifest-sig',
  'tampered-file',
  'wrong-contract',
  'wrong-build',
  'drop-mid-download',
] as const;

export interface FixtureServerOptions {
  bundleDir?: string;
  privateKeyPath: string;
  keyId: string;
  mode?: FixtureServerMode;
  directiveSeq?: number;
  channel?: string;
  host?: string;
  port?: number;
  tlsCertPath?: string;
  tlsKeyPath?: string;
  onLog?: (line: string) => void;
  now?: () => string;
}

export interface FixtureHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  destroyAfterBytes?: number;
}

export interface FixtureHandlerState {
  handleRequest(req: {
    method: string;
    url: string;
    hostHeader?: string;
    protocol?: 'http' | 'https';
    bodyText?: string;
  }): FixtureHttpResponse;
  receivedEvents: OttoLifecycleEvent[];
  setMode(mode: FixtureServerMode): void;
  setDirectiveSeq(seq: number): void;
}

function flipFirstByteBase64(b64: string): string {
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > 0) buf[0] = buf[0]! ^ 0xff;
  return buf.toString('base64');
}

export function createFixtureRequestHandler(options: FixtureServerOptions): FixtureHandlerState {
  const privateKey = loadEd25519PrivateKey(path.resolve(options.privateKeyPath));
  const keyId = options.keyId;
  const now = options.now ?? (() => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'));
  const receivedEvents: OttoLifecycleEvent[] = [];

  let mode: FixtureServerMode = options.mode ?? 'update';
  let directiveSeq = options.directiveSeq ?? 1;

  let packedManifest: SignedManifest | null = null;
  let filesDir: string | null = null;

  if (options.bundleDir) {
    const absBundle = path.resolve(options.bundleDir);
    const manifestPath = path.join(absBundle, 'manifest.json');
    packedManifest = validateSignedManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
    filesDir = path.join(absBundle, 'files');
  }

  function signDirective(directive: UpdateDirective, corrupt: boolean): SignedDirective {
    const payload = encodeDirectiveSigningPayload(directive);
    const sig = Buffer.from(crypto.sign(null, payload, privateKey));
    if (corrupt && sig.length > 0) sig[0] = sig[0]! ^ 0xff;
    return {
      directive,
      signature: {
        algorithm: 'ed25519',
        keyId,
        signature: sig.toString('base64'),
      },
    };
  }

  function jsonResponse(status: number, data: unknown): FixtureHttpResponse {
    return {
      status,
      headers: { 'content-type': 'application/json' },
      body: Buffer.from(JSON.stringify(data), 'utf8'),
    };
  }

  function handleRequest(req: {
    method: string;
    url: string;
    hostHeader?: string;
    protocol?: 'http' | 'https';
    bodyText?: string;
  }): FixtureHttpResponse {
    const proto = req.protocol ?? 'http';
    const host = req.hostHeader ?? `${options.host ?? '127.0.0.1'}:${options.port ?? 18787}`;
    const baseUrl = `${proto}://${host}`;
    const parsedUrl = new URL(req.url, baseUrl);
    const pathname = parsedUrl.pathname;

    if (pathname === '/health' && req.method === 'GET') {
      return jsonResponse(200, {
        ok: true,
        mode,
        directiveSeq,
        releaseId: packedManifest?.manifest.releaseId ?? null,
      });
    }

    if (pathname === '/events' && req.method === 'POST') {
      try {
        const parsed = JSON.parse(req.bodyText || '{}') as OttoLifecycleEvent;
        receivedEvents.push(parsed);
        options.onLog?.(`[ota-serve] event type=${parsed.type ?? 'unknown'}`);
        return { status: 204, headers: {}, body: Buffer.alloc(0) };
      } catch {
        return jsonResponse(400, { error: 'Invalid event JSON' });
      }
    }

    if (pathname === '/check' && req.method === 'POST') {
      let checkReq;
      try {
        checkReq = validateUpdateCheckRequest(JSON.parse(req.bodyText || '{}'));
      } catch (err) {
        return jsonResponse(400, {
          error: err instanceof Error ? err.message : String(err),
        });
      }

      options.onLog?.(
        `[ota-serve] POST /check appId=${checkReq.appId} platform=${checkReq.platform} build=${checkReq.targetBuild} current=${checkReq.currentReleaseId ?? 'embedded'} seq=${checkReq.currentDirectiveSeq ?? 0} mode=${mode}`,
      );

      if (mode === 'none') {
        const res: UpdateCheckResponse = { protocolVersion: PROTOCOL_VERSION, status: 'none' };
        return jsonResponse(200, res);
      }

      const channel = options.channel ?? checkReq.channel;
      const effectiveContract =
        mode === 'wrong-contract'
          ? `${checkReq.runtimeContract}-mismatch`
          : (packedManifest?.manifest.runtimeContract ?? checkReq.runtimeContract);
      const effectiveBuild =
        mode === 'wrong-build'
          ? `${checkReq.targetBuild}-mismatch`
          : (packedManifest?.manifest.targetBuild ?? checkReq.targetBuild);

      if (mode === 'rollback-embedded') {
        const directive: UpdateDirective = {
          protocolVersion: PROTOCOL_VERSION,
          directiveId: `dir-${directiveSeq}`,
          directiveSeq,
          issuedAt: now(),
          appId: checkReq.appId,
          platform: checkReq.platform,
          targetBuild: effectiveBuild,
          runtimeContract: effectiveContract,
          channel,
          action: 'rollback_to_embedded',
        };
        const res: UpdateCheckResponse = {
          protocolVersion: PROTOCOL_VERSION,
          status: 'directive',
          signedDirective: signDirective(directive, false),
        };
        return jsonResponse(200, res);
      }

      if (!packedManifest) {
        return jsonResponse(500, { error: 'Fixture server started without --bundle' });
      }

      const directive: UpdateDirective = {
        protocolVersion: PROTOCOL_VERSION,
        directiveId: `dir-${directiveSeq}`,
        directiveSeq,
        issuedAt: now(),
        appId: packedManifest.manifest.appId,
        platform: packedManifest.manifest.platform,
        targetBuild: effectiveBuild,
        runtimeContract: effectiveContract,
        channel,
        action: 'update',
        releaseId: packedManifest.manifest.releaseId,
        manifestUrl: `${baseUrl}/manifest.json`,
        assetBaseUrl: `${baseUrl}/files/`,
      };

      const res: UpdateCheckResponse = {
        protocolVersion: PROTOCOL_VERSION,
        status: 'directive',
        signedDirective: signDirective(directive, mode === 'bad-directive-sig'),
      };
      return jsonResponse(200, res);
    }

    if (pathname === '/manifest.json' && req.method === 'GET') {
      if (!packedManifest) {
        return jsonResponse(404, { error: 'No bundle loaded' });
      }
      if (mode === 'bad-manifest-sig') {
        return jsonResponse(200, {
          manifest: packedManifest.manifest,
          signature: {
            ...packedManifest.signature,
            signature: flipFirstByteBase64(packedManifest.signature.signature),
          },
        });
      }
      return jsonResponse(200, packedManifest);
    }

    if (pathname.startsWith('/files/') && req.method === 'GET') {
      if (!filesDir || !packedManifest) {
        return jsonResponse(404, { error: 'No bundle loaded' });
      }
      const rawRel = decodeURIComponent(pathname.slice('/files/'.length));
      let safeRel: string;
      try {
        safeRel = validateRelativeBundlePath(rawRel);
      } catch {
        return jsonResponse(400, { error: 'Unsafe file path' });
      }

      const fullPath = path.join(filesDir, ...safeRel.split('/'));
      if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
        return jsonResponse(404, { error: 'File not found' });
      }

      const data = Buffer.from(fs.readFileSync(fullPath));
      if (
        mode === 'tampered-file' &&
        safeRel === packedManifest.manifest.entry &&
        data.length > 0
      ) {
        data[0] = data[0]! ^ 0xff;
      }

      if (mode === 'drop-mid-download' && safeRel === packedManifest.manifest.entry) {
        return {
          status: 200,
          headers: {
            'content-type': 'application/octet-stream',
            'content-length': String(data.length),
          },
          body: data,
          destroyAfterBytes: Math.max(1, Math.floor(data.length / 2)),
        };
      }

      return {
        status: 200,
        headers: {
          'content-type': 'application/octet-stream',
          'content-length': String(data.length),
        },
        body: data,
      };
    }

    return jsonResponse(404, { error: 'Not found' });
  }

  return {
    handleRequest,
    receivedEvents,
    setMode(next) {
      mode = next;
    },
    setDirectiveSeq(next) {
      directiveSeq = next;
    },
  };
}

export interface RunningFixtureServer {
  url: string;
  port: number;
  state: FixtureHandlerState;
  close(): Promise<void>;
}

export async function startFixtureServer(
  options: FixtureServerOptions,
): Promise<RunningFixtureServer> {
  const state = createFixtureRequestHandler(options);
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 18787;
  const useTls = Boolean(options.tlsCertPath && options.tlsKeyPath);

  const listener = (req: http.IncomingMessage, res: http.ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const response = state.handleRequest({
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        hostHeader: req.headers.host,
        protocol: useTls ? 'https' : 'http',
        bodyText: Buffer.concat(chunks).toString('utf8'),
      });

      res.writeHead(response.status, response.headers);
      if (response.destroyAfterBytes !== undefined && response.body.length > 0) {
        res.write(response.body.subarray(0, response.destroyAfterBytes));
        setTimeout(() => {
          req.socket.destroy();
        }, 10);
        return;
      }
      res.end(response.body);
    });
  };

  const server = useTls
    ? https.createServer(
        {
          cert: fs.readFileSync(path.resolve(options.tlsCertPath!)),
          key: fs.readFileSync(path.resolve(options.tlsKeyPath!)),
        },
        listener,
      )
    : http.createServer(listener);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const scheme = useTls ? 'https' : 'http';
  const url = `${scheme}://${host}:${actualPort}`;
  options.onLog?.(`[ota-serve] listening on ${url} (mode=${options.mode ?? 'update'})`);

  return {
    url,
    port: actualPort,
    state,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
