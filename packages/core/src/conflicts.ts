// conflicts.ts - sync conflict copies (docs/file-format.md 4.4, 4.5). Pure functions over file names and text. No IO.
//
// A reader warns about a copy only when the original is in the same folder, and leaves a file alone when
// .plaintask/ignore lists it under !keep. A merge appends task lines and adds no id (5.7).
import { parse, sectionEnd, serialize, taskBlocks, type Line } from './inbox.ts';

export type SyncTool = 'dropbox' | 'icloud' | 'google' | 'syncthing';

/** A conflict copy and the file it was copied from, both names as they are in the folder. */
export interface ConflictCopy {
  readonly name: string;
  readonly original: string;
  readonly tool: SyncTool;
}

const SYNCTHING = /^(.+)\.sync-conflict-(\d{8})-(\d{6})-([A-Za-z0-9]+)\.md$/i;
const DROPBOX = /^(.+) \((.*conflicted copy.*)\)\.md$/i;
const GOOGLE = /^(.+) \(([1-9]\d*)\)\.md$/i;
const ICLOUD = /^(.+) ([1-9]\d*)\.md$/i;

/** Which pattern `name` matches, or null. A hidden name is not a copy (docs/file-format.md 4.1 rule 1 comes first).
    iCloud's number is 2 or higher, with no leading zero. Google Drive's number is 1 or higher, with no leading zero.
    Syncthing's date, time and device are YYYYMMDD, HHMMSS and letters or digits: the shape that tool writes,
    which section 4.4 leaves as `<date>-<time>-<device>`. */
export function conflictOf(name: string): { readonly base: string; readonly tool: SyncTool } | null {
  if (name.startsWith('.')) return null;
  const syncthing = SYNCTHING.exec(name);
  if (syncthing?.[1]) return { base: syncthing[1], tool: 'syncthing' };
  const dropbox = DROPBOX.exec(name);
  if (dropbox?.[1]) return { base: dropbox[1], tool: 'dropbox' };
  const google = GOOGLE.exec(name);
  if (google?.[1]) return { base: google[1], tool: 'google' };
  const icloud = ICLOUD.exec(name);
  if (icloud?.[1] && icloud[2] && Number(icloud[2]) >= 2) return { base: icloud[1], tool: 'icloud' };
  return null;
}

function isOriginal(name: string, base: string): boolean {
  return name.toLowerCase() === base.toLowerCase() + '.md';
}

/** The conflict copies among `names`, in that order. A name is one only when the original it names is also in
    `names` (compared case-insensitively, since a volume may not tell `Inbox.md` from `inbox.md`). A name listed in
    `kept` — the paths of `!keep` lines — is left out. */
export function conflictCopies(names: readonly string[], kept: readonly string[] = []): ConflictCopy[] {
  const skip = new Set(kept);
  const found: ConflictCopy[] = [];
  for (const name of names) {
    if (skip.has(name)) continue;
    const hit = conflictOf(name);
    if (!hit) continue;
    const original = names.find(other => isOriginal(other, hit.base));
    if (!original || original === name) continue;
    found.push({ name, original, tool: hit.tool });
  }
  return found;
}

/** Paths named by `!keep` lines. `#` lines and blank lines are ignored, as in every `.plaintask/` file.
    A path may contain spaces (`!keep Inbox 2.md`). Leading and trailing space on the line is ignored. */
export function keptPaths(ignore: string): string[] {
  const paths: string[] = [];
  for (const raw of ignore.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^!keep(?:\s+(.*))?$/.exec(line);
    const path = match?.[1]?.trim();
    if (path) paths.push(path);
  }
  return paths;
}

/** `ignore` with a `!keep <path>` line added when it has none yet. The bytes are unchanged when the line is already there. */
export function withKeep(ignore: string, path: string): string {
  if (keptPaths(ignore).includes(path)) return ignore;
  const ending = ignore.includes('\r\n') ? '\r\n' : '\n';
  const base = ignore.length === 0 || ignore.endsWith('\n') ? ignore : ignore + ending;
  return base + '!keep ' + path + ending;
}

const BOM = '\uFEFF';

function bare(text: string, index: number): string {
  return index === 0 && text.startsWith(BOM) ? text.slice(1) : text;
}

