import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { canonicalizeJson, validateSignedManifest } from '@getcortexlabs/otto-protocol';

export async function publishPackedBundle(
  bundle: string,
  endpoint: string,
  channel: string,
  fingerprintPath?: string,
) {
  const url = new URL(endpoint);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))
  ) {
    throw new Error('Use an HTTPS publishing endpoint, or HTTP on loopback for local development.');
  }
  if (channel === 'all' || !/^[a-z][a-z0-9-]{0,47}$/.test(channel))
    throw new Error(
      'Use a channel name with lowercase letters, numbers and hyphens (up to 48 characters); all is reserved.',
    );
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
  const fingerprint = fingerprintPath ? readPublishFingerprint(fingerprintPath) : undefined;
  if (
    fingerprint &&
    (fingerprint.platform !== signed.manifest.platform ||
      fingerprint.targetBuild !== signed.manifest.targetBuild ||
      fingerprint.runtimeContract !== signed.manifest.runtimeContract)
  ) {
    throw new Error(
      'Fingerprint does not match the published platform, build and runtime contract.',
    );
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
    body: JSON.stringify({ signed, files, channel, ...(fingerprint ? { fingerprint } : {}) }),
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

function readPublishFingerprint(file: string) {
  if (statSync(file).size > 2 * 1024 * 1024) throw new Error('Fingerprint exceeds 2 MiB.');
  const source = JSON.parse(readFileSync(file, 'utf8'));
  if (
    !source ||
    source.schemaVersion !== 1 ||
    !['ios', 'android'].includes(source.platform) ||
    !['build-artifacts', 'static-only'].includes(source.metadataSource)
  )
    throw new Error('Invalid fingerprint report.');
  const names = [
    'runtime',
    'nativePlugins',
    'nativeConfigAndResources',
    'generatedMetadata',
    'staticBindings',
  ];
  const sections: Record<string, { hash: string; entries: Record<string, string> }> = {};
  const hash = (value: unknown) =>
    createHash('sha256').update(canonicalizeJson(value)).digest('hex');
  let count = 0;
  for (const name of names) {
    const entries = source.sections?.[name]?.entries;
    if (!entries || typeof entries !== 'object' || Array.isArray(entries))
      throw new Error('Invalid fingerprint section.');
    for (const [key, value] of Object.entries(entries)) {
      if (
        ++count > 10000 ||
        !key ||
        key.length > 512 ||
        typeof value !== 'string' ||
        !value ||
        value.length > 2048
      )
        throw new Error('Invalid fingerprint entry.');
    }
    const digest = hash(entries);
    if (digest !== source.sections[name]!.hash)
      throw new Error('Fingerprint section hash mismatch.');
    sections[name] = { hash: digest, entries };
  }
  const composite = hash({
    schemaVersion: 1,
    platform: source.platform,
    ...Object.fromEntries(names.map((name) => [name, sections[name]!.hash])),
  });
  if (source.runtimeContract !== source.platform + '-rc-' + composite.slice(0, 16))
    throw new Error('Fingerprint runtime contract mismatch.');
  for (const field of ['binaryVersion', 'targetBuild'])
    if (
      source[field] !== null &&
      (typeof source[field] !== 'string' || !source[field] || source[field].length > 160)
    )
      throw new Error('Invalid fingerprint build identity.');
  if (
    typeof source.createdAt !== 'string' ||
    source.createdAt.length > 40 ||
    !Number.isFinite(Date.parse(source.createdAt))
  )
    throw new Error('Invalid fingerprint date.');
  // Send only the report contract, never unrelated fields from a supplied JSON file.
  return {
    schemaVersion: 1,
    platform: source.platform as string,
    runtimeContract: source.runtimeContract as string,
    binaryVersion: source.binaryVersion as string | null,
    targetBuild: source.targetBuild as string | null,
    metadataSource: source.metadataSource as string,
    sections,
    createdAt: source.createdAt as string,
  };
}
