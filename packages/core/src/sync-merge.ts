// sync-merge.ts - what Pro sync does with a file both devices changed: the merged text, and which side's text goes to a
// conflict copy, named as docs/file-format.md 4.4 says. docs/sync-protocol.md holds the rules.
import { parse, serialize } from './inbox.ts';
import { matchByName, mergeFile, moveKey, taskBlocks, type Block, type Moved, type SideMoves } from './merge.ts';

export interface SyncMerge {
  readonly text: string;
  /** Which side lost a change: its text goes to a conflict copy. */
  readonly lost: { readonly mine: boolean; readonly server: boolean };
}

const FORMAT_FILE = '.plaintask/format';
const NOTHING_LOST = { mine: false, server: false };
const UNNAMED = 'another device';

const linesOf = (text: string | null) => (text ?? '').split('\n').filter((line) => line !== '');

/** A `.plaintask/` file as a set of lines: this device's lines, without those the server removed, with those it added. */
function mergeLines(base: string | null, mine: string, server: string): string {
  const was = new Set(linesOf(base)),
    theirs = new Set(linesOf(server));
  const kept = linesOf(mine).filter((line) => !was.has(line) || theirs.has(line));
  const merged = [...kept, ...[...theirs].filter((line) => !was.has(line) && !kept.includes(line))];
  return merged.length === 0 ? '' : merged.join('\n') + '\n';
}

const formatOf = (text: string) => Number.parseInt(text.trim(), 10) || 0;

/** One file both devices changed, merged. `base` is the text both were edited from, or null when there is none.
    `moved` comes from settleMoves. */
export function mergeSyncFile(
  path: string,
  base: string | null,
  mine: string,
  server: string,
  nowMs: number,
  moved?: Moved,
): SyncMerge {
  if (path === FORMAT_FILE) return { text: formatOf(mine) > formatOf(server) ? mine : server, lost: NOTHING_LOST };
  if (path.startsWith('.plaintask/')) return { text: mergeLines(base, mine, server), lost: NOTHING_LOST };
  const merged = mergeFile(server, mine, nowMs, base ?? undefined, path === 'Trash.md', moved);
  return { text: merged.text, lost: { mine: merged.lost.remote, server: merged.lost.local } };
}

/** The conflict copy's path for `path`: `Inbox (<device> conflicted copy <day>).md`, with ` 2` and up before the `)`
    when `taken` already holds the name. The characters a file name cannot hold (docs/file-format.md 4.3) become `-`. */
export function conflictCopyName(path: string, device: string | null, day: string, taken: ReadonlySet<string>): string {
  const slash = path.lastIndexOf('/');
  const folder = path.slice(0, slash + 1),
    stem = path.slice(slash + 1).replace(/\.md$/i, '');
  const name =
    withoutTrailingSpacesAndDots(
      Array.from(device ?? '', (char) =>
        char < ' ' || char === '\u007f' || '/\\:*?"<>|'.includes(char) ? '-' : char,
      ).join(''),
    ) || UNNAMED;
  const used = new Set([...taken].map((other) => other.toLowerCase()));
  for (let n = 1; ; n++) {
    const copy = folder + stem + ' (' + name + ' conflicted copy ' + day + (n > 1 ? ' ' + n : '') + ').md';
    if (!used.has(copy.toLowerCase())) return copy;
  }
}

function withoutTrailingSpacesAndDots(text: string): string {
  let end = text.length;
  while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '.')) end--;
  return text.slice(0, end);
}

/** One task file in a round: its base, this device's and the server's text, each null when there is no file. */
export interface RoundFile {
  readonly path: string;
  readonly base: string | null;
  readonly mine: string | null;
  readonly server: string | null;
}

export interface Settled {
  /** This device's files that settling changed, by path. */
  readonly mine: ReadonlyMap<string, string>;
  /** The files whose text on this device, from before, goes to a conflict copy. */
  readonly copied: readonly string[];
  readonly moved: ReadonlyMap<string, Moved>;
}

