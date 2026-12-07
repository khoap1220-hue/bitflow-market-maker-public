import { existsSync, readdirSync } from 'fs';
import { dirname, join } from 'path';
import { ExecutionMode } from './config';

export interface StartupCheckInput {
  poolProfile: string;
  envFile: string;
  explicitEnv: boolean;
  poolId: string;
  executionMode: ExecutionMode;
  signerAddress: string;
  needsPool?: boolean;
  cwd?: string;
  exists?: (filePath: string) => boolean;
  listDir?: (dirPath: string) => string[];
}

export interface StartupCheckResult {
  ok: boolean;
  error?: string;
  dryRunNotice?: string;
}

const EXAMPLE_RE = /^\.env\.([a-z0-9][a-z0-9-]*)\.example$/i;

const discoverExampleProfiles = (
  cwd: string,
  listDir: (dirPath: string) => string[],
): string[] => {
  try {
    return listDir(cwd)
      .map((name) => EXAMPLE_RE.exec(name)?.[1])
      .filter((id): id is string => Boolean(id))
      .sort();
  } catch {
    return [];
  }
};

export const validateStartupEnv = (input: StartupCheckInput): StartupCheckResult => {
  const cwd = input.cwd ?? process.cwd();
  const exists = input.exists ?? existsSync;
  const listDir = input.listDir ?? readdirSync;
  const needsPool = input.needsPool ?? true;

  if ((input.poolProfile || input.explicitEnv) && !exists(input.envFile)) {
    if (input.poolProfile) {
      const exampleName = `.env.${input.poolProfile}.example`;
      const examplePath = join(cwd, exampleName);
      if (exists(examplePath)) {
        return {
          ok: false,
          error:
            `env file "${input.envFile}" not found for --pool ${input.poolProfile}; ` +
            `create it first with: cp ${exampleName} .env.${input.poolProfile}`,
        };
      }
      const available = discoverExampleProfiles(cwd, listDir);
      const hint = available.length > 0 ? ` (available profiles: ${available.join(', ')})` : '';
      return {
        ok: false,
        error: `env file "${input.envFile}" not found for --pool ${input.poolProfile}${hint}`,
      };
    }
    return {
      ok: false,
      error: `env file "${input.envFile}" not found; check --env / ENV_FILE path`,
    };
  }

  if (needsPool && !input.poolId.trim()) {
    const available = discoverExampleProfiles(cwd, listDir);
    const copyHint =
      available.length > 0
        ? `copy a pair env file first (e.g. cp .env.${available[0]}.example .env.${available[0]} and run with --pool ${available[0]})`
        : 'set POOL_ID to the pool contract id in your env file';
    return {
      ok: false,
      error: `POOL_ID is unset (env_file="${input.envFile}"); ${copyHint}`,
    };
  }

  if (input.executionMode === 'dry_run' && !input.signerAddress.trim()) {
    return {
      ok: true,
      dryRunNotice:
        'wallet-free dry_run (SIGNER_ADDRESS unset): reading live pool and reference prices with 0/0 virtual wallet balances; no key or wallet funding required',
    };
  }

  return { ok: true };
};

// Spawns npm via Node + npm-cli.js whenever discoverable so Windows Node >=20.12
// never fails with `spawn npm ENOENT` and no shell wrapper is needed.
export const resolveNpmCommand = (
  npmArgs: string[],
  env: NodeJS.ProcessEnv = process.env,
  execPath: string = process.execPath,
  exists: (filePath: string) => boolean = existsSync,
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } => {
  const fromEnv = env.npm_execpath;
  if (fromEnv && /\.[cm]?js$/i.test(fromEnv) && exists(fromEnv)) {
    return { command: execPath, args: [fromEnv, ...npmArgs] };
  }
  const bundledCli = join(dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (exists(bundledCli)) {
    return { command: execPath, args: [bundledCli, ...npmArgs] };
  }
  return {
    command: platform === 'win32' ? 'npm.cmd' : 'npm',
    args: npmArgs,
  };
};
