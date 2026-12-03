import { knownFolders } from '@nativescript/core';

export function logProof(event: string, payload?: unknown): void {
  const suffix = payload === undefined ? '' : ` ${JSON.stringify(payload)}`;
  const line = `[OTA-VUE-MAVIS] ${event}${suffix}`;
  console.log(line);
  const g = globalThis as unknown as {
    android?: { util?: { Log?: { i(tag: string, msg: string): number } } };
  };
  g.android?.util?.Log?.i('OTA-VUE-MAVIS', line);
}

export function writeProofFile(fileName: string, data: unknown): void {
  try {
    const content = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
    knownFolders.documents().getFile(fileName).writeTextSync(content);
  } catch (err) {
    logProof('WRITE_PROOF_ERR', { fileName, message: String(err) });
  }
}
