import { validateEmbeddedOttoConfig, type EmbeddedOttoConfig } from '@getcortexlabs/otto-protocol';

function escapeXmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Pure helper to upsert a string key/value pair into an Apple XML Info.plist string.
 */
export function upsertPlistStringKey(plistXml: string, key: string, value: string): string {
  const escapedKey = escapeXmlText(key);
  const escapedVal = escapeXmlText(value);
  const existingPattern = new RegExp(
    `(<key>${escapedKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</key>\\s*<string>)([\\s\\S]*?)(</string>)`,
  );

  if (existingPattern.test(plistXml)) {
    return plistXml.replace(existingPattern, `$1${escapedVal}$3`);
  }

  const closingDictIdx = plistXml.lastIndexOf('</dict>');
  if (closingDictIdx === -1) {
    throw new Error('Invalid Info.plist: missing closing </dict> tag');
  }

  const insertion = `\t<key>${escapedKey}</key>\n\t<string>${escapedVal}</string>\n`;
  return `${plistXml.slice(0, closingDictIdx)}${insertion}${plistXml.slice(closingDictIdx)}`;
}

export interface PreparedEmbeddedConfig {
  config: EmbeddedOttoConfig;
  canonicalJson: string;
  base64Json: string;
}

export function prepareEmbeddedConfigPayload(rawInput: unknown): PreparedEmbeddedConfig {
  const config = validateEmbeddedOttoConfig(rawInput);
  const canonicalJson = JSON.stringify(config);
  const bytes = new TextEncoder().encode(canonicalJson);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  const base64Json =
    typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');

  return { config, canonicalJson, base64Json };
}
