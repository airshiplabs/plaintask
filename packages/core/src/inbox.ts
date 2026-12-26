// inbox.ts - the rules of a Plaintask task file (Inbox.md, Tasks.md), as pure functions over its text. No IO.
//
// A file is kept as its lines, each with the exact line ending that followed it, so serialize(parse(text)) === text
// for any text. Each edit touches as little as it can: completing a task changes its mark and adds its done date, renaming
// one changes its words and any field the new text names, planning one changes its `when` field, adding one appends a
// line, completing a repeating one also writes its next copy under it, and moving one to another file
// takes its line and the lines that belong to it out of one file and puts them in the other. Every line the app does not
// understand (headings, notes, front matter, indented checklist items) is carried through unchanged and never shown.
//
// A task line's content is tokens (docs/file-format.md 5.3): fields such as when:2026-12-01, #tags, a last ^id, and words.
// The title is the words.

import { isClaim, parseClaim } from './claim.ts';
import { dateOfWhenWord, datesForRule, isDate, isRepeatRule, nextDates, nextRule, repeatChoice, repeatRule } from './dates.ts';

export type Ending = '' | '\n' | '\r\n';
export interface Line { readonly text: string; readonly ending: Ending }
export type Doc = readonly Line[];

/** A task is named by its title and how many tasks with that title come before it.
    That name survives ticking the task, changing its fields, and lines being added or removed elsewhere in the file. */
export interface TaskId { readonly title: string; readonly occurrence: number }
export interface Task {
  readonly id: TaskId;
  readonly title: string;
  readonly done: boolean;
  /** `YYYY-MM-DD`, `YYYY-MM-DDTHH:MM` or `someday`. */
  readonly when?: string;
  /** `YYYY-MM-DD`. */
  readonly due?: string;
  /** A repeat rule (docs/file-format.md 5.4): `weekly`, `2w`, `after-10d`. */
  readonly repeat?: string;
  /** As written, without the `#`. */
  readonly tags: readonly string[];
  /** The task's `^id` without the `^`, when its line ends with one. */
  readonly ref?: string;
  /** Trash.md only: the path of the list the task was deleted from. */
  readonly from?: string;
  /** Trash.md only: the day the task was deleted, `YYYY-MM-DD`. */
  readonly deleted?: string;
  /** Who holds the task, as `claimed:` stores it (docs/task-claims.md). Absent when the task is open. */
  readonly claimed?: string;
}

export const NO_TITLE = 'Give the task a name first.';

const BOM = '﻿';
const TASK = /^- \[([ xX])\] (.*)$/;
const CHECKLIST_ITEM = /^([ \t]+- \[)[xX](\] )/;   // at the left margin: an indented line is a checklist item, which the app does not show yet
const FENCE = '---';
const CODE_OPEN = /^ {0,3}(`{3,}(?!.*`)|~{3,})/;   // CommonMark: a backtick fence's info string has no backtick
const CODE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;   // the opening fence's character, at least as many of it
const COMMENT_OPEN = /^ {0,3}<!--/;
const COMMENT_CLOSE = '-->';

type FieldKey = 'when' | 'due' | 'repeat' | 'done' | 'cancelled' | 'claimed' | 'from' | 'deleted';
type TokenKind = 'field' | 'tag' | 'id' | 'word';
interface Token { readonly start: number; readonly end: number; readonly kind: TokenKind; readonly key?: FieldKey; readonly value?: string }
interface Content {
  readonly title: string; readonly when?: string; readonly due?: string; readonly repeat?: string; readonly tags: readonly string[]; readonly ref?: string;
  readonly from?: string; readonly deleted?: string; readonly claimed?: string;
}

