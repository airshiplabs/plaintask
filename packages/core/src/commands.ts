// commands.ts - each job the CLI and the MCP server do, by the one rule for naming a task (docs/cli-principles/complexity.md 8).
// Each returns what happened, in the app's words; the caller says it, and says what to do when nothing could be done.
import { agentId, claimLive, formatClaim, hybridClock, LEASE_MS, parseClaim, RENEW_WITHIN_MS, type HybridClock } from './claim.ts';
import { isDate, isRepeatRule, plannedByToday, repeatLabel, shortDate } from './dates.ts';
import {
  add as addChange, added, claimOn, clearClaim, complete, doneOf, emptyTrash as emptyTrashChange, fileOf, FolderGone, viewsOf, VIEWS, parseAll, planForToday, readFiles,
  rename, reopen, repeatChange, restore, sameTexts, save, saveBundle, schedule, TITLE, trash,
  type BundleChange, type Change, type Docs, type FileId, type ProjectText, type ViewId, type OpenView, type Storage, type Texts,
} from './folder.ts';
import {
  cleanTitle, complete as completeTask, fromTrash, parse, put, rename as renameTask, reopen as reopenTask, resolveTypedWhen, serialize, setClaim, setDue, setRef, setRepeat, setWhen, take, tasks, titleOf, toTrash, type Doc, type Task, type TaskId,
} from './inbox.ts';
import { newRef } from './ref.ts';

export type Action = 'done' | 'reopen' | 'rename' | 'plan' | 'unplan' | 'when' | 'due' | 'repeat' | 'delete' | 'restore' | 'claim' | 'release';
export const ACTIONS: readonly Action[] = ['done', 'reopen', 'rename', 'plan', 'unplan', 'when', 'due', 'repeat', 'delete', 'restore', 'claim', 'release'];

/** The words `when`, `due` and `repeat` take, said the same way by CLI help, MCP and each refusal. */
export const VALUE_WORDS = {
  when: 'YYYY-MM-DD, or none to remove it',
  due: 'YYYY-MM-DD, or none to remove it',
  repeat: 'daily, weekly, monthly, yearly, 2w, weekly@mon,thu, monthly@1,lastfri, yearly@may-25, weekly/until-2027-06-30, daily/5x or after-10d, or never to stop',
} as const;

/** The value a `when`, `due` or `repeat` word sets, null to remove it, or why the word is refused. The CLI and MCP both
    read the word here, so a new word is added once and both accept it (tests/repo-rules.test.mjs). */
export function valueOf(action: keyof typeof VALUE_WORDS, word: string): { value: string | null } | { refused: string } {
  if (action === 'repeat') {
    if (word === 'never') return { value: null };
    return isRepeatRule(word) ? { value: word } : { refused: '"' + word + '" is not a repeat rule. Use one such as ' + VALUE_WORDS.repeat + '.' };
  }
  if (word === 'none') return { value: null };
  return isDate(word) ? { value: word } : { refused: '"' + word + '" is not a date. Use YYYY-MM-DD, such as 2027-01-15, or none to remove it.' };
}

/** What setting a task's `when` or `due` says, before the task's title: `Planned for Thu 10 Dec: `, `Due Fri 1 Jan 2027: `,
    and for null `Plan removed: ` or `Due date removed: `. */
export function scheduledLine(field: 'when' | 'due', date: string | null, today: string): string {
  if (field === 'when') return date === null ? 'Plan removed: ' : 'Planned for ' + shortDate(date, today) + ': ';
  return date === null ? 'Due date removed: ' : 'Due ' + shortDate(date, today) + ': ';
}
/** Where an action looks for the task it takes: open tasks, completed ones, the Trash, or the tasks planned for today. */
export type Among = 'open' | 'completed' | 'trash' | 'planned';

/** A task the text named, and where a person sees it: a view's title, or `Completed`. */
export interface Match { readonly where: string; readonly title: string }

/** `done`: the line to say, such as `Completed: Call the tiler`, the same when nothing needed to change.
    `several`: the text names tasks with different titles, and nothing was written.
    `none`: no task the action could take matches; `among` is where it looked.
    `held`: claim or release lost, because another agent holds a live claim. Nothing of ours was left in the file.
    `kept`: restore left the task in the Trash, because the project file it came from is gone. */
