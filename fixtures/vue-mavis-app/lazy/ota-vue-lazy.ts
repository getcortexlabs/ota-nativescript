export function getLazyDiagnostics(): {
  marker: string;
  variant: string;
  checksum: number;
} {
  const variant = __OTA_APP_VARIANT__;
  return {
    marker: `lazy:${variant}`,
    variant,
    checksum: variant === 'ota-v2' ? 202 : 101,
  };
}
