// storage.ts - the task folder on disk, as the Storage that @plaintask/core reads and saves through.
import type { Stats } from 'node:fs';
import { chmod, link, mkdir, open, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { AGENT, FILE_NAME, FolderGone, type Storage } from '@plaintask/core';

const code = (e: unknown) => (e as NodeJS.ErrnoException).code;
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function read(folder: string, name: string): Promise<string | null> {
  const path = join(folder, name);
  let bytes: Uint8Array;
  try { bytes = await readFile(path); }
  catch (e) {
    if (code(e) !== 'ENOENT') throw new Error('Could not read ' + path + ': ' + reason(e));
    try { return (await stat(folder)).isDirectory() ? '' : null; }
    catch (e2) { if (code(e2) === 'ENOENT') return null; throw new Error('Could not read ' + path + ': ' + reason(e2)); }
  }
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new Error(path + ' is not UTF-8 text, so Plaintask will not change it.'); }
}

async function write(folder: string, name: string, text: string): Promise<boolean> {
  const named = join(folder, name);
  const target = await realpath(named).catch(() => named);
  let existing: Stats | null = null;
  try {
    const file = await open(target, 'r+');
    try { existing = await file.stat(); } finally { await file.close(); }
  } catch (e) {
    if (code(e) === 'EACCES' || code(e) === 'EPERM') throw new Error(target + ' is read-only or locked, so Plaintask will not change it.');
    if (code(e) !== 'ENOENT') throw new Error('Could not save ' + target + ': ' + reason(e));
  }
  if (existing && existing.nlink > 1) throw new Error(target + ' has a hard link, which a save would leave with the old text, so Plaintask will not change it. A symlink works.');
  const temp = join(dirname(target), '.' + name + '.' + process.pid + '.tmp');
  try {
    const file = await open(temp, 'w');
    try {
      await file.writeFile(text);
      if (existing) await chmod(temp, existing.mode & 0o7777);
      await file.sync();
    } finally { await file.close(); }
    await rename(temp, target);
    const dir = await open(dirname(target), 'r');
    try { await dir.sync(); } finally { await dir.close(); }
  } catch (e) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw new Error('Could not save ' + target + ': ' + reason(e));
  }
  return existing === null;
}

async function remove(folder: string, name: string): Promise<void> {
  const path = join(folder, name);
  try { await rm(path, { force: true }); }
  catch (e) { throw new Error('Could not remove ' + path + ': ' + reason(e)); }
}

/** The task folder at this path. A save replaces a file in one step: the new text goes to a temporary file beside it,
    which then takes its place. A symlinked file stays a symlink and an existing file keeps its permissions. A file that
    is not UTF-8 is not read, and a read-only, locked or hard-linked file is not replaced.
    Every read-modify-write holds the folder's write lock for the whole read and the rename (docs/task-claims.md).
    Unlike the desktop app, a save does not keep the file's extended attributes, ACL, owner or creation date. */
export function fsStorage(folder: string, notice: LockNotice = {}): Storage {
  return {
    read: file => read(folder, FILE_NAME[file]),
    write: (file, text) => write(folder, FILE_NAME[file], text),
    remove: file => remove(folder, FILE_NAME[file]),
    lock: body => withLock(folder, notice, body),
  };
}

/** A writer waited out the lock and wrote nothing. `agent` is who held it. */
export class FileBusy extends Error {
  readonly agent: string;
  constructor(agent: string) {
    super('tasks.md is busy (held by ' + agent + '). Try again.');
    this.name = 'FileBusy';
    this.agent = agent;
  }
}

/** Who is writing, and how a waiter tells the person. The times are for tests. */
export interface LockNotice {
  readonly agent?: string;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly random?: () => number;
  readonly onBusy?: (agent: string) => void;
  readonly log?: (line: string) => void;
  readonly giveUpMs?: number;
  readonly busyAfterMs?: number;
  readonly staleMs?: number;
}

/** How long a waiter retries before it gives up. A save holds the lock for milliseconds, so a few seconds is a stuck holder. */
const GIVE_UP_MS = 4000;
/** When the busy line is printed. Shorter waits stay quiet. */
const BUSY_AFTER_MS = 2000;
/** A lock line that is not ours, and a cleaner that crashed, are stale after this long. */
const STALE_MS = 30_000;
/** A lock whose process is gone is stale after this. It is shorter than the command's give-up, so a killed writer
    does not make the command fail. A process that is still running is never cleared on age. */
const DEAD_MS = 1_000;