export type Outcome =
  | { readonly kind: 'done'; readonly line: string }
  | { readonly kind: 'several'; readonly matches: readonly Match[] }
  | { readonly kind: 'none'; readonly among: Among }
  | { readonly kind: 'held'; readonly title: string; readonly holder: string }
  | { readonly kind: 'kept'; readonly title: string; readonly path: string };

/** One sync round. `merge` is given the texts just written and returns the texts to trust, claim fields already merged. */
export interface ClaimSync { merge(local: Texts): Texts | Promise<Texts> }

/** Who is claiming, and the clock the new stamp comes from. Tests pass these; a command fills in the rest. */
export interface ClaimOptions {
  readonly agent?: string;
  readonly nowMs?: number;
  readonly clock?: HybridClock;
  readonly sync?: ClaimSync;
}

interface Found extends Match { readonly file: FileId | null; readonly project: string | null; readonly task: Task }

const found = (file: FileId, task: Task, where: string): Found => ({ file, project: null, task, where, title: task.title });

interface ProjectFile { readonly path: string; readonly where: string; readonly doc: Doc }
interface Loaded { readonly docs: Docs; readonly projects: readonly ProjectFile[] }

type Edit = BundleChange;

const listEdit = (change: Change): Edit => (docs, projects) => ({ docs: change(docs), projects });

function projectDoc(projects: ReadonlyMap<string, Doc>, path: string): Doc {
  const doc = projects.get(path);
  if (!doc) throw new Error(path + ' is not there.');
  return doc;
}

function refsOf(projects: ReadonlyMap<string, Doc>): string[] {
  const refs: string[] = [];
  for (const doc of projects.values()) for (const task of tasks(doc)) if (task.ref !== undefined) refs.push(task.ref);
  return refs;
}

function projectEdit(path: string, change: (doc: Doc) => Doc): Edit {
  return (docs, projects) => {
    const next = new Map(projects);
    next.set(path, change(projectDoc(projects, path)));
    return { docs, projects: next };
  };
}

const ROOT_LISTS = new Set(['inbox.md', 'tasks.md', 'trash.md']);

/** True when `from` names a project file: a path ending in `.md` that is not Inbox, Tasks or Trash at the root. */
function projectFrom(from: string): boolean {
  if (!from.toLowerCase().endsWith('.md')) return false;
  const base = from.slice(from.lastIndexOf('/') + 1).toLowerCase();
  return from.includes('/') || !ROOT_LISTS.has(base);
}

function projectAt(projects: readonly ProjectFile[], from: string): string | null {
  const exact = projects.find(project => project.path === from);
  if (exact) return exact.path;
  const folded = projects.filter(project => project.path.toLowerCase() === from.toLowerCase());
  return folded.length === 1 ? folded[0]!.path : null;
}

function openIn(docs: Docs, today: string): Found[] {
  const views = viewsOf(docs, today);
  return VIEWS.filter(view => view !== 'trash').flatMap(view => views[view].map(task => found(fileOf(view), task, TITLE[view])));
}
const trashedIn = (docs: Docs, today: string): Found[] => viewsOf(docs, today).trash.map(task => found('trash', task, TITLE.trash));
function completedIn(loaded: Loaded): Found[] {
  return [...doneOf(loaded.docs).map(done => found(done.file, done.task, 'Completed')), ...projectTasks(loaded, true)];
}

/** The tasks `text` names: those whose whole title is the text, else those whose title contains it. Case is ignored. */
function named<T extends { readonly task: Task }>(tasks: readonly T[], text: string): T[] {
  const wanted = text.trim().toLowerCase();
  const whole = tasks.filter(one => one.task.title.toLowerCase() === wanted);
  return whole.length ? whole : tasks.filter(one => one.task.title.toLowerCase().includes(wanted));
}

/** The tasks `text` names among those the action would change and those it already holds, split back into the two. The
    whole-title rule looks at both, so once `Learn Italian` is done, doing it again names it, not `Learn Italian verbs`
    (docs/cli-principles/complexity.md 8 and 9). */
