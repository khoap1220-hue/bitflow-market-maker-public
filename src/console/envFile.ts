import { execFileSync } from 'child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs';
import { userInfo } from 'os';
import { dirname, isAbsolute, resolve, sep } from 'path';

export const readEnv = (text: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return out;
};

/** Replace listed keys in place and append any that were missing. Comments stay. */
export const upsertEnv = (text: string, updates: Record<string, string>): string => {
  const seen = new Set<string>();
  const next = text.split('\n').map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) return line;
    const key = trimmed.slice(0, eq).trim();
    if (!(key in updates)) return line;
    seen.add(key);
    return `${key}=${updates[key]}`;
  });
  for (const key of Object.keys(updates)) {
    if (!seen.has(key)) next.push(`${key}=${updates[key]}`);
  }
  const body = next.join('\n');
  return body.endsWith('\n') ? body : `${body}\n`;
};

export const readEnvFile = (file: string): Record<string, string> => {
  if (!existsSync(file)) return {};
  return readEnv(readFileSync(file, 'utf8'));
};

// Env files hold SIGNER_KEY. `mode` only applies when the file is created, so
// chmod as well to tighten a file that already existed with the default 0644.
// On Windows NTFS, chmodSync cannot clear 0o066 group/other bits, so strip
// inherited ACLs and grant full control exclusively to the current user.
export const tightenSecretFile = (file: string): void => {
  if (!existsSync(file)) return;
  chmodSync(file, 0o600);
  if (process.platform === 'win32') {
    try {
      const user = userInfo().username;
      execFileSync('icacls', [file, '/inheritance:r', '/grant:r', `${user}:F`], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch {
      // Non-NTFS volumes do not support icacls ACLs.
    }
  }
};

export const writeSecretFile = (file: string, text: string): void => {
  writeFileSync(file, text, { mode: 0o600 });
  tightenSecretFile(file);
};

export const isSecretFilePrivate = (file: string): boolean => {
  if (!existsSync(file)) return false;
  if (process.platform !== 'win32') {
    return (statSync(file).mode & 0o777) === 0o600;
  }
  try {
    const out = execFileSync('icacls', [file], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const body = out.slice(file.length).split(/\r?\n\r?\n/)[0] || '';
    const hasInherited = /\(I\)/i.test(body);
    const hasBroadGroup = /\b(Everyone|BUILTIN\\Users|Authenticated Users):/i.test(body);
    const user = userInfo().username.toLowerCase();
    return !hasInherited && !hasBroadGroup && body.toLowerCase().includes(`${user}:(f)`);
  } catch {
    return false;
  }
};

export const writeEnvUpdates = (file: string, updates: Record<string, string>): void => {
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  writeSecretFile(file, upsertEnv(current, updates));
};

/** Resolve a repo-relative path and refuse anything that leaves the repo. */
export const insideRoot = (root: string, file: string): string => {
  const base = resolve(root);
  const abs = resolve(base, file);
  if (abs !== base && !abs.startsWith(base + sep)) {
    throw new Error('That path is outside this repo.');
  }
  if (isAbsolute(file) && !file.startsWith(base + sep) && file !== base) {
    throw new Error('That path is outside this repo.');
  }
  return abs;
};

export const touchFile = (file: string): void => {
  const dir = dirname(file);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(file, `${new Date().toISOString()}\n`);
};

export const removeFile = (file: string): void => {
  if (existsSync(file)) rmSync(file);
};
