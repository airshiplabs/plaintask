// merge.ts - merge two copies of a task file. The claim field merges by itself. The rest of a task line merges
// against their common ancestor when one is given, so a claim never replaces a title and a title edit never drops a claim.
import { claimLive, formatClaim, parseClaim, winningClaim, type HybridClock } from './claim.ts';
import type { Texts } from './folder.ts';
import { parse, serialize, taskSlots, type Task } from './inbox.ts';

/** A claim token a writer added with a leading space. Only a value isClaim accepts, so a word that merely looks like one stays. */
const CLAIM_TOKEN = / claimed:[A-Za-z0-9][A-Za-z0-9._-]{0,63}@(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\/(?:0|[1-9][0-9]*)/g;

interface Slot { readonly task: Task; readonly index: number; readonly line: string }

function bodyOf(line: string): string {
  return line.replace(CLAIM_TOKEN, '');
}

/** `line` with its claim replaced by `value`, or removed when `value` is null. The other tokens stay where they are. */
function withClaim(line: string, value: string | null): string {
  const body = bodyOf(line);
  if (value === null) return body;
  const id = / \^[a-z0-9-]+$/.exec(body);
  const token = ' claimed:' + value;
  return id?.index === undefined ? body + token : body.slice(0, id.index) + token + body.slice(id.index);
}

/** The line whose words and fields, apart from the claim, this merge keeps. */
function chooseBody(localLine: string, remoteLine: string, baseLine: string | undefined): string {
  const local = bodyOf(localLine), remote = bodyOf(remoteLine);
  if (local === remote) return local;
  if (baseLine === undefined) return local;
  const base = bodyOf(baseLine);
  if (local === base) return remote;
  if (remote === base) return local;
  return local;
}

function sameTask(a: Task, b: Task): boolean {
  return a.ref !== undefined && a.ref === b.ref || a.id.title === b.id.title && a.id.occurrence === b.id.occurrence;
}

/** The index of the unmatched slot that is the same task, or -1. A shared id wins over the same title. */
function matchSlot(task: Task, slots: readonly Slot[], used: ReadonlySet<number>): number {
  if (task.ref !== undefined) {
    const byRef = slots.findIndex((slot, index) => !used.has(index) && slot.task.ref === task.ref);
    if (byRef !== -1) return byRef;
  }
  return slots.findIndex((slot, index) => !used.has(index) && slot.task.ref === undefined && slot.task.id.title === task.id.title && slot.task.id.occurrence === task.id.occurrence);
}

function mergeFile(local: string, remote: string, nowMs: number, base: string | undefined, trashed: boolean): string {
  const localSlots = taskSlots(local, trashed);
  const remoteSlots = taskSlots(remote, trashed);
  const baseSlots = base === undefined ? [] : taskSlots(base, trashed);
  const used = new Set<number>();
  const partner: number[] = localSlots.map(slot => {
    const at = matchSlot(slot.task, remoteSlots, used);
    if (at !== -1) used.add(at);
    return at;
  });
  const looseLocal = partner.flatMap((at, index) => at === -1 ? [index] : []);
  const looseRemote = remoteSlots.flatMap((_slot, index) => used.has(index) ? [] : [index]);
  // One rename drops the title match. The same number of tasks left on each side, in file order, are those tasks.
  if (looseLocal.length > 0 && looseLocal.length === looseRemote.length) {
    looseLocal.forEach((localAt, nth) => {
      partner[localAt] = looseRemote[nth]!;
      used.add(looseRemote[nth]!);
    });
  }

  const doc = parse(local).slice();
  localSlots.forEach((slot, index) => {
    const remoteAt = partner[index]!;
    const remoteSlot = remoteAt === -1 ? undefined : remoteSlots[remoteAt];
    if (!remoteSlot) {
      const claim = parseClaim(slot.task.claimed);
      doc[slot.index] = { ...doc[slot.index]!, text: withClaim(slot.line, claim && claimLive(claim, nowMs) ? slot.task.claimed! : null) };
      return;
    }
    const baseAt = matchSlot(slot.task, baseSlots, new Set());
    const baseSlot = baseAt === -1 ? undefined : baseSlots[baseAt];
    const winner = winningClaim([slot.task.claimed, remoteSlot.task.claimed], nowMs);
    const body = chooseBody(slot.line, remoteSlot.line, baseSlot?.line);
    doc[slot.index] = { ...doc[slot.index]!, text: withClaim(body, winner ? formatClaim(winner) : null) };
  });

  let text = serialize(doc);
  for (let index = 0; index < remoteSlots.length; index++) {
    if (used.has(index)) continue;
    const slot = remoteSlots[index]!;
    if (base !== undefined && baseSlots.some(other => sameTask(other.task, slot.task))) continue;
    const claim = parseClaim(slot.task.claimed);
    const line = withClaim(slot.line, claim && claimLive(claim, nowMs) ? slot.task.claimed! : null);
    const ending = text.includes('\r\n') ? '\r\n' : '\n';
    if (text.length > 0 && !text.endsWith('\n')) text += ending;
    text += line + ending;
  }
  return text;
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
    inbox: mergeFile(local.inbox, remote.inbox, nowMs, base?.inbox, false),
    tasks: mergeFile(local.tasks, remote.tasks, nowMs, base?.tasks, false),
    trash: mergeFile(local.trash, remote.trash, nowMs, base?.trash, true),
  };
}
