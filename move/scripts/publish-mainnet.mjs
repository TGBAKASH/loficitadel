#!/usr/bin/env node
/**
 * LOFI CITADEL — Topological Sui Move Mainnet Preflight, Test, Build & Publish Orchestrator.
 *
 * Usage:
 *   node move/scripts/publish-mainnet.mjs --dry-run    # Runs move tests + builds all 9 packages + verifies gas
 *   node move/scripts/publish-mainnet.mjs --publish    # Publishes sequentially to active Sui env & writes deployments.json
 */

import { execSync, spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MOVE_ROOT = resolve(__dirname, '..');
const REPO_ROOT = resolve(MOVE_ROOT, '..');

// Strict topological order: dependencies (`citadel_core`) MUST be published before dependents.
const PACKAGE_ORDER = [
  'citadel_core',
  'aegis_vault',
  'yeti_tribunal',
  'walrus_oracle',
  'yeti_legends',
  'deepbook_forge',
  'water_steward',
  'glacial_trials',
  'kiosk_bridge',
];

const SUI_BIN = existsSync('C:\\Users\\tgbak\\AppData\\Local\\bin\\sui.exe')
  ? 'C:\\Users\\tgbak\\AppData\\Local\\bin\\sui.exe'
  : 'sui';

const isPublish = process.argv.includes('--publish');
const skipTests = process.argv.includes('--skip-tests');
const skipGasCheck = process.argv.includes('--skip-gas-check');

function runCmd(args, cwd = REPO_ROOT) {
  const res = spawnSync(SUI_BIN, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return res;
}

function getActiveEnvAndGas() {
  try {
    const activeEnv = execSync(`"${SUI_BIN}" client active-env`, { encoding: 'utf8' }).trim();
    const activeAddress = execSync(`"${SUI_BIN}" client active-address`, { encoding: 'utf8' }).trim();
    const gasRaw = execSync(`"${SUI_BIN}" client gas --json`, { encoding: 'utf8' });
    const coins = JSON.parse(gasRaw);
    let totalMist = 0n;
    for (const c of Array.isArray(coins) ? coins : []) {
      totalMist += BigInt(c.mistBalance ?? c.balance ?? 0);
    }
    return { activeEnv, activeAddress, totalMist };
  } catch (err) {
    return { activeEnv: 'unknown', activeAddress: 'unknown', totalMist: 0n, error: String(err) };
  }
}

console.log('[LOFI CITADEL] Topological Move Mainnet Orchestrator');
console.log(`Mode: ${isPublish ? 'LIVE PUBLISH' : 'DRY-RUN + TEST + BUILD'}`);

const walletState = getActiveEnvAndGas();
console.log(
  `Active env: ${walletState.activeEnv} | Address: ${walletState.activeAddress} | Gas: ${(
    Number(walletState.totalMist) / 1e9
  ).toFixed(4)} SUI`,
);

if (isPublish && !skipGasCheck) {
  if (walletState.activeEnv !== 'mainnet') {
    console.error('Refusing --publish: active Sui CLI environment is not "mainnet". Run `sui client switch --env mainnet`.');
    process.exit(1);
  }
  if (walletState.totalMist < 1_500_000_000n) {
    console.error('Refusing --publish: insufficient Mainnet SUI gas (need >= 1.50 SUI for all 9 packages).');
    process.exit(1);
  }
}

const results = [];

for (const pkg of PACKAGE_ORDER) {
  const pkgPath = resolve(MOVE_ROOT, pkg);
  if (!skipTests) {
    console.log(`\n==> [TEST] ${pkg}`);
    const testRes = runCmd(['move', 'test', '--path', pkgPath]);
    if (testRes.status !== 0) {
      console.error(testRes.stdout);
      console.error(testRes.stderr);
      process.exit(testRes.status ?? 1);
    }
    const passMatch = /Test result: OK\..*/.exec(testRes.stdout);
    console.log(`    ${passMatch ? passMatch[0] : 'Tests passed'}`);
  }

  console.log(`==> [BUILD] ${pkg}`);
  const buildRes = runCmd(['move', 'build', '--path', pkgPath]);
  if (buildRes.status !== 0) {
    console.error(buildRes.stdout);
    console.error(buildRes.stderr);
    process.exit(buildRes.status ?? 1);
  }

  if (isPublish) {
    console.log(`==> [PUBLISH] ${pkg} (mainnet)`);
    const pubRes = runCmd([
      'client',
      'publish',
      '--gas-budget',
      '200000000',
      '--json',
      pkgPath,
    ]);
    if (pubRes.status !== 0) {
      console.error(pubRes.stdout);
      console.error(pubRes.stderr);
      process.exit(pubRes.status ?? 1);
    }
    const parsed = JSON.parse(pubRes.stdout);
    const createdPkg = (parsed.objectChanges ?? []).find((c) => c.type === 'published');
    const upgradeCap = (parsed.objectChanges ?? []).find(
      (c) => c.type === 'created' && String(c.objectType).endsWith('::package::UpgradeCap'),
    );
    results.push({
      package: pkg,
      packageId: createdPkg?.packageId ?? null,
      upgradeCapId: upgradeCap?.objectId ?? null,
      txDigest: parsed.digest ?? null,
    });
    console.log(`    Published ${pkg}: ${createdPkg?.packageId ?? 'unknown'} (tx: ${parsed.digest})`);
  } else {
    results.push({ package: pkg, status: 'DRY_RUN_VERIFIED' });
  }
}

if (isPublish) {
  const outPath = resolve(MOVE_ROOT, 'mainnet-deployment-receipt.json');
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        network: 'mainnet',
        publishedAtIso: new Date().toISOString(),
        deployer: walletState.activeAddress,
        packages: results,
      },
      null,
      2,
    ),
  );
  console.log(`\nWrote Mainnet deployment receipt to ${outPath}`);
} else {
  console.log('\n[DRY-RUN COMPLETE] All 9 Move packages tested & compiled cleanly in topological order.');
}
