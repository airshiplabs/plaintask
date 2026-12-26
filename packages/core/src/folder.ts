// folder.ts - the task folder: which view each task of Inbox.md, Tasks.md and Trash.md is in, each change a person can make, and
// how a change is saved. It reaches the files only through the Storage it is given.
import { inToday, movedDay, nextDay, plannedByToday, plannedLater } from './dates.ts';
import {
  append, cleanTitle, complete as completeTask, parse, put, rename as renameTask, reopen as reopenTask, resolveTypedWhen, serialize, setClaim, setDue, setRef, setRepeat, setWhen, take,
  tasks, titleOf,
  type Doc, type Place, type Task, type TaskId,
} from './inbox.ts';
import { newRef } from './ref.ts';

/** 'inbox' is Inbox.md: the Inbox view. 'tasks' is Tasks.md: the tasks in no project that have left the Inbox. 'trash' is
    Trash.md: the deleted tasks. */
export type FileId = 'inbox' | 'tasks' | 'trash';
const FILES: readonly FileId[] = ['inbox', 'tasks', 'trash'];
/** The files whose tasks are not deleted. */
type LiveFile = Exclude<FileId, 'trash'>;
const LIVE: readonly LiveFile[] = ['inbox', 'tasks'];
export const FILE_NAME: Readonly<Record<FileId, string>> = { inbox: 'Inbox.md', tasks: 'Tasks.md', trash: 'Trash.md' };

export type ViewId = 'inbox' | 'today' | 'upcoming' | 'anytime' | 'trash';
/** A view a task can be captured into: every view but Trash. */
export type OpenView = Exclude<ViewId, 'trash'>;
export const VIEWS: readonly ViewId[] = ['inbox', 'today', 'upcoming', 'anytime', 'trash'];
export const TITLE: Readonly<Record<ViewId, string>> = { inbox: 'Inbox', today: 'Today', upcoming: 'Upcoming', anytime: 'Anytime', trash: 'Trash' };
const FILE: Readonly<Record<ViewId, FileId>> = { inbox: 'inbox', today: 'tasks', upcoming: 'tasks', anytime: 'tasks', trash: 'trash' };

/** The file that holds a view's tasks. The Inbox view is Inbox.md and Trash is Trash.md, line for line. The other views
    are computed from Tasks.md. */
export function fileOf(view: ViewId): FileId {
  return FILE[view];
}

export interface Storage {
  /** The text of Inbox.md, Tasks.md or Trash.md, '' when the folder has none yet, or null when the folder itself is gone (moved,
      renamed, deleted or unmounted). Rejects with an Error whose message is the reason it cannot be read. */
  read(file: FileId): Promise<string | null>;
  /** Replaces the text of that file. Resolves true when the folder had no such file and the write made it. Rejects with
      an Error whose message is the reason it cannot be saved. */
  write(file: FileId, text: string): Promise<boolean>;
  /** Removes that file. A file that is not there is no error. */
  remove(file: FileId): Promise<void>;
  /** Runs `body` while this folder's write lock is held. The body reads the files again after the lock is taken.
      A storage with no lock runs `body` at once: tests keep their files in memory, where nothing else writes. */
  lock?<T>(body: () => Promise<T>): Promise<T>;
  /** Every project file the format counts, or null when the folder is gone. A storage that omits this has no project files. */
  readProjects?(): Promise<readonly ProjectText[] | null>;
  /** Replaces that project file in one step. Resolves true when the write created it. */
  writeProject?(path: string, text: string): Promise<boolean>;
  /** Removes that project file. A file that is not there is no error. */
  removeProject?(path: string): Promise<void>;
  /** The names of the files beside Inbox.md, or null when the folder is gone. A storage that omits this never warns of a conflict copy. */
  readRoot?(): Promise<RootFiles | null>;
}

/** The names of the files directly in the task folder, and the text of `.plaintask/ignore`, '' when there is none. */
export interface RootFiles {
  readonly names: readonly string[];
  readonly ignore: string;
}

/** One project file: its path, where a person sees it, and its text. */
export interface ProjectText {
  readonly path: string;
  readonly where: string;
  readonly text: string;
}

