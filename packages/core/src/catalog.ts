// catalog.ts - areas, projects and find, read from a task folder's paths. No IO: the caller hands the tree.
// A project is any .md file other than the root Inbox, Tasks and Trash (docs/file-format.md 4). An area is a folder
// directly in the task folder. find matches words in a task line or the lines under it, and a query's #tags and fields.
import { isDate } from './dates.ts';
import { taskLine } from './commands.ts';
import { doneOf, VIEWS, viewsOf, parseAll, TITLE, type FileId, type Storage, type ViewId } from './folder.ts';
import { parse, taskBodies, typedTokens, type Task, type TypedKey } from './inbox.ts';

/** One path the folder walk found. `path` is relative, with `/`, and no leading slash. A directory has no `text`. */
export interface TreeEntry {
  readonly path: string;
  readonly kind: 'file' | 'dir';
  readonly text?: string;
}

/** A task as it is written, plus the checklist items and notes under it. */
export interface TaskBody { readonly task: Task; readonly line: string; readonly notes: string }

/** A project file: its name, where a person sees it, and the tasks in the file. */
export interface ProjectRef {
  readonly name: string;
  readonly where: string;
  readonly path: string;
  readonly tasks: readonly TaskBody[];
}

export type ProjectMatch =
  | { readonly kind: 'none' }
  | { readonly kind: 'one'; readonly project: ProjectRef }
  | { readonly kind: 'several'; readonly projects: readonly ProjectRef[]; readonly names: readonly string[] };