const FNV_OFFSET = 14695981039346656037n;
const FNV_PRIME = 1099511628211n;
const FNV_MASK = (1n << 64n) - 1n;

/** FNV-1a 64 of `bytes`, as 16 hex characters. The desktop app hashes the same way (write_lock.rs). */
export function fnv1a(bytes: Uint8Array): string {
  let hash = FNV_OFFSET;
  for (const byte of bytes) {
    hash ^= BigInt(byte);
    hash = (hash * FNV_PRIME) & FNV_MASK;
  }
  return hash.toString(16).padStart(16, '0');
}

/** The lock file for this folder. It lives in `~/.config/plaintask/locks`, the directory the desktop app is already
    allowed to write, not the task folder (sync would copy it) and not the system temp directory. `home` is the
    process home; tests pass the home they give the command. */
export async function writeLockPath(folder: string, home = homedir()): Promise<string> {
  let real: string;
  try { real = await realpath(folder); }
  catch (e) { if (code(e) === 'ENOENT') throw new FolderGone(); throw e; }
  return join(home, '.config', 'plaintask', 'locks', fnv1a(Buffer.from(real, 'utf8')), 'write.lock');
}

function pidGone(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try { process.kill(pid, 0); return false; }
  catch (e) { return code(e) === 'ESRCH'; }
}

function described(text: string, nowMs: number, mtimeStale: boolean): { readonly stale: boolean; readonly agent: string; readonly pid: string } {
  const match = /^v1 (\S+) (\d+) (\d+)\n?$/.exec(text);
  if (match && AGENT.test(match[1]!)) {
    const gone = pidGone(Number(match[2]));
    return { stale: gone && nowMs - Number(match[3]) >= DEAD_MS, agent: match[1]!, pid: match[2]! };
  }
  return { stale: mtimeStale, agent: 'unknown', pid: '?' };
}

/** The agent named in a lock line, or `unknown` when the line is not one of ours. Read from the open file, so a
    waiter blocked by the guard can still say who holds the lock. */
async function agentIn(path: string): Promise<string> {
  let lock;
  try { lock = await open(path, 'r'); }
  catch { return 'unknown'; }
  try {
    const match = /^v1 (\S+) \d+ \d+\n?$/.exec((await lock.readFile()).toString('utf8'));
    return match && AGENT.test(match[1]!) ? match[1]! : 'unknown';
  } finally { await lock.close(); }
}

/** A guard line `v1 {pid} {ms}` is stale when that process is gone and the line is at least a second old.
    A line that is not ours is stale when the file itself is at least a second old: a cleaner that died before
    writing the line must not block writers. */
function guardStale(text: string, mtimeMs: number, now: () => number): boolean {
  const match = /^v1 (\d+) (\d+)\n?$/.exec(text);
  if (!match) return now() - mtimeMs >= DEAD_MS;
  return pidGone(Number(match[1])) && now() - Number(match[2]) >= DEAD_MS;
}

const sameFile = (a: Stats, b: Stats) => a.ino === b.ino && a.dev === b.dev;

/** One cleaner may remove a stale guard. `link` to `guard.holder` fails if that name exists, so only one caller
    wins it, and the link is dropped when it is not the inode just read. The guard name is removed only when it
    still names that inode. Nothing is renamed back onto the path. */
async function takeStaleGuard(guard: string, now: () => number): Promise<boolean> {
  let file;
  try { file = await open(guard, 'r'); }
  catch { return false; }
  let identity: Stats;
  let text: string;
  try {
    identity = await file.stat();
    text = (await file.readFile()).toString('utf8');
  } finally { await file.close(); }
  if (!guardStale(text, identity.mtimeMs, now)) return false;
  const holder = guard + '.holder';
  if (!await claimHolder(guard, holder, identity, now)) return false;
  const current = await stat(guard).catch(() => null);
  const same = current !== null && sameFile(current, identity);
  if (same) await rm(guard, { force: true }).catch(() => undefined);
  await rm(holder, { force: true }).catch(() => undefined);
  return same;
}

/** Links `guard` to `holder`. The link does not replace an existing file. Returns true when `holder` is the inode
    `identity` names. A claim left by a crash is removed only after it is a second old, then tried once more. */