export type Texts = Readonly<Record<FileId, string>>;
export type Docs = Readonly<Record<FileId, Doc>>;
/** One change to the folder. It throws, with the reason as its message, when the change cannot be made. */
export type Change = (docs: Docs) => Docs;

export const FOLDER_GONE = 'Your task folder cannot be found';
export class FolderGone extends Error {
  constructor() { super(FOLDER_GONE + '.'); }
}
/** A file that cannot be read. Its message is the reason. */
export class Unreadable extends Error {
  readonly file: FileId;
  constructor(file: FileId, why: string) { super(why); this.file = file; }
}

export function parseAll(texts: Texts): Docs {
  return { inbox: parse(texts.inbox), tasks: parse(texts.tasks), trash: parse(texts.trash) };
}

export function sameTexts(a: Texts, b: Texts): boolean {
  return FILES.every(file => a[file] === b[file]);
}

const inFile = (file: FileId, change: (doc: Doc) => Doc): Change => docs => ({ ...docs, [file]: change(docs[file]) });
const openTasks = (doc: Doc) => tasks(doc).filter(task => !task.done);
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

type Dated = { readonly when?: string; readonly due?: string };

/** The view an open task belongs to. An Inbox.md task is in the Inbox whatever its dates. A Tasks.md task is in Today
    when it is planned or due by today, in Upcoming when it is planned for a later day, and in Anytime otherwise,
    including `when:someday`. This is the one rule the views and a move toast both use. */
export function viewOf(file: LiveFile, task: Dated, today: string): OpenView {
  return file === 'inbox' ? 'inbox' : inToday(task, today) ? 'today' : plannedLater(task.when, today) ? 'upcoming' : 'anytime';
}

/** What to say when a task leaves the view on screen, or null when it stays there, so a change that leaves the task
    in view shows no toast. A later day is named: "Moved to Upcoming · Fri, Dec 12". Today, Anytime and the Inbox
    are named alone. `when:someday` is Anytime, the view the app shows it in. `file` is the file the task is in after
    the change: an Inbox task given a `when` is then in Tasks.md. */
export function movedToast(viewing: ViewId, file: LiveFile, task: Dated, today: string): string | null {
  const view = viewOf(file, task, today);
  if (view === viewing) return null;
  const day = view === 'upcoming' && task.when !== undefined && task.when !== 'someday' ? task.when.slice(0, 10) : '';
  return 'Moved to ' + TITLE[view] + (day ? ' · ' + movedDay(day, today) : '');
}

/** The open tasks by view, in file order; Upcoming is in order of day. Every open task of Inbox.md is in the Inbox,
    whatever its dates. A task of Tasks.md is in Today when it is planned or due by today, in Upcoming when it is planned
    for a later day, and in Anytime otherwise. Trash is every task of Trash.md, open or done, and in no other view: the
    day deleted last comes first, and a task with no `deleted` comes after the rest. */
export function viewsOf(docs: Docs, today: string): Record<ViewId, Task[]> {
  const views: Record<ViewId, Task[]> = { inbox: [], today: [], upcoming: [], anytime: [], trash: tasks(docs.trash, true) };
  for (const file of LIVE) for (const task of openTasks(docs[file])) views[viewOf(file, task, today)].push(task);
  views.upcoming.sort((a, b) => (a.when! < b.when! ? -1 : a.when! > b.when! ? 1 : 0));
  views.trash.sort((a, b) => ((a.deleted ?? '') > (b.deleted ?? '') ? -1 : (a.deleted ?? '') < (b.deleted ?? '') ? 1 : 0));
  return views;
}

/** The done tasks of Inbox.md and Tasks.md with the file each is in: Inbox.md first, each in file order. */
export function doneOf(docs: Docs): { readonly file: FileId; readonly task: Task }[] {
  return LIVE.flatMap(file => tasks(docs[file]).filter(task => task.done).map(task => ({ file, task })));
}

/** The text of every file, read one after the other, or null when the folder is gone. Rejects with an Unreadable
    naming the file that cannot be read. */
