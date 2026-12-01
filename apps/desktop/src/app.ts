// It knows nothing of Tauri: everything outside the page comes through the Backend it is mounted with.
import { dueLabel, dueSoon, inToday, localDate, nextDay, plannedByToday, plannedLater, shortDate, untilMidnight, whenLabel } from './dates.ts';
import { append, cleanTitle, complete as completeTask, NO_TITLE, parse, put, rename, reopen, serialize, setRef, setWhen, take, tasks, titleOf, type Doc, type Place, type Task, type TaskId } from './inbox.ts';
import { rowList } from './rows.ts';
import { can, initial, step, type SessionEvent } from './session.ts';
import { matchShortcuts, type Shortcut, type ShortcutGroup } from './shortcuts.ts';

/** 'inbox' is Inbox.md: the Inbox list. 'tasks' is Tasks.md: the tasks in no project that have left the Inbox. */
export type FileId = 'inbox' | 'tasks';
const FILES: readonly FileId[] = ['inbox', 'tasks'];
const NAME: Record<FileId, string> = { inbox: 'Inbox.md', tasks: 'Tasks.md' };
type Texts = Record<FileId, string>;
type Docs = Record<FileId, Doc>;
const parseAll = (texts: Texts): Docs => ({ inbox: parse(texts.inbox), tasks: parse(texts.tasks) });
const inFile = (file: FileId, change: (doc: Doc) => Doc) => (docs: Docs): Docs => ({ ...docs, [file]: change(docs[file]) });

class Unreadable extends Error {
  readonly file: FileId;
  constructor(file: FileId, why: string) { super(why); this.file = file; }
}

const REF_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** A new 6-character task id that no task in either file has (docs/file-format.md 5.7). */
function newRef(docs: Docs): string {
  const used = new Set(FILES.flatMap(file => tasks(docs[file]).map(task => task.ref)));
  for (;;) {
    const ref = Array.from({ length: 6 }, () => REF_CHARS[Math.floor(Math.random() * REF_CHARS.length)]).join('');
    if (!used.has(ref)) return ref;
  }
}

export interface Backend {
  /** The task folder's path, or null when the person has not chosen one. */
  folder(): Promise<string | null>;
  /** Asks the person for a folder. Null when they cancel. */
  chooseFolder(): Promise<string | null>;
  /** The text of Inbox.md or Tasks.md, '' when the folder has none yet, or null when the folder itself is gone (moved,
      renamed, deleted or unmounted). Rejects with an Error whose message is the reason it cannot be read. */
  read(file: FileId): Promise<string | null>;
  /** Replaces the text of that file. Rejects with an Error whose message is the reason it cannot be saved. */
  write(file: FileId, text: string): Promise<void>;
  /** Shows this number on the app's Dock icon. 0 removes it. */
  badge(count: number): Promise<void>;
  /** Starts listening for the app's update checks, which run at launch and every 24 hours once the window is drawn.
      `offer` gets each newer version a check finds; `restart` runs once an installed update waits to restart the app. */
  onUpdate(listener: { offer(version: string): void; restart(): void }): Promise<void>;
  /** Opens the app's update window, which downloads and installs the newest version. */
  installUpdate(): Promise<void>;
  /** Lets the installed update restart the app. */
  restartForUpdate(): Promise<void>;
}

const P = window.Plaintask;

const $ = <E extends HTMLElement = HTMLElement>(selector: string, within: ParentNode = document): E => {
  const el = within.querySelector<E>(selector);
  if (!el) throw new Error('the page has no ' + selector);
  return el;
};
const esc = (s: string) => s.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A row's key: its task's id as one string, so it can sit in a data attribute. */
const key = (id: TaskId) => id.occurrence + ':' + id.title;
const rowKey = (task: Task) => key(task.id);
/** The task row `target` is in, or null. With `part`, only when `target` is inside that part of the row, such as its checkbox. */
function rowOf(target: EventTarget | null, part?: string): HTMLElement | null {
  if (!(target instanceof Element) || (part && !target.closest(part))) return null;
  return target.closest<HTMLElement>('li[data-row]');
}
const openTasks = (doc: Doc) => tasks(doc).filter(task => !task.done);

