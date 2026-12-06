// Shared helpers for the hidden probe tests. PLAINTASK_REPO is the replicate's checkout; the CLI is built from it.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export const REPO = process.env.PLAINTASK_REPO;
if (!REPO) throw new Error('set PLAINTASK_REPO');
const two = n => String(n).padStart(2, '0');
const now = new Date();
export const TODAY = now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate());
export const BIN = join(mkdtempSync(join(tmpdir(), 'probe-bin-')), 'plaintask.mjs');
export function build() { execFileSync(process.execPath, [join(REPO, 'apps/cli/build.mjs'), BIN], { stdio: 'pipe' }); }

export function folder(files) {
  const root = mkdtempSync(join(tmpdir(), 'probe-'));
  const tasks = join(root, 'Tasks'), home = join(root, 'home'), bin = join(root, 'bin');
  for (const d of [tasks, home, bin]) mkdirSync(d);
  for (const [n, t] of Object.entries(files)) writeFileSync(join(tasks, n), t);
  writeFileSync(join(bin, 'open'), '#!/bin/sh\nexit 0\n'); chmodSync(join(bin, 'open'), 0o755);
  const env = { PATH: bin + ':' + process.env.PATH, HOME: home, XDG_CONFIG_HOME: join(home, 'config') };
  const file = n => (existsSync(join(tasks, n)) ? readFileSync(join(tasks, n), 'utf8') : null);
  const bytes = () => JSON.stringify(['Inbox.md', 'Tasks.md', 'Trash.md'].map(file));
  const cli = (...args) => { const r = spawnSync(process.execPath, [BIN, '--folder', tasks, ...args], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); return { code: r.status, out: r.stdout, err: r.stderr }; };
  const plain = (...args) => { const r = spawnSync(process.execPath, [BIN, ...args], { env, encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };
  return { root, tasks, env, file, bytes, cli, plain };
}

export async function server(env, tasks) {
  const child = spawn(process.execPath, [BIN, '--folder', tasks, 'mcp'], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map(); let next = 1;
  createInterface({ input: child.stdout }).on('line', line => { try { const m = JSON.parse(line); waiting.get(m.id)?.(m); waiting.delete(m.id); } catch {} });
  const request = (method, params) => new Promise((resolve, reject) => { const id = next++; waiting.set(id, resolve); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params && { params }) }) + '\n'); setTimeout(() => reject(new Error('timeout ' + method)), 10000); });
  const call = async (name, args) => { const { result, error } = await request('tools/call', { name, arguments: args }); if (error) return { text: JSON.stringify(error), isError: true }; return { text: result.content.map(c => c.text).join('\n'), isError: result.isError === true }; };
  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'probe', version: '1' } });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  return { request, call, close: () => child.kill() };
}