interface Move {
  readonly from: string;
  readonly base: Block;
  readonly to: string;
  readonly task: Block;
}

/** One side's moves: each base task that left a file, paired with a task that arrived in another file with its id, or
    with its title when the base task has none. A left task pairs with one arrival at most, in path order, then file order. */
function movesOf(files: readonly RoundFile[], side: 'mine' | 'server'): Move[] {
  const left: { readonly path: string; readonly block: Block }[] = [],
    arrived: { readonly path: string; readonly block: Block }[] = [];
  for (const file of files) {
    const trashed = file.path === 'Trash.md';
    const base = file.base === null ? [] : taskBlocks(file.base, trashed);
    const text = file[side];
    const blocks = text === null ? [] : taskBlocks(text, trashed);
    const partner = matchByName(blocks, base, true);
    const kept = new Set(partner);
    blocks.forEach((block, i) => {
      if (partner[i] === -1) arrived.push({ path: file.path, block });
    });
    base.forEach((block, j) => {
      if (!kept.has(j)) left.push({ path: file.path, block });
    });
  }
  const used = new Set<number>();
  const moves: Move[] = [];
  for (const gone of left) {
    const ref = gone.block.task.ref;
    const at = arrived.findIndex(
      (came, i) =>
        !used.has(i) &&
        came.path !== gone.path &&
        (ref !== undefined ? came.block.task.ref === ref : came.block.task.title === gone.block.task.title),
    );
    if (at === -1) continue;
    used.add(at);
    moves.push({ from: gone.path, base: gone.block, to: arrived[at]!.path, task: arrived[at]!.block });
  }
  return moves;
}

/** `text` without the tasks, and the lines under them, that start on `lines`. */
function without(text: string, lines: readonly Block[]): string {
  const gone = new Set(
    lines.flatMap((block) => Array.from({ length: block.end - block.at + 1 }, (_line, i) => block.at + i)),
  );
  return serialize(parse(text).filter((_line, i) => !gone.has(i)));
}

/** Matching step 3 across the round's task files (docs/sync-protocol.md): the tasks each side moved from one file to
    another. A base task both sides moved into two files stays where the server put it: it leaves this device's file, and
    that file's text from before goes to a conflict copy. */
export function settleMoves(files: readonly RoundFile[]): Settled {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const mine = movesOf(sorted, 'mine'),
    server = movesOf(sorted, 'server');
  const sides = new Map<
    string,
    { local: { arrived: Set<string>; left: Set<string> }; remote: { arrived: Set<string>; left: Set<string> } }
  >();
  const sideOf = (path: string, side: 'local' | 'remote') => {
    if (!sides.has(path))
      sides.set(path, {
        local: { arrived: new Set(), left: new Set() },
        remote: { arrived: new Set(), left: new Set() },
      });
    return sides.get(path)![side];
  };
  for (const [moves, side] of [
    [server, 'local'],
    [mine, 'remote'],
  ] as const) {
    for (const move of moves) {
      sideOf(move.to, side).arrived.add(moveKey(move.task));
      sideOf(move.from, side).left.add(moveKey(move.base));
    }
  }
  const takenBack = new Map<string, Block[]>();
  for (const move of mine) {
    const there = server.find((other) => other.from === move.from && other.base.at === move.base.at);
    if (!there || there.to === move.to) continue;
    takenBack.set(move.to, [...(takenBack.get(move.to) ?? []), move.task]);
  }
  const texts = new Map(sorted.map((file) => [file.path, file.mine]));
  const changed = new Map([...takenBack].map(([path, blocks]) => [path, without(texts.get(path)!, blocks)]));
  const moved = new Map<string, Moved>(
    [...sides].map(([path, both]) => [path, both as { readonly local: SideMoves; readonly remote: SideMoves }]),
  );
  return { mine: changed, copied: [...takenBack.keys()], moved };
}