const ROOT_FILES: readonly { readonly id: FileId; readonly name: string }[] = [
  { id: 'inbox', name: 'Inbox.md' }, { id: 'tasks', name: 'Tasks.md' }, { id: 'trash', name: 'Trash.md' },
];
const ROOT_NAMES: ReadonlySet<string> = new Set(ROOT_FILES.map(file => file.name.toLowerCase()));
const STATUSES = ['active', 'someday', 'done', 'cancelled'] as const;
const PLAIN = /^['"[{|>&*!?#]/;

interface Matter { readonly title?: string; readonly deadline?: string; readonly status?: (typeof STATUSES)[number] }

const base = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const dirOf = (path: string) => { const slash = path.lastIndexOf('/'); return slash === -1 ? '' : path.slice(0, slash); };
const stemOf = (path: string) => base(path).replace(/\.md$/i, '');

/** The plain scalars `title`, `deadline` and `status` from a project's front matter. A quoted or nested value is skipped. */
function matter(text: string): Matter {
  const doc = parse(text);
  if (!doc.length) return {};
  const first = doc[0]!.text.replace(/^\uFEFF/, '');
  if (first.trimEnd() !== '---') return {};
  const end = doc.findIndex((line, i) => i > 0 && line.text.trimEnd() === '---');
  if (end <= 0) return {};
  const keys: Record<string, string> = {};
  for (const line of doc.slice(1, end)) {
    const match = /^([A-Za-z][A-Za-z0-9]*):[ \t]*(.*)$/.exec(line.text);
    if (!match || match[1]! in keys) continue;
    const value = match[2]!.trim();
    if (!value || PLAIN.test(value)) continue;
    keys[match[1]!] = value;
  }
  const status = STATUSES.find(one => one === keys.status);
  return {
    ...(keys.title && { title: keys.title }),
    ...(keys.deadline && isDate(keys.deadline) && { deadline: keys.deadline }),
    ...(status && { status }),
  };
}

function hasLineBreak(text: string): boolean {
  return text.includes('\n') || text.includes('\r') || text.includes('\u2028') || text.includes('\u2029');
}

/** True when `text` at `start` is `lower`, folding A-Z to a-z. `lower` is already lowercase. */
function sameLetters(text: string, start: number, lower: string): boolean {
  if (start < 0 || start + lower.length > text.length) return false;
  for (let i = 0; i < lower.length; i++) {
    let code = text.charCodeAt(start + i);
    if (code >= 65 && code <= 90) code += 32;
    if (code !== lower.charCodeAt(i)) return false;
  }
  return true;
}

function lastFolded(text: string, lower: string): number {
  let found = -1;
  for (let i = 0, last = text.length - lower.length; i <= last; i++) if (sameLetters(text, i, lower)) found = i;
  return found;
}

/** `<base> (<anything>conflicted copy<anything>).md`. The character before the phrase is required. Case is ignored. */
function dropboxOriginal(name: string): string | null {
  if (name.length < 4 || name.charCodeAt(name.length - 4) !== 41) return null;
  if (!sameLetters(name, name.length - 3, '.md')) return null;
  const head = name.slice(0, -4);
  const phrase = lastFolded(head, 'conflicted copy');
  if (phrase < 3) return null;
  const at = head.lastIndexOf(' (', phrase - 3);
  if (at === -1) return null;
  return head.slice(0, at) + '.md';
}

/** `<base>.sync-conflict-<one or more characters>.md`. The marker and `.md` are case-sensitive. */
function syncthingOriginal(name: string): string | null {
  const marker = '.sync-conflict-';
  if (!name.endsWith('.md')) return null;
  const head = name.slice(0, -3);
  let at = head.lastIndexOf(marker);
  if (at < 0) return null;
  if (head.length - at === marker.length) {
    at = at === 0 ? -1 : head.lastIndexOf(marker, at - 1);
    if (at < 0) return null;
  }
  return head.slice(0, at) + '.md';
}

/** The original a conflict-copy name points at, or null when the name is not one (docs/file-format.md 4.4). */
function conflictOriginal(name: string): string | null {
  if (hasLineBreak(name)) return null;
  const dropbox = dropboxOriginal(name);
  if (dropbox !== null) return dropbox;
  const syncthing = syncthingOriginal(name);
  if (syncthing !== null) return syncthing;
  const google = /^(.*) \(\d+\)\.md$/.exec(name);
  if (google) return google[1] + '.md';
  const icloud = /^(.*) ([2-9]|\d{2,})\.md$/.exec(name);
  if (icloud) return icloud[1] + '.md';
  return null;
}

function linesOf(text: string | undefined): string[] {
  if (!text) return [];
  return text.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
}

function withoutTrailingSlashes(line: string): string {
  let end = line.length;
  while (end > 0 && line.charAt(end - 1) === '/') end -= 1;
  return end === line.length ? line : line.slice(0, end);
}

/** Paths excluded by `.plaintask/ignore`, without comments or conflict-copy keep rules. */
export function ignoredPaths(text: string | undefined): readonly string[] {
  return linesOf(text).filter(line => !line.startsWith('!')).map(withoutTrailingSlashes);
}

/** The paths `.plaintask/ignore` leaves out, and those it keeps as projects (docs/file-format.md 9.3). */
function ignoreRules(ignore: string | undefined): { readonly skip: readonly string[]; readonly keep: ReadonlySet<string> } {
  const skip = ignoredPaths(ignore), keep: string[] = [];
  for (const line of linesOf(ignore)) {
    if (line.startsWith('!keep ')) keep.push(line.slice('!keep '.length).trim());
  }
  return { skip, keep: new Set(keep) };
}

const textIn = (entries: readonly TreeEntry[], path: string) => entries.find(entry => entry.kind === 'file' && entry.path === path)?.text;
const filePaths = (entries: readonly TreeEntry[]) => entries.filter(entry => entry.kind === 'file').map(entry => entry.path);

export const isIgnoredPath = (path: string, skip: readonly string[]) => skip.some(rule => path === rule || path.startsWith(rule + '/'));

function sorted<T extends { readonly key: string; readonly name: string }>(items: readonly T[], order: readonly string[]): T[] {
  const rank = (key: string) => { const at = order.indexOf(key); return at === -1 ? Number.POSITIVE_INFINITY : at; };
  return [...items].sort((a, b) => rank(a.key) - rank(b.key) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

interface Classified { readonly lines: readonly string[]; readonly projects: readonly ProjectRef[] }

/** The file in `paths` that `path` is a conflict copy of, or null when it is not one (docs/file-format.md 4.4). */
function originalOf(path: string, paths: ReadonlySet<string>): string | null {
  const name = conflictOriginal(base(path));
  if (!name) return null;
  const dir = dirOf(path), original = dir ? dir + '/' + name : name;
  return paths.has(original) ? original : null;
}

/** True when `path` is a conflict copy (docs/file-format.md 4.4) of a file `paths` holds. */
export function isConflictCopy(path: string, paths: ReadonlySet<string>): boolean {
  return originalOf(path, paths) !== null;
}

/** A conflict copy, and the list it is a copy of. A copy of a copy names the list, not the copy between them. */
export interface ConflictCopy { readonly path: string; readonly original: string }

/** The conflict copies among these file paths, in order of path. `ignore` is the text of `.plaintask/ignore`: a path it
    lists is not read, and one on a `!keep` line is a project. */
export function conflictCopies(paths: readonly string[], ignore: string): ConflictCopy[] {
  const { skip, keep } = ignoreRules(ignore), files = new Set(paths);
  const copied = (path: string) => (keep.has(path) ? null : originalOf(path, files));
  const copies: ConflictCopy[] = [];
  for (const path of [...files].sort()) {
    if (path.split('/').some(part => part.startsWith('.')) || isIgnoredPath(path, skip)) continue;
    let original = copied(path);
    if (original === null) continue;
    for (let next = copied(original); next !== null; next = copied(original)) original = next;
    copies.push({ path, original });
  }
  return copies;
}

/** Every conflict copy in a folder walk. */
export function conflictCopiesIn(entries: readonly TreeEntry[]): ConflictCopy[] {
  return conflictCopies(filePaths(entries), textIn(entries, '.plaintask/ignore') ?? '');
}

/** The conflict copies of Inbox.md, Tasks.md and Trash.md, the lists the views are read from. */
export async function viewConflictCopies(storage: Storage): Promise<ConflictCopy[]> {
  const root = await storage.readRoot?.();
  if (!root) return [];
  return conflictCopies(root.names, root.ignore).filter(copy => ROOT_NAMES.has(copy.original.toLowerCase()));
}

/** What the app, the CLI and the MCP server say of a conflict copy. Any name that ends in a number can be a guess
    (docs/file-format.md 4.4), so for a project it also says how to keep the file as one. */
export function conflictCopyWarning({ path, original }: ConflictCopy): string {
  const warning = path + ' looks like a conflict copy of ' + original + ', so its tasks are not shown. Move the tasks you need into ' + original + '.';
  return ROOT_NAMES.has(original.toLowerCase()) ? warning : warning + ' If it is a project, add the line "!keep ' + path + '" to .plaintask/ignore.';
}

/** The areas and projects a folder walk holds, in sidebar order, and the line `projects` prints for each. */
export function classify(entries: readonly TreeEntry[]): Classified {
  const { skip } = ignoreRules(textIn(entries, '.plaintask/ignore')), order = linesOf(textIn(entries, '.plaintask/order'));
  const copies = new Set(conflictCopiesIn(entries).map(copy => copy.path));
  const projects: { readonly key: string; readonly name: string; readonly project: ProjectRef; readonly area: string | null; readonly deadline?: string }[] = [];
  for (const entry of entries) {
    if (entry.kind !== 'file' || !entry.path.toLowerCase().endsWith('.md')) continue;
    if (isIgnoredPath(entry.path, skip) || copies.has(entry.path)) continue;
    if (!entry.path.includes('/') && ROOT_NAMES.has(entry.path.toLowerCase())) continue;
    const bits = entry.path.split('/');
    bits.pop();
    const area = bits.shift() ?? null;
    const group = bits.join('/');
    const read = matter(entry.text ?? '');
    const name = read.title || stemOf(entry.path);
    const where = [area, group, name].filter(part => part).join('/');
    projects.push({
      key: entry.path, name, area, ...(read.deadline && { deadline: read.deadline }),
      project: { name, where, path: entry.path, tasks: taskBodies(entry.text ?? '') },
    });
  }
  const areas = sorted(
    entries.filter(entry => entry.kind === 'dir' && !entry.path.includes('/') && !isIgnoredPath(entry.path, skip))
      .map(entry => ({ key: entry.path + '/', name: entry.path })),
    order,
  );
  const rootProjects = sorted(projects.filter(project => project.area === null), order);
  const lines: string[] = [];
  const ordered: ProjectRef[] = [];
  const emit = (project: (typeof projects)[number]) => {
    lines.push(project.project.where + (project.deadline ? ' deadline:' + project.deadline : ''));
    ordered.push(project.project);
  };
  for (const item of sorted([...areas.map(area => ({ key: area.key, name: area.name, area })), ...rootProjects.map(project => ({ key: project.key, name: project.name, project }))], order)) {
    if ('area' in item && item.area) {
      lines.push(item.area.name + '/');
      for (const project of sorted(projects.filter(project => project.area === item.area!.name), order)) emit(project);
    } else if ('project' in item && item.project) emit(item.project);
  }
  return { lines, projects: ordered };
}

/** The lines `projects` prints: each area, then its projects, with a deadline when the file has one. */
export function projectLines(entries: readonly TreeEntry[]): string[] {
  return [...classify(entries).lines];
}

/** Match a path, then a whole qualified name, then a whole name, then part of a name. Case is ignored. */
export function projectMatch(entries: readonly TreeEntry[], text: string): ProjectMatch {
  const wanted = text.trim().toLowerCase();
  if (!wanted) return { kind: 'none' };
  const projects = classify(entries).projects;
  const paths = projects.filter(project => project.path.toLowerCase() === wanted);
  const qualified = paths.length ? paths : projects.filter(project => project.where.toLowerCase() === wanted);
  const whole = qualified.length ? qualified : projects.filter(project => project.name.toLowerCase() === wanted);
  const found = whole.length ? whole : projects.filter(project => project.name.toLowerCase().includes(wanted));
  if (found.length > 1) {
    const names = found.map(project => found.filter(other => other.where.toLowerCase() === project.where.toLowerCase()).length > 1
      || projects.some(other => other.path.toLowerCase() === project.where.toLowerCase())
      ? project.path : project.where);
    return { kind: 'several', projects: found, names };
  }
  if (found[0]) return { kind: 'one', project: found[0] };
  return { kind: 'none' };
}

/** The open tasks of a project, in file order. */
export function openProjectTasks(project: ProjectRef): Task[] {
  return project.tasks.filter(body => !body.task.done).map(body => body.task);
}

const rootText = (entries: readonly TreeEntry[], name: string) =>
  entries.find(entry => entry.kind === 'file' && entry.path.toLowerCase() === name.toLowerCase())?.text ?? '';

interface Query { readonly words: readonly string[]; readonly tags: readonly string[]; readonly fields: readonly { readonly key: TypedKey; readonly value: string }[] }

function queryOf(text: string, today: string): Query {
  const words: string[] = [], tags: string[] = [], fields: { key: TypedKey; value: string }[] = [];
  for (const token of typedTokens(text, today)) {
    const raw = text.slice(token.start, token.end);
    if (token.kind === 'tag') tags.push(raw.slice(1).toLowerCase());
    else if (token.kind === 'field') fields.push({ key: token.key!, value: token.value! });
    else words.push(raw.toLowerCase());
  }
  return { words, tags, fields };
}

const isEmpty = (query: Query) => !query.words.length && !query.tags.length && !query.fields.length;

function fieldHolds(task: Task, key: TypedKey, value: string): boolean {
  if (key === 'when') return task.when !== undefined && (task.when === value || task.when.slice(0, 10) === value);
  return task[key] === value;
}

const matches = (body: TaskBody, query: Query) => {
  const hay = (body.line + '\n' + body.notes).toLowerCase();
  const tags = body.task.tags.map(tag => tag.toLowerCase());
  return query.words.every(word => hay.includes(word))
    && query.tags.every(tag => tags.includes(tag))
    && query.fields.every(field => fieldHolds(body.task, field.key, field.value));
};

/** A task `find` found, where a person sees it, and its view when it is in one of the app's views. */
export interface Found { readonly where: string; readonly task: Task; readonly view?: ViewId }

/** The tasks whose line or notes hold every word, that carry every `#tag`, and whose `when`, `due` and `repeat` are each
    field the query names. A `when:` or `due:` day word (today, tomorrow, mon) means its date. */
export function findTasks(entries: readonly TreeEntry[], query: string, today: string): Found[] {
  const wanted = queryOf(query, today);
  if (isEmpty(wanted)) return [];
  const texts = { inbox: rootText(entries, 'Inbox.md'), tasks: rootText(entries, 'Tasks.md'), trash: rootText(entries, 'Trash.md') };
  const docs = parseAll(texts);
  const views = viewsOf(docs, today);
  const bodies = new Map<FileId, TaskBody[]>(ROOT_FILES.map(file => [file.id, taskBodies(texts[file.id], file.id === 'trash')]));
  const bodyOf = (file: FileId, task: Task) => bodies.get(file)!.find(body => body.task.id.title === task.id.title && body.task.id.occurrence === task.id.occurrence);
  const found: Found[] = [];
  const take = (where: string, file: FileId, task: Task, view?: ViewId) => {
    const body = bodyOf(file, task);
    if (body && matches(body, wanted)) found.push({ where, task, ...(view && { view }) });
  };
  for (const view of VIEWS) for (const task of views[view]) take(TITLE[view], view === 'inbox' ? 'inbox' : view === 'trash' ? 'trash' : 'tasks', task, view);
  for (const done of doneOf(docs)) take('Completed', done.file, done.task);
  for (const project of classify(entries).projects) {
    for (const body of project.tasks) if (matches(body, wanted)) found.push({ where: project.where, task: body.task });
  }
  return found;
}

/** The lines `find` prints: `where: ` and the task line, for each task findTasks finds. */
export function findLines(entries: readonly TreeEntry[], query: string, today: string): string[] {
  return findTasks(entries, query, today).map(found => found.where + ': ' + taskLine(found.task));
}

/** Every tag on a task in the Inbox, Tasks, Trash or a project, once each, in the case first seen, sorted. */
export function tagsOf(entries: readonly TreeEntry[]): string[] {
  const seen = new Map<string, string>();
  const bodies = [
    ...ROOT_FILES.flatMap(file => taskBodies(rootText(entries, file.name), file.id === 'trash')),
    ...classify(entries).projects.flatMap(project => project.tasks),
  ];
  for (const body of bodies) for (const tag of body.task.tags) if (!seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag);
  return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}