function firstEnding(doc: readonly Line[]): '\n' | '\r\n' {
  return doc.find(line => line.ending)?.ending === '\r\n' ? '\r\n' : '\n';
}

/** The line before index `at` gets an ending, so a line inserted at `at` starts on its own line (docs/file-format.md 3). */
function closeLine(doc: Line[], at: number, ending: '\n' | '\r\n'): void {
  if (at <= 0) return;
  const prev = doc[at - 1];
  if (prev && !prev.ending) doc[at - 1] = { text: prev.text, ending };
}

/** `original` with each task line of `copy` that is not already a byte-identical line of `original` appended under the
    same heading, after the original's own lines of that section. A heading the original lacks is added at the end,
    in the order the copy has them, with a blank line before it. The lines that belong to an appended task go with it.
    A task line the original already has is left as it is, and so are its notes: the copy is kept on disk either way.
    No id is added. `trashed` reads both files as Trash.md. */
export function mergeConflictText(original: string, copy: string, trashed = false): string {
  const doc: Line[] = parse(original).slice();
  const ending = firstEnding(doc);
  const present = new Set(doc.map((line, index) => bare(line.text, index)));
  for (const block of taskBlocks(copy, trashed)) {
    if (present.has(block.line)) continue;
    let at = sectionEnd(doc, block.heading);
    if (at === -1) {
      closeLine(doc, doc.length, ending);
      if (doc.length && doc[doc.length - 1]!.text !== '') doc.push({ text: '', ending });
      if (block.heading !== null) doc.push({ text: block.heading, ending });
      at = doc.length;
    } else {
      // A blank line before the next heading stays before that heading. The new task goes after the section's text.
      while (at > 0 && doc[at - 1]!.text === '') at--;
    }
    closeLine(doc, at, ending);
    doc.splice(at, 0, ...[block.line, ...block.belong].map(text => ({ text, ending })));
  }
  return serialize(doc);
}

/** The task lines of `text`, each without its line ending: the bytes a merge must keep. */
export function taskLineBytes(text: string, trashed = false): string[] {
  return taskBlocks(text, trashed).map(block => block.line);
}

/** One line, with no trailing newline. `nameThem` is how `list` names each copy; other commands point at `see`. */
export function conflictNotice(copies: readonly ConflictCopy[], told: { readonly nameThem: boolean; readonly see: string; readonly merge: string }): string {
  const one = copies.length === 1;
  if (!told.nameThem) {
    return (one ? 'A sync conflict copy is' : copies.length + ' sync conflict copies are')
      + ' in your task folder. See ' + (one ? 'it' : 'them') + ' with: ' + told.see;
  }
  const named = copies.map(copy => copy.name).join(', ');
  return (one ? named + ' is a sync conflict copy' : 'Sync conflict copies: ' + named) + '. Merge ' + (one ? 'it' : 'them') + ' with: ' + told.merge;
}

/** What a merge or a keep says. No copies is a line too, so running the command again has a result and writes nothing. */
export function mergedLine(copies: readonly { readonly name: string; readonly original: string }[]): string {
  if (copies.length === 0) return 'No sync conflict copy';
  if (copies.length === 1) return 'Merged ' + copies[0]!.name + ' into ' + copies[0]!.original;
  return 'Merged ' + copies.length + ' sync conflict copies';
}

export function keptLine(names: readonly string[]): string {
  if (names.length === 0) return 'No sync conflict copy';
  if (names.length === 1) return 'Kept ' + names[0] + ' separate';
  return 'Kept ' + names.length + ' sync conflict copies separate';
}

/** `.plaintask/conflicts/<name> <timestamp>.md`. `<name>` is the copy's name without `.md`. The timestamp is UTC
    `YYYY-MM-DDTHHMMSSZ` with the colons taken out, so the name needs no character section 4.3 would replace. */
export function conflictArchiveName(copyName: string, now: Date): string {
  const stem = copyName.replace(/\.md$/i, '');
  const iso = now.toISOString();
  const stamp = iso.slice(0, 10) + 'T' + iso.slice(11, 13) + iso.slice(14, 16) + iso.slice(17, 19) + 'Z';
  return '.plaintask/conflicts/' + stem + ' ' + stamp + '.md';
}
