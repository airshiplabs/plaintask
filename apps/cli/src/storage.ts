// storage.ts - the task folder on disk, as the Storage that @plaintask/core reads and saves through.
import type { Stats } from 'node:fs';
import { chmod, open, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { FILE_NAME, type Storage } from '@plaintask/core';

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
    Unlike the desktop app, a save does not keep the file's extended attributes, ACL, owner or creation date. */
export function fsStorage(folder: string): Storage {
  return {
    read: file => read(folder, FILE_NAME[file]),
    write: (file, text) => write(folder, FILE_NAME[file], text),
    remove: file => remove(folder, FILE_NAME[file]),
  };
}