export async function readFiles(storage: Storage): Promise<Texts | null> {
  const texts: Record<FileId, string> = { inbox: '', tasks: '', trash: '' };
  for (const file of FILES) {
    const text = await storage.read(file).catch((e: unknown) => { throw new Unreadable(file, reason(e)); });
    if (text === null) return null;
    texts[file] = text;
  }
  return texts;
}

/** Saves one change and resolves with the text of every file as they then are. It reads the files again first, so a
    change made elsewhere since the last read is kept. Only a file the change alters is written. A move alters two: the
    file that gains the task is written first, so a write that fails part-way leaves the task in both files, never in
    neither, and the first file is then put back as it was, or removed when the save made it.
    When the storage has a lock, the read and the writes share it, and the read is the one after the lock is held.
    Rejects with FolderGone, with Unreadable, with the change's own error, or with the reason a file cannot be saved. */
export async function save(storage: Storage, change: Change): Promise<Texts> {
  const run = () => saveUnlocked(storage, change);
  return storage.lock ? storage.lock(run) : run();
}

async function saveUnlocked(storage: Storage, change: Change): Promise<Texts> {
  const fresh = await readFiles(storage);
  if (fresh === null) throw new FolderGone();
  const next = change(parseAll(fresh));
  const out: Texts = { inbox: serialize(next.inbox), tasks: serialize(next.tasks), trash: serialize(next.trash) };
  const growth = (file: FileId) => out[file].length - fresh[file].length;
  const altered = FILES.filter(file => out[file] !== fresh[file]).sort((a, b) => growth(b) - growth(a));
  const saved: { readonly file: FileId; readonly made: boolean }[] = [];
  try {
    for (const file of altered) saved.push({ file, made: await storage.write(file, out[file]) });
  } catch (e) {
    for (const { file, made } of saved) await (made ? storage.remove(file) : storage.write(file, fresh[file])).catch(() => undefined);
    throw e;
  }
  return out;
}

/** A change that may also replace project files. It throws, with the reason as its message, when the change cannot be made. */
export type BundleChange = (docs: Docs, projects: Map<string, Doc>) => { readonly docs: Docs; readonly projects: ReadonlyMap<string, Doc> };

interface Piece {
  readonly next: string;
  readonly prev: string;
  readonly growth: number;
  readonly write: (text: string) => Promise<boolean>;
  readonly remove: () => Promise<void>;
}

/** Writes each piece whose text changed, largest growth first, and puts a finished piece back when a later write fails. */
async function commitPieces(pieces: readonly Piece[]): Promise<void> {
  const altered = pieces.filter(piece => piece.next !== piece.prev).sort((a, b) => b.growth - a.growth);
  const saved: { readonly piece: Piece; readonly made: boolean }[] = [];
  try {
    for (const piece of altered) saved.push({ piece, made: await piece.write(piece.next) });
  } catch (e) {
    for (const { piece, made } of saved) await (made ? piece.remove() : piece.write(piece.prev)).catch(() => undefined);
    throw e;
  }
}

/** Saves one change to the three lists and to project files, and resolves with the text of the three lists as they then
    are. It reads again first, under the lock when the storage has one. A project file is written only when the change
    replaced its document. The file that grows is written first, as save() writes a move. Rejects with FolderGone, with
    Unreadable, with the change's own error, or with the reason a file cannot be saved. */
export async function saveBundle(storage: Storage, change: BundleChange): Promise<Texts> {
  const run = () => saveBundleUnlocked(storage, change);
  return storage.lock ? storage.lock(run) : run();
}

