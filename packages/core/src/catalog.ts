// catalog.ts - areas, projects and find, read from a task folder's paths. No IO: the caller hands the tree.
// A project is any .md file other than the root Inbox, Tasks and Trash (docs/file-format.md 4). An area is a folder
// directly in the task folder. find matches words in a task line or the lines under it.
import { isDate } from './dates.ts';
import { taskLine } from './commands.ts';
import { doneOf, LISTS, listsOf, parseAll, TITLE, type FileId } from './folder.ts';
import { parse, taskBodies, type Task } from './inbox.ts';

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
  | { readonly kind: 'several'; readonly projects: readonly ProjectRef[] };

const ROOT_FILES: readonly { readonly id: FileId; readonly name: string }[] = [
  { id: 'inbox', name: 'Inbox.md' }, { id: 'tasks', name: 'Tasks.md' }, { id: 'trash', name: 'Trash.md' },
];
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

/** The original a conflict-copy name points at, or null when the name is not one (docs/file-format.md 4.4). */
function conflictOriginal(name: string): string | null {
  const dropbox = /^(.*) \(.+conflicted copy.*\)\.md$/i.exec(name);
  if (dropbox) return dropbox[1] + '.md';
  const syncthing = /^(.*)\.sync-conflict-.+\.md$/.exec(name);
  if (syncthing) return syncthing[1] + '.md';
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

function rulesOf(entries: readonly TreeEntry[]): { readonly skip: readonly string[]; readonly keep: ReadonlySet<string>; readonly order: readonly string[] } {
  const file = (path: string) => entries.find(entry => entry.kind === 'file' && entry.path === path)?.text;
  const skip: string[] = [], keep: string[] = [];
  for (const line of linesOf(file('.plaintask/ignore'))) {
    if (line.startsWith('!keep ')) { keep.push(line.slice('!keep '.length).trim()); continue; }
    if (line.startsWith('!')) continue;
    skip.push(line.replace(/\/+$/, ''));
  }
  return { skip, keep: new Set(keep), order: linesOf(file('.plaintask/order')) };
}

const covered = (path: string, skip: readonly string[]) => skip.some(rule => path === rule || path.startsWith(rule + '/'));

function sorted<T extends { readonly key: string; readonly name: string }>(items: readonly T[], order: readonly string[]): T[] {
  const rank = (key: string) => { const at = order.indexOf(key); return at === -1 ? Number.POSITIVE_INFINITY : at; };
  return [...items].sort((a, b) => rank(a.key) - rank(b.key) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

interface Classified { readonly lines: readonly string[]; readonly projects: readonly ProjectRef[] }

/** The areas and projects a folder walk holds, in sidebar order, and the line `projects` prints for each. */
export function classify(entries: readonly TreeEntry[]): Classified {
  const { skip, keep, order } = rulesOf(entries);
  const files = new Set(entries.filter(entry => entry.kind === 'file').map(entry => entry.path));
  const conflict = (path: string) => {
    if (keep.has(path)) return false;
    const original = conflictOriginal(base(path));
    if (!original) return false;
    const dir = dirOf(path);
    return files.has(dir ? dir + '/' + original : original);
  };
  const root = new Set(ROOT_FILES.map(file => file.name.toLowerCase()));
  const projects: { readonly key: string; readonly name: string; readonly project: ProjectRef; readonly area: string | null; readonly deadline?: string }[] = [];
  for (const entry of entries) {
    if (entry.kind !== 'file' || !entry.path.toLowerCase().endsWith('.md')) continue;
    if (covered(entry.path, skip) || conflict(entry.path)) continue;
    if (!entry.path.includes('/') && root.has(base(entry.path).toLowerCase())) continue;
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
    entries.filter(entry => entry.kind === 'dir' && !entry.path.includes('/') && !covered(entry.path, skip))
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

/** The project `text` names: a whole name wins over one that only contains it. Case is ignored. */
export function projectMatch(entries: readonly TreeEntry[], text: string): ProjectMatch {
  const wanted = text.trim().toLowerCase();
  if (!wanted) return { kind: 'none' };
  const projects = classify(entries).projects;
  const whole = projects.filter(project => project.name.toLowerCase() === wanted);
  const found = whole.length ? whole : projects.filter(project => project.name.toLowerCase().includes(wanted));
  if (found.length > 1) return { kind: 'several', projects: found };
  if (found[0]) return { kind: 'one', project: found[0] };
  return { kind: 'none' };
}

/** The open tasks of a project, in file order. */
export function openProjectTasks(project: ProjectRef): Task[] {
  return project.tasks.filter(body => !body.task.done).map(body => body.task);
}

const rootText = (entries: readonly TreeEntry[], name: string) =>
  entries.find(entry => entry.kind === 'file' && entry.path.toLowerCase() === name.toLowerCase())?.text ?? '';

const wordsOf = (words: string) => words.trim().toLowerCase().split(/\s+/).filter(Boolean);
const matches = (body: TaskBody, words: readonly string[]) => {
  const hay = (body.line + '\n' + body.notes).toLowerCase();
  return words.every(word => hay.includes(word));
};

/** The lines `find` prints: `where: ` and the task line, for each task whose line or notes hold every word. */
export function findLines(entries: readonly TreeEntry[], words: string, today: string): string[] {
  const wanted = wordsOf(words);
  if (!wanted.length) return [];
  const texts = { inbox: rootText(entries, 'Inbox.md'), tasks: rootText(entries, 'Tasks.md'), trash: rootText(entries, 'Trash.md') };
  const docs = parseAll(texts);
  const lists = listsOf(docs, today);
  const bodies = new Map<FileId, TaskBody[]>(ROOT_FILES.map(file => [file.id, taskBodies(texts[file.id], file.id === 'trash')]));
  const bodyOf = (file: FileId, task: Task) => bodies.get(file)!.find(body => body.task.id.title === task.id.title && body.task.id.occurrence === task.id.occurrence);
  const lines: string[] = [];
  const take = (where: string, file: FileId, task: Task) => {
    const body = bodyOf(file, task);
    if (body && matches(body, wanted)) lines.push(where + ': ' + taskLine(task));
  };
  for (const list of LISTS) for (const task of lists[list]) take(TITLE[list], list === 'inbox' ? 'inbox' : list === 'trash' ? 'trash' : 'tasks', task);
  for (const done of doneOf(docs)) take('Completed', done.file, done.task);
  for (const project of classify(entries).projects) {
    for (const body of project.tasks) if (matches(body, wanted)) lines.push(project.where + ': ' + taskLine(body.task));
  }
  return lines;
}
