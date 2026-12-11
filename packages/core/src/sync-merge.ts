// sync-merge.ts - what Pro sync does with a file both devices changed: the merged text, and which side's text goes to a
// conflict copy, named as docs/file-format.md 4.4 says. docs/sync-protocol.md holds the rules.
import { mergeFile } from './merge.ts';

export interface SyncMerge {
  readonly text: string;
  /** Which side lost a change: its text goes to a conflict copy. */
  readonly lost: { readonly mine: boolean; readonly server: boolean };
}

const FORMAT_FILE = '.plaintask/format';
const NOTHING_LOST = { mine: false, server: false };
const UNNAMED = 'another Mac';

const linesOf = (text: string | null) => (text ?? '').split('\n').filter(line => line !== '');

/** A `.plaintask/` file as a set of lines: this device's lines, without those the server removed, with those it added. */
function mergeLines(base: string | null, mine: string, server: string): string {
  const was = new Set(linesOf(base)), theirs = new Set(linesOf(server));
  const kept = linesOf(mine).filter(line => !was.has(line) || theirs.has(line));
  const merged = [...kept, ...[...theirs].filter(line => !was.has(line) && !kept.includes(line))];
  return merged.length === 0 ? '' : merged.join('\n') + '\n';
}

const formatOf = (text: string) => Number.parseInt(text.trim(), 10) || 0;

/** One file both devices changed, merged. `base` is the text both were edited from, or null when there is none. */
export function mergeSyncFile(path: string, base: string | null, mine: string, server: string, nowMs: number): SyncMerge {
  if (path === FORMAT_FILE) return { text: formatOf(mine) > formatOf(server) ? mine : server, lost: NOTHING_LOST };
  if (path.startsWith('.plaintask/')) return { text: mergeLines(base, mine, server), lost: NOTHING_LOST };
  const merged = mergeFile(server, mine, nowMs, base ?? undefined, path === 'Trash.md');
  return { text: merged.text, lost: { mine: merged.lost.remote, server: merged.lost.local } };
}

/** The conflict copy's path for `path`: `Inbox (<device> conflicted copy <day>).md`, with ` 2` and up before the `)`
    when `taken` already holds the name. The characters a file name cannot hold (docs/file-format.md 4.3) become `-`. */
export function conflictCopyName(path: string, device: string | null, day: string, taken: ReadonlySet<string>): string {
  const slash = path.lastIndexOf('/');
  const folder = path.slice(0, slash + 1), stem = path.slice(slash + 1).replace(/\.md$/i, '');
  const name = (device ?? '').replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, '-').replace(/[ .]+$/, '') || UNNAMED;
  const used = new Set([...taken].map(other => other.toLowerCase()));
  for (let n = 1; ; n++) {
    const copy = folder + stem + ' (' + name + ' conflicted copy ' + day + (n > 1 ? ' ' + n : '') + ').md';
    if (!used.has(copy.toLowerCase())) return copy;
  }
}
