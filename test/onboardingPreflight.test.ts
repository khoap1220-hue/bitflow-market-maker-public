import { spawnSync } from 'child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { isSecretFilePrivate, writeSecretFile } from '../src/console/envFile';
import { resolveNpmCommand, validateStartupEnv } from '../src/startup';

const REPO_ROOT = join(__dirname, '..');
const TSX_CLI = join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const INDEX_TS = join(REPO_ROOT, 'src', 'index.ts');

describe('startup preflight & cross-platform onboarding', () => {
  it('fails fast with the exact cp command when --pool points to a missing env file', () => {
    const res = validateStartupEnv({
      poolProfile: 'sbtc',
      envFile: '/repo/.env.sbtc',
      explicitEnv: false,
      poolId: '',
      executionMode: 'dry_run',
      signerAddress: '',
      cwd: '/repo',
      exists: (p) => p.endsWith('.env.sbtc.example'),
      listDir: () => ['.env.sbtc.example', '.env.stx.example'],
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('cp .env.sbtc.example .env.sbtc');
  });

  it('lists available pair profiles when --pool names an unknown profile', () => {
    const res = validateStartupEnv({
      poolProfile: 'stxx',
      envFile: '/repo/.env.stxx',
      explicitEnv: false,
      poolId: '',
      executionMode: 'dry_run',
      signerAddress: '',
      cwd: '/repo',
      exists: () => false,
      listDir: () => ['.env.sbtc.example', '.env.stx.example'],
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('available profiles: sbtc, stx');
  });

  it('allows wallet-free dry_run when POOL_ID is set and SIGNER_ADDRESS is empty', () => {
    const res = validateStartupEnv({
      poolProfile: 'sbtc',
      envFile: '/repo/.env.sbtc',
      explicitEnv: false,
      poolId: 'SM1FKXGNZJWSTWDWXQZJNF7B5TV5ZB235JTCXYXKD.dlmm-pool-sbtc-usdcx-v-1-bps-10',
      executionMode: 'dry_run',
      signerAddress: '',
      exists: () => true,
    });
    expect(res.ok).toBe(true);
    expect(res.dryRunNotice).toContain('wallet-free dry_run');
  });

  it('exits 1 before any network call and suppresses dotenv ad banners when .env.<pool> is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mm-preflight-'));
    try {
      writeFileSync(join(dir, '.env.sbtc.example'), 'POOL_ID=SM1F.pool\n');
      const proc = spawnSync(
        process.execPath,
        [TSX_CLI, INDEX_TS, '--once', '--pool', 'sbtc'],
        {
          cwd: dir,
          encoding: 'utf8',
          env: {
            ...process.env,
            BFF_API_BASE_URL: 'http://127.0.0.1:1',
            POOL_ID: '',
          },
          timeout: 15_000,
        },
      );
      const combined = `${proc.stdout || ''}\n${proc.stderr || ''}`;
      expect(proc.status).toBe(1);
      expect(combined).toContain('startup_config_error');
      expect(combined).toContain('cp .env.sbtc.example .env.sbtc');
      expect(combined).not.toContain('BFF reachable');
      expect(combined).not.toContain('BFF unreachable');
      expect(combined).not.toMatch(/dotenvx\.com|vestauth\.com/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves npm through node + npm-cli.js without shell wrappers and keeps ui:demo cross-platform', () => {
    const resolved = resolveNpmCommand(
      ['install', '--prefix', 'ui'],
      { npm_execpath: '/opt/node/lib/node_modules/npm/bin/npm-cli.js' },
      '/opt/node/bin/node',
      (p) => p === '/opt/node/lib/node_modules/npm/bin/npm-cli.js',
      'win32',
    );
    expect(resolved).toEqual({
      command: '/opt/node/bin/node',
      args: ['/opt/node/lib/node_modules/npm/bin/npm-cli.js', 'install', '--prefix', 'ui'],
    });

    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts['ui:demo']).not.toMatch(/^[A-Z0-9_]+=/);
    expect(pkg.scripts['ui:demo']).toContain('--demo');
  });

  it('enforces user-only secret file permissions on the current OS', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mm-secret-'));
    try {
      const secretPath = join(dir, '.env.test');
      writeSecretFile(secretPath, 'SIGNER_KEY=redacted\n');
      expect(isSecretFilePrivate(secretPath)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
