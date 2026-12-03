import fs from 'node:fs';
import path from 'node:path';

const HOOK_REL = path.join('hooks', 'after-prepare', 'ota-nativescript-config.mjs');

export function uninstallAfterPrepareHook(hostProjectDir) {
  const hookPath = path.join(path.resolve(hostProjectDir), HOOK_REL);
  if (fs.existsSync(hookPath)) {
    fs.rmSync(hookPath, { force: true });
    return true;
  }
  return false;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const target = process.env.INIT_CWD || process.argv[2] || process.cwd();
  uninstallAfterPrepareHook(target);
}