const notice = (title: string, body: string, button: string) =>
  '<div class="pt-empty" role="status"><span class="pt-empty__mark">' + P.icon('folder') + '</span><strong>' + esc(title) + '</strong><span>' + esc(body) + '</span>' +
  '<span class="app__choose" data-choose>' + P.Button({ label: button, variant: 'primary' }) + '</span></div>';

const COMPOSER =
  '<form class="pt-composer pt-composer--card" novalidate>' + P.Field({ id: 'composer-title', name: 'title', label: 'Task', placeholder: 'e.g. Call the tiler' }) +
  '<p class="pt-error" aria-live="polite"></p><div class="pt-composer__actions">' + P.Button({ label: 'Cancel', variant: 'ghost' }) +
  P.Button({ label: 'Add task', variant: 'primary', type: 'submit' }) + '</div></form>';

const KEYS =
  '<div class="app__keys-body"><h2>Keyboard shortcuts</h2>' + P.Field({ id: 'keys-search', name: 'search', label: 'Search shortcuts', placeholder: 'e.g. today' }) +
  '<div class="app__keys-found" aria-live="polite" data-keys-found></div></div>';
const shortcutHTML = (shortcut: Shortcut) =>
  '<li><span class="app__keys-key">' + shortcut.keys.map(k => '<kbd class="pt-kbd">' + esc(k) + '</kbd>').join(' ') + '</span>' +
  '<span>' + esc(shortcut.does) + '</span></li>';
const groupHTML = (group: ShortcutGroup) =>
  '<section><h3>' + esc(group.title) + '</h3><ul>' + group.shortcuts.map(shortcutHTML).join('') + '</ul></section>';
const shortcutsHTML = (query: string) => {
  const found = matchShortcuts(query);
  return found.length ? found.map(groupHTML).join('') : '<p role="status">No shortcuts match "' + esc(query.trim()) + '"</p>';
};

const FOLDER_GONE = 'Your task folder cannot be found';
const folderGone = () => notice(FOLDER_GONE, 'It may have been moved, renamed or deleted, or its disk is not connected.', 'Choose folder');

type ListId = 'inbox' | 'today' | 'upcoming' | 'anytime';
const LISTS: readonly ListId[] = ['inbox', 'today', 'upcoming', 'anytime'];
const isList = (id: string | undefined): id is ListId => LISTS.includes(id as ListId);
const TITLE: Record<ListId, string> = { inbox: 'Inbox', today: 'Today', upcoming: 'Upcoming', anytime: 'Anytime' };
/** The Inbox list is Inbox.md, line for line. The other lists are views of Tasks.md. */
const FILE: Record<ListId, FileId> = { inbox: 'inbox', today: 'tasks', upcoming: 'tasks', anytime: 'tasks' };
const EMPTY: Record<ListId, string> = {
  inbox: P.EmptyState({ title: 'Inbox zero', body: 'New tasks you capture land here first.' }),
  today: P.EmptyState({ title: 'All clear for today', body: 'Nothing left on Today. Enjoy the evening.' }),
  upcoming: P.EmptyState({ title: 'Nothing coming up', body: 'Tasks planned for a later day show here.' }),
  anytime: P.EmptyState({ title: 'Nothing waiting', body: 'Tasks with no day planned show here.' }),
};

