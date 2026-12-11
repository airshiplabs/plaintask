// config.ts - which task folder the CLI works on, and where it remembers the person's choice: one line of text in
// $XDG_CONFIG_HOME/plaintask/folder, or ~/.config/plaintask/folder. Never inside the task folder (docs/file-format.md 9).
// The desktop app writes the folder it uses beside it, in app-folder (apps/desktop/src-tauri/src/link.rs).
import { execFile } from 'node:child_process';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseSyncStatus, syncStatusLine } from '@plaintask/core';

export type Env = Readonly<Record<string, string | undefined>>;

const APP_ID = 'com.airshiplabs.plaintask';
const configPath = (env: Env, name: string) => join(env.XDG_CONFIG_HOME || join(env.HOME || homedir(), '.config'), 'plaintask', name);
const savedPath = (env: Env) => configPath(env, 'folder');
const line = async (file: string) => (await readFile(file, 'utf8').catch(() => '')).trim() || null;

/** The folder saved with `plaintask folder <path>`, or null. */
export const savedFolder = (env: Env): Promise<string | null> => line(savedPath(env));

/** The text of the status file the desktop app writes for Pro sync, or null when there is none. */
export async function syncStatusText(env: Env): Promise<string | null> {
  try {
    return await readFile(configPath(env, 'sync-status'), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

/** The line for the app's Pro sync status, as of `now`, for `folder`. Rejects with SyncStatusUnreadable when the
    status file does not parse. */
export async function syncStatusSaid(env: Env, now: Date, folder: string | null): Promise<string> {
  const text = await syncStatusText(env);
  return syncStatusLine(text === null ? null : parseSyncStatus(text), now.getTime(), folder);
}

/** The folder the desktop app uses, or null when the app has none or has not run. */
export const appFolder = (env: Env): Promise<string | null> => line(configPath(env, 'app-folder'));

/** Opens `folder` with the desktop app, which makes it the app's task folder. Rejects when the app cannot be opened.
    `behind` leaves the app's window behind the others. */
export function openInApp(folder: string, env: Env, behind = false): Promise<void> {
  return new Promise((done, failed) => {
    execFile('open', [...(behind ? ['-g'] : []), '-b', APP_ID, folder], { env: { ...env } }, error => {
      if (error) failed(new Error('the Plaintask app could not be opened. Install it, then run: plaintask link'));
      else done();
    });
  });
}

/** The task folder to use: `flag`, else $PLAINTASK_ROOT, else the saved choice, else the desktop app's folder. Null
    when none is set. */
export async function taskFolder(flag: string | undefined, env: Env): Promise<string | null> {
  if (flag) return resolve(flag);
  if (env.PLAINTASK_ROOT) return resolve(env.PLAINTASK_ROOT);
  return (await savedFolder(env)) ?? appFolder(env);
}

/** Saves `path` as the task folder and resolves with it as an absolute path. Rejects, and saves nothing, when it is
    not a folder. */
export async function rememberFolder(path: string, env: Env): Promise<string> {
  const folder = resolve(path);
  const found = await stat(folder).catch(() => null);
  if (!found?.isDirectory()) throw new Error(folder + ' is not a folder. Create it first, or give the path of one that exists.');
  const file = savedPath(env);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, folder + '\n');
  return folder;
}

/** Saves `path` as the task folder and resolves with it as an absolute path. A desktop app with no folder of its own
    takes it too; with no app installed there is nothing to do. */
export async function chooseFolder(path: string, env: Env): Promise<string> {
  const folder = await rememberFolder(path, env);
  if (await appFolder(env) === null) await openInApp(folder, env, true).catch(() => undefined);
  return folder;
}

/** Makes the desktop app and the CLI use one task folder: the CLI's saved one, which the app is opened on, else the
    app's, which the CLI saves. Resolves with that folder, or null when neither has one. */
export async function linkFolders(env: Env): Promise<string | null> {
  const saved = await savedFolder(env);
  if (saved !== null) {
    const folder = await rememberFolder(saved, env);
    await openInApp(folder, env);
    return folder;
  }
  const fromApp = await appFolder(env);
  return fromApp === null ? null : rememberFolder(fromApp, env);
}
