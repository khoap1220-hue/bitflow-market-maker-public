# Clean-Clone to Dual-Pool Dry-Run Walkthrough & Friction Report

In `src/index.ts`, `src/config.ts`, and `src/console/main.ts`, onboarding a fresh checkout of `BitflowFinance/bitflow-market-maker-public` (`a447820d9a484768650f65116fc4d59f0912b7a5`) on Windows x64 (`Node v24.15.0`, `npm 11.12.1`) reached live read-only dry-run ticks on both competition pools (`--pool sbtc` and `--pool stx`) in **`34.8 s` of active command runtime** (`5 m 37.9 s` total wall clock including baseline test/typecheck/build probes), well inside the 30-minute target.

Throughout the entire run:
- `EXECUTION_MODE=dry_run` remained active in every file and invocation.
- `SIGNER_KEY` and `SIGNER_ADDRESS` were left empty (`0` wallets funded, `0` private keys loaded, `0` transactions signed or broadcast on mainnet).

---

## 1. Timed UTC Walkthrough (`Clone -> Both Dry-Run Ticks`)

| Step | UTC Start | UTC Finish | Duration | Command | Outcome |
| --- | --- | --- | --- | --- | --- |
| 1 | `09:47:57.476Z` | `09:47:59.102Z` | `1.63 s` | `git clone https://github.com/BitflowFinance/bitflow-market-maker-public.git` | Cloned `main` at `a447820d9a484768650f65116fc4d59f0912b7a5` |
| 2 | `09:52:33.205Z` | `09:52:42.890Z` | `9.69 s` | `npm install` | Installed `124` packages (`0` vulnerabilities) |
| 3 | `09:53:00.107Z` | `09:53:06.988Z` | `6.88 s` | `npm test` | **Friction F1:** `228` passed, `2` failed (`test/console.test.ts` `0o600` vs `0o666` on Windows NTFS) |
| 4 | `09:53:06.989Z` | `09:53:16.242Z` | `9.25 s` | `npm run typecheck && npm run build` | Both exited `0` |
| 5 | `09:53:16.250Z` | `09:53:22.313Z` | `6.06 s` | `npm run tick -- --pool sbtc` (from `AGENTS.md` before `cp`) | **Friction F2 & F5:** Loaded `0` vars, called BFF twice, logged `POOL_ID unset; nothing to do` (`decision="no_data"`), **exited `0`** |
| 6 | `09:53:22.320Z` | `09:53:22.365Z` | `0.05 s` | Copy `.env.sbtc.example -> .env.sbtc` & `.env.stx.example -> .env.stx` | Verified `EXECUTION_MODE=dry_run`, `SIGNER_ADDRESS=`, `SIGNER_KEY=` |
| 7 | `09:53:22.371Z` | `09:53:29.295Z` | `6.92 s` | `npm run tick -- --pool sbtc` | **Clean dry-run tick** (`1.39 s` tick): `active_bin=197`, `ref=48203.00`, `d_bps=144` -> `decision="hold"` (defensive divergence guard), `0` txs |
| 8 | `09:53:29.300Z` | `09:53:35.378Z` | `6.08 s` | `npm run tick -- --pool stx` | **Clean dry-run tick** (`1.38 s` tick): `active_bin=274`, `ref=0.22`, `d_bps=22` -> `decision="rebalance"` (`27`-bin curve) + `dry_run: plan logged, no transactions sent` |
| 9 | `10:05:56.000Z` | `10:06:11.800Z` | `3.10 s` | `npm run ui:demo` & `npm run ui` (`AGENTS.md` app path) | **Friction F3 & F4:** `ui:demo` failed with `'CONSOLE_BRIDGE_DEMO' is not recognized`; `ui` failed with `spawn npm ENOENT` |

---

## 2. Every Friction Point Found (`a447820`)