async function saveBundleUnlocked(storage: Storage, change: BundleChange): Promise<Texts> {
  const fresh = await readFiles(storage);
  if (fresh === null) throw new FolderGone();
  const projectTexts = storage.readProjects ? await storage.readProjects() : [];
  if (projectTexts === null) throw new FolderGone();
  const before = new Map(projectTexts.map(project => [project.path, parse(project.text)]));
  const original = new Map(projectTexts.map(project => [project.path, project.text]));
  const next = change(parseAll(fresh), new Map(before));
  const out: Texts = { inbox: serialize(next.docs.inbox), tasks: serialize(next.docs.tasks), trash: serialize(next.docs.trash) };
  const pieces: Piece[] = FILES.map(file => ({
    next: out[file], prev: fresh[file], growth: out[file].length - fresh[file].length,
    write: text => storage.write(file, text), remove: () => storage.remove(file),
  }));
  for (const [path, doc] of next.projects) {
    if (doc === before.get(path)) continue;
    const text = serialize(doc);
    const prev = original.get(path);
    if (prev === undefined) throw new Error(path + ' is not there.');
    if (text === prev) continue;
    if (!storage.writeProject || !storage.removeProject) throw new Error('Could not save ' + path + '.');
    pieces.push({
      next: text, prev, growth: text.length - prev.length,
      write: written => storage.writeProject!(path, written), remove: () => storage.removeProject!(path),
    });
  }
  await commitPieces(pieces);
  return out;
}

/** Adds an open task to a view, as the last line of that view's file. A task added to Today is planned for today, and
    one added to Upcoming for tomorrow, unless its title already says when. Every recognized `when:` leaves the title.
    The first is the day: `today`, `tomorrow`, `mon` or `monday` is written as that date, and a date, a date-time or
    `someday` stays as typed. A later one is removed. A `when:` this writer does not know stays. A task added to the
    Inbox whose title already says when is not saved in Inbox.md: it leaves for the end of Tasks.md with an id, the
    same move as giving an Inbox task a when (docs/file-format.md 6.1). A due alone does not. Throws NO_TITLE for a
    title with no words, including one made only of `when:` tokens. */
export function add(view: OpenView, title: string, today: string): Change {
  const typed = resolveTypedWhen(cleanTitle(title), today);
  const when = view === 'today' ? today : view === 'upcoming' ? nextDay(today) : undefined;
  return docs => {
    const home: LiveFile = view === 'inbox' ? 'inbox' : 'tasks';
    const drafted = { ...docs, [home]: append(docs[home], typed, when) };
    const open = openTasks(drafted[home]);
    const task = open.at(-1);
    // A line the file does not read as a new task stays where it was written. Moving on the previous task's when would take that task instead.
    if (home !== 'inbox' || open.length !== openTasks(docs.inbox).length + 1 || task?.title !== titleOf(typed) || task.when === undefined) return drafted;
    const moved = schedule('inbox', task, { when: task.when }).apply(drafted);
    return { ...moved, inbox: docs.inbox };
  };
}

/** The task add() wrote and the view it shows in. A when in the title can put it in another view, and a when on a
    new Inbox task puts it in Tasks.md. Null when the line is saved but the file's last open task is not it. */
export function added(docs: Docs, view: OpenView, title: string, today: string): { readonly view: ViewId; readonly task: Task } | null {
  const typed = resolveTypedWhen(cleanTitle(title), today);
  const words = titleOf(typed);
  if (!words) return null;
  const preset = view === 'today' ? today : view === 'upcoming' ? nextDay(today) : undefined;
  const drafted = tasks(append([], typed, preset)).at(-1);
  if (!drafted) return null;
  const file: LiveFile = view === 'inbox' && drafted.when !== undefined ? 'tasks' : view === 'inbox' ? 'inbox' : 'tasks';
  const task = openTasks(docs[file]).at(-1);
  if (!task || task.title !== drafted.title || task.when !== drafted.when || task.due !== drafted.due) return null;
  return { view: viewOf(file, task, today), task };
}

/** Completes an open task. A done task is left as it is. A repeating task's next copy is written under it with a new
    id (docs/file-format.md 5.8). */
export function complete(file: FileId, id: TaskId, today: string): Change {
  return docs => inFile(file, doc => completeTask(doc, id, today, newRef(docs)))(docs);
}

export interface Completion {
  /** Completes the task, as complete() does. */
  readonly apply: Change;
  /** Reopens it. A repeating task also gets its `repeat` back and loses the next copy `apply` wrote. Use it only after
      `apply` has run: it reads the copy's id then. */
  readonly undo: Change;
}