function byName(pending: readonly Found[], settled: readonly Found[], text: string): { pending: Found[]; settled: Found[] } {
  const all = named([...pending, ...settled], text);
  return { pending: all.filter(one => pending.includes(one)), settled: all.filter(one => settled.includes(one)) };
}

const matches = (several: readonly Found[]): Outcome => ({ kind: 'several', matches: several.map(({ where, title }) => ({ where, title })) });

interface Step {
  readonly pending: readonly Found[];
  readonly settled: readonly Found[];
  readonly change: (one: Found) => Edit;
  readonly said: string;
  readonly among: Among;
}

/** Changes the one pending task. With none pending, a settled task gets the same line and nothing is written, so doing
    a job twice is the same as doing it once (docs/cli-principles/complexity.md 9). */
async function act(storage: Storage, step: Step): Promise<Outcome> {
  const { pending, settled } = step;
  if (pending.length > 1) return matches(pending);
  if (pending[0]) {
    await saveBundle(storage, step.change(pending[0]));
    return { kind: 'done', line: step.said + pending[0].task.title };
  }
  if (new Set(settled.map(one => one.task.title)).size > 1) return matches(settled);
  if (settled[0]) return { kind: 'done', line: step.said + settled[0].task.title };
  return { kind: 'none', among: step.among };
}

async function docsOf(storage: Storage): Promise<Docs> {
  return (await load(storage)).docs;
}

async function load(storage: Storage): Promise<Loaded> {
  const texts = await readFiles(storage);
  if (texts === null) throw new FolderGone();
  const files: readonly ProjectText[] | null = storage.readProjects ? await storage.readProjects() : [];
  if (files === null) throw new FolderGone();
  return { docs: parseAll(texts), projects: files.map(file => ({ path: file.path, where: file.where, doc: parse(file.text) })) };
}

function projectTasks(loaded: Loaded, done: boolean): Found[] {
  const foundTasks: Found[] = [];
  for (const project of loaded.projects) {
    for (const task of tasks(project.doc)) {
      if (task.done !== done) continue;
      foundTasks.push({ file: null, project: project.path, task, where: project.where, title: task.title });
    }
  }
  return foundTasks;
}

function allOpen(loaded: Loaded, today: string): Found[] {
  return [...openIn(loaded.docs, today), ...projectTasks(loaded, false)];
}

function asLoaded(docs: Docs, projects: ReadonlyMap<string, Doc>): Loaded {
  return { docs, projects: [...projects.entries()].map(([path, doc]) => ({ path, where: path, doc })) };
}

/** The tasks of a view, as viewsOf() orders them. Rejects with FolderGone when the folder is gone. */
export async function viewTasks(storage: Storage, view: ViewId, today: string): Promise<Task[]> {
  return viewsOf(await docsOf(storage), today)[view];
}

/** A task as one line, its fields and tags written as in the file: `- Call the tiler when:2026-12-01 #home`. */
export function taskLine(task: Task): string {
  return '- ' + task.title + (task.when === undefined ? '' : ' when:' + task.when) + (task.due === undefined ? '' : ' due:' + task.due)
    + (task.repeat === undefined ? '' : ' repeat:' + task.repeat) + (task.claimed === undefined ? '' : ' claimed:' + task.claimed)
    + (task.deleted === undefined ? '' : ' deleted:' + task.deleted) + task.tags.map(tag => ' #' + tag).join('');
}

/** Adds a task and resolves with the line to say, such as `Added to Today: Pay rent`, naming the view the task shows in.
    Rejects with NO_TITLE for a title with no words, and when the line would be saved but not read as a task. */
export async function addTask(storage: Storage, view: OpenView, title: string, today: string): Promise<string> {
  const write = addChange(view, title, today);
  let landed: ReturnType<typeof added> = null;
  await save(storage, docs => {
    const next = write(docs);
    landed = added(next, view, title, today);
    if (!landed) throw new Error('"' + cleanTitle(title) + '" would be saved but not read as a task. Use a title of plain words on one line.');
    return next;
  });
  return 'Added to ' + TITLE[landed!.view] + ': ' + landed!.task.title;
}