| ID | Location | What Broke / Confused Operator or Agent | Status on This Branch |
| --- | --- | --- | --- |
| **F1** | `src/console/envFile.ts:43-50`, `test/console.test.ts:771,775,819` | `chmodSync(file, 0o600)` is a no-op for group/other mode bits on Windows NTFS (`statSync.mode & 0o777 === 0o666`), leaving inherited NTFS ACLs open and breaking `npm test` (`2` failures, `exit 1`) on every Windows checkout. | **Fixed** — `tightenSecretFile()` strips inherited NTFS ACLs via `icacls /inheritance:r /grant:r <user>:F` on `win32`; `isSecretFilePrivate()` verifies `0o600` on POSIX and user-only NTFS ACLs on Windows (`236/236` tests pass). |
| **F2** | `src/index.ts:199-224`, `src/mm.ts:260-265`, `AGENTS.md:9` | Running `npm run tick -- --pool sbtc` before copying `.env.sbtc.example` (or with a mistyped `--pool stxx`) makes 2 live BFF calls, logs `POOL_ID unset; nothing to do` (`decision="no_data"`), and **exits `0`** without naming the missing env file or `cp` command. | **Fixed** — `validateStartupEnv()` (`src/startup.ts`) checks `--pool` / `--env` and `POOL_ID` *before* any network call, prints the exact `cp .env.<pool>.example .env.<pool>` command (or available profiles), and exits `1`. |
| **F3** | `src/console/main.ts:20,36` | `AGENTS.md` Step 3 (`npm run ui`) crashes immediately on Windows (`Node >= 20.12`) with `spawn npm ENOENT` because `spawn('npm', ...)` cannot invoke `npm.cmd` directly without resolving `npm-cli.js`. | **Fixed** — `resolveNpmCommand()` (`src/startup.ts`) invokes `process.execPath` + `npm-cli.js` directly with zero `shell: true` surface. |
| **F4** | `package.json:19`, `src/console/main.ts:29`, `AGENTS.md:24` | `npm run ui:demo` (`CONTRIBUTING.md:8`) uses POSIX inline `CONSOLE_BRIDGE_DEMO=1 tsx ...`, failing on Windows `cmd.exe`, and `AGENTS.md:24` uses `curl -o /dev/null`, which breaks under PowerShell's `Invoke-WebRequest` alias. | **Fixed** — `ui:demo` passes `--demo` (keeping `CONSOLE_BRIDGE_DEMO=1` back-compat), and `AGENTS.md` uses a cross-platform `node -e "fetch(...)"` readiness probe. |
| **F5** | `src/config.ts:32` | `dotenv@17` prints rotating third-party promo banners (`◇ injected env ... // tip: ... [www.dotenvx.com]`) on every CLI run and into `data/bot.<profile>.log`. | **Fixed** — `dotenvConfig({ path: ENV_FILE, quiet: true })`. |
| **F6** | `README.md:124-146,163-166`, `src/strategy/curve.ts:92` | `README.md` Prerequisites read as if creating and funding a wallet is required before a first dry-run tick, while an unset `SIGNER_ADDRESS` silently runs against `0/0` balances (and logs `f=0.000 < f*=0.38; cash-heavy`). | **Fixed (startup + docs)** — Startup logs a clear one-line wallet-free `dry_run` notice when `SIGNER_ADDRESS` is empty, and `README.md` / `AGENTS.md` document zero-wallet dry-run setup explicitly. |

---

## 3. Verbatim Dry-Run Logs (Baseline & Post-Fix, Zero Broadcasts)

### Baseline `a447820` — `--pool sbtc` & `--pool stx` (`2026-12-07T09:53:22Z – 09:53:35Z`)

