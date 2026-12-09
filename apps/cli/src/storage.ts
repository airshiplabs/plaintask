// storage.ts - the task folder on disk, as the Storage that @plaintask/core reads and saves through.
import type { Stats } from 'node:fs';
import { chmod, lstat, mkdir, open, readFile, readdir, realpath, rename, rm, stat } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import {
  AGENT, conflictArchiveName, conflictCopies, FILE_NAME, FolderGone, keptLine, keptPaths, mergeConflictText, mergedLine, withKeep,
  type ConflictCopy, type Storage,
} from '@plaintask/core';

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

const STANDARD_FILE = new Set(['Inbox.md', 'Tasks.md', 'Trash.md']);

/** A conflict copy lives in the folder itself. Merge also writes `.plaintask/ignore` and moves the copy under
    `.plaintask/conflicts/`. Any other path is refused, so a command cannot rewrite a nested file. */
function allowed(rel: string): boolean {
  if (!rel.includes('/')) return rel !== '' && rel !== '.' && rel !== '..';
  if (rel === '.plaintask/ignore') return true;
  const prefix = '.plaintask/conflicts/';
  const name = rel.startsWith(prefix) ? rel.slice(prefix.length) : '';
  return name.length > 0 && !name.includes('/');
}

/** A path relative to the task folder. `..`, an absolute path and an empty segment stay outside, so they are refused. */
function rooted(folder: string, rel: string): string {
  if (!allowed(rel) || rel.startsWith('/') || rel.includes('\\') || rel.includes('\0') || rel.split('/').some(part => part === '' || part === '.' || part === '..')) {
    throw new Error(rel + ' is outside the task folder.');
  }
  return join(folder, rel);
}

/** The real path of `target` after its deepest existing ancestor is resolved. A symlink ancestor that leaves the task
    folder is refused, including when the file itself does not exist yet, so a later mkdir cannot follow it out. */
async function resolveInside(folder: string, target: string): Promise<string> {
  const root = await realpath(folder);
  let ancestor = target;
  for (;;) {
    try {
      const resolved = await realpath(ancestor);
      const fromRoot = relative(root, resolved);
      if (fromRoot.startsWith('..') || isAbsolute(fromRoot)) throw new Error(target + ' is outside the task folder.');
      const rest = relative(ancestor, target);
      return rest === '' ? resolved : join(resolved, rest);
    } catch (e) {
      if (code(e) !== 'ENOENT') throw e;
      const parent = dirname(ancestor);
      if (parent === ancestor) throw new Error(target + ' is outside the task folder.');
      ancestor = parent;
    }
  }
}

async function write(folder: string, name: string, text: string): Promise<boolean> {
  return writeRel(folder, name, text);
}

async function writeRel(folder: string, rel: string, text: string): Promise<boolean> {
  const named = rooted(folder, rel);
  const target = STANDARD_FILE.has(rel) ? await realpath(named).catch(() => named) : await resolveInside(folder, named);
  const parent = dirname(target);
  const root = STANDARD_FILE.has(rel) ? folder : await realpath(folder);
  if (parent !== root) await mkdir(parent, { recursive: true });
  let existing: Stats | null = null;
  try {
    const file = await open(target, 'r+');
    try { existing = await file.stat(); } finally { await file.close(); }
  } catch (e) {
    if (code(e) === 'EACCES' || code(e) === 'EPERM') throw new Error(target + ' is read-only or locked, so Plaintask will not change it.');
    if (code(e) !== 'ENOENT') throw new Error('Could not save ' + target + ': ' + reason(e));
  }
  if (existing && existing.nlink > 1) throw new Error(target + ' has a hard link, which a save would leave with the old text, so Plaintask will not change it. A symlink works.');
  const temp = join(dirname(target), '.' + basename(target) + '.' + process.pid + '.tmp');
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

/** A writer waited out the lock and wrote nothing. `agent` is who the lock file named, for the message only. */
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
  readonly giveUpMs?: number;
  readonly busyAfterMs?: number;
  /** The home used in the lock path. Tests pass one. The command uses the real home from the user database. */
  readonly home?: string;
}

/** How long a waiter retries before it gives up. A save holds the lock for milliseconds, so a few seconds is a stuck holder. */
const GIVE_UP_MS = 4000;
/** When the busy line is printed. Shorter waits stay quiet. */
const BUSY_AFTER_MS = 2000;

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

/** The person's home from the user database (`getpwuid`), not from `$HOME`. The sandboxed app resolves the same way. */
export function realHome(): string {
  const home = userInfo().homedir;
  if (!home) throw new Error('No home directory.');
  return home;
}

/** The lock file for this folder. It lives in `{home}/.config/plaintask/locks`, which the desktop app is already
    allowed to write, not the task folder (sync would copy it) and not the system temp directory. `home` defaults to
    the real home. Tests pass another. The file is never deleted: the lock is the kernel lock on it. */