/** Completing an open task of `file`, as the task is now, and taking that back. */
export function completion(file: FileId, task: Task, today: string): Completion {
  let ref: string | undefined;
  const apply: Change = docs => {
    if (task.repeat !== undefined) ref = newRef(docs);
    return inFile(file, doc => completeTask(doc, task.id, today, ref))(docs);
  };
  const undo: Change = inFile(file, doc => {
    if (task.repeat === undefined) return reopenTask(doc, task.id);
    const copy = tasks(doc).find(other => other.ref === ref);
    return setRepeat(reopenTask(copy ? take(doc, copy.id).doc : doc, task.id), task.id, task.repeat);
  });
  return { apply, undo };
}

/** Setting how an open task of `file` repeats, or that it does not for null, and taking that back. A rule with named
    days may move the task's `when` and `due` (docs/file-format.md 5.9); `undo` puts the old rule, `when` and `due` back. */
export function repeatChange(file: FileId, task: Task, rule: string | null): { readonly apply: Change; readonly undo: Change } {
  return {
    apply: inFile(file, doc => setRepeat(doc, task.id, rule)),
    undo: inFile(file, doc => setDue(setWhen(setRepeat(doc, task.id, task.repeat ?? null), task.id, task.when ?? null), task.id, task.due ?? null)),
  };
}

/** Reopens a done task. An open task is left as it is. */
export function reopen(file: FileId, id: TaskId): Change {
  return inFile(file, doc => reopenTask(doc, id));
}

/** Gives a task a new title. A `when:` in the title is read as add() reads it, so `when:tomorrow` is written as that
    date. An Inbox task the new title gives a new when leaves for the end of Tasks.md, as schedule() moves it. Throws
    NO_TITLE for a title with no words. */
export function rename(file: FileId, id: TaskId, title: string, today: string): Change {
  return docs => renameTaskIn(docs, file, id, title, today).docs;
}

/** Renames a task and returns its identity in the saved file, even when another task has the same title. */
export function renameTaskIn(docs: Docs, file: FileId, id: TaskId, title: string, today: string): { readonly docs: Docs; readonly file: FileId; readonly task: Task } {
  const typed = resolveTypedWhen(cleanTitle(title), today);
  const before = tasks(docs[file]), at = before.findIndex(task => task.id.title === id.title && task.id.occurrence === id.occurrence);
  const renamed = inFile(file, doc => renameTask(doc, id, typed))(docs);
  const task = tasks(renamed[file])[at]!;
  if (file !== 'inbox' || task.done || task.when === undefined || task.when === before[at]?.when) return { docs: renamed, file, task };
  const moved = schedule('inbox', task, { when: task.when }).apply(renamed);
  return { docs: moved, file: 'tasks', task: tasks(moved.tasks).at(-1)! };
}

/** The folder with this task's claim set to `value`. A task with no id gets one, so a later merge can find it. */
export function claimOn(docs: Docs, file: FileId, id: TaskId, value: string): Docs {
  const task = tasks(docs[file], file === 'trash').find(one => one.id.title === id.title && one.id.occurrence === id.occurrence);
  const doc = task?.ref === undefined ? setRef(docs[file], id, newRef(docs)) : docs[file];
  return { ...docs, [file]: setClaim(doc, id, value) };
}

/** The folder with this task's claim removed. A task that has none is unchanged. */
export function clearClaim(docs: Docs, file: FileId, id: TaskId): Docs {
  return { ...docs, [file]: setClaim(docs[file], id, null) };
}

export interface Plan {
  /** An Inbox task moves to the end of Tasks.md with `when:<today>` and an id (docs/file-format.md 5.7), which puts it
      in Today. A Tasks.md task is planned for today, or loses its plan when `removes` is true. */
  readonly apply: Change;
  /** Takes `apply` back: an Inbox task returns to the lines it left, and each task gets its old `when`. Use it only
      after `apply` has run. */
  readonly undo: Change;
  /** True for a Tasks.md task already planned for today or earlier: `apply` takes that plan away. */
  readonly removes: boolean;
  /** The view the task is in once `apply` is saved. */
  lands(docs: Docs, today: string): ViewId;
}

