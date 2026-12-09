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

function stemOf(name: string): { readonly stem: string; readonly lower: string } | null {
  if (name.length < 3 || name.slice(-3).toLowerCase() !== '.md') return null;
  const stem = name.slice(0, -3);
  return { stem, lower: stem.toLowerCase() };
}

function digits(text: string): boolean {
  if (!text) return false;
  for (const c of text) if (c < '0' || c > '9') return false;
  return true;
}

function lettersOrDigits(text: string): boolean {
  if (!text) return false;
  for (const c of text) {
    const lower = c.toLowerCase();
    if (!(c >= '0' && c <= '9') && !(lower >= 'a' && lower <= 'z')) return false;
  }
  return true;
}

/** One left-to-right scan per tool. A greedy expression over a file name can take time quadratic in the name. */
function syncthingBase(name: string): string | null {
  const parts = stemOf(name);
  if (!parts) return null;
  const marker = '.sync-conflict-';
  const at = parts.lower.lastIndexOf(marker);
  if (at <= 0) return null;
  const rest = parts.stem.slice(at + marker.length);
  if (rest.length < 17 || rest[8] !== '-' || rest[15] !== '-') return null;
  if (!digits(rest.slice(0, 8)) || !digits(rest.slice(9, 15)) || !lettersOrDigits(rest.slice(16))) return null;
  return parts.stem.slice(0, at);
}

function dropboxBase(name: string): string | null {
  const parts = stemOf(name);
  if (!parts || !parts.lower.endsWith(')')) return null;
  const marker = 'conflicted copy';
  const at = parts.lower.lastIndexOf(marker);
  if (at < 0) return null;
  const open = parts.lower.lastIndexOf(' (', at);
  if (open <= 0 || at < open + 2) return null;
  return parts.stem.slice(0, open);
}

function googleBase(name: string): string | null {
  const parts = stemOf(name);
  if (!parts || !parts.lower.endsWith(')')) return null;
  const open = parts.lower.lastIndexOf(' (');
  if (open <= 0) return null;
  const inside = parts.stem.slice(open + 2, -1);
  if (!inside || inside[0] === '0' || !digits(inside)) return null;
  return parts.stem.slice(0, open);
}

function icloudBase(name: string): string | null {
  const parts = stemOf(name);
  if (!parts) return null;
  const space = parts.stem.lastIndexOf(' ');
  if (space <= 0) return null;
  const num = parts.stem.slice(space + 1);
  if (!num || num[0] === '0' || !digits(num) || Number(num) < 2) return null;
  return parts.stem.slice(0, space);
}

/** Which pattern `name` matches, or null. A hidden name is not a copy (docs/file-format.md 4.1 rule 1 comes first).
    iCloud's number is 2 or higher, with no leading zero. Google Drive's number is 1 or higher, with no leading zero.
    Syncthing's date, time and device are YYYYMMDD, HHMMSS and letters or digits: the shape that tool writes,
    which section 4.4 leaves as `<date>-<time>-<device>`. */
export function conflictOf(name: string): { readonly base: string; readonly tool: SyncTool } | null {
  if (name.startsWith('.')) return null;
  const syncthing = syncthingBase(name);
  if (syncthing) return { base: syncthing, tool: 'syncthing' };
  const dropbox = dropboxBase(name);
  if (dropbox) return { base: dropbox, tool: 'dropbox' };
  const google = googleBase(name);
  if (google) return { base: google, tool: 'google' };
  const icloud = icloudBase(name);
  if (icloud) return { base: icloud, tool: 'icloud' };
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
  for (const raw of ignore.split('\n')) {
    const line = (raw.endsWith('\r') ? raw.slice(0, -1) : raw).trim();
    if (!line || line.startsWith('#')) continue;
    if (!line.startsWith('!keep')) continue;
    const rest = line.slice('!keep'.length);
    if (!rest || (rest[0] !== ' ' && rest[0] !== '\t')) continue;
    const path = rest.trim();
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
  const stem = copyName.length >= 3 && copyName.slice(-3).toLowerCase() === '.md' ? copyName.slice(0, -3) : copyName;
  const iso = now.toISOString();
  const stamp = iso.slice(0, 10) + 'T' + iso.slice(11, 13) + iso.slice(14, 16) + iso.slice(17, 19) + 'Z';
  return '.plaintask/conflicts/' + stem + ' ' + stamp + '.md';
}
