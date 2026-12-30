import type { SyncEntry } from './sync.ts';

/** Why Pro sync refuses `path`, or null when it is a path Pro sync keeps. */
export function pathRefusal(path: string): string | null {
  if (path.startsWith('/')) return path + ' is not inside the task folder.';
  const parts = path.split('/');
  if (parts.some((part) => part === '..' || part === '.')) return path + ' is not inside the task folder.';
  if (parts.some((part) => part === '')) return path + ' is not a file name.';
  const plaintask = parts[0] === '.plaintask';
  if (parts.some((part, i) => part.startsWith('.') && !(plaintask && i === 0))) return path + ' is in a hidden folder.';
  if (plaintask ? parts.length !== 2 : !path.toLowerCase().endsWith('.md'))
    return path + ' is not a file Pro sync keeps.';
  return null;
}

export function isSyncedPath(path: string): boolean {
  return pathRefusal(path) === null;
}

export const isLink = (entry: SyncEntry) => entry.skipped === 'symlink';

export const skippedIn = (entries: readonly SyncEntry[]) =>
  entries.filter((entry) => entry.skipped && (isSyncedPath(entry.path) || isLink(entry)));

export type MineChange = 'unchanged' | 'new' | 'changed' | 'removed';
export type ServerChange = 'unchanged' | 'text' | 'removed';
/** What one row of the decision table does. `merge` merges this device's text with the server's (sync-merge.ts). */
export type Decision = 'nothing' | 'write' | 'remove' | 'record' | 'upload' | 'merge';

/** The decision table: what to do with one file, given this device's text and the server's against the base. */
export function decide(
  mine: { readonly change: MineChange; readonly text: string | null },
  server: { readonly change: ServerChange; readonly text: string | null },
): Decision {
  if (server.change !== 'unchanged' && mine.text === server.text) return 'record';
  if (server.change === 'unchanged') return mine.change === 'unchanged' ? 'nothing' : 'upload';
  switch (mine.change) {
    case 'unchanged':
      return server.change === 'text' ? 'write' : 'remove';
    case 'removed':
      return 'write';
    case 'new':
    case 'changed':
      return server.change === 'removed' ? 'upload' : 'merge';
  }
}
