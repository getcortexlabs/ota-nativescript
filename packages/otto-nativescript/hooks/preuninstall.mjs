import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK_REL = path.join('hooks', 'after-prepare', 'otto-nativescript-config.mjs');

export function uninstallAfterPrepareHook(hostProjectDir) {
  const hookPath = path.join(path.resolve(hostProjectDir), HOOK_REL);
  if (fs.existsSync(hookPath)) {
    fs.rmSync(hookPath, { force: true });
    return true;
  }
  return false;
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
) {
  const target = process.env.INIT_CWD || process.argv[2] || process.cwd();
  uninstallAfterPrepareHook(target);
}
