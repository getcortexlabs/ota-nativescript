export interface VoucherValidationResult {
  valid: boolean;
  ruleVersion: 'v1-embedded' | 'v2-ota';
  reason: string;
}

/**
 * Client-side validation logic whose rule changes in the ota-v2 bundle.
 * Embedded (v1) rejects OTA-V2-* codes; ota-v2 accepts OTA-V2-* codes.
 */
export function validateReleaseVoucher(code: string): VoucherValidationResult {
  const normalized = code.trim().toUpperCase();
  if (__OTA_APP_VARIANT__ === 'ota-v2') {
    const ok = /^OTA-V2-[A-Z0-9]{2,}$/.test(normalized);
    return {
      valid: ok,
      ruleVersion: 'v2-ota',
      reason: ok ? 'Accepted by OTA v2 validator' : 'Expected OTA-V2-<code> format',
    };
  }

  const ok = /^V1-[A-Z0-9]{2,}$/.test(normalized);
  return {
    valid: ok,
    ruleVersion: 'v1-embedded',
    reason: ok ? 'Accepted by embedded v1 validator' : 'Legacy v1 validator requires V1- prefix',
  };
}