export async function writeLockPath(folder: string, home = realHome()): Promise<string> {
  let real: string;
  try { real = await realpath(folder); }
  catch (e) { if (code(e) === 'ENOENT') throw new FolderGone(); throw e; }
  return join(home, '.config', 'plaintask', 'locks', fnv1a(Buffer.from(real, 'utf8')), 'write.lock');
}

/** Opens the lock file, creating it if it is not there. One open, with no check before it.
    `a+` does not truncate a file another writer already holds. */
function openLock(path: string) {
  return open(path, 'a+');
}

/** The agent named in the lock file, or `unknown`. This is only for the busy line. */
async function holderOf(path: string): Promise<string> {
  const text = await readFile(path, 'utf8').catch(() => '');
  const match = /^v1 (\S+)\n?$/.exec(text);
  return match && AGENT.test(match[1]!) ? match[1]! : 'unknown';
}

function blocked(e: unknown): boolean {
  const name = code(e);
  return name === 'EAGAIN' || name === 'EWOULDBLOCK';
}

const LOCK_PACKAGE = 'npm install --global plaintask';
let lockExclusive: ((fd: number) => Promise<void>) | undefined;

/** The flock binding, loaded on the first save. A downloaded file can read without it. */
async function exclusiveLock(): Promise<(fd: number) => Promise<void>> {
  if (lockExclusive) return lockExclusive;
  try {
    const mod = await import('@deepseek-ai/node-addon-system/flock');
    lockExclusive = mod.tryLockExclusive;
    return lockExclusive;
  } catch (e) {
    const missing = code(e) === 'ERR_MODULE_NOT_FOUND' || code((e as { cause?: unknown }).cause) === 'ERR_MODULE_NOT_FOUND';
    if (missing) throw new Error('Could not save. This copy of plaintask has no lock package. Install it with: ' + LOCK_PACKAGE);
    throw e;
  }
}

/** Holds an exclusive `flock` on the lock file for `body`, then closes the file, which releases the lock.
    The file is never deleted. A killed holder releases the lock when the kernel closes its descriptor. */
async function withLock<T>(folder: string, notice: LockNotice, body: () => Promise<T>): Promise<T> {
  const agent = notice.agent && AGENT.test(notice.agent) ? notice.agent : 'cli';
  const now = notice.now ?? Date.now;
  const sleep = notice.sleep ?? ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));
  const random = notice.random ?? Math.random;
  const giveUpMs = notice.giveUpMs ?? GIVE_UP_MS;
  const busyAfterMs = notice.busyAfterMs ?? BUSY_AFTER_MS;
  const tryLockExclusive = await exclusiveLock();
  const path = await writeLockPath(folder, notice.home);
  await mkdir(dirname(path), { recursive: true });
  const file = await openLock(path);
  const start = now();
  let warned = false;
  for (;;) {
    try { await tryLockExclusive(file.fd); break; }
    catch (e) {
      if (!blocked(e)) {
        await file.close().catch(() => undefined);
        throw new Error('Could not lock tasks.md: ' + reason(e));
      }
      const holder = await holderOf(path);
      if (!warned && now() - start >= busyAfterMs) { warned = true; notice.onBusy?.(holder); }
      if (now() - start >= giveUpMs) {
        await file.close().catch(() => undefined);
        throw new FileBusy(holder);
      }
      await sleep(20 + Math.floor(random() * 40));
    }
  }
  try {
    await file.truncate(0);
    await file.write('v1 ' + agent + '\n', 0);
    return await body();
  } finally {
    await file.close().catch(() => undefined);
  }
}

/** File names in the task folder itself, or null when the folder is gone. Names inside a subfolder are not listed:
    the apps read the root. A directory is not a file. */
export async function listRoot(folder: string): Promise<string[] | null> {
  let entries;
  try { entries = await readdir(folder, { withFileTypes: true }); }
  catch (e) {
    if (code(e) === 'ENOENT') return null;
    throw new Error('Could not read ' + folder + ': ' + reason(e));
  }
  return entries.filter(entry => entry.isFile()).map(entry => entry.name).sort((a, b) => a.localeCompare(b));
}

/** The text of a file in the folder, or null when there is no such file. A file that is not UTF-8 is refused. */
export async function readRel(folder: string, rel: string): Promise<string | null> {
  const path = rooted(folder, rel);
  if (!STANDARD_FILE.has(rel)) await resolveInside(folder, path);
  let bytes: Uint8Array;
  try { bytes = await readFile(path); }
  catch (e) {
    if (code(e) === 'ENOENT') return null;
    throw new Error('Could not read ' + path + ': ' + reason(e));
  }
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new Error(path + ' is not UTF-8 text, so Plaintask will not change it.'); }
}

/** The move `moveRel` would make, or the reason it must not. Nothing is created. A hard link and a path whose
    existing ancestor leaves the folder are refused here, before a merge writes the original. */