/** Empties the Trash. Nothing brings its tasks back. */
export async function emptyTrashIn(storage: Storage): Promise<string> {
  await save(storage, emptyTrashChange());
  return 'Trash is empty';
}

const textsOf = (docs: Docs): Texts => ({ inbox: serialize(docs.inbox), tasks: serialize(docs.tasks), trash: serialize(docs.trash) });

function oneOpen(loaded: Loaded, text: string, today: string): { readonly kind: 'one'; readonly one: Found } | Outcome {
  const foundTasks = named(allOpen(loaded, today), text);
  if (foundTasks.length > 1) return matches(foundTasks);
  if (!foundTasks[0]) return { kind: 'none', among: 'open' };
  return { kind: 'one', one: foundTasks[0] };
}

/** Moves `clock` past every claim in the folder, so the next stamp is after the stamps this read saw. */
function absorb(clock: HybridClock, docs: Docs, projects: ReadonlyMap<string, Doc>): void {
  for (const file of ['inbox', 'tasks', 'trash'] as const) {
    for (const task of tasks(docs[file], file === 'trash')) {
      const claim = parseClaim(task.claimed);
      if (claim) clock.observe(claim);
    }
  }
  for (const doc of projects.values()) {
    for (const task of tasks(doc)) {
      const claim = parseClaim(task.claimed);
      if (claim) clock.observe(claim);
    }
  }
}

function claimProject(docs: Docs, projects: Map<string, Doc>, path: string, id: TaskId, value: string | null): Map<string, Doc> {
  const doc = projectDoc(projects, path);
  const task = tasks(doc).find(one => one.id.title === id.title && one.id.occurrence === id.occurrence);
  if (!task) throw new Error('"' + id.title + '" is no longer in ' + path + '.');
  const ready = value !== null && task.ref === undefined ? setRef(doc, id, newRef(docs, refsOf(projects))) : doc;
  const next = new Map(projects);
  next.set(path, setClaim(ready, id, value));
  return next;
}

/** Writes the claim or takes it off, from the files as they are under the lock. A task someone else holds is left as it is. */
function applyClaim(docs: Docs, projects: Map<string, Doc>, action: 'claim' | 'release', text: string, today: string, agent: string, now: () => number, clock: HybridClock): { readonly docs: Docs; readonly projects: Map<string, Doc> } {
  const nowMs = now();
  absorb(clock, docs, projects);
  const namedOne = oneOpen(asLoaded(docs, projects), text, today);
  if (namedOne.kind !== 'one') return { docs, projects };
  const { one } = namedOne;
  const claim = parseClaim(one.task.claimed);
  const live = claim !== null && claimLive(claim, nowMs);
  if (one.project) {
    if (action === 'release') return live && claim.agent === agent ? { docs, projects: claimProject(docs, projects, one.project, one.task.id, null) } : { docs, projects };
    if (live && claim.agent !== agent) return { docs, projects };
    if (live && claim.expires - nowMs > RENEW_WITHIN_MS) return { docs, projects };
    const stamp = live ? { ms: claim.ms, counter: claim.counter } : clock.tick(nowMs);
    const value = formatClaim({ agent, ms: stamp.ms, counter: stamp.counter, expires: nowMs + LEASE_MS });
    return { docs, projects: claimProject(docs, projects, one.project, one.task.id, value) };
  }
  if (action === 'release') return { docs: live && claim.agent === agent ? clearClaim(docs, one.file!, one.task.id) : docs, projects };
  if (live && claim.agent !== agent) return { docs, projects };
  if (live && claim.expires - nowMs > RENEW_WITHIN_MS) return { docs, projects };
  const stamp = live ? { ms: claim.ms, counter: claim.counter } : clock.tick(nowMs);
  return { docs: claimOn(docs, one.file!, one.task.id, formatClaim({ agent, ms: stamp.ms, counter: stamp.counter, expires: nowMs + LEASE_MS })), projects };
}