const FIELD = /^(when|due|repeat|done|cancelled|claimed):(.+)$/;
const QUOTED_FIELD = /(?:when|due|repeat|done|cancelled|claimed):"(?:[^"\\]|\\"|\\\\)*"(?=[ \t]|$)/y;
// `from` and `deleted` are fields only in Trash.md (docs/file-format.md 5.4): in any other file they are words of the title.
const TRASH_FIELD = /^(when|due|repeat|done|cancelled|claimed|from|deleted):(.+)$/;
const TRASH_QUOTED_FIELD = /(?:when|due|repeat|done|cancelled|claimed|from|deleted):"(?:[^"\\]|\\"|\\\\)*"(?=[ \t]|$)/y;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const TAG = /^#[\p{L}\p{N}_\-/]+$/u;
const LETTER = /\p{L}/u;
const ID = /^\^[a-z0-9-]+$/;
const HAS_TOKENS_OR_SPACING = /[:#^\t]| {2}/;
const NO_TAGS: readonly string[] = Object.freeze([]);

function isWhen(value: string): boolean {
  if (value === 'someday') return true;
  if (value.length === 16 && value[10] === 'T') return isDate(value.slice(0, 10)) && TIME.test(value.slice(11));
  return isDate(value);
}

function fieldValue(key: FieldKey, raw: string): string | null {
  const value = raw.startsWith('"') ? raw.slice(1, -1).replace(/\\(["\\])/g, '$1') : raw;
  if (raw.startsWith('"') && (raw.length < 2 || !raw.endsWith('"'))) return null;
  const valid = key === 'when' ? isWhen(value) : key === 'repeat' ? isRepeatRule(value) : key === 'claimed' ? isClaim(value) : key === 'from' ? value !== '' : isDate(value);
  return valid ? value : null;
}

/** The tokens of a task line's content. `trashed` reads it as a line of Trash.md. */
function tokenize(content: string, trashed = false): Token[] {
  const quotedField = trashed ? TRASH_QUOTED_FIELD : QUOTED_FIELD, plainField = trashed ? TRASH_FIELD : FIELD;
  const tokens: Token[] = [];
  const seen = new Set<FieldKey>();
  const blank = (i: number) => { const c = content.charCodeAt(i); return c === 32 || c === 9; };
  let i = 0;
  while (i < content.length) {
    if (blank(i)) { i++; continue; }
    quotedField.lastIndex = i;
    const quoted = quotedField.exec(content);
    let end = quoted ? i + quoted[0].length : i;
    if (!quoted) while (end < content.length && !blank(end)) end++;
    const raw = content.slice(i, end);
    const field = plainField.exec(raw);
    const key = field?.[1] as FieldKey | undefined;
    const value = key && !seen.has(key) ? fieldValue(key, field![2]!) : null;
    if (key && value !== null) { seen.add(key); tokens.push({ start: i, end, kind: 'field', key, value }); }
    else tokens.push({ start: i, end, kind: TAG.test(raw) && LETTER.test(raw) ? 'tag' : 'word' });
    i = end;
  }
  const last = tokens.at(-1);
  if (last?.kind === 'word' && ID.test(content.slice(last.start, last.end))) tokens[tokens.length - 1] = { ...last, kind: 'id' };
  return tokens;
}

function fieldOf(tokens: readonly Token[], key: FieldKey): Token | undefined {
  return tokens.find(token => token.key === key);
}

function readContent(content: string, trashed = false): Content {
  const plain = content.trim();
  if (!HAS_TOKENS_OR_SPACING.test(plain)) return { title: plain, tags: NO_TAGS };
  const tokens = tokenize(content, trashed);
  const text = (token: Token) => content.slice(token.start, token.end);
  const when = fieldOf(tokens, 'when')?.value, due = fieldOf(tokens, 'due')?.value, repeat = fieldOf(tokens, 'repeat')?.value;
  const from = fieldOf(tokens, 'from')?.value, deleted = fieldOf(tokens, 'deleted')?.value, claimed = fieldOf(tokens, 'claimed')?.value;
  const tags = tokens.filter(token => token.kind === 'tag').map(token => text(token).slice(1));
  const id = tokens.at(-1)?.kind === 'id' ? text(tokens.at(-1)!).slice(1) : undefined;
  return {
    title: tokens.filter(token => token.kind === 'word').map(text).join(' '),
    ...(when !== undefined && { when }),
    ...(due !== undefined && { due }),
    ...(repeat !== undefined && { repeat }),
    tags: tags.length ? tags : NO_TAGS,
    ...(id !== undefined && { ref: id }),
    ...(from !== undefined && { from }),
    ...(deleted !== undefined && { deleted }),
    ...(claimed !== undefined && { claimed }),
  };
}

/** The title a line with this content would have: its words. Empty when it has none, so the line would not be a task. */
export function titleOf(content: string): string {
  return readContent(cleanTitle(content)).title;
}

const TYPED_DAY = /^(when|due):(?:"((?:[^"\\]|\\"|\\\\)*)"|([^"\s]+))$/;

/** A `when:` or `due:` token this writer knows: a valid value (`already`), or a day word written as `date`.
    Null for any other token, and for one this writer does not know (`when:nextweek`, `due:someday`). */
function knownDay(raw: string, today: string): { readonly key: 'when' | 'due'; readonly date: string; readonly already: boolean } | null {
  const match = TYPED_DAY.exec(raw);
  if (!match) return null;
  const key = match[1] as 'when' | 'due';
  const value = match[2] !== undefined ? match[2].replace(/\\(["\\])/g, '$1') : match[3]!;
  if (key === 'when' ? isWhen(value) : isDate(value)) return { key, date: value, already: true };
  const date = dateOfWhenWord(value, today);
  return date === null ? null : { key, date, already: false };
}

/** A new task's title with every recognized `when:` and `due:` taken out of the words. The first of each key is the
    task's day: `today`, `tomorrow` and a weekday (`mon` or `monday`, any case) are written as `when:YYYY-MM-DD` or
    `due:YYYY-MM-DD`, and a value that is already valid stays as typed. A later recognized token of the same key is
    removed. A task has one when and one due, and one this writer knows is not a word of the title, however many were
    typed and however they were spaced. One this writer does not know (`when:nextweek`) stays as typed. The shown name
    is the words that remain, joined by one space. A file that already holds `when:tomorrow` is not rewritten here;
    only a new task's title is. */
export function resolveTypedWhen(title: string, today: string): string {
  const tokens = tokenize(title);
  const known: { readonly at: number; readonly key: 'when' | 'due'; readonly date: string | null }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const found = knownDay(title.slice(tokens[i]!.start, tokens[i]!.end), today);
    if (found) known.push({ at: i, key: found.key, date: found.already ? null : found.date });
  }
  const kept = new Set<number>();
  for (const key of ['when', 'due'] as const) {
    const first = known.find(k => k.key === key);
    if (first) kept.add(first.at);
  }
  let result = title;
  for (let n = known.length - 1; n >= 0; n--) {
    const { at, key, date } = known[n]!, token = tokens[at]!;
    if (!kept.has(at)) result = dropToken(result, tokens, token);
    else if (date !== null) result = result.slice(0, token.start) + key + ':' + date + result.slice(token.end);
  }
  return result;
}

export type TypedKey = 'when' | 'due' | 'repeat';
export interface TypedToken {
  readonly start: number;
  readonly end: number;
  readonly kind: 'field' | 'tag' | 'word' | 'invalid';
  readonly key?: TypedKey;
  /** A field's value, with a day word written as its `YYYY-MM-DD`. */
  readonly value?: string;
}

const TYPED_FIELD = /^(when|due|repeat):./;

/** The tokens of text a person types into a new task or a find: each `when:`, `due:` and `repeat:` field (a day word
    counts as its date), each `#tag`, and each word. A `when:`, `due:` or `repeat:` with a value no rule takes is `invalid`. */
export function typedTokens(text: string, today: string): TypedToken[] {
  return tokenize(text).map(({ start, end, kind, key, value }) => {
    if (kind === 'tag') return { start, end, kind };
    if (kind === 'field' && (key === 'when' || key === 'due' || key === 'repeat')) return { start, end, kind, key, value: value! };
    const raw = text.slice(start, end), day = knownDay(raw, today);
    if (day) return { start, end, kind: 'field', key: day.key, value: day.date };
    if (TYPED_FIELD.test(raw)) return { start, end, kind: 'invalid' };
    return { start, end, kind: 'word' };
  });
}

function setField(content: string, key: FieldKey, value: string): string {
  const tokens = tokenize(content), field = fieldOf(tokens, key), written = key + ':' + value;
  if (field) return content.slice(0, field.start) + written + content.slice(field.end);
  const at = tokens.filter(token => token.kind !== 'id').at(-1)!.end;
  return content.slice(0, at) + ' ' + written + content.slice(at);
}

function dropToken(content: string, tokens: readonly Token[], token: Token): string {
  const i = tokens.indexOf(token), before = tokens[i - 1], after = tokens[i + 1];
  if (before) return content.slice(0, before.end) + content.slice(token.end);
  return content.slice(0, token.start) + content.slice(after ? after.start : token.end);
}

function dropField(content: string, key: FieldKey): string {
  const tokens = tokenize(content), field = fieldOf(tokens, key);
  return field ? dropToken(content, tokens, field) : content;
}

/** A task line without its claim and id. */
export function bareTaskLine(line: string, trashed: boolean, matchedRef?: string): string {
  const tokens = tokenize(line, trashed);
  let bare = line;
  for (const token of tokens.slice().reverse()) {
    if (token.key === 'claimed' || token.kind === 'id') bare = dropToken(bare, tokens, token);
  }
  if (matchedRef !== undefined && tokens.at(-1)?.kind !== 'id') {
    const remaining = tokenize(bare, trashed), last = remaining.at(-1);
    if (last?.kind === 'id' && bare.slice(last.start, last.end) === '^' + matchedRef) bare = dropToken(bare, remaining, last);
  }
  return bare.trimEnd();
}

/** A merged task line with its claim and id. */
export function claimedTaskLine(bare: string, claim: string | null, ref: string | undefined, trashed: boolean, expiredClaim?: string): string {
  const tokens = tokenize(bare, trashed), duplicate = fieldOf(tokens, 'claimed');
  const exposedRef = ref === undefined && tokens.at(-1)?.kind === 'id';
  const protectsTitle = duplicate !== undefined || exposedRef;
  const value = claim ?? (protectsTitle ? expiredClaim : undefined);
  let line = bare;
  if (value !== undefined && value !== null) {
    const token = 'claimed:' + value;
    line = duplicate ? bare.slice(0, duplicate.start) + token + ' ' + bare.slice(duplicate.start) : bare + ' ' + token;
  }
  return line + (ref === undefined ? '' : ' ^' + ref);
}

/** The first valid field of each key in `text`, and the token index of every valid field, a later copy of a key included.
    A reader keeps the first of a key and reads the rest as words (docs/file-format.md 5.4), so a rename drops those copies
    and writes the first value with setField, which replaces the line's field or adds one. */
function fieldsTyped(text: string): { readonly drop: readonly number[]; readonly set: readonly { readonly key: FieldKey; readonly value: string }[] } {
  const seen = new Set<FieldKey>();
  const drop: number[] = [];
  const set: { key: FieldKey; value: string }[] = [];
  tokenize(text).forEach((token, at) => {
    const match = FIELD.exec(text.slice(token.start, token.end));
    if (!match) return;
    const key = match[1] as FieldKey;
    const value = fieldValue(key, match[2]!);
    if (value === null) return;
    drop.push(at);
    if (seen.has(key)) return;
    seen.add(key);
    set.push({ key, value });
  });
  return { drop, set };
}

export function parse(text: string): Doc {
  const lines: Line[] = [];
  let start = 0;
  while (start < text.length) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) { lines.push({ text: text.slice(start), ending: '' }); break; }
    const crlf = nl > start && text[nl - 1] === '\r';
    lines.push({ text: text.slice(start, crlf ? nl - 1 : nl), ending: crlf ? '\r\n' : '\n' });
    start = nl + 1;
  }
  return lines;
}

export function serialize(doc: Doc): string {
  let text = '';
  for (const line of doc) text += line.text + line.ending;
  return text;
}

/** The last line of the fenced code block or HTML comment that `text`, line `at`, opens; -1 if it opens none, or opens one
    that never closes. A block with no closing line hides nothing, so a stray fence or "<!--" cannot hide the tasks below it,
    or a task the app adds at the end. A task line never closes a comment, so ticking, renaming or adding a task never
    changes which lines are tasks, and a task's id stays on its line. */
function blockEnd(doc: Doc, at: number, text: string): number {
  if (!mayOpenBlock(text)) return -1;
  const fence = CODE_OPEN.exec(text)?.[1];
  const closes = fence
    ? (line: string) => { const close = CODE_CLOSE.exec(line)?.[1]; return !!close && close[0] === fence[0] && close.length >= fence.length; }
    : COMMENT_OPEN.test(text) ? (line: string) => line.includes(COMMENT_CLOSE) && !TASK.test(line) : null;
  if (!closes) return -1;
  if (!fence && text.includes(COMMENT_CLOSE)) return at;
  for (let i = at + 1; i < doc.length; i++) if (closes(doc[i]!.text)) return i;
  return -1;
}

/** False when CODE_OPEN and COMMENT_OPEN cannot match: the first character after up to three spaces is not "`", "~" or "<".
    Most lines fail this test, so listing a 10,000-line file runs no regex on them. */
function mayOpenBlock(text: string): boolean {
  let i = 0;
  while (i < 3 && text.charCodeAt(i) === 32) i++;
  const c = text.charCodeAt(i);
  return c === 96 || c === 126 || c === 60;   // ` ~ <
}

/** Line `i`'s text without the byte order mark the first line may start with. */
function textAt(doc: Doc, i: number): string {
  const text = doc[i]!.text;
  return i === 0 && text.startsWith(BOM) ? text.slice(1) : text;
}

/** A task and where it sits: its line, and the position in that line of the character between the brackets.
    The line's content starts three characters after the mark. */
interface Found { readonly id: TaskId; readonly done: boolean; readonly line: number; readonly mark: number; readonly content: Content }

/** The line that closes the front matter, or -1 when the file has none. Front matter is a first line of `---` up to the
    next line of `---`. A first `---` that is never closed is a horizontal rule, and the lines after it are read as usual. */
function frontMatterEnd(doc: Doc): number {
  if (!doc.length || textAt(doc, 0).trimEnd() !== FENCE) return -1;
  return doc.findIndex((line, i) => i > 0 && line.text.trimEnd() === FENCE);
}

/** Calls `visit` with each task line in file order: its line, the position of its mark, whether it is ticked, and what its
    content reads as. Stops at the first call that returns true. `trashed` reads the file as Trash.md. */
function eachTask(doc: Doc, visit: (line: number, mark: number, done: boolean, content: Content) => boolean, trashed = false): void {
  const frontMatter = frontMatterEnd(doc);
  for (let i = 0; i < doc.length; i++) {
    if (i <= frontMatter) continue;
    const text = textAt(doc, i), skip = doc[i]!.text.length - text.length;
    const end = blockEnd(doc, i, text);
    if (end !== -1) { i = end; continue; }
    const match = text.charCodeAt(0) === 45 ? TASK.exec(text) : null;   // "-": every task line starts with it
    if (!match) continue;
    const content = readContent(match[2]!, trashed);
    if (!content.title) continue;
    if (visit(i, skip + 3, match[1] !== ' ', content)) return;
  }
}

/** The file's tasks in file order, done ones included. `trashed` reads the file as Trash.md. */
export function tasks(doc: Doc, trashed = false): Task[] {
  const found: Task[] = [];
  const seen = new Map<string, number>();
  eachTask(doc, (_line, _mark, done, content) => {
    const occurrence = seen.get(content.title) ?? 0;
    seen.set(content.title, occurrence + 1);
    found.push({ id: { title: content.title, occurrence }, done, ...content });
    return false;
  }, trashed);
  return found;
}

/** The task with this id and where it sits. Throws, naming the task, if it is not in the file.
    It counts only the tasks with this title, so it keeps no map of every title, and stops at the task. */
function locate(doc: Doc, id: TaskId, trashed = false): Found {
  let before = 0, task: Found | undefined;
  eachTask(doc, (line, mark, done, content) => {
    if (content.title !== id.title || before++ !== id.occurrence) return false;
    task = { id, done, line, mark, content };
    return true;
  }, trashed);
  if (!task) throw new Error('"' + id.title + '" is no longer in the file.');
  return task;
}

function withLine(doc: Doc, at: number, text: string): Doc {
  const next = doc.slice();
  next[at] = { text, ending: doc[at]!.ending };
  return next;
}

/** The file with this task's mark and content replaced. `mark` null keeps the mark. */
function withTask(doc: Doc, task: Found, mark: ' ' | 'x' | null, change: (content: string) => string): Doc {
  const text = doc[task.line]!.text, start = task.mark + 3;
  const box = mark === null ? text.slice(0, start) : text.slice(0, task.mark) + mark + text.slice(task.mark + 1, start);
  return withLine(doc, task.line, box + change(text.slice(start)));
}

/** Completes an open task: its mark becomes `x` and it gets `done:<today>`. A done task returns the file as it was.
    A task with `repeat` loses it, and its next open copy, with id `^nextRef`, goes directly under its lines
    (docs/file-format.md 5.8), unless its rule has ended (5.10). Throws if the task is not in the file, or gets a copy
    and `nextRef` is missing. */
export function complete(doc: Doc, id: TaskId, today: string, nextRef?: string): Doc {
  const task = locate(doc, id);
  if (task.done) return doc;
  const rule = task.content.repeat;
  if (rule === undefined) return withTask(doc, task, 'x', content => setField(content, 'done', today));
  const next = nextDates(task.content, rule, today), carried = nextRule(rule, next.when);
  const closed = withTask(doc, task, 'x', content => setField(dropField(content, 'repeat'), 'done', today));
  if (carried === null) return closed;
  if (!nextRef) throw new Error('"' + id.title + '" repeats, so its next copy needs an id.');
  const end = lastLineOf(doc, task.line);
  const copy = nextCopy(doc.slice(task.line, end + 1), task, { ...next, repeat: carried }, nextRef);
  return put(closed.slice(0, end + 1), copy, null).concat(closed.slice(end + 1));
}

function withoutHold(content: string): string {
  const tokens = tokenize(content), claimed = fieldOf(tokens, 'claimed'), unclaimed = dropField(content, 'claimed');
  const remaining = tokenize(unclaimed);
  const exposedRef = tokens.at(-1)?.kind !== 'id' && remaining.at(-1)?.kind === 'id';
  return claimed && (fieldOf(remaining, 'claimed') || exposedRef)
    ? setField(content, 'claimed', parseClaim(claimed.value)!.agent + '@0.0/1') : unclaimed;
}

/** The lines of a repeating task's next copy: open and unclaimed, without `done`, `cancelled` or its old id, with its next
    `when`, `due` and `repeat`, id `^ref`, and checklist items opened. */
function nextCopy(lines: readonly Line[], task: Found, next: { readonly when: string; readonly due?: string; readonly repeat: string }, ref: string): Line[] {
  let content = withoutHold(dropField(dropField(lines[0]!.text.slice(task.mark + 3), 'done'), 'cancelled'));
  content = setField(content, 'when', next.when);
  if (next.due !== undefined) content = setField(content, 'due', next.due);
  if (next.repeat !== task.content.repeat) content = setField(content, 'repeat', next.repeat);
  const tokens = tokenize(content), last = tokens.at(-1)!;
  if (last.kind === 'id') content = dropToken(content, tokens, last);
  const at = tokenize(content).at(-1)!.end;
  const first = { text: '- [ ] ' + content.slice(0, at) + ' ^' + ref + content.slice(at), ending: lines[0]!.ending };
  return [first, ...lines.slice(1).map(line => ({ text: line.text.replace(CHECKLIST_ITEM, '$1 $2'), ending: line.ending }))];
}

/** Reopens a done task: its mark becomes a space and it loses `done` and `cancelled`. An open task returns the file as it
    was. Throws if the task is not in the file. */
export function reopen(doc: Doc, id: TaskId): Doc {
  const task = locate(doc, id);
  return task.done ? withTask(doc, task, ' ', content => dropField(dropField(content, 'done'), 'cancelled')) : doc;
}

/** Sets a task's `repeat` field, in place if it has one, or removes it for null. A rule with named days also moves a
    `when` that is not on one of them, and `due` with it (docs/file-format.md 5.9). Throws if the task is not in the file. */
export function setRepeat(doc: Doc, id: TaskId, rule: string | null): Doc {
  const task = locate(doc, id);
  if (rule === null) return withTask(doc, task, null, content => dropField(content, 'repeat'));
  const dates = datesForRule(task.content, rule);
  return withTask(doc, task, null, content => {
    let next = content;
    if (dates.when !== undefined && dates.when !== task.content.when) next = setField(next, 'when', dates.when);
    if (dates.due !== undefined && dates.due !== task.content.due) next = setField(next, 'due', dates.due);
    return setField(next, 'repeat', rule);
  });
}

/** Sets a task's `due` field, in place if it has one, or removes it for null. Throws if the task is not in the file. */
export function setDue(doc: Doc, id: TaskId, due: string | null): Doc {
  return withTask(doc, locate(doc, id), null, content => (due === null ? dropField(content, 'due') : setField(content, 'due', due)));
}

/** Sets a task's `when` field, in place if it has one, or removes it for null. Throws if the task is not in the file. */
export function setWhen(doc: Doc, id: TaskId, when: string | null): Doc {
  return withTask(doc, locate(doc, id), null, content => (when === null ? dropField(content, 'when') : setField(content, 'when', when)));
}

/** Sets a task's `claimed` field, in place if it has one, or removes it for null. Throws if the task is not in the file. */
export function setClaim(doc: Doc, id: TaskId, value: string | null): Doc {
  return withTask(doc, locate(doc, id), null, content => (value === null ? dropField(content, 'claimed') : setField(content, 'claimed', value)));
}

/** The lines under the task at `line` that belong to it: checklist items and notes, without trailing blank lines. */
export function notesUnder(doc: Doc, line: number): string {
  const notes: string[] = [];
  for (let i = line + 1; i < doc.length; i++) {
    const text = doc[i]!.text;
    if (text.trim() === '') { notes.push(text); continue; }
    if (text[0] !== ' ' && text[0] !== '\t') break;
    notes.push(text);
  }
  while (notes.length && notes.at(-1)!.trim() === '') notes.pop();
  return notes.join('\n');
}

/** Each task in file order, the line it is written on, and the checklist items and notes under it. `trashed` reads the file as Trash.md. */
export function taskBodies(text: string, trashed = false): { readonly task: Task; readonly line: string; readonly notes: string }[] {
  const doc = parse(text);
  const found: { task: Task; line: string; notes: string }[] = [];
  const seen = new Map<string, number>();
  eachTask(doc, (line, _mark, done, content) => {
    const occurrence = seen.get(content.title) ?? 0;
    seen.set(content.title, occurrence + 1);
    found.push({ task: { id: { title: content.title, occurrence }, done, ...content }, line: doc[line]!.text, notes: notesUnder(doc, line) });
    return false;
  }, trashed);
  return found;
}

/** Each task line in file order: the task it reads as, and where that line sits. `trashed` reads the file as Trash.md. */
export function taskSlots(text: string, trashed = false): { readonly task: Task; readonly index: number; readonly line: string }[] {
  const doc = parse(text);
  const found: { task: Task; index: number; line: string }[] = [];
  const seen = new Map<string, number>();
  eachTask(doc, (line, _mark, done, content) => {
    const occurrence = seen.get(content.title) ?? 0;
    seen.set(content.title, occurrence + 1);
    found.push({ task: { id: { title: content.title, occurrence }, done, ...content }, index: line, line: doc[line]!.text });
    return false;
  }, trashed);
  return found;
}

/** The metadata fields a task line can hold. A missing field is empty. `from` and `deleted` belong to Trash and are not here. */
export const META_FIELDS = ['when', 'due', 'repeat', 'done', 'cancelled'] as const;
export type MetaField = (typeof META_FIELDS)[number];
export interface TaskMetadata {
  readonly when?: string; readonly due?: string; readonly repeat?: string; readonly done?: string; readonly cancelled?: string;
}
/** A save that would replace or clear a metadata field that already has a value. `to` is null when the save would clear it. */
export interface MetadataChange { readonly field: MetaField; readonly from: string; readonly to: string | null }
/** A title is applied first, then `when`, `due` and `repeat`, so a control wins over a token of the same field. */
export interface MetadataEdit {
  readonly title?: string; readonly when?: string | null; readonly due?: string | null; readonly repeat?: string | null;
}

function contentText(doc: Doc, task: Found): string {
  return doc[task.line]!.text.slice(task.mark + 3);
}

function metadataOf(content: string): TaskMetadata {
  const tokens = tokenize(content);
  const meta: { -readonly [K in MetaField]?: string } = {};
  for (const field of META_FIELDS) {
    const value = fieldOf(tokens, field)?.value;
    if (value !== undefined) meta[field] = value;
  }
  return meta;
}

/** The task on this line. A rename keeps the line and can change the title, so the id is read again from that line. */
function taskOnLine(doc: Doc, line: number): Found {
  const seen = new Map<string, number>();
  let found: Found | undefined;
  eachTask(doc, (at, mark, done, content) => {
    const occurrence = seen.get(content.title) ?? 0;
    seen.set(content.title, occurrence + 1);
    if (at !== line) return false;
    found = { id: { title: content.title, occurrence }, done, line: at, mark, content };
    return true;
  });
  if (!found) throw new Error('the task is no longer in the file.');
  return found;
}

/** Whether two repeat values are one rule. `weekly` and `1w` both mean every week, so replacing one with the other is
    not a change. A value that is not a rule is only equal to itself, which the caller already handled. */
function sameRepeat(from: string, to: string): boolean {
  return isRepeatRule(from) && isRepeatRule(to) && repeatRule(repeatChoice(from)) === repeatRule(repeatChoice(to));
}

/** Fields `before` already has that `after` would change. Clearing a set field is a change. A field that was empty is
    not, and neither is one that keeps its value or a repeat that is the same rule in another spelling. */
export function metadataOverwrites(before: TaskMetadata, after: TaskMetadata): MetadataChange[] {
  const changes: MetadataChange[] = [];
  for (const field of META_FIELDS) {
    const from = before[field];
    if (from === undefined) continue;
    const to = after[field] ?? null;
    if (to === from || (field === 'repeat' && to !== null && sameRepeat(from, to))) continue;
    changes.push({ field, from, to });
  }
  return changes;
}

/** The metadata overwrites `edit` would make. Throws what rename, setWhen, setDue or setRepeat throw. */
export function metadataEditOverwrites(doc: Doc, id: TaskId, edit: MetadataEdit): MetadataChange[] {
  const task = locate(doc, id);
  const before = metadataOf(contentText(doc, task));
  let next = doc;
  let current = id;
  if (edit.title !== undefined) {
    next = rename(next, current, edit.title);
    current = taskOnLine(next, task.line).id;
  }
  if (edit.when !== undefined) next = setWhen(next, current, edit.when);
  if (edit.due !== undefined) next = setDue(next, current, edit.due);
  if (edit.repeat !== undefined) next = setRepeat(next, current, edit.repeat);
  return metadataOverwrites(before, metadataOf(contentText(next, taskOnLine(next, task.line))));
}

/** Gives a task the words, tags and fields of the typed text. A tag the text leaves out is removed, one it keeps stays
    where it is, and the words go where the first word was. A field the text names (`when`, `due`, `repeat`, `done`,
    `cancelled`) replaces that field, or is added when the line has none; a later copy of the same key is dropped. A
    field the text does not name stays, and so do the box, the tick, the id and the space around them. Text with the
    words, tags and fields the line has returns the file as it was. Throws NO_TITLE for text with no words, or if the
    task is not in the file. Throws if the new line would end with a `^word` the old line did not end with: a reader
    would take it for the task's id. */
export function rename(doc: Doc, id: TaskId, rawTitle: string): Doc {
  const typed = cleanTitle(rawTitle);
  if (!titleOf(typed)) throw new Error(NO_TITLE);
  const task = locate(doc, id);
  const dropAt = (text: string, at: number) => { const tokens = tokenize(text); return dropToken(text, tokens, tokens[at]!); };
  const descending = (a: number, b: number) => b - a;
  const fields = fieldsTyped(typed);
  const renamed = withTask(doc, task, null, content => {
    const tokens = tokenize(content);
    const typedTags = tokenize(typed).map(token => (token.kind === 'tag' ? typed.slice(token.start, token.end) : null));
    const kept: number[] = [], gone: number[] = [];
    tokens.forEach((token, at) => {
      if (token.kind !== 'tag') return;
      const match = typedTags.indexOf(content.slice(token.start, token.end));
      if (match === -1) { gone.push(at); return; }
      typedTags[match] = null;
      kept.push(match);
    });
    const title = [...kept, ...fields.drop].sort(descending).reduce((text, at) => dropAt(text, at), typed);
    const first = tokens.findIndex(token => token.kind === 'word');
    if (title !== id.title) tokens.forEach((token, at) => { if (token.kind === 'word' && at !== first) gone.push(at); });
    const others = gone.sort(descending).reduce((text, at) => dropAt(text, at), content);
    const word = tokenize(others)[first - gone.filter(at => at < first).length]!;
    let written = title === id.title ? others : others.slice(0, word.start) + title + others.slice(word.end);
    for (const field of fields.set) written = setField(written, field.key, field.value);
    const ref = readContent(written).ref;
    if (ref !== readContent(content).ref) throw new Error(`A title cannot end with ^${ref}: the file reads a last ^${ref} as the task's id.`);
    return written;
  });
  return renamed[task.line]!.text === doc[task.line]!.text ? doc : renamed;
}

/** Gives a task the id `^ref` as its last token, unless it has an id already. Throws if the task is not in the file. */
export function setRef(doc: Doc, id: TaskId, ref: string): Doc {
  return withTask(doc, locate(doc, id), null, content => {
    const tokens = tokenize(content), last = tokens.at(-1)!;
    return last.kind === 'id' ? content : content.slice(0, last.end) + ' ^' + ref + content.slice(last.end);
  });
}

/** The last line that belongs to the task on line `at` (docs/file-format.md 5.2): the indented lines below it, with the
    blank lines between them. */
function lastLineOf(doc: Doc, at: number): number {
  let end = at;
  for (let i = at + 1; i < doc.length; i++) {
    const text = doc[i]!.text;
    if (text.trim() === '') continue;
    if (text[0] !== ' ' && text[0] !== '\t') break;
    end = i;
  }
  return end;
}

/** Where a taken task sat: `gap` lines above the task `before`, as the file without the taken one names that task. */
export interface Place { readonly before: TaskId; readonly gap: number }

/** Takes a task out of the file with the lines that belong to it. `place` lets put() return the lines to where they
    were; null when no task followed. `trashed` reads the file as Trash.md. Throws if the task is not in the file. */
export function take(doc: Doc, id: TaskId, trashed = false): { readonly doc: Doc; readonly lines: readonly Line[]; readonly place: Place | null } {
  const at = locate(doc, id, trashed).line, end = lastLineOf(doc, at);
  const first = doc[at]!, marked = at === 0 && first.text.startsWith(BOM);
  const lines = [marked ? { text: first.text.slice(1), ending: first.ending } : first, ...doc.slice(at + 1, end + 1)];
  const rest = [...doc.slice(0, at), ...doc.slice(end + 1)];
  if (marked) rest[0] = rest[0] ? { text: BOM + rest[0].text, ending: rest[0].ending } : { text: BOM, ending: '' };
  const seen = new Map<string, number>();
  let place: Place | null = null;
  eachTask(rest, (line, _mark, _done, content) => {
    const occurrence = seen.get(content.title) ?? 0;
    seen.set(content.title, occurrence + 1);
    if (line < at) return false;
    place = { before: { title: content.title, occurrence }, gap: line - at };
    return true;
  }, trashed);
  return { doc: rest, lines, place };
}

/** Puts a task's lines into the file, in the line ending the file already uses: at `place`, or at the end when
    `place` is null or its task is no longer in the file. */
export function put(doc: Doc, lines: readonly Line[], place: Place | null): Doc {
  const eol = doc.find(line => line.ending)?.ending || lines.find(line => line.ending)?.ending || '\n';
  const added = lines.map(line => ({ text: line.text, ending: eol }));
  let at = -1;
  if (place) { try { at = Math.max(0, locate(doc, place.before).line - place.gap); } catch { at = -1; } }
  if (at === -1) {
    const last = doc.at(-1);
    const head = last && !last.ending ? [...doc.slice(0, -1), { text: last.text, ending: eol }] : doc;
    return [...head, ...added];
  }
  if (at === 0 && doc[0]!.text.startsWith(BOM)) {
    added[0] = { text: BOM + added[0]!.text, ending: eol };
    return [...added, { text: doc[0]!.text.slice(1), ending: doc[0]!.ending }, ...doc.slice(1)];
  }
  return [...doc.slice(0, at), ...added, ...doc.slice(at)];
}

/** The file without its tasks and the lines that belong to them. Every other line stays, and a byte order mark stays
    first. `trashed` reads the file as Trash.md. */
export function withoutTasks(doc: Doc, trashed = false): Doc {
  const gone = new Set<number>();
  eachTask(doc, line => { for (let i = line, end = lastLineOf(doc, line); i <= end; i++) gone.add(i); return false; }, trashed);
  if (!gone.size) return doc;
  const rest = doc.filter((_line, i) => !gone.has(i));
  if (!gone.has(0) || !doc[0]!.text.startsWith(BOM)) return rest;
  return rest[0] ? [{ text: BOM + rest[0].text, ending: rest[0].ending }, ...rest.slice(1)] : [{ text: BOM, ending: '' }];
}

const BOX = '- [ ] '.length;
const withContent = (lines: readonly Line[], change: (content: string) => string): Line[] =>
  [{ text: lines[0]!.text.slice(0, BOX) + change(lines[0]!.text.slice(BOX)), ending: lines[0]!.ending }, ...lines.slice(1)];

/** A taken task's lines as Trash.md holds them: with `from:<from>` and `deleted:<today>` (docs/file-format.md 7). Each
    goes after the last token that is not an id, or before a word of the title that Trash.md would read as that field,
    so the new one is the field and the word stays in the title. */
export function toTrash(lines: readonly Line[], from: string, today: string): Line[] {
  const add = (content: string, key: FieldKey, value: string) => {
    const tokens = tokenize(content, true), clash = fieldOf(tokens, key), written = key + ':' + value;
    if (clash) return content.slice(0, clash.start) + written + ' ' + content.slice(clash.start);
    const at = tokens.filter(token => token.kind !== 'id').at(-1)!.end;
    return content.slice(0, at) + ' ' + written + content.slice(at);
  };
  const path = /[ \t"]/.test(from) ? '"' + from.replace(/(["\\])/g, '\\$1') + '"' : from;
  return withContent(lines, content => add(add(content, 'from', path), 'deleted', today));
}

/** A task's lines taken from Trash.md, without `from` and `deleted`. */
export function fromTrash(lines: readonly Line[]): Line[] {
  const drop = (content: string, key: FieldKey) => {
    const tokens = tokenize(content, true), field = fieldOf(tokens, key);
    return field ? dropToken(content, tokens, field) : content;
  };
  return withContent(lines, content => drop(drop(content, 'from'), 'deleted'));
}

/** A title as it will be written: one line, no space around it. Empty when there is nothing to write. */
export function cleanTitle(raw: string): string {
  return raw.replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

/** Adds an open task as the last line, in the line ending the file already uses. `when` is written as its `when` field
    unless the title already holds one. Throws NO_TITLE for a title with no words. */
export function append(doc: Doc, rawTitle: string, when?: string): Doc {
  const title = cleanTitle(rawTitle);
  if (!titleOf(title)) throw new Error(NO_TITLE);
  const content = when !== undefined && readContent(title).when === undefined ? setField(title, 'when', when) : title;
  const eol = doc.find(line => line.ending)?.ending || '\n';
  const last = doc.at(-1);
  const head = last && !last.ending ? [...doc.slice(0, -1), { text: last.text, ending: eol }] : doc;
  return [...head, { text: '- [ ] ' + content, ending: eol }];
}
