export interface LazyDiagnostics {
  marker: string;
  checksum: number;
  esmMetaUrl: string;
}

export function getLazyDiagnostics(): LazyDiagnostics {
  const variant = __OTA_APP_VARIANT__;
  return {
    marker: `vite-lazy:${variant}`,
    checksum: variant === 'ota-v2' ? 202 : 101,
    esmMetaUrl: typeof import.meta?.url === 'string' ? import.meta.url : 'none',
  };
}