function afterClaim(action: 'claim' | 'release', one: Found, agent: string, now: () => number): Outcome {
  const nowMs = now();
  const claim = parseClaim(one.task.claimed);
  const live = claim !== null && claimLive(claim, nowMs);
  if (action === 'release') {
    if (live && claim.agent !== agent) return { kind: 'held', title: one.task.title, holder: claim.agent };
    return { kind: 'done', line: 'Released: ' + one.task.title };
  }
  if (live && claim.agent === agent) return { kind: 'done', line: 'Claimed: ' + one.task.title };
  if (live) return { kind: 'held', title: one.task.title, holder: claim.agent };
  return { kind: 'none', among: 'open' };
}

/** Claims or releases, then syncs and reads the task again. The line says what the re-read found. */
async function settleClaim(storage: Storage, action: 'claim' | 'release', text: string, today: string, options: ClaimOptions): Promise<Outcome> {
  const agent = agentId(options.agent ?? 'cli');
  // A frozen `nowMs` is for tests. A command reads the clock at each check, under the lock and again after it,
  // so a claim written a few milliseconds later is not treated as already over.
  const now = () => options.nowMs ?? Date.now();
  const clock = options.clock ?? hybridClock();
  const before = oneOpen(await load(storage), text, today);
  if (before.kind !== 'one') return before;
  await saveBundle(storage, (docs, projects) => applyClaim(docs, projects, action, text, today, agent, now, clock));
  if (options.sync) {
    const current = await readFiles(storage);
    if (current === null) throw new FolderGone();
    const merged = await options.sync.merge(current);
    if (!sameTexts(merged, current)) {
      const basis = current;
      await save(storage, fresh => sameTexts(textsOf(fresh), basis) ? parseAll(merged) : fresh);
    }
  }
  const after = oneOpen(await load(storage), text, today);
  return after.kind === 'one' ? afterClaim(action, after.one, agent, now) : after;
}

/** Does `action` to the task `text` names. `value` is the new title for rename, which must have words (titleOf), the
    rule for repeat, which must pass isRepeatRule, or null to stop it repeating, and the day for when and due, which must
    pass isDate, or null to remove it. `options` is who claims, for claim and release. Rejects with FolderGone when the folder
    is gone. */
export async function changeTask(storage: Storage, action: Action, text: string, today: string, value: string | null = null, options?: ClaimOptions): Promise<Outcome> {
  if (action === 'claim' || action === 'release') return settleClaim(storage, action, text, today, options ?? {});
  const loaded = await load(storage);
  const docs = loaded.docs;
  const open = allOpen(loaded, today);
  if (action === 'delete') return act(storage, {
    ...byName(open, trashedIn(docs, today), text), said: 'Moved to Trash: ',
    change: one => deleteEdit(one, today), among: 'open',
  });
  if (action === 'restore') {
    const namedTasks = byName(trashedIn(docs, today), open, text);
    const only = namedTasks.pending.length === 1 ? namedTasks.pending[0] : undefined;
    const from = only?.task.from;
    if (only && from && projectFrom(from) && !projectAt(loaded.projects, from)) return { kind: 'kept', title: only.task.title, path: from };
    return act(storage, { ...namedTasks, said: 'Restored: ', change: one => restoreEdit(one, loaded), among: 'trash' });
  }
  if (action === 'done') return act(storage, {
    ...byName(open, completedIn(loaded), text), said: 'Completed: ',
    change: one => doneEdit(one, today), among: 'open',
  });
  if (action === 'reopen') return act(storage, {
    ...byName(completedIn(loaded), open, text), said: 'Reopened: ',
    change: one => one.project ? projectEdit(one.project, doc => reopenTask(doc, one.task.id)) : listEdit(reopen(one.file!, one.task.id)), among: 'completed',
  });
  if (action === 'rename') {
    const typed = resolveTypedWhen(cleanTitle(value ?? ''), today);
    const title = titleOf(typed);
    const outcome = await act(storage, {
      pending: named(open, text), settled: open.filter(one => one.task.title === title), said: 'Renamed: ',
      change: one => one.project ? projectEdit(one.project, doc => renameTask(doc, one.task.id, typed)) : listEdit(rename(one.file!, one.task.id, value ?? '', today)), among: 'open',
    });
    return outcome.kind === 'done' ? { kind: 'done', line: 'Renamed: ' + title } : outcome;
  }
  if (action === 'repeat') {
    const repeatsSo = (one: Found) => (one.task.repeat ?? null) === value;
    return act(storage, {
      ...byName(open.filter(one => !repeatsSo(one)), open.filter(repeatsSo), text),
      said: value === null ? 'Stopped repeating: ' : 'Repeats ' + repeatLabel(value).replace(/^[A-Z]/, c => c.toLowerCase()) + ': ',
      change: one => one.project ? projectEdit(one.project, doc => setRepeat(doc, one.task.id, value)) : listEdit(repeatChange(one.file!, one.task, value).apply), among: 'open',
    });
  }
  if (action === 'when' || action === 'due') {
    const setSo = (one: Found) => (one.task[action] ?? null) === value;
    return act(storage, {
      ...byName(open.filter(one => !setSo(one)), open.filter(setSo), text),
      said: scheduledLine(action, value, today),
      change: one => one.project
        ? projectEdit(one.project, doc => (action === 'when' ? setWhen(doc, one.task.id, value) : setDue(doc, one.task.id, value)))
        : listEdit(schedule(one.file!, one.task, { [action]: value }).apply),
      among: 'open',
    });
  }
  const plans = open.map(one => planStep(one, today));
  const changeOf = (one: Found) => plans.find(entry => entry.one === one)!.change;
  const plannedToday = plans.filter(entry => entry.removes).map(entry => entry.one);
  const waiting = plans.filter(entry => !entry.removes).map(entry => entry.one);
  if (action === 'plan') return act(storage, {
    ...byName(waiting, plannedToday, text), said: 'Planned for today: ', change: changeOf, among: 'open',
  });
  return act(storage, {
    ...byName(plannedToday, plans.filter(entry => !entry.removes && (entry.one.file === 'tasks' || entry.one.project !== null)).map(entry => entry.one), text),
    said: 'Plan removed: ', change: changeOf, among: 'planned',
  });
}