/** The plan-for-today change for an open task of `file`, as the task is now. */
export function planForToday(file: FileId, task: Task, today: string): Plan {
  const removes = file !== 'inbox' && plannedByToday(task.when, today);
  let ref = task.ref, place: Place | null = null;
  const apply: Change = docs => {
    if (file !== 'inbox') return inFile('tasks', doc => setWhen(doc, task.id, removes ? null : today))(docs);
    ref ??= newRef(docs);
    const taken = take(setRef(setWhen(docs.inbox, task.id, today), task.id, ref), task.id);
    place = taken.place;
    return { ...docs, inbox: taken.doc, tasks: put(docs.tasks, taken.lines, null) };
  };
  const undo: Change = docs => {
    if (file !== 'inbox') return inFile('tasks', doc => setWhen(doc, task.id, task.when ?? null))(docs);
    const moved = tasks(docs.tasks).find(other => other.ref === ref);
    if (!moved) throw new Error('"' + task.title + '" is no longer in ' + FILE_NAME.tasks + '.');
    const taken = take(setWhen(docs.tasks, moved.id, task.when ?? null), moved.id);
    return { ...docs, inbox: put(docs.inbox, taken.lines, place), tasks: taken.doc };
  };
  const lands = (docs: Docs, day: string): ViewId => {
    const changed = file === 'inbox' ? undefined
      : openTasks(docs.tasks).find(other => other.id.title === task.id.title && other.id.occurrence === task.id.occurrence);
    return changed ? viewOf('tasks', changed, day) : 'today';
  };
  return { apply, undo, removes, lands };
}

/** A task's new `when` and `due`: a date sets the field, null removes it, and a field left out stays as it is. */
export interface Dates { readonly when?: string | null; readonly due?: string | null }

export interface Schedule {
  /** Sets the fields. An Inbox task given a `when` also moves to the end of Tasks.md with an id (docs/file-format.md 6.1),
      as planning it for today does; an Inbox task given only a `due` stays in the Inbox. */
  readonly apply: Change;
  /** Takes `apply` back: a moved task returns to the lines it left, and the task gets its old `when` and `due`. Use it
      only after `apply` has run. */
  readonly undo: Change;
  /** The view the task is in once `apply` is saved. */
  lands(docs: Docs, today: string): ViewId;
}

/** Setting the `when` and `due` of an open task of `file`, as the task is now. */
export function schedule(file: FileId, task: Task, dates: Dates): Schedule {
  const moves = file === 'inbox' && typeof dates.when === 'string';
  const set = (doc: Doc, id: TaskId, next: Dates): Doc => {
    const timed = next.when === undefined ? doc : setWhen(doc, id, next.when);
    return next.due === undefined ? timed : setDue(timed, id, next.due);
  };
  const old: Dates = { when: task.when ?? null, due: task.due ?? null };
  let ref = task.ref, place: Place | null = null;
  const apply: Change = docs => {
    if (!moves) return inFile(file, doc => set(doc, task.id, dates))(docs);
    ref ??= newRef(docs);
    const taken = take(setRef(set(docs.inbox, task.id, dates), task.id, ref), task.id);
    place = taken.place;
    return { ...docs, inbox: taken.doc, tasks: put(docs.tasks, taken.lines, null) };
  };
  const undo: Change = docs => {
    if (!moves) return inFile(file, doc => set(doc, task.id, old))(docs);
    const moved = tasks(docs.tasks).find(other => other.ref === ref);
    if (!moved) throw new Error('"' + task.title + '" is no longer in ' + FILE_NAME.tasks + '.');
    const taken = take(set(docs.tasks, moved.id, old), moved.id);
    return { ...docs, inbox: put(docs.inbox, taken.lines, place), tasks: taken.doc };
  };
  const lands = (docs: Docs, day: string): ViewId => {
    const home: LiveFile = moves || file === 'tasks' ? 'tasks' : 'inbox';
    const changed = moves ? openTasks(docs.tasks).find(other => other.ref === ref)
      : openTasks(docs[home]).find(other => other.id.title === task.id.title && other.id.occurrence === task.id.occurrence);
    return changed ? viewOf(home, changed, day) : home === 'inbox' ? 'inbox' : 'anytime';
  };
  return { apply, undo, lands };
}

export type { Deletion } from './trash.ts';
export { emptyTrash, restore, trash } from './trash.ts';
