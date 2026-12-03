import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { validateSignedManifest } from '@getcortexlabs/ota-protocol';

export async function publishPackedBundle(bundle: string, endpoint: string, channel: string) {
  const url = new URL(endpoint);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))
  ) {
    throw new Error('Use an HTTPS publishing endpoint, or HTTP on loopback for local development.');
  }
  if (channel !== 'beta' && channel !== 'production') throw new Error('Choose beta or production.');
  const token = process.env.OTTO_TOKEN;
  if (!token) throw new Error('Set OTTO_TOKEN to the app publishing token from Otto Console.');
  const root = realpathSync(bundle);
  const manifestPath = path.join(root, 'manifest.json');
  if (
    realpathSync(manifestPath) !== manifestPath ||
    statSync(manifestPath).size > 8 * 1024 * 1024
  ) {
    throw new Error('Expected a local manifest.json of at most 8 MiB.');
  }
  const signed = validateSignedManifest(JSON.parse(readFileSync(manifestPath, 'utf8')));
  if (
    signed.manifest.files.length > 10000 ||
    signed.manifest.files.reduce((bytes, file) => bytes + file.size, 0) > 32 * 1024 * 1024
  ) {
    throw new Error('Otto accepts up to 10,000 files and 32 MiB per release.');
  }
  const directory = path.join(root, 'files');
  const files = signed.manifest.files.map((entry) => {
    const file = path.join(directory, entry.path);
    if (realpathSync(file) !== file || statSync(file).size !== entry.size) {
      throw new Error('File no longer matches the manifest: ' + entry.path);
    }
    const bytes = readFileSync(file);
    if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
      throw new Error('File hash mismatch: ' + entry.path);
    }
    return { path: entry.path, data: bytes.toString('base64') };
  });
  const response = await fetch(url, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ signed, files, channel }),
    redirect: 'error',
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok)
    throw new Error('Publish failed (HTTP ' + response.status + '): ' + response.statusText);
  const receipt = (await response.json()) as { releaseId?: string; channel?: string };
  if (receipt.releaseId !== signed.manifest.releaseId || receipt.channel !== channel) {
    throw new Error('The server did not confirm the requested release and channel.');
  }
  return signed.manifest.releaseId;
}
