#!/usr/bin/env node
/**
 * Runs `cargo test --locked` inside `services/nautilus-enclave`,
 * automatically checking `~/.cargo/bin` when cargo isn't on the default PowerShell PATH.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const exe = process.platform === 'win32' ? 'cargo.exe' : 'cargo';
const homeCargo = path.join(os.homedir(), '.cargo', 'bin', exe);
const cargoBin = fs.existsSync(homeCargo) ? homeCargo : 'cargo';
const cwd = path.resolve(process.cwd(), 'services/nautilus-enclave');

const env = { ...process.env };
if (fs.existsSync(homeCargo)) {
  const dir = path.dirname(homeCargo);
  env.PATH = `${dir}${path.delimiter}${env.PATH || ''}`;
}

const res = spawnSync(cargoBin, ['test', '--locked'], {
  cwd,
  env,
  stdio: 'inherit',
  shell: false,
});

if (res.error) {
  console.error(`Failed to run cargo (${cargoBin}): ${res.error.message}`);
  process.exit(1);
}
process.exit(res.status ?? 1);
