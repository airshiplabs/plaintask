// merge.ts - merge two copies of a task file, task by task. The claim field merges by itself. The rest of a task, its line
// and the lines under it, merges against their common ancestor when one is given, so a claim never replaces a title and a
// title edit never drops a claim.
import { claimLive, formatClaim, parseClaim, winningClaim, type HybridClock } from './claim.ts';
import type { Texts } from './folder.ts';
import { bareTaskLine, claimedTaskLine, notesUnder, parse, serialize, taskSlots, withoutTasks, type Doc, type Line, type Task } from './inbox.ts';

const BOM = '\uFEFF';

/** One task with the lines under it. `bare` is its line without the claim and the id, the part a merge compares. */
export interface Block {
  readonly task: Task;
  readonly at: number;
  readonly end: number;
  readonly bare: string;
  readonly notes: string;
  readonly under: readonly Line[];
}

/** A task's line without its claim and its id. */
function bareOf(line: string, trashed: boolean, matchedRef?: string): string {
  const text = line.startsWith(BOM) ? line.slice(1) : line;
  return bareTaskLine(text, trashed, matchedRef);
}

/** One side's moves inside one file, by `moveKey`: the tasks that arrived from another file, and the base tasks that left. */
export interface SideMoves { readonly arrived: ReadonlySet<string>; readonly left: ReadonlySet<string> }
/** The tasks each copy moved into or out of one file. The leftover step skips them. */
export interface Moved { readonly local: SideMoves; readonly remote: SideMoves }

/** What names a moved task: its id, or its title when it has none. */
export const moveKey = (block: Block): string => (block.task.ref !== undefined ? '^' + block.task.ref : '#' + block.task.title);

/** The file's tasks, each with the lines under it. */
export function taskBlocks(text: string, trashed: boolean): Block[] {
  return blocksOf(parse(text), text, trashed);
}

function blocksOf(doc: Doc, text: string, trashed: boolean): Block[] {
  return taskSlots(text, trashed).map(slot => {
    const notes = notesUnder(doc, slot.index);
    const end = slot.index + (notes === '' ? 0 : notes.split('\n').length);
    return { task: slot.task, at: slot.index, end, bare: bareOf(slot.line, trashed), notes, under: doc.slice(slot.index + 1, end + 1) };
  });
}

/** Pairs `side`'s tasks with `other`'s: by id (step 1), then by title in file order (step 2). Each index of `side`
    gets the index of its partner in `other`, or -1. When `other` is the base, a task with no id never takes a base task
    that has one by its title: it is a new task with that title. */
export function matchByName(side: readonly Block[], other: readonly Block[], againstBase: boolean): number[] {
  const partner = side.map(() => -1);
  const taken = new Set<number>();
  const pair = (find: (block: Block, candidate: Block) => boolean) => side.forEach((block, i) => {
    if (partner[i] !== -1) return;
    const at = other.findIndex((candidate, j) => !taken.has(j) && find(block, candidate));
    if (at === -1) return;
    partner[i] = at;
    taken.add(at);
  });
  pair((block, candidate) => block.task.ref !== undefined && block.task.ref === candidate.task.ref);
  pair((block, candidate) => block.task.title === candidate.task.title && !(againstBase && block.task.ref === undefined && candidate.task.ref !== undefined));
  return partner;
}

const push = (map: Map<number, number[]>, key: number, value: number) => { map.set(key, [...(map.get(key) ?? []), value]); };

/** Pairs one side's tasks with the base's: steps 1 and 2, then the leftovers between the same paired tasks, in file
    order, when both have the same number (step 4, a rename). Step 4 never pairs two different ids. */
function matchBase(side: readonly Block[], base: readonly Block[], moves: SideMoves | undefined): number[] {
  const partner = matchByName(side, base, true);
  const taken = new Set(partner.filter(at => at !== -1));
  const looseSide = new Map<number, number[]>(), looseBase = new Map<number, number[]>();
  let anchor = -1;
  side.forEach((block, i) => {
    if (partner[i] !== -1) anchor = partner[i]!;
    else if (!moves?.arrived.has(moveKey(block))) push(looseSide, anchor, i);
  });
  anchor = -1;
  base.forEach((block, j) => {
    if (taken.has(j)) anchor = j;
    else if (!moves?.left.has(moveKey(block))) push(looseBase, anchor, j);
  });
  for (const [gap, loose] of looseSide) {
    const left = looseBase.get(gap) ?? [];
    if (left.length !== loose.length) continue;
    loose.forEach((i, n) => {
      const a = side[i]!.task.ref, b = base[left[n]!]!.task.ref;
      if (a !== undefined && b !== undefined && a !== b) return;
      partner[i] = left[n]!;
    });
  }
  return partner;
}

