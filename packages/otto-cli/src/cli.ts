#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Platform } from '@getcortexlabs/otto-protocol';
import {
  computeRuntimeFingerprint,
  diffRuntimeFingerprints,
  formatFingerprintDiff,
  type RuntimeFingerprint,
} from './fingerprint.js';
import { generateEd25519Keypair } from './keygen.js';
import { packOttoBundle } from './pack.js';
import { publishPackedBundle } from './publish.js';
import { FIXTURE_SERVER_MODES, startFixtureServer, type FixtureServerMode } from './serve.js';
import { verifyPackedBundle } from './verify.js';

const CLI_VERSION = (
  JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

interface ParsedArgs {
  command: string | null;
  flags: Record<string, string | boolean>;
  positionals: string[];
}

export function parseCliArgs(argv: string[]): ParsedArgs {
  const flags: Record<string, string | boolean> = {};
  const positionals: string[] = [];
  let command: string | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const name = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[name] = next;
          i += 1;
        } else {
          flags[name] = true;
        }
      }
    } else if (arg === '-h') {
      flags.help = true;
    } else if (arg === '-v') {
      flags.version = true;
    } else if (!command) {
      command = arg;
    } else {
      positionals.push(arg);
    }
  }

  return { command, flags, positionals };
}

function getStringFlag(flags: Record<string, string | boolean>, name: string): string | undefined {
  const val = flags[name];
  return typeof val === 'string' && val.length > 0 ? val : undefined;
}

function requireStringFlag(flags: Record<string, string | boolean>, name: string): string {
  const val = getStringFlag(flags, name);
  if (!val) {
    throw new Error(`Missing required flag --${name}`);
  }
  return val;
}

function requirePlatform(flags: Record<string, string | boolean>): Platform {
  const raw = requireStringFlag(flags, 'platform');
  if (raw !== 'ios' && raw !== 'android') {
    throw new Error(`--platform must be "ios" or "android" (got "${raw}")`);
  }
  return raw;
}