function planStep(one: Found, today: string): { readonly one: Found; readonly removes: boolean; readonly change: Edit } {
  if (one.project) {
    const removes = plannedByToday(one.task.when, today);
    return { one, removes, change: projectEdit(one.project, doc => setWhen(doc, one.task.id, removes ? null : today)) };
  }
  const plan = planForToday(one.file!, one.task, today);
  return { one, removes: plan.removes, change: listEdit(plan.apply) };
}

function doneEdit(one: Found, today: string): Edit {
  if (!one.project) return listEdit(complete(one.file!, one.task.id, today));
  return (docs, projects) => {
    const ref = one.task.repeat !== undefined ? newRef(docs, refsOf(projects)) : undefined;
    const next = new Map(projects);
    next.set(one.project!, completeTask(projectDoc(projects, one.project!), one.task.id, today, ref));
    return { docs, projects: next };
  };
}

function deleteEdit(one: Found, today: string): Edit {
  if (!one.project) return listEdit(trash(one.file!, one.task, today).apply);
  return (docs, projects) => {
    const doc = projectDoc(projects, one.project!);
    const ref = one.task.ref ?? newRef(docs, refsOf(projects));
    const taken = take(one.task.ref === undefined ? setRef(doc, one.task.id, ref) : doc, one.task.id);
    const next = new Map(projects);
    next.set(one.project!, taken.doc);
    return { docs: { ...docs, trash: put(docs.trash, toTrash(taken.lines, one.project!, today), null) }, projects: next };
  };
}

function restoreEdit(one: Found, loaded: Loaded): Edit {
  const from = one.task.from;
  const path = from && projectFrom(from) ? projectAt(loaded.projects, from) : null;
  if (!path) return listEdit(restore(one.task));
  return (docs, projects) => {
    const home = projects.get(path);
    if (!home) throw new Error(path + ' is not there, so "' + one.task.title + '" stays in the Trash.');
    const taken = take(docs.trash, one.task.id, true);
    const next = new Map(projects);
    next.set(path, put(home, fromTrash(taken.lines), null));
    return { docs: { ...docs, trash: taken.doc }, projects: next };
  };
}
