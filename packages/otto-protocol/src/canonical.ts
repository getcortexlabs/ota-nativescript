import { OTTO_ERROR_CODES, OttoError } from './errors.js';
import type { ReleaseManifest, UpdateDirective } from './types.js';

// Protocol-v1 wire identifiers are immutable across the Otto rebrand. Changing
// these would invalidate existing signed releases and native verification.
export const MANIFEST_SIGNING_DOMAIN = 'ota-nativescript:manifest:v1\n';
export const DIRECTIVE_SIGNING_DOMAIN = 'ota-nativescript:directive:v1\n';

const textEncoder = new TextEncoder();

function compareUtf16(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function serializeValue(value: unknown): string {
  if (value === null) {
    return 'null';
  }

  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) {
        throw new OttoError(
          OTTO_ERROR_CODES.CANONICALIZATION_FAILED,
          'Cannot canonicalize non-finite number',
        );
      }
      return Object.is(value, -0) ? '0' : JSON.stringify(value);
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) {
        const items = value.map((item) => {
          if (item === undefined) {
            throw new OttoError(
              OTTO_ERROR_CODES.CANONICALIZATION_FAILED,
              'Cannot canonicalize undefined array element',
            );
          }
          return serializeValue(item);
        });
        return `[${items.join(',')}]`;
      }

      const record = value as Record<string, unknown>;
      const keys = Object.keys(record)
        .filter((key) => record[key] !== undefined)
        .sort(compareUtf16);

      const entries = keys.map((key) => `${JSON.stringify(key)}:${serializeValue(record[key])}`);
      return `{${entries.join(',')}}`;
    }
    default:
      throw new OttoError(
        OTTO_ERROR_CODES.CANONICALIZATION_FAILED,
        `Cannot canonicalize value of type ${typeof value}`,
      );
  }
}

/**
 * Produces deterministic UTF-8 canonical JSON (RFC 8785 / JCS object key sorting,
 * compact formatting, normalized -0) for cryptographic signing.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === undefined) {
    throw new OttoError(
      OTTO_ERROR_CODES.CANONICALIZATION_FAILED,
      'Cannot canonicalize top-level undefined',
    );
  }
  return serializeValue(value);
}

export function encodeManifestSigningPayload(manifest: ReleaseManifest): Uint8Array {
  return textEncoder.encode(`${MANIFEST_SIGNING_DOMAIN}${canonicalizeJson(manifest)}`);
}

export function encodeDirectiveSigningPayload(directive: UpdateDirective): Uint8Array {
  return textEncoder.encode(`${DIRECTIVE_SIGNING_DOMAIN}${canonicalizeJson(directive)}`);
}