function updateOttoConfigRuntimeContract(
  projectDir: string,
  platform: Platform,
  runtimeContract: string,
): string {
  const cfgPath = path.join(projectDir, 'otto.config.json');
  if (!fs.existsSync(cfgPath)) {
    throw new Error(`Cannot update runtimeContract: ${cfgPath} does not exist`);
  }
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Record<string, unknown>;
  if (raw.platforms && typeof raw.platforms === 'object') {
    const platforms = raw.platforms as Record<string, Record<string, unknown>>;
    platforms[platform] = {
      ...(platforms[platform] ?? {}),
      runtimeContract,
    };
  } else {
    raw.runtimeContract = runtimeContract;
  }
  fs.writeFileSync(cfgPath, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
  return cfgPath;
}

const HELP_TEXT = `Otto CLI ${CLI_VERSION} — package, sign and publish NativeScript updates

Usage:
  otto --version
  otto keygen [--key-id <id>] [--out-dir <dir>] [--force]
  otto fingerprint --platform <ios|android> [--project <dir>] [--bundle-dir <dir>]
                     [--baseline <path>] [--write-baseline <path>] [--write-config] [--json]
  otto pack --platform <ios|android> --release-id <id> --private-key <pem> --key-id <id> --out <dir>
              [--project <dir>] [--bundle-dir <dir>] [--baseline <path>]
              [--app-id <id>] [--target-build <build>] [--runtime-contract <rc>]
              [--allow-drift] [--allow-snapshot]
  otto publish --bundle <dir> --endpoint <https://host/api/publish> --channel <name> [--fingerprint <baseline.json>]
                 Reads the app publishing token from OTTO_TOKEN.
  otto verify --bundle <dir> (--public-key <b64-or-pem> | --config <otto.config.json>)
                [--key-id <id>] [--baseline <path>] [--app-id <id>] [--platform <ios|android>]
                [--target-build <build>] [--runtime-contract <rc>]
  otto serve --private-key <pem> --key-id <id> [--bundle <dir>] [--port 18787] [--host 127.0.0.1]
               [--channel <name>] [--directive-seq 1] [--mode <mode>]
               [--tls-cert <pem> --tls-key <pem>]

Fixture server modes:
  ${FIXTURE_SERVER_MODES.join(', ')}
`;

export async function runCli(
  argv: string[],
  io: { stdout: (s: string) => void; stderr: (s: string) => void } = {
    stdout: (s) => process.stdout.write(`${s}\n`),
    stderr: (s) => process.stderr.write(`${s}\n`),
  },
): Promise<number> {
  const { command, flags } = parseCliArgs(argv);

  if (flags.version || command === 'version') {
    io.stdout(CLI_VERSION);
    return 0;
  }

  if (!command || command === 'help' || flags.help) {
    io.stdout(HELP_TEXT.trimEnd());
    return 0;
  }

  try {
    switch (command) {
      case 'keygen': {
        const keyId = getStringFlag(flags, 'key-id') ?? `ota-key-${new Date().getUTCFullYear()}`;
        const outDir = getStringFlag(flags, 'out-dir') ?? path.join(os.homedir(), '.otto-keys');
        const result = generateEd25519Keypair({
          keyId,
          outDir,
          force: Boolean(flags.force),
        });
        if (flags.json) {
          io.stdout(JSON.stringify(result, null, 2));
        } else {
          io.stdout(`Generated Ed25519 keypair "${result.keyId}"`);
          io.stdout(`  Private key (keep out of app repo): ${result.privateKeyPath}`);
          io.stdout(`  Public key PEM:                     ${result.publicKeyPemPath}`);
          io.stdout('');
          io.stdout('Add this publicKeys entry to otto.config.json:');
          io.stdout(
            JSON.stringify({ publicKeys: { [result.keyId]: result.publicKeyRawBase64 } }, null, 2),
          );
        }
        return 0;
      }

      case 'fingerprint': {
        const platform = requirePlatform(flags);
        const projectDir = path.resolve(getStringFlag(flags, 'project') ?? process.cwd());
        const bundleDir = getStringFlag(flags, 'bundle-dir');
        const fp = computeRuntimeFingerprint({ projectDir, platform, bundleDir });

        const writeBaseline = getStringFlag(flags, 'write-baseline');
        if (writeBaseline) {
          const outPath = path.resolve(writeBaseline);
          fs.mkdirSync(path.dirname(outPath), { recursive: true });
          fs.writeFileSync(outPath, `${JSON.stringify(fp, null, 2)}\n`, 'utf8');
        }

        if (flags['write-config']) {
          updateOttoConfigRuntimeContract(projectDir, platform, fp.runtimeContract);
        }

        const baselinePath = getStringFlag(flags, 'baseline');
        if (baselinePath) {
          const baseline = JSON.parse(
            fs.readFileSync(path.resolve(baselinePath), 'utf8'),
          ) as RuntimeFingerprint;
          const diff = diffRuntimeFingerprints(baseline, fp);
          if (flags.json) {
            io.stdout(JSON.stringify({ fingerprint: fp, diff }, null, 2));
          } else {
            io.stdout(formatFingerprintDiff(diff));
          }
          return diff.compatible ? 0 : 2;
        }

        if (flags.json) {
          io.stdout(JSON.stringify(fp, null, 2));
        } else {
          io.stdout(`Platform:         ${fp.platform}`);
          io.stdout(`Runtime contract: ${fp.runtimeContract}`);
          io.stdout(`Target build:     ${fp.targetBuild ?? '(unknown)'}`);
          io.stdout(`Metadata source:  ${fp.metadataSource}`);
          io.stdout('Sections:');
          for (const [name, sec] of Object.entries(fp.sections)) {
            io.stdout(
              `  ${name}: ${sec.hash.slice(0, 16)} (${Object.keys(sec.entries).length} entries)`,
            );
          }
          if (writeBaseline) {
            io.stdout(`Baseline written: ${path.resolve(writeBaseline)}`);
          }
        }
        return 0;
      }

      case 'pack': {
        const platform = requirePlatform(flags);
        const releaseId = requireStringFlag(flags, 'release-id');
        const privateKeyPath = requireStringFlag(flags, 'private-key');
        const keyId = requireStringFlag(flags, 'key-id');
        const outDir = requireStringFlag(flags, 'out');
        const projectDir = getStringFlag(flags, 'project');
        const bundleDir = getStringFlag(flags, 'bundle-dir');
        const baselinePath = getStringFlag(flags, 'baseline');

        const result = packOttoBundle({
          platform,
          releaseId,
          privateKeyPath,
          keyId,
          outDir,
          projectDir: projectDir ?? (bundleDir ? undefined : process.cwd()),
          bundleDir,
          baselinePath,
          appId: getStringFlag(flags, 'app-id'),
          targetBuild: getStringFlag(flags, 'target-build'),
          runtimeContract: getStringFlag(flags, 'runtime-contract'),
          allowDrift: Boolean(flags['allow-drift']),
          allowSnapshot: Boolean(flags['allow-snapshot']),
        });

        if (flags.json) {
          io.stdout(JSON.stringify(result, null, 2));
        } else {
          io.stdout(`Packed signed OTA release "${result.signedManifest.manifest.releaseId}"`);
          io.stdout(`  Platform:         ${result.signedManifest.manifest.platform}`);
          io.stdout(`  Target build:     ${result.signedManifest.manifest.targetBuild}`);
          io.stdout(`  Runtime contract: ${result.signedManifest.manifest.runtimeContract}`);
          io.stdout(`  Entry:            ${result.signedManifest.manifest.entry}`);
          io.stdout(`  Files:            ${result.fileCount} (${result.totalBytes} bytes)`);
          io.stdout(`  Signed with key:  ${result.signedManifest.signature.keyId}`);
          io.stdout(`  Output:           ${result.outDir}`);
        }
        return 0;
      }

      case 'publish': {
        const channel = requireStringFlag(flags, 'channel');
        const releaseId = await publishPackedBundle(
          requireStringFlag(flags, 'bundle'),
          requireStringFlag(flags, 'endpoint'),
          channel,
          getStringFlag(flags, 'fingerprint'),
        );
        io.stdout(
          flags.json
            ? JSON.stringify({ releaseId, channel })
            : `Published ${releaseId} to ${channel}.`,
        );
        return 0;
      }

      case 'verify': {
        const bundleDir = requireStringFlag(flags, 'bundle');
        const platformFlag = getStringFlag(flags, 'platform');
        if (platformFlag && platformFlag !== 'ios' && platformFlag !== 'android') {
          throw new Error(`--platform must be "ios" or "android" (got "${platformFlag}")`);
        }

        const result = verifyPackedBundle({
          bundleDir,
          publicKey: getStringFlag(flags, 'public-key'),
          configPath: getStringFlag(flags, 'config'),
          expectedKeyId: getStringFlag(flags, 'key-id'),
          baselinePath: getStringFlag(flags, 'baseline'),
          appId: getStringFlag(flags, 'app-id'),
          platform: platformFlag as Platform | undefined,
          targetBuild: getStringFlag(flags, 'target-build'),
          runtimeContract: getStringFlag(flags, 'runtime-contract'),
        });

        if (flags.json) {
          io.stdout(JSON.stringify(result, null, 2));
        } else {
          io.stdout(
            `Verified release "${result.manifest.releaseId}" (${result.manifest.platform}, build ${result.manifest.targetBuild}, contract ${result.manifest.runtimeContract}, ${result.fileCount} files, ${result.totalBytes} bytes, key ${result.keyId})`,
          );
        }
        return 0;
      }

      case 'serve': {
        const privateKeyPath = requireStringFlag(flags, 'private-key');
        const keyId = requireStringFlag(flags, 'key-id');
        const modeRaw = (getStringFlag(flags, 'mode') ?? 'update') as FixtureServerMode;
        if (!FIXTURE_SERVER_MODES.includes(modeRaw)) {
          throw new Error(
            `Unsupported --mode "${modeRaw}". Valid modes: ${FIXTURE_SERVER_MODES.join(', ')}`,
          );
        }

        const running = await startFixtureServer({
          bundleDir: getStringFlag(flags, 'bundle'),
          privateKeyPath,
          keyId,
          mode: modeRaw,
          directiveSeq: Number(getStringFlag(flags, 'directive-seq') ?? 1),
          channel: getStringFlag(flags, 'channel'),
          host: getStringFlag(flags, 'host') ?? '127.0.0.1',
          port: Number(getStringFlag(flags, 'port') ?? 18787),
          tlsCertPath: getStringFlag(flags, 'tls-cert'),
          tlsKeyPath: getStringFlag(flags, 'tls-key'),
          onLog: (line) => io.stdout(line),
        });

        // Keep running until SIGINT / SIGTERM.
        await new Promise<void>((resolve) => {
          const shutdown = () => {
            void running.close().finally(resolve);
          };
          process.once('SIGINT', shutdown);
          process.once('SIGTERM', shutdown);
        });
        return 0;
      }

      default:
        io.stderr(`Unknown command "${command}". Run "otto --help" for usage.`);
        return 1;
    }
  } catch (err) {
    io.stderr(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
) {
  void runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
