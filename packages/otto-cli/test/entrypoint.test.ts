import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('runs the installed command through an npm-style symlink, including paths with spaces', () => {
  const directory = mkdtempSync(join(tmpdir(), 'otto installed cli '));
  try {
    const executable = join(directory, 'otto');
    symlinkSync(fileURLToPath(new URL('../dist/cli.js', import.meta.url)), executable);
    const { version } = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    );
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [executable, ...args], { encoding: 'utf8' });
    const versionResult = run('--version');
    expect(versionResult.status).toBe(0);
    expect(versionResult.stdout.trim()).toBe(version);
    const help = run('--help');
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('otto publish');
    const unknown = run('not-an-otto-command');
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain('otto --help');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
