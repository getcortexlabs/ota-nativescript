import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const source = new URL('docs/.vitepress/dist/', root);
const target = new URL('packages/otto-docs/dist/', root);
const pkg = JSON.parse(await readFile(new URL('packages/otto-docs/package.json', root), 'utf8'));
await readFile(new URL('index.html', source));
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true });
const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
  cwd: fileURLToPath(root),
  encoding: 'utf8',
}).trim();
await writeFile(
  new URL('build-info.json', target),
  JSON.stringify(
    { package: pkg.name, version: pkg.version, commit, repository: pkg.repository.url },
    null,
    2,
  ) + '\n',
);
console.log(`Packaged ${pkg.name}@${pkg.version} from ${commit}`);