async function claimHolder(guard: string, holder: string, identity: Stats, now: () => number): Promise<boolean> {
  try { await link(guard, holder); }
  catch (e) {
    if (code(e) !== 'EEXIST') return false;
    const held = await stat(holder).catch(() => null);
    if (!held || now() - held.mtimeMs < DEAD_MS) return false;
    await rm(holder, { force: true }).catch(() => undefined);
    try { await link(guard, holder); }
    catch { return false; }
  }
  const held = await stat(holder).catch(() => null);
  if (!held || !sameFile(held, identity)) {
    await rm(holder, { force: true }).catch(() => undefined);
    return false;
  }
  return true;
}

/** While this process holds `path.clean`, reads the lock and deletes it only when the bytes are still the same
    stale lock. A second cleaner loses the guard and leaves the lock alone, so it cannot delete a fresh one.
    Returns the holder when the lock was read, with `cleared` when this process deleted it. */
async function clearStale(path: string, now: () => number, staleMs: number): Promise<{ readonly cleared: boolean; readonly agent: string; readonly pid: string } | null> {
  const guard = path + '.clean';
  let file;
  for (let attempt = 0; attempt < 2; attempt++) {
    try { file = await open(guard, 'wx'); break; }
    catch (e) {
      if (code(e) !== 'EEXIST') return null;
      if (await takeStaleGuard(guard, now)) continue;
      return null;
    }
  }
  if (!file) return null;
  const line = 'v1 ' + process.pid + ' ' + now() + '\n';
  try {
    await file.writeFile(line);
    let lock;
    try { lock = await open(path, 'r'); }
    catch { return null; }
    try {
      const stats = await lock.stat();
      const before = await lock.readFile();
      const held = described(before.toString('utf8'), now(), now() - stats.mtimeMs >= staleMs);
      if (!held.stale) return { cleared: false, ...held };
      const again = Buffer.alloc(before.length);
      if (before.length > 0) await lock.read(again, 0, before.length, 0);
      if (!again.equals(before)) return { cleared: false, ...held };
      const current = await stat(path).catch(() => null);
      if (!current || !sameFile(current, stats)) return { cleared: false, ...held };
      // The guard is held, and the path still names the inode just read. The caller then takes write.lock with O_EXCL.
      await rm(path, { force: true }); // codeql[js/file-system-race]
      return { cleared: true, ...held };
    } finally { await lock.close(); }
  } finally {
    const ours = await file.stat().catch(() => null);
    const current = await stat(guard).catch(() => null);
    await file.close();
    if (ours && current && sameFile(current, ours)) await rm(guard, { force: true }).catch(() => undefined);
  }
}

async function releaseLock(path: string, pid: number): Promise<void> {
  const text = await readFile(path, 'utf8').catch(() => '');
  const match = /^v1 \S+ (\d+) /.exec(text);
  if (match && Number(match[1]) === pid) await rm(path, { force: true }).catch(() => undefined);
}

async function withLock<T>(folder: string, notice: LockNotice, body: () => Promise<T>): Promise<T> {
  const agent = notice.agent && AGENT.test(notice.agent) ? notice.agent : 'cli';
  const now = notice.now ?? Date.now;
  const sleep = notice.sleep ?? ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));
  const random = notice.random ?? Math.random;
  const giveUpMs = notice.giveUpMs ?? GIVE_UP_MS;
  const busyAfterMs = notice.busyAfterMs ?? BUSY_AFTER_MS;
  const staleMs = notice.staleMs ?? STALE_MS;
  const path = await writeLockPath(folder);
  await mkdir(dirname(path), { recursive: true });
  const start = now();
  let warned = false;
  for (;;) {
    let file;
    try { file = await open(path, 'wx'); }
    catch (e) {
      if (code(e) !== 'EEXIST') throw new Error('Could not lock tasks.md: ' + reason(e));
      const looked = await clearStale(path, now, staleMs);
      if (looked?.cleared) {
        notice.log?.('plaintask: cleared a stale lock on tasks.md (held by ' + looked.agent + ', pid ' + looked.pid + ' is gone).');
        continue;
      }
      const holder = looked?.agent ?? await agentIn(path);
      if (!warned && now() - start >= busyAfterMs) { warned = true; notice.onBusy?.(holder); }
      if (now() - start >= giveUpMs) throw new FileBusy(holder);
      await sleep(20 + Math.floor(random() * 40));
      continue;
    }
    try {
      await file.writeFile('v1 ' + agent + ' ' + process.pid + ' ' + now() + '\n');
    } catch (e) {
      await rm(path, { force: true }).catch(() => undefined);
      throw new Error('Could not lock tasks.md: ' + reason(e));
    } finally { await file.close(); }
    try { return await body(); }
    finally { await releaseLock(path, process.pid); }
  }
}