async function planMove(folder: string, from: string, to: string): Promise<{ readonly src: string; readonly dest: string }> {
  const src = rooted(folder, from);
  const dest = await resolveInside(folder, rooted(folder, to));
  await resolveInside(folder, src);
  const info = await lstat(src);
  if (info.nlink > 1) throw new Error(from + ' has a hard link, so Plaintask will not move it.');
  let destExists = false;
  try { await lstat(dest); destExists = true; }
  catch (e) { if (code(e) !== 'ENOENT') throw new Error('Could not move ' + from + ': ' + reason(e)); }
  if (destExists) throw new Error(to + ' is already there, so the copy was not moved.');
  return { src, dest };
}

/** Moves `from` to `to` inside the folder. The destination is never replaced, and `from` is not deleted if the move fails. */
export async function moveRel(folder: string, from: string, to: string): Promise<void> {
  const { src, dest } = await planMove(folder, from, to);
  await mkdir(dirname(dest), { recursive: true });
  // Claim the name before the rename. A file that appears in between is left as it is, and the copy stays.
  let claimed: Awaited<ReturnType<typeof open>> | null = null;
  try { claimed = await open(dest, 'wx'); }
  catch (e) {
    if (code(e) === 'EEXIST') throw new Error(to + ' is already there, so the copy was not moved.');
    throw new Error('Could not move ' + from + ': ' + reason(e));
  } finally { await claimed?.close(); }
  try { await rename(src, dest); }
  catch (e) {
    await rm(dest, { force: true }).catch(() => undefined);
    throw new Error('Could not move ' + from + ': ' + reason(e));
  }
}

async function freeArchive(folder: string, rel: string): Promise<string> {
  const dot = rel.lastIndexOf('.');
  const stem = dot === -1 ? rel : rel.slice(0, dot);
  const ext = dot === -1 ? '' : rel.slice(dot);
  for (let n = 1; n < 100; n++) {
    const candidate = n === 1 ? rel : stem + ' ' + n + ext;
    const there = await stat(rooted(folder, candidate)).then(() => true, (e: unknown) => { if (code(e) === 'ENOENT') return false; throw e; });
    if (!there) return candidate;
  }
  throw new Error(rel + ' is already there, so the copy was not moved.');
}

/** Conflict copies in the task folder, ignoring a file listed under `!keep`. An empty list when the folder is gone. */
export async function conflictCopiesIn(folder: string): Promise<ConflictCopy[]> {
  const names = await listRoot(folder);
  if (names === null) return [];
  const ignore = await readRel(folder, '.plaintask/ignore');
  return conflictCopies(names, keptPaths(ignore ?? ''));
}

/** Merges one copy, or every copy when `name` is omitted, then moves each copy into `.plaintask/conflicts/`.
    The copy is not deleted: a failed move leaves it where it was. Holds the folder's write lock. */
export async function mergeCopies(folder: string, name: string | undefined, now: Date, notice: LockNotice = {}): Promise<string> {
  return withLock(folder, notice, async () => {
    const copies = await conflictCopiesIn(folder);
    const chosen = name === undefined ? [...copies] : copies.filter(copy => copy.name === name);
    if (name !== undefined && chosen.length === 0) throw new Error('"' + name + '" is not a sync conflict copy. See them with: plaintask list inbox');
    for (const copy of chosen) {
      const archive = await freeArchive(folder, conflictArchiveName(copy.name, now));
      await planMove(folder, copy.name, archive);
      const original = await readRel(folder, copy.original);
      const text = await readRel(folder, copy.name);
      if (original === null || text === null) throw new Error('Could not read ' + copy.name + '.');
      const merged = mergeConflictText(original, text, copy.original.toLowerCase() === 'trash.md');
      if (merged !== original) await writeRel(folder, copy.original, merged);
      await moveRel(folder, copy.name, archive);
    }
    return mergedLine(chosen);
  });
}

/** Writes a `!keep` line for one copy, or for every copy when `name` is omitted. A file already kept is left as it is. */
export async function keepCopies(folder: string, name: string | undefined, notice: LockNotice = {}): Promise<string> {
  return withLock(folder, notice, async () => {
    const copies = await conflictCopiesIn(folder);
    const ignore = await readRel(folder, '.plaintask/ignore') ?? '';
    const already = keptPaths(ignore);
    if (name !== undefined && !copies.some(copy => copy.name === name) && !already.includes(name)) {
      throw new Error('"' + name + '" is not a sync conflict copy. See them with: plaintask list inbox');
    }
    if (name !== undefined && already.includes(name)) return keptLine([name]);
    const targets = name === undefined ? copies.map(copy => copy.name) : [name];
    if (targets.length === 0) return keptLine([]);
    let next = ignore;
    for (const path of targets) next = withKeep(next, path);
    if (next !== ignore) await writeRel(folder, '.plaintask/ignore', next);
    return keptLine(targets);
  });
}