/** Draws the window and resolves once it shows the folder's Inbox, or the request to choose a folder. */
export async function mount(backend: Backend): Promise<void> {
  const list = $('[data-list]'), head = $('[data-head]'), toasts = $('[data-toasts]');
  let shown: ListId = 'inbox';
  const picked: Partial<Record<ListId, string>> = {};
  let day = localDate(new Date());   // the day the list and the header are drawn for
  const rowHTML = (task: Task) => P.TaskRow({
    id: rowKey(task), title: task.title, tags: [...task.tags],
    ...(task.when !== undefined && { when: whenLabel(task.when, day) }),
    ...(task.due !== undefined && { due: dueLabel(task.due, day), dueSoon: dueSoon(task.due, day) }),
  }, { showWhen: shown !== 'today' });
  const rows = rowList(list, $('[data-scroll]'), rowHTML, rowKey, () => EMPTY[shown]);
  $('[data-side]').innerHTML = P.Sidebar({ items: LISTS.map((id, at) => ({ id, label: TITLE[id], icon: id, current: id === shown, kbd: P.shortcut(String(at + 1)) })) });
  const nav = $('.pt-nav');
  P.moveIndicator(nav);
  const badges = { inbox: $('[data-badge="inbox"]'), today: $('[data-badge="today"]') };
  type Counted = keyof typeof badges;   // the lists the sidebar counts
  const NONE: Record<ListId, number> = { inbox: 0, today: 0, upcoming: 0, anytime: 0 };
  let counts = NONE;

  const composer = $('[data-composer]');
  $('div', composer).innerHTML = COMPOSER;
  const form = $<HTMLFormElement>('form', composer), input = $<HTMLInputElement>('input', form), error = $('.pt-error', form);

  const keys = $<HTMLDialogElement>('[data-keys]');
  keys.innerHTML = KEYS;
  const search = $<HTMLInputElement>('input', keys), found = $('[data-keys-found]', keys);
  const showShortcuts = () => { found.innerHTML = shortcutsHTML(search.value); };
  function openKeys() {
    search.value = '';
    showShortcuts();
    keys.showModal();
  }
  search.addEventListener('input', showShortcuts);
  keys.addEventListener('click', e => { if (e.target === keys) keys.close(); });

  let text: Texts | null = null;    // the two files as last read or written; null while no list is shown
  let s = initial;                  // the session: what shows, the form, a rename (session.ts)
  /** Moves the session on by one event, and returns it as it was. */
  const go = (event: SessionEvent) => { const was = s; s = step(s, event); return was; };
  let renamed: HTMLElement | null = null;   // the row whose title is a field or is saving, while s.rename is not 'none'
  /** The title field open now: drop() takes it away with no save, keep() puts the old title back. */
  let field: { drop(): void; keep(): void } | null = null;

  function showHeader(canAdd: boolean) {
    head.innerHTML = P.ViewHeader({ title: TITLE[shown], ...(shown === 'today' && { subtitle: shortDate(day, day) }),
      ...(canAdd && { action: { label: 'New task', variant: 'primary', icon: 'plus', kbd: 'N' } }) });
  }
  const check = (li: Element) => $('.pt-check', li);
  const showDockCount = (count: number) => { backend.badge(count).catch((e: unknown) => console.error('Dock badge:', reason(e))); };
  /** The list an open task of this file is in. Every task of Inbox.md is in the Inbox, whatever its dates. A task of
      Tasks.md is in Today when it is for today, in Upcoming when it is planned for a later day, and in Anytime otherwise. */
  const listOf = (file: FileId, task: Task): ListId =>
    file === 'inbox' ? 'inbox' : inToday(task, day) ? 'today' : plannedLater(task.when, day) ? 'upcoming' : 'anytime';
  /** The open tasks by list, in file order; Upcoming is in order of day. */
  function listsOf(docs: Docs): Record<ListId, Task[]> {
    const lists: Record<ListId, Task[]> = { inbox: [], today: [], upcoming: [], anytime: [] };
    for (const file of FILES) for (const task of openTasks(docs[file])) lists[listOf(file, task)].push(task);
    lists.upcoming.sort((a, b) => (a.when! < b.when! ? -1 : a.when! > b.when! ? 1 : 0));
    return lists;
  }

  function showBadge(list: Counted, count: number, animate: boolean): boolean {
    const badge = badges[list], label = count ? String(count) : '';
    if (badge.textContent === label) return false;
    badge.textContent = label;
    if (animate) P.bump(badge);
    return true;
  }
  /** The Dock icon counts the Inbox and Today together. */
  function showCounts(next: Record<ListId, number>, animate: boolean) {
    const total = next.inbox + next.today;
    if (total !== counts.inbox + counts.today) showDockCount(total);
    counts = next;
    showBadge('inbox', next.inbox, animate);
    showBadge('today', next.today, animate);
  }

  /** Draws the shown list from the files and counts the lists. Returns the tasks it lists. */
  function showTasks(docs: Docs, animate = true): Task[] {
    const lists = listsOf(docs), listed = lists[shown];
    rows.show(listed);
    showCounts({ inbox: lists.inbox.length, today: lists.today.length, upcoming: lists.upcoming.length, anytime: lists.anytime.length }, animate);
    if (s.rename === 'editing' && !renamed?.isConnected) field?.keep();   // drawn again without the row being renamed
    return listed;
  }
  let noticeShown: string | null = null;
  function showNotice(event: 'folderNone' | 'folderFailed' | 'gone' | 'unreadable', html: string) {
    if (s.rename === 'editing') field?.drop();   // the field goes with the rows
    const was = go(event);
    if (text === null && html === noticeShown) return;   // the same notice again, as after a reread on focus: keep it, and the keyboard on its button
    noticeShown = html;
    text = null;
    if (was.composer === 'open') hideComposer(false);
    showHeader(false);
    rows.clear(html);
    showCounts(NONE, false);
  }
  const toast = (message: string) => { P.toast(toasts, message); };

  /** The toast offering an update. Unlike other toasts it stays until it is clicked or closed; a closed one comes
      back with the next check that finds the update. */
  let offered: { version: string; toast: HTMLElement } | null = null;
  function offerUpdate(version: string) {
    if (offered && offered.version === version && offered.toast.isConnected && !offered.toast.classList.contains('is-leaving')) return;
    if (offered) dismiss(offered.toast);
    const wrap = document.createElement('div');
    wrap.innerHTML = P.Toast({ message: 'Plaintask ' + version + ' is available', action: 'Update' });
    const el = wrap.firstElementChild as HTMLElement;
    el.dataset.update = version;
    el.insertAdjacentHTML('beforeend', '<button type="button" class="app__toast-close" aria-label="Close">' + P.icon('close') + '</button>');
    el.addEventListener('click', e => {
      const button = e.target instanceof Element ? e.target.closest('button') : null;
      if (!button) return;
      dismiss(el);
      if (button.classList.contains('app__toast-close')) return;
      backend.installUpdate().catch((error: unknown) => { toast(reason(error)); });
    });
    toasts.appendChild(el);
    offered = { version, toast: el };
  }
  function dismiss(el: HTMLElement) {
    if (el.classList.contains('is-leaving')) return;
    el.classList.add('is-leaving');
    setTimeout(() => { el.remove(); }, 220);
  }
  /** An installed update restarts the app, but not while the new-task form is open: then it waits for the form to close. */
  let restartWaits = false;
  function restartForUpdate() {
    restartWaits = s.composer === 'open';
    if (!restartWaits) backend.restartForUpdate().catch((e: unknown) => { toast(reason(e)); });
  }
  await backend.onUpdate({ offer: offerUpdate, restart: restartForUpdate });

  let queue: Promise<unknown> = Promise.resolve();
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work);
    queue = run.catch(() => undefined);
    return run;
  }

  /** The text of both files, or null once the window shows that the task folder cannot be found. Rejects with an
      Unreadable naming the file that cannot be read. */
  async function readFiles(): Promise<Texts | null> {
    const read = async (file: FileId) => {
      const fresh = await backend.read(file).catch((e: unknown) => { throw new Unreadable(file, reason(e)); });
      if (fresh === null) showNotice('gone', folderGone());
      return fresh;
    };
    const inbox = await read('inbox');
    if (inbox === null) return null;
    const rest = await read('tasks');
    return rest === null ? null : { inbox, tasks: rest };
  }

  /** Reads the files and redraws the list if their text has changed since it was last drawn.
      `redraw` draws it from the files regardless: the way back after an edit that failed part-way. */
  const load = (redraw = false) => inTurn(async () => {
    let fresh: Texts | null;
    try { fresh = await readFiles(); }
    catch (e) { showNotice('unreadable', notice('Could not open ' + NAME[e instanceof Unreadable ? e.file : 'inbox'], reason(e), 'Choose another folder')); return; }
    if (fresh === null) return;
    go('shown');
    if (text && fresh.inbox === text.inbox && fresh.tasks === text.tasks && !redraw) return;
    const drawn = text !== null;
    text = fresh;
    if (!drawn) showHeader(true);
    if (!drawn || redraw) rows.clear('');
    showTasks(parseAll(fresh), drawn);
  });
  const failed = (e: unknown) => { toast(reason(e)); return load(true); };

  /** Saves one change, waits until no edit or read is left in the queue, and resolves with the files as they then are: this
      change and every one asked for while it waited, such as a tick clicked while a rename was saving. A caller draws that,
      never a file older than the screen. Null when a read failed meanwhile and the window shows why instead of the list.
      Rejects when this change cannot be made or saved.
      Only a file the change alters is saved. A move alters both: the file that gains the task is saved first, so a save
      that fails part-way leaves the task in both files, never in neither, and the first file is then put back as it was. */
  const edit = async (change: (docs: Docs) => Docs): Promise<Docs | null> => {
    await inTurn(async () => {
      const fresh = await readFiles();
      if (fresh === null) throw new Error(FOLDER_GONE + '.');
      const next = change(parseAll(fresh));
      const out: Texts = { inbox: serialize(next.inbox), tasks: serialize(next.tasks) };
      const growth = (file: FileId) => out[file].length - fresh[file].length;
      const altered = FILES.filter(file => out[file] !== fresh[file]).sort((a, b) => growth(b) - growth(a));
      const saved: FileId[] = [];
      try {
        for (const file of altered) { await backend.write(file, out[file]); saved.push(file); }
      } catch (e) {
        for (const file of saved) await backend.write(file, fresh[file]).catch(() => undefined);
        throw e;
      }
      if (text !== null) text = out;   // over a notice the notice stays: only a read draws the list again
    });
    let last: Promise<unknown>;
    do { last = queue; await last; } while (last !== queue);   // a turn queued while waiting is waited for too
    return text === null ? null : parseAll(text);
  };

  function openComposer() {
    if (!can(s, 'openComposer')) return;
    go('openComposer');
    input.value = '';
    clearError();
    composer.classList.remove('is-leaving');
    composer.inert = false;
    input.focus({ preventScroll: true });
  }
  function closeComposer(returnFocus = true) {
    if (!can(s, 'closeComposer')) return;
    go('closeComposer');
    hideComposer(returnFocus);
  }
  function hideComposer(returnFocus: boolean) {
    composer.classList.add('is-leaving');
    composer.inert = true;
    if (returnFocus) head.querySelector<HTMLElement>('.pt-btn')?.focus({ preventScroll: true });
    if (restartWaits) restartForUpdate();
  }
  function clearError() {
    error.textContent = '';
    input.removeAttribute('aria-invalid');
  }

  async function add() {
    if (!can(s, 'startAdd')) return;
    const started = performance.now();
    const title = cleanTitle(input.value);
    if (!titleOf(title)) {
      error.textContent = NO_TITLE;
      input.setAttribute('aria-invalid', 'true');
      P.shake(form);
      input.focus();
      return;
    }
    go('startAdd');
    const file = FILE[shown], today = localDate(new Date());
    const when = shown === 'today' ? today : shown === 'upcoming' ? nextDay(today) : undefined;
    let next: Docs | null;
    try {
      next = await edit(inFile(file, doc => append(doc, title, when)));
    } catch (e) {
      go('addFailed');
      toast(reason(e));   // the file could not be read or saved: the reason is for the person
      void load();   // a folder that went away after the read shows its notice
      return;
    }
    const was = go('addSaved');
    if (!next) return;   // a reread failed while the add waited: its notice stays
    if (was.composer === 'open') hideComposer(true);
    const listed = showTasks(next);
    // Tasks are in file order, so a new line the file's rules do not hide is the file's last open task.
    const saved = openTasks(next[file]).at(-1);
    if (saved?.title !== titleOf(title)) {
      toast('"' + title + '" is saved at the end of ' + NAME[file] + ', but a line above it hides it.');
      performance.measure('plaintask:add', { start: started });
      return;
    }
    const list = listOf(file, saved);
    if (list === shown) {
      const added = rows.reveal(listed.findIndex(other => rowKey(other) === rowKey(saved)));
      if (added) P.enter($('.pt-task', added));
    } else {
      P.toast(toasts, 'Added to ' + TITLE[list] + ': ' + saved.title, 'Show', () => { select(list); });
    }
    performance.measure('plaintask:add', { start: started });
  }

  function complete(li: HTMLElement) {
    const task = rows.taskOf(li);
    if (!task) return;
    const id = task.id, from = shown, file = FILE[from];
    const started = performance.now();
    const hadFocus = li.contains(document.activeElement);
    rows.leave(li);
    showCounts({ ...counts, [from]: counts[from] - 1 }, true);
    P.complete($('.pt-task', li), () => {
      const next = hadFocus ? rows.beside(li) : undefined;
      if (!rows.drop(li)) return;   // the list was drawn again while the row was folding (Undo, or the file changed)
      // The fold moved the keyboard to the neighbouring row. If that row is leaving too, or there was none, find one that is staying.
      const at = rowOf(document.activeElement);
      const lost = document.activeElement === document.body || (at && !rows.taskOf(at));
      if (hadFocus && lost && next) check(next).focus({ preventScroll: true });
    });
    P.toast(toasts, 'Completed: ' + id.title, 'Undo', () => { void undo(li, id, file); });
    // Draws the list from the saved file, which holds what another editor changed since the last read. With no such
    // change the file's open tasks are the rows on screen less the ticked one, and rows.show() then changes nothing.
    edit(inFile(file, doc => completeTask(doc, id, localDate(new Date())))).then(saved => { if (saved) showTasks(saved); }).catch(failed);
    performance.measure('plaintask:tick', { start: started });
  }

  async function undo(li: HTMLElement, id: TaskId, file: FileId) {
    try {
      const saved = await edit(inFile(file, doc => reopen(doc, id)));
      if (!saved) return;
      rows.drop(li);
      const listed = showTasks(saved);
      const back = FILE[shown] === file ? rows.row(listed.findIndex(task => rowKey(task) === key(id))) : undefined;
      if (back) P.enter($('.pt-task', back));
    } catch (e) { await failed(e); }
  }

  /** T on a row. In the Inbox it moves the task's lines to the end of Tasks.md with `when:<today>`, which puts it in
      Today; Undo moves them back to where they were. In the other lists it plans the task for today, or takes away
      the plan of a task planned for today or earlier. */
  async function planForToday(li: HTMLElement) {
    const task = rows.taskOf(li);
    if (!task || s.rename !== 'none') return;
    const from = shown, today = localDate(new Date()), at = rows.indexOf(li);
    const planned = from !== 'inbox' && plannedByToday(task.when, today);
    let ref = task.ref, place: Place | null = null;
    const forward = (docs: Docs): Docs => {
      if (from !== 'inbox') return inFile('tasks', doc => setWhen(doc, task.id, planned ? null : today))(docs);
      ref ??= newRef(docs);
      const taken = take(setRef(setWhen(docs.inbox, task.id, today), task.id, ref), task.id);
      place = taken.place;
      return { inbox: taken.doc, tasks: put(docs.tasks, taken.lines, null) };
    };
    const back = (docs: Docs): Docs => {
      if (from !== 'inbox') return inFile('tasks', doc => setWhen(doc, task.id, task.when ?? null))(docs);
      const moved = tasks(docs.tasks).find(other => other.ref === ref);
      if (!moved) throw new Error('"' + task.title + '" is no longer in ' + NAME.tasks + '.');
      const taken = take(setWhen(docs.tasks, moved.id, task.when ?? null), moved.id);
      return { inbox: put(docs.inbox, taken.lines, place), tasks: taken.doc };
    };
    const run = async (change: (docs: Docs) => Docs) => { const saved = await edit(change); return saved && { docs: saved, listed: showTasks(saved) }; };
    try {
      const done = await run(forward);
      if (!done) return;
      const changed = from === 'inbox' ? undefined : openTasks(done.docs.tasks).find(other => rowKey(other) === rowKey(task));
      const now = changed ? listOf('tasks', changed) : 'today';
      if (shown === from) {
        const index = now === from ? done.listed.findIndex(other => rowKey(other) === rowKey(task)) : Math.min(at, done.listed.length - 1);
        const next = rows.reveal(index);
        if (next) check(next).focus({ preventScroll: true });
      }
      const said = now !== from ? 'Moved to ' + TITLE[now] + ': ' : planned ? 'Plan removed: ' : 'Planned for today: ';
      P.toast(toasts, said + task.title, 'Undo', () => { run(back).catch(failed); });
    } catch (e) { await failed(e); }
  }

  function select(next: ListId) {
    if (next === shown) return;
    closeComposer(false);
    if (s.rename === 'editing') field?.keep();
    shown = next;
    for (const item of nav.querySelectorAll('[data-view]')) item.setAttribute('aria-current', String(item.getAttribute('data-view') === shown));
    P.moveIndicator(nav);
    const listed = redraw();
    const at = listed?.findIndex(task => rowKey(task) === picked[shown]) ?? -1;
    const row = at >= 0 ? rows.reveal(at) : undefined;
    if (row) check(row).focus({ preventScroll: true });
  }

  /** Draws the header and the list again from the files as last read: after another list is chosen, or the day changes. */
  function redraw() {
    showHeader(text !== null);
    if (text === null) return null;
    rows.clear('');
    return showTasks(parseAll(text), false);
  }

  function newDay() {
    const now = localDate(new Date());
    if (now === day) return;
    day = now;
    redraw();
  }
  const atMidnight = () => { newDay(); setTimeout(atMidnight, untilMidnight(new Date()) + 1000); };
  setTimeout(atMidnight, untilMidnight(new Date()) + 1000);

  function startRename(li: HTMLElement) {
    const id = rows.taskOf(li)?.id, file = FILE[shown];
    if (!can(s, 'startRename') || !id) return;
    const at = rows.indexOf(li), label = $('.pt-task__title', li);
    const input = document.createElement('input');
    input.className = 'app__rename';
    input.value = id.title;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Rename: ' + id.title);
    label.hidden = true;
    label.after(input);
    renamed = li;
    go('startRename');
    input.focus({ preventScroll: true });
    input.select();

    let settled = false;
    const drop = () => {
      settled = true;   // before the field leaves the page, so the blur that may cause does not save it
      field = null;
      input.remove();
      label.hidden = false;
    };
    const keep = (returnFocus: boolean) => {
      drop();
      go('keepRename');
      if (returnFocus) check(li).focus({ preventScroll: true });
    };
    field = { drop, keep: () => keep(false) };
    const save = async (byKey: boolean) => {
      if (settled) return;
      const title = cleanTitle(input.value);
      const named = titleOf(title) !== '';
      if (!named && byKey) { input.setAttribute('aria-invalid', 'true'); P.shake($('.pt-task', li)); return; }
      if (!named || title === id.title) { keep(byKey); return; }
      settled = true;
      field = null;
      go('saveRename');
      try {
        const saved = await edit(inFile(file, doc => rename(doc, id, title)));
        go('renameSaved');
        if (!saved) return;
        showTasks(saved);
        const renamed = byKey ? rows.reveal(at) : undefined;
        if (renamed) check(renamed).focus({ preventScroll: true });
      } catch (e) {
        go('renameFailed');
        await failed(e);
      }
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); void save(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); keep(true); }
    });
    input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
    input.addEventListener('blur', () => { void save(false); });
  }

  async function choose() {
    if (!(await backend.chooseFolder())) return;
    go('folderPicked');
    await load();
  }

  form.addEventListener('submit', e => { e.preventDefault(); void add(); });
  input.addEventListener('input', clearError);

  document.addEventListener('click', e => {
    if (!(e.target instanceof Element)) return;
    const ticked = rowOf(e.target, '.pt-check');
    if (ticked) { if (s.rename === 'none' || ticked !== renamed) { check(ticked).focus({ preventScroll: true }); complete(ticked); } }
    else if (rowOf(e.target) && !e.target.closest('input')) check(rowOf(e.target)!).focus();
    else if (e.target.closest('[data-view]')) { const view = e.target.closest<HTMLElement>('[data-view]')?.dataset.view; if (isList(view)) select(view); }
    else if (e.target.closest('[data-choose]')) void choose();
    else if (e.target.closest('[data-head] .pt-btn')) openComposer();
    else if (e.target.closest('[data-composer] .pt-btn--ghost')) closeComposer();
  });

  document.addEventListener('focusin', e => {
    const li = rowOf(e.target, '.pt-check');
    const task = li && rows.taskOf(li);
    if (task) picked[shown] = rowKey(task);
  });

  document.addEventListener('dblclick', e => {
    const li = rowOf(e.target, '.pt-task__title');
    if (li) startRename(li);
  });

  document.addEventListener('keydown', e => {
    if (keys.open) { if (e.key === 'Escape') { e.preventDefault(); keys.close(); } return; }
    if (e.key === '?' && !(e.target instanceof HTMLInputElement) && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); openKeys(); return; }
    if (e.key === 'Escape' && s.composer === 'open') { e.preventDefault(); closeComposer(); return; }
    if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) { const list = LISTS[Number(e.key) - 1]; if (list) { e.preventDefault(); if (e.target instanceof HTMLInputElement) e.target.blur(); select(list); } return; }
    if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey || s.view !== 'inbox' || s.composer === 'open') return;
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openComposer(); return; }
    const focused = rowOf(e.target, '.pt-check');
    if (e.key === 'Enter' && focused) { e.preventDefault(); startRename(focused); return; }
    if ((e.key === 't' || e.key === 'T') && focused) { e.preventDefault(); void planForToday(focused); return; }
    const down = e.key === 'j' || e.key === 'ArrowDown', up = e.key === 'k' || e.key === 'ArrowUp';
    const count = rows.count();
    if (!(down || up) || !count) return;
    e.preventDefault();
    const current = rowOf(document.activeElement);
    const at = current ? rows.indexOf(current) : -1;
    const next = rows.reveal(down ? Math.min(at + 1, count - 1) : Math.max(at - 1, 0));
    if (next) check(next).focus();
  });

  const hint = (e: KeyboardEvent) => { nav.classList.toggle('is-hinting', e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey); };
  document.addEventListener('keydown', hint);
  document.addEventListener('keyup', hint);
  window.addEventListener('blur', () => { nav.classList.remove('is-hinting'); });

  document.addEventListener('contextmenu', e => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); });

  window.addEventListener('focus', () => { newDay(); if (can(s, 'focus')) { go('focus'); void load(); } });

  let folder: string | null;
  try { folder = await backend.folder(); }
  catch (e) { showNotice('folderFailed', notice('Could not open your task folder', reason(e), 'Choose folder')); return; }
  if (folder !== null) { go('folderFound'); await load(); }
  else showNotice('folderNone', notice('Choose a folder for your tasks', 'Plaintask keeps them there as plain Markdown files.', 'Choose folder'));
}
