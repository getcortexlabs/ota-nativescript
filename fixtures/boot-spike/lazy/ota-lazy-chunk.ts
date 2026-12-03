declare const __OTA_SPIKE_VARIANT__: string;

export function getLazyChunkMarker(): string {
  return `lazy:${__OTA_SPIKE_VARIANT__}`;
}
