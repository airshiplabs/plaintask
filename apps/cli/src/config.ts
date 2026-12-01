// config.ts - which task folder the CLI works on, and where it remembers the person's choice: one line of text in
// $XDG_CONFIG_HOME/plaintask/folder, or ~/.config/plaintask/folder. Never inside the task folder (docs/file-format.md 9).
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export type Env = Readonly<Record<string, string | undefined>>;

const savedPath = (env: Env) => join(env.XDG_CONFIG_HOME || join(env.HOME || homedir(), '.config'), 'plaintask', 'folder');

/** The task folder to use: `flag`, else $PLAINTASK_ROOT, else the saved choice. Null when none is set. */
export async function taskFolder(flag: string | undefined, env: Env): Promise<string | null> {
  if (flag) return resolve(flag);
  if (env.PLAINTASK_ROOT) return resolve(env.PLAINTASK_ROOT);
  const saved = (await readFile(savedPath(env), 'utf8').catch(() => '')).trim();
  return saved || null;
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