/** One task across the three texts. */
interface Unit { readonly base?: Block; readonly local?: Block; readonly remote?: Block }

function unitsOf(local: readonly Block[], remote: readonly Block[], base: readonly Block[] | undefined, moved: Moved | undefined): Unit[] {
  const units: { base?: Block; local?: Block; remote?: Block }[] = [];
  let newLocal = local.map((_block, i) => i), newRemote = remote.map((_block, j) => j);
  if (base !== undefined) {
    const byBase = base.map(block => ({ base: block } as { base: Block; local?: Block; remote?: Block }));
    matchBase(local, base, moved?.local).forEach((at, i) => { if (at !== -1) byBase[at]!.local = local[i]!; });
    matchBase(remote, base, moved?.remote).forEach((at, j) => { if (at !== -1) byBase[at]!.remote = remote[j]!; });
    units.push(...byBase);
    const placed = new Set(byBase.flatMap(unit => [unit.local, unit.remote]));
    newLocal = newLocal.filter(i => !placed.has(local[i]));
    newRemote = newRemote.filter(j => !placed.has(remote[j]));
  }
  const fresh = matchByName(newLocal.map(i => local[i]!), newRemote.map(j => remote[j]!), false);
  const paired = new Set<number>();
  fresh.forEach((at, n) => {
    if (at !== -1) paired.add(newRemote[at]!);
    units.push({ local: local[newLocal[n]!]!, ...(at !== -1 && { remote: remote[newRemote[at]!]! }) });
  });
  for (const j of newRemote) if (!paired.has(j)) units.push({ remote: remote[j]! });
  return units;
}

/** The text both sides agree on for one part of a task. When both changed it differently, `local` wins and `lost` says so. */
function partOf(base: string | undefined, local: string, remote: string): { readonly text: string; readonly lost: boolean } {
  if (local === remote || remote === base) return { text: local, lost: false };
  if (local === base) return { text: remote, lost: false };
  return { text: local, lost: true };
}

const changed = (block: Block, base: Block) => block.bare !== base.bare || block.notes !== base.notes;
const liveClaim = (block: Block, nowMs: number) => {
  const claim = parseClaim(block.task.claimed);
  return claim && claimLive(claim, nowMs) ? block.task.claimed! : null;
};

/** The two copies of one file merged against `base`, the text both were edited from, task by task (docs/sync-protocol.md).
    `local` is the copy being updated: its lines outside tasks and its task order stay, and it wins a part both changed.
    `lost` says which side lost a change, so its text goes to a conflict copy. `moved` names the tasks each copy moved
    into or out of this file, which the leftover step skips. */