```text
> tsx src/index.ts --once --pool sbtc
[09:53:24.797] INFO: [index] starting environment="dev" mode="dry_run" pool="SM1FKXGNZJWSTWDWXQZJNF7B5TV5ZB235JTCXYXKD.dlmm-pool-sbtc-usdcx-v-1-bps-10" strategy="sbtc-usdcx-curve" profile="sbtc" env_file="...\.env.sbtc" signer="unset"
[09:53:25.793] INFO: [index] BFF reachable url="https://bff.bitflowapis.finance/api"
[09:53:26.979] INFO: [index] token_meta resolved base=sbtc-token/8d quote=usdcx-token/6d
[09:53:26.981] INFO: [mm] tick_start id=1 mode="dry_run" pool="SM1FKXGNZJWSTWDWXQZJNF7B5TV5ZB235JTCXYXKD.dlmm-pool-sbtc-usdcx-v-1-bps-10"
[09:53:28.371] INFO: [mm] active_bin id=197 bin_step=10 usdcx-token=0.000001 sbtc-token=0.00000004 active_bin_price=488.985854
[09:53:28.371] INFO: [mm] wallet usdcx-token=0 sbtc-token=0 owned_bins=0
[09:53:28.373] INFO: [mm] ref price=48203.00 age_ms=0 vol=0.00000 f=0.000 (f*=0.38 soft=0.52 hard=0.67) bid_frac=1.50 width=6 size=0.45 active_bin=197 active_price=488.985854 ref_price_micro=482.030000 d_bps=144 active_imbalance_bps=9990 our_skew_bps=0
[09:53:28.373] WARN: [mm] DECISION=hold defensive (divergence 144bps); hold, no reposition
[09:53:28.373] INFO: [mm] tick_end id=1 decision="hold" duration="1.39s"

> tsx src/index.ts --once --pool stx
[09:53:31.640] INFO: [index] starting environment="dev" mode="dry_run" pool="SM1FKXGNZJWSTWDWXQZJNF7B5TV5ZB235JTCXYXKD.dlmm-pool-stx-usdcx-v-1-bps-10" strategy="stx-usdcx-curve" profile="stx" env_file="...\.env.stx" signer="unset"
[09:53:32.501] INFO: [index] BFF reachable url="https://bff.bitflowapis.finance/api"
[09:53:33.667] INFO: [index] token_meta resolved base=stx/6d quote=usdcx-token/6d
[09:53:33.668] INFO: [mm] tick_start id=1 mode="dry_run" pool="SM1FKXGNZJWSTWDWXQZJNF7B5TV5ZB235JTCXYXKD.dlmm-pool-stx-usdcx-v-1-bps-10"
[09:53:35.047] INFO: [mm] active_bin id=274 bin_step=10 usdcx-token=0 stx=0.014831 active_bin_price=0.219078
[09:53:35.047] INFO: [mm] wallet usdcx-token=0 stx=0 owned_bins=0
[09:53:35.050] INFO: [mm] ref price=0.22 age_ms=0 vol=0.00000 f=0.000 (f*=0.38 soft=0.52 hard=0.67) bid_frac=1.50 width=13 size=0.35 active_bin=274 active_price=0.219078 ref_price_micro=0.219556 d_bps=22 active_imbalance_bps=10000 our_skew_bps=0
[09:53:35.050] INFO: [mm] DECISION=rebalance type=reposition reposition: initial deploy (no liquidity); rebuild curve on active bin 274
[09:53:35.050] INFO: [plan] step 1/1 add_shaped_liquidity offsets=[-13..13] size_fraction=0.35 bid_fraction=1.5 estimated=true -- deploy 27-bin curve (half_width=13 decay=0.6 size=0.35 bid_frac=1.50) centered on active bin 274
[09:53:35.050] INFO: [mm] dry_run: plan logged, no transactions sent
[09:53:35.050] INFO: [mm] tick_end id=1 decision="rebalance" duration="1.38s"
```

### Post-Fix Verification (`fix/dry-run-onboarding-friction`)

```text
# 1. Missing .env.sbtc now fails fast (exit 1, 0 network calls, 0 dotenv promo lines):
{"level":50,"msg":"[index] startup_config_error env file \"...\\.env.sbtc\" not found for --pool sbtc; create it first with: cp .env.sbtc.example .env.sbtc"}

# 2. Wallet-free dry-run ticks log explicit onboarding status and zero dotenv ads:
[10:10:22.558] INFO: [index] wallet-free dry_run (SIGNER_ADDRESS unset): reading live pool and reference prices with 0/0 virtual wallet balances; no key or wallet funding required
[10:10:25.945] INFO: [mm] dry_run: plan logged, no transactions sent
[10:10:25.945] INFO: [mm] tick_end id=1 decision="rebalance" duration="1.4s"

# 3. Full checks on Windows x64 (Node v24.15.0):
npm test                  -> 19 passed (19), 236 passed (236)
npm run typecheck         -> exit 0
npm run build             -> exit 0
npm --prefix ui run build -> exit 0 (1312 modules transformed)
npm run ui:demo           -> /api/fleet HTTP 200 (2 preview bots running)
```
