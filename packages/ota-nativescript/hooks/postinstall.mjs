import fs from 'node:fs';
import path from 'node:path';

const HOOK_REL = path.join('hooks', 'after-prepare', 'ota-nativescript-config.mjs');
const SHIM_CONTENT = `export { default } from '@getcortexlabs/ota-nativescript/hooks/after-prepare';\n`;

function findHostNativeScriptProject(startDir) {
  let current = path.resolve(startDir);
  for (let i = 0; i < 6; i += 1) {
    const hasNsConfig =
      fs.existsSync(path.join(current, 'nativescript.config.ts')) ||
      fs.existsSync(path.join(current, 'nativescript.config.js')) ||
      fs.existsSync(path.join(current, 'nsconfig.json'));
    if (hasNsConfig && fs.existsSync(path.join(current, 'package.json'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

export function installAfterPrepareHook(hostProjectDir) {
  const projectDir = findHostNativeScriptProject(hostProjectDir);
  if (!projectDir) {
    return { installed: false, reason: 'not-nativescript-project' };
  }
  const hookPath = path.join(projectDir, HOOK_REL);
  fs.mkdirSync(path.dirname(hookPath), { recursive: true });
  fs.writeFileSync(hookPath, SHIM_CONTENT, 'utf8');
  return { installed: true, hookPath };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const target = process.env.INIT_CWD || process.argv[2] || process.cwd();
  installAfterPrepareHook(target);
}
