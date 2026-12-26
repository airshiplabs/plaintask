// storage.ts - the task folder on disk, as the Storage that @plaintask/core reads and saves through.
import type { Stats } from 'node:fs';
import { chmod, lstat, mkdir, open, readFile, readdir, realpath, rename, rm, stat } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { AGENT, classify, FILE_NAME, FolderGone, ignoredPaths, isIgnoredPath, type ProjectText, type RootFiles, type Storage, type TreeEntry } from '@plaintask/core';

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
  const temp = join(dirname(target), '.' + basename(name) + '.' + process.pid + '.tmp');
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
    readProjects: () => projectTexts(folder),
    writeProject: (path, text) => write(folder, inside(path), text),
    removeProject: path => remove(folder, inside(path)),
    readRoot: () => readRoot(folder),
  };
}

/** A project path that stays inside the task folder. */
function inside(path: string): string {
  if (!path || path.startsWith('/') || path.split('/').some(part => part === '' || part === '.' || part === '..')) {
    throw new Error('Could not save ' + path + ': the path leaves the task folder.');
  }
  return path;
}

/** The project files classify() counts, with the text readTree already read. Null when the folder is gone. */
async function projectTexts(folder: string): Promise<ProjectText[] | null> {
  const tree = await readTree(folder);
  if (tree === null) return null;
  const textOf = new Map(tree.flatMap(entry => entry.kind === 'file' ? [[entry.path, entry.text ?? '']] as const : []));
  return classify(tree).projects.map(project => ({ path: project.path, where: project.where, text: textOf.get(project.path) ?? '' }));
}

async function readIgnore(folder: string): Promise<string> {
  const entryAt = (path: string) => lstat(path).catch(e => {
    if (code(e) === 'ENOENT') return null;
    throw new Error('Could not read ' + path + ': ' + reason(e));
  });
  const metadata = await entryAt(join(folder, '.plaintask'));
  const ignorePath = join(folder, '.plaintask', 'ignore');
  const ignore = metadata?.isDirectory() ? await entryAt(ignorePath) : null;
  return ignore?.isFile() ? readText(ignorePath) : '';
}

/** The names of the files directly in the folder, and what `.plaintask/ignore` says. Null when the folder is gone. */
async function readRoot(folder: string): Promise<RootFiles | null> {
  const ignore = await readIgnore(folder);
  try {
    const found = await readdir(folder, { withFileTypes: true });
    return { names: found.filter(dirent => dirent.isFile()).map(dirent => dirent.name), ignore };
  } catch (e) {
    if (code(e) === 'ENOENT') return null;
    throw new Error('Could not read ' + folder + ': ' + reason(e));
  }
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

const posix = (path: string) => path.split(sep).join('/');

async function readText(path: string): Promise<string> {
  let bytes: Uint8Array;
  try { bytes = await readFile(path); }
  catch (e) { throw new Error('Could not read ' + path + ': ' + reason(e)); }
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new Error(path + ' is not UTF-8 text, so Plaintask will not change it.'); }
}

/** Every directory and Markdown file under the task folder, plus `.plaintask/ignore` and `.plaintask/order`.
    Hidden paths are skipped. Null when the folder is gone. */
export async function readTree(folder: string): Promise<TreeEntry[] | null> {
  try {
    if (!(await stat(folder)).isDirectory()) return null;
  } catch (e) {
    if (code(e) === 'ENOENT' || code(e) === 'ENOTDIR') return null;
    throw new Error('Could not read ' + folder + ': ' + reason(e));
  }
  const skipped = ignoredPaths(await readIgnore(folder));
  const entries: TreeEntry[] = [];
  const walk = async (dir: string, insideDot: boolean): Promise<void> => {
    let names;
    try { names = await readdir(dir, { withFileTypes: true }); }
    catch (e) {
      if (code(e) === 'ENOENT') throw new FolderGone();
      throw new Error('Could not read ' + dir + ': ' + reason(e));
    }
    for (const dirent of names) {
      if (dirent.isSymbolicLink()) continue;
      if (insideDot && (!dirent.isFile() || !['ignore', 'order'].includes(dirent.name))) continue;
      const hidden = dirent.name.startsWith('.');
      if (hidden && !(dirent.name === '.plaintask' && dirent.isDirectory() && dir === folder)) continue;
      const abs = join(dir, dirent.name);
      const path = posix(relative(folder, abs));
      const metadataPath = path === '.plaintask' || path.startsWith('.plaintask/');
      if (!metadataPath && isIgnoredPath(path, skipped)) {
        if (dirent.isFile() && dirent.name.toLowerCase().endsWith('.md')) entries.push({ path, kind: 'file' });
        continue;
      }
      if (dirent.isDirectory()) {
        if (dirent.name === '.plaintask') { await walk(abs, true); continue; }
        entries.push({ path, kind: 'dir' });
        await walk(abs, false);
        continue;
      }
      if (!dirent.isFile()) continue;
      const wanted = dirent.name.toLowerCase().endsWith('.md') || path === '.plaintask/ignore' || path === '.plaintask/order';
      if (!wanted) continue;
      entries.push({ path, kind: 'file', text: await readText(abs) });
    }
  };
  try { await walk(folder, false); }
  catch (e) { if (e instanceof FolderGone) return null; throw e; }
  return entries;
}
