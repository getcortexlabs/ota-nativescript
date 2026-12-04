import {
  OTTO_ERROR_CODES,
  OttoError,
  assertUrlAllowed,
  validateSignedManifest,
  validateUpdateCheckResponse,
  type OttoLifecycleEvent,
  type SignedManifest,
  type UpdateCheckRequest,
  type UpdateCheckResponse,
} from '@getcortexlabs/otto-protocol';

export interface RequestOptions {
  signal?: AbortSignal;
}

export interface UpdateClient {
  check(request: UpdateCheckRequest, options?: RequestOptions): Promise<UpdateCheckResponse>;
  fetchManifest(manifestUrl: string, options?: RequestOptions): Promise<SignedManifest>;
  reportEvent?(event: OttoLifecycleEvent): Promise<void>;
}

export interface HttpUpdateClientOptions {
  endpoint: string;
  eventsEndpoint?: string;
  allowInsecureHttp?: boolean;
  timeoutMs?: number;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
}

const DEFAULT_HTTP_TIMEOUT_MS = 15_000;

function combineSignals(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error('Request timed out'));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

export class HttpUpdateClient implements UpdateClient {
  private readonly endpoint: string;
  private readonly eventsEndpoint?: string;
  private readonly allowInsecureHttp: boolean;
  private readonly timeoutMs: number;
  private readonly headers: Record<string, string>;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HttpUpdateClientOptions) {
    this.allowInsecureHttp = Boolean(options.allowInsecureHttp);
    assertUrlAllowed(options.endpoint, this.allowInsecureHttp);
    if (options.eventsEndpoint !== undefined) {
      assertUrlAllowed(options.eventsEndpoint, this.allowInsecureHttp);
      this.eventsEndpoint = options.eventsEndpoint;
    }
    this.endpoint = options.endpoint;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
    this.headers = { ...(options.headers ?? {}) };
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  async check(request: UpdateCheckRequest, options?: RequestOptions): Promise<UpdateCheckResponse> {
    const { signal, cleanup } = combineSignals(options?.signal, this.timeoutMs);
    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          ...this.headers,
        },
        body: JSON.stringify(request),
        signal,
      });

      if (!response.ok) {
        throw new OttoError(
          OTTO_ERROR_CODES.DOWNLOAD_FAILED,
          `Update check failed with HTTP ${response.status}`,
          { status: response.status },
        );
      }

      const json = await response.json();
      return validateUpdateCheckResponse(json);
    } catch (err) {
      if (err instanceof OttoError) {
        throw err;
      }
      if (options?.signal?.aborted) {
        throw new OttoError(OTTO_ERROR_CODES.DOWNLOAD_ABORTED, 'Update check aborted');
      }
      throw new OttoError(
        OTTO_ERROR_CODES.DOWNLOAD_FAILED,
        `Update check request failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      cleanup();
    }
  }

  async fetchManifest(manifestUrl: string, options?: RequestOptions): Promise<SignedManifest> {
    assertUrlAllowed(manifestUrl, this.allowInsecureHttp);
    const { signal, cleanup } = combineSignals(options?.signal, this.timeoutMs);
    try {
      const response = await this.fetchImpl(manifestUrl, {
        method: 'GET',
        headers: {
          accept: 'application/json',
          ...this.headers,
        },
        signal,
      });

      if (!response.ok) {
        throw new OttoError(
          OTTO_ERROR_CODES.DOWNLOAD_FAILED,
          `Manifest fetch failed with HTTP ${response.status}`,
          { status: response.status, url: manifestUrl },
        );
      }

      const json = await response.json();
      return validateSignedManifest(json);
    } catch (err) {
      if (err instanceof OttoError) {
        throw err;
      }
      if (options?.signal?.aborted) {
        throw new OttoError(OTTO_ERROR_CODES.DOWNLOAD_ABORTED, 'Manifest fetch aborted');
      }
      throw new OttoError(
        OTTO_ERROR_CODES.DOWNLOAD_FAILED,
        `Manifest fetch failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      cleanup();
    }
  }

  async reportEvent(event: OttoLifecycleEvent): Promise<void> {
    if (!this.eventsEndpoint) {
      return;
    }
    const { signal, cleanup } = combineSignals(undefined, Math.min(this.timeoutMs, 5_000));
    try {
      await this.fetchImpl(this.eventsEndpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...this.headers,
        },
        body: JSON.stringify(event),
        signal,
      });
    } catch {
      // Telemetry reporting must never block or fail startup when offline.
    } finally {
      cleanup();
    }
  }
}