export function mergeFile(local: string, remote: string, nowMs: number, base: string | undefined, trashed: boolean, moved?: Moved): { readonly text: string; readonly lost: { readonly local: boolean; readonly remote: boolean } } {
  const localDoc = parse(local), remoteDoc = parse(remote), baseDoc = base === undefined ? undefined : parse(base);
  const units = unitsOf(blocksOf(localDoc, local, trashed), blocksOf(remoteDoc, remote, trashed), baseDoc && blocksOf(baseDoc, base!, trashed), moved);
  const eol = localDoc.find(line => line.ending)?.ending || remoteDoc.find(line => line.ending)?.ending || '\n';
  const replaced = new Map<number, { readonly end: number; readonly lines: readonly Line[] }>();
  const added: Line[] = [];
  let lostLocal = false, lostRemote = false;

  const keep = (block: Block, bare: string, claim: string | null, ref: string | undefined, under: readonly Line[], previous?: string) => {
    const first = localDoc[block.at]!;
    const text = (block.at === 0 && first.text.startsWith(BOM) ? BOM : '') + claimedTaskLine(bare, claim, ref, trashed, previous);
    const lines = [{ text, ending: first.ending }, ...under];
    const blockEnding = localDoc[block.end]!.ending;
    replaced.set(block.at, { end: block.end, lines: lines.map((line, i) => ({ text: line.text, ending: i === lines.length - 1 ? blockEnding : line.ending || eol })) });
  };

  for (const unit of units) {
    const { base: was, local: here, remote: there } = unit;
    if (here && there) {
      const ref = here.task.ref ?? there.task.ref;
      const hereBare = here.task.ref === undefined && ref !== undefined ? bareOf(localDoc[here.at]!.text, trashed, ref) : here.bare;
      const thereBare = there.task.ref === undefined && ref !== undefined ? bareOf(remoteDoc[there.at]!.text, trashed, ref) : there.bare;
      const line = partOf(was?.bare, hereBare, thereBare), notes = partOf(was?.notes, here.notes, there.notes);
      if (was === undefined) lostRemote ||= hereBare !== thereBare || here.notes !== there.notes;
      else lostRemote ||= line.lost || notes.lost;
      const winner = winningClaim([here.task.claimed, there.task.claimed], nowMs);
      const expiredClaim = [[hereBare, here.task.claimed], [thereBare, there.task.claimed]]
        .flatMap(([bare, value]) => bare === line.text && value !== undefined ? [value] : []).sort()[0];
      keep(here, line.text, winner ? formatClaim(winner) : null, ref, notes.text === here.notes ? here.under : there.under,
        expiredClaim);
    } else if (here) {
      if (was !== undefined) {
        lostLocal ||= changed(here, was);
        replaced.set(here.at, { end: here.end, lines: [] });
      } else {
        keep(here, here.bare, liveClaim(here, nowMs), here.task.ref, here.under, here.task.claimed);
      }
    } else if (there) {
      if (was !== undefined) {
        lostRemote ||= changed(there, was);
      } else {
        const first = remoteDoc[there.at]!;
        added.push({ text: claimedTaskLine(there.bare, liveClaim(there, nowMs), there.task.ref, trashed, there.task.claimed), ending: first.ending }, ...there.under);
      }
    }
  }

  const outside = (doc: Doc) => serialize(withoutTasks(doc, trashed));
  const remoteOutside = outside(remoteDoc);
  if (remoteOutside !== outside(localDoc) && (baseDoc === undefined || remoteOutside !== outside(baseDoc))) lostRemote = true;

  const lines: Line[] = [];
  for (let i = 0; i < localDoc.length; i++) {
    const change = replaced.get(i);
    if (!change) { lines.push(localDoc[i]!); continue; }
    lines.push(...change.lines);
    i = change.end;
  }
  if (added.length > 0) {
    const last = lines.at(-1);
    if (last && !last.ending) lines[lines.length - 1] = { text: last.text, ending: eol };
    lines.push(...added.map(line => ({ text: line.text, ending: eol })));
  }
  return { text: serialize(lines), lost: { local: lostLocal, remote: lostRemote } };
}

/** Moves `clock` past every claim in `text`. A slow clock that has seen a later stamp does not stay behind it. */
function absorb(clock: HybridClock, text: string, trashed: boolean): void {
  for (const slot of taskSlots(text, trashed)) {
    const claim = parseClaim(slot.task.claimed);
    if (claim) clock.observe(claim);
  }
}

/** The two copies merged. `base` is the text both were edited from, when the caller has it. Without it, a task whose
    words differ keeps the local words and still takes the winning claim. Claims are ordered only by their own stamps.
    When `clock` is given, it absorbs every stamp on both sides before the winner is chosen, including a stamp that loses. */
export function mergeTexts(local: Texts, remote: Texts, nowMs: number, base?: Texts, clock?: HybridClock): Texts {
  if (clock) {
    absorb(clock, local.inbox, false);
    absorb(clock, local.tasks, false);
    absorb(clock, local.trash, true);
    absorb(clock, remote.inbox, false);
    absorb(clock, remote.tasks, false);
    absorb(clock, remote.trash, true);
  }
  return {
    inbox: mergeFile(local.inbox, remote.inbox, nowMs, base?.inbox, false).text,
    tasks: mergeFile(local.tasks, remote.tasks, nowMs, base?.tasks, false).text,
    trash: mergeFile(local.trash, remote.trash, nowMs, base?.trash, true).text,
  };
}
