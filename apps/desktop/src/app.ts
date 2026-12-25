// It knows nothing of Tauri: everything outside the page comes through the Backend it is mounted with.
import {
  add as addTask, added, cleanTitle, completion, findTasks, tagsOf, dueLabel, dueSoon, emptyTrash, FILE_NAME, fileOf, FOLDER_GONE, FolderGone, VIEWS, viewOf, viewsOf, metadataEditOverwrites, movedDay, movedToast,
  localDate, NO_TITLE, ordinal, parseAll, pastDayLabel, planForToday as planTask, readFiles, rename, repeatChange, repeatChoice, repeatLabel, repeatPreview, resolveTypedWhen,
  repeatRule, restore, sameTexts, save, schedule, scheduledLine, shortDate, TITLE, titleOf, trash as trashTask, Unreadable, untilMidnight, upcomingGroup, whenLabel,
  proSync, syncStatusLine, type Change, type Dates, type Docs, type FileId, type ViewId, type MetadataChange, type MetadataEdit, type MetaField, type OpenView, type ProSync, type RepeatMode, type RepeatUnit,
  type Storage, type SyncCrypto, type SyncFolder, type SyncServer, type SyncStatus, type SyncStore, type Task, type TaskId, type Texts, type TreeEntry,
  type Found,
} from '@plaintask/core';
import { addDays, addMonths } from './picker.ts';
import { attachRich, type RichSource } from './richInput.ts';
import { rowList } from './rows.ts';
import { can, initial, step, type SessionEvent } from './session.ts';
import { matchShortcuts, type Shortcut, type ShortcutGroup } from './shortcuts.ts';

export interface Backend extends Storage {
  /** The task folder's path, or null when the person has not chosen one. */
  folder(): Promise<string | null>;
  /** Asks the person for a folder. Null when they cancel. */
  chooseFolder?(start?: string): Promise<string | null>;
  /** The folder the `plaintask` command uses, or null when it has none. The app cannot open it until the person picks it. */
  cliFolder(): Promise<string | null>;
  /** Shows this number on the app's Dock icon. 0 removes it. */
  badge(count: number): Promise<void>;
  /** Starts listening for the app's update checks, which run at launch and every 24 hours once the window is drawn.
      `offer` gets each newer version a check finds; `restart` runs once an installed update waits to restart the app. */
  onUpdate(listener: { offer(version: string): void; restart(): void }): Promise<void>;
  /** Opens the app's update window, which downloads and installs the newest version. */
  installUpdate(): Promise<void>;
  /** Lets the installed update restart the app. */
  restartForUpdate(): Promise<void>;
  /** Starts listening for a task folder changed from outside this window: a folder opened with the app, as
      `plaintask link` does, or one chosen in the Settings window. `changed` runs once it is the task folder. */
  onFolderChanged(changed: () => void): Promise<void>;
  /** Shows a task's menu at the pointer: each choice by its label, and null as a line between two groups. */
  showMenu(choices: readonly (MenuChoice | null)[]): Promise<void>;
  /** Starts listening for the menu's choices. `chosen` gets the id of each one the person picks. */
  onMenu(chosen: (id: string) => void): Promise<void>;
  /** Pro sync, on a Mac that can sign in to it. Without it the window never syncs. */
  readonly sync?: SyncBackend;
}

/** The task folder, the records and the status file as one sync engine uses them. Each write names the sync
    generation the engine started with, and is refused once this Mac has signed out since. */
export interface SyncSession {
  readonly folder: SyncFolder;
  readonly store: SyncStore;
  /** Writes the status file and tells every window, which hears it through `onStatus`. */
  publish(status: SyncStatus): Promise<void>;
}

/** What the Pro sync engine needs from the app. The window runs one engine while `device.json` reads, and makes a
    new one each time `onAccount` says this Mac signed in or out. */
export interface SyncBackend {
  readRecord(name: 'device.json'): Promise<string | null>;
  /** The sync generation now, which moves on each time this Mac signs out. */
  generation(): Promise<number>;
  session(generation: number): SyncSession;
  /** Signs this Mac out after another Mac signed it out: no older write lands, the records go, and the status says so.
      Does nothing once `generation` has moved on, so it never writes over this Mac's own sign-out. */
  signOut(reason: 'revoked', generation: number): Promise<void>;
  readonly server: SyncServer;
  readonly crypto: SyncCrypto;
  onAccount(changed: () => void): Promise<void>;
  /** This Mac's name, for the conflict copies of its text. */
  deviceName(): Promise<string>;
  onStatus(listener: (status: SyncStatus) => void): Promise<void>;
}

export interface MenuChoice { readonly id: string; readonly label: string }

/** The phone layout, which only the mobile app mounts with. While `narrow` matches, a tab bar takes the sidebar's place,
    Browse opens Anytime and Trash, and the add button opens the new-task form in a bottom sheet. */
export interface PhoneShell {
  readonly narrow: MediaQueryList;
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

const notice = (title: string, body: string, button: string | null) =>
  '<div class="pt-empty" role="status"><span class="pt-empty__mark">' + P.icon('folder') + '</span><strong>' + esc(title) + '</strong><span>' + esc(body) + '</span>' +
  (button === null ? '' : '<span class="app__choose" data-choose>' + P.Button({ label: button, variant: 'primary' }) + '</span>') + '</div>';

const COMPOSER =
  '<form class="pt-composer pt-composer--card" novalidate>' + P.Field({ id: 'composer-title', name: 'title', label: 'Task', placeholder: 'e.g. Call the tiler' }) +
  '<p class="pt-error" aria-live="polite"></p><div class="pt-composer__actions">' + P.Button({ label: 'Cancel', variant: 'ghost' }) +
  P.Button({ label: 'Add task', variant: 'primary', type: 'submit' }) + '</div></form>';

const KEYS =
  '<div class="app__keys-body"><div class="app__keys-head"><h2>Keyboard shortcuts</h2>' +
  P.Button({ label: 'Close', variant: 'ghost', icon: 'close', iconOnly: true }) + '</div>' + P.Field({ id: 'keys-find', name: 'shortcuts', label: 'Find shortcuts', placeholder: 'e.g. today' }) +
  '<div class="app__keys-found" aria-live="polite" data-keys-found></div></div>';
const doesHTML = ({ does, hint }: Shortcut) => {
  const at = hint ? does.indexOf(hint) : -1;
  return at < 0 ? esc(does) : esc(does.slice(0, at)) + '<span class="app__keys-hint">' + esc(hint!) + '</span>' + esc(does.slice(at + hint!.length));
};
const shortcutHTML = (shortcut: Shortcut) =>
  '<li><span class="app__keys-key">' + shortcut.keys.map(k => '<kbd class="pt-kbd">' + esc(k) + '</kbd>').join(' ') + '</span>' +
  '<span>' + doesHTML(shortcut) + '</span></li>';
const groupHTML = (group: ShortcutGroup) =>
  '<section><h3>' + esc(group.title) + '</h3><ul>' + group.shortcuts.map(shortcutHTML).join('') + '</ul></section>';
const shortcutsHTML = (query: string) => {
  const found = matchShortcuts(query);
  return found.length ? found.map(groupHTML).join('') : '<p role="status">No shortcuts match "' + esc(query.trim()) + '"</p>';
};

const FIND =
  '<div class="app__keys-body app__find-body"><div class="app__keys-head"><h2>Find</h2>' +
  P.Button({ label: 'Close', variant: 'ghost', icon: 'close', iconOnly: true }) + '</div>' + P.Field({ id: 'find-words', name: 'find', label: 'Find tasks' }) +
  '<div class="app__find-found" aria-live="polite" data-find-found></div></div>';
const FIND_OPENER = '<button type="button" class="pt-btn pt-btn--ghost pt-btn--icon app__find-open" data-find-open aria-label="Find" title="Find">' + P.icon('find') + '</button>';
const entriesOf = (texts: Texts): TreeEntry[] => [
  { path: 'Inbox.md', kind: 'file', text: texts.inbox }, { path: 'Tasks.md', kind: 'file', text: texts.tasks }, { path: 'Trash.md', kind: 'file', text: texts.trash },
];
const foundHTML = (found: readonly Found[], query: string, day: string) => {
  if (!query.trim()) return '<p>Type words, a #tag, or due:today.</p>';
  if (!found.length) return '<p role="status">No tasks match "' + esc(query.trim()) + '"</p>';
  return '<ul class="pt-found">' + found.map((one, at) => {
    const words = [one.task.title, ...one.task.tags.map(tag => '#' + tag)].join(' ');
    const notes = [one.where, ...(one.task.when !== undefined ? [whenLabel(one.task.when, day)] : []), ...(one.task.due !== undefined ? [dueLabel(one.task.due, day)] : [])].join(' · ');
    const inner = '<span class="pt-found__title">' + esc(words) + '</span><small>' + esc(notes) + '</small>';
    return '<li><button type="button" class="pt-found__item" data-find-at="' + at + '">' + inner + '</button></li>';
  }).join('') + '</ul>';
};

const MODES: [RepeatMode, string][] = [['after', 'after completion'], ['daily', 'daily'], ['weekly', 'weekly'], ['monthly', 'monthly'], ['yearly', 'yearly']];
const UNITS: [RepeatUnit, string][] = [['d', 'day'], ['w', 'week'], ['m', 'month'], ['y', 'year']];
const UNIT_OF_MODE: Record<RepeatMode, RepeatUnit | null> = { after: null, daily: 'd', weekly: 'w', monthly: 'm', yearly: 'y' };
const unitWord = (unit: RepeatUnit, count: number) => UNITS.find(([u]) => u === unit)![1] + (count === 1 ? '' : 's');
/** How a rule ends: never, after a last day (`until`), or after a number of times, this one included (`left`). */
const ENDS: [string, string][] = [['never', 'never'], ['until', 'on date'], ['left', 'after']];
const REPEAT =
  '<form class="app__repeat-body pt-sheet-dialog__body" data-repeat-form novalidate>' +
  '<h2 class="app__repeat-task pt-sheet-dialog__head" data-repeat-task></h2>' +
  '<div class="app__repeat-head"><label class="app__repeat-label" for="repeat-mode">Repeat</label>' +
  '<select class="pt-select" id="repeat-mode" name="mode">' + MODES.map(([value, label]) => '<option value="' + value + '">' + label + '</option>').join('') + '</select></div>' +
  '<div class="app__repeat-panel"><div class="app__repeat-line">' +
  '<span class="app__repeat-label" data-repeat-every>Every</span><span class="app__repeat-label" data-repeat-wait>Wait</span><input class="pt-input app__repeat-count" id="repeat-count" name="count" inputmode="numeric" autocomplete="off" aria-label="Count">' +
  '<span data-repeat-unit-word></span>' +
  '<select class="pt-select app__repeat-unit" id="repeat-unit" name="unit" aria-label="Unit"></select>' +
  '<span data-repeat-after>after completion</span></div>' +
  '<div class="app__repeat-days" data-repeat-days></div>' +
  '<div class="app__repeat-line"><label class="app__repeat-label" for="repeat-ends">Ends</label>' +
  '<select class="pt-select app__repeat-ends" id="repeat-ends" name="ends">' + ENDS.map(([value, label]) => '<option value="' + value + '">' + label + '</option>').join('') + '</select>' +
  '<input class="pt-input app__repeat-until" id="repeat-until" name="until" type="date" max="9999-12-31" aria-label="Last day">' +
  '<input class="pt-input app__repeat-count" id="repeat-left" name="left" inputmode="numeric" autocomplete="off" aria-label="Times">' +
  '<span data-repeat-times></span></div>' +
  '<div class="app__repeat-line app__repeat-next"><span class="app__repeat-label">Next:</span><span data-repeat-next></span></div></div>' +
  '<p class="pt-error" aria-live="polite"></p>' +
  '<div class="pt-composer__actions app__repeat-actions pt-sheet-dialog__actions">' +
  '<span data-repeat-stop>' + P.Button({ label: 'Don\'t repeat', variant: 'ghost' }) + '</span>' +
  '<span data-repeat-cancel>' + P.Button({ label: 'Cancel', variant: 'ghost' }) + '</span>' +
  P.Button({ label: 'OK', variant: 'primary', type: 'submit' }) + '</div></form>';
const NOT_A_COUNT = 'Enter a whole number from 1 to 999.';
const NOT_A_DAY = 'Enter the last day it repeats.';
const WEEKDAY_NAMES: [string, string, string][] = [['mon', 'Mon', 'Monday'], ['tue', 'Tue', 'Tuesday'], ['wed', 'Wed', 'Wednesday'],
  ['thu', 'Thu', 'Thursday'], ['fri', 'Fri', 'Friday'], ['sat', 'Sat', 'Saturday'], ['sun', 'Sun', 'Sunday']];
const MONTH_NAMES: [string, string][] = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  .map(name => [name.slice(0, 3).toLowerCase(), name]);
const option = (value: string, label: string, selected: boolean) => '<option value="' + value + '"' + (selected ? ' selected' : '') + '>' + label + '</option>';
/** A named month day split for the two menus "on the [2nd] [Tuesday]": `15` is 15 + day, `lastfri` is last + fri. */
const dayParts = (name: string) => { const match = /^(\d+|last)([a-z]*)$/.exec(name)!; return { which: match[1]!, kind: match[2] || 'day' }; };
const dayName = (which: string, kind: string) => (kind === 'day' ? which : which + kind);
const whichOptions = (which: string, kind: string) =>
  [...Array.from({ length: kind === 'day' ? 31 : 4 }, (_, i) => String(i + 1)), 'last'].map(n => option(n, n === 'last' ? 'last' : ordinal(Number(n)), n === which)).join('');
const dayRowHTML = (name: string, month?: string) => {
  const { which, kind } = dayParts(name);
  return '<div class="app__repeat-line" data-day-row><span class="app__repeat-label">on the</span>' +
    '<select class="pt-select app__repeat-which" data-which aria-label="Which day">' + whichOptions(which, kind) + '</select>' +
    '<select class="pt-select app__repeat-kind" data-kind aria-label="Day">' + option('day', 'day', kind === 'day') + WEEKDAY_NAMES.map(([v, , long]) => option(v, long, v === kind)).join('') + '</select>' +
    (month === undefined ? '' : '<span class="app__repeat-of">of</span><select class="pt-select app__repeat-month" data-month aria-label="Month">' + MONTH_NAMES.map(([v, long]) => option(v, long, v === month)).join('') + '</select>') +
    '<button type="button" class="pt-btn pt-btn--ghost pt-btn--icon" data-day-remove aria-label="Remove this day">' + P.icon('close') + '</button></div>';
};
const ADD_DAY = '<button type="button" class="pt-btn pt-btn--ghost app__repeat-add" data-day-add>' + P.icon('plus') + ' Add a day</button>';
/** The panel's days for a mode: weekday toggles for weekly, "on the …" lines for monthly, one line with a month for yearly. */
function daysHTML(mode: RepeatMode, days: readonly string[], month: string): string {
  if (mode === 'weekly') return '<div class="app__repeat-line app__repeat-weekdays" role="group" aria-label="On these days"><span class="app__repeat-label">on</span>' +
    WEEKDAY_NAMES.map(([v, short, long]) => '<button type="button" class="app__repeat-weekday" data-weekday="' + v + '" aria-label="' + long + '" aria-pressed="' + days.includes(v) + '">' + short + '</button>').join('') + '</div>';
  if (mode === 'monthly') return days.map(day => dayRowHTML(day)).join('') + ADD_DAY;
  if (mode === 'yearly') return days.length ? dayRowHTML(days[0]!, month) : ADD_DAY;
  return '';
}

type CardKind = 'when' | 'due' | 'repeat';
/** What a task's card shows of one field: its words, its name for a screen reader, whether it warns, and the × button's name. */
interface CardField { kind: CardKind; label: string; name: string; soon?: boolean; clear: string }
const CARD_ICON: Record<CardKind, Parameters<typeof P.icon>[0]> = { when: 'today', due: 'upcoming', repeat: 'repeat' };
const CARD_TOOL: Record<CardKind, string> = { when: 'When', due: 'Due day', repeat: 'Repeat' };
/** A task's card under its title field: a chip for each field the task has, which opens that field's picker or dialog, with an ×
    that removes the field; then an icon button for each field it has not, and last a Move to Trash button. */
const cardHTML = (fields: readonly CardField[]) =>
  '<div class="app__card" role="group" aria-label="Details"><div class="app__card-chips">' +
  fields.map(field => P.Chip({ key: field.kind, label: field.label, name: field.name, icon: CARD_ICON[field.kind], clear: field.clear, ...(field.soon && { soon: true }) })).join('') +
  '</div><div class="app__card-tools">' +
  (['when', 'due', 'repeat'] as const).filter(kind => !fields.some(field => field.kind === kind)).map(kind =>
    '<button type="button" class="pt-btn pt-btn--ghost pt-btn--icon app__card-tool" data-card-open="' + kind + '" aria-label="' + CARD_TOOL[kind] + '" title="' + CARD_TOOL[kind] + '">' + P.icon(CARD_ICON[kind]) + '</button>').join('') +
  '<button type="button" class="pt-btn pt-btn--ghost pt-btn--icon app__card-tool app__card-trash" data-card-trash aria-label="Move to Trash" title="Move to Trash">' + P.icon('trash') + '</button>' +
  '</div></div>';

const folderGone = (button: string | null) => notice(FOLDER_GONE, 'It may have been moved, renamed or deleted, or its disk is not connected.', button);

const isView = (id: string | undefined): id is ViewId => VIEWS.includes(id as ViewId);
const EMPTY: Record<ViewId, string> = {
  inbox: P.EmptyState({ title: 'Inbox zero', body: 'New tasks you capture land here first.' }),
  today: P.EmptyState({ title: 'All clear for today' }),
  upcoming: P.EmptyState({ title: 'Nothing coming up', body: 'Tasks planned for a later day show here.' }),
  anytime: P.EmptyState({ title: 'Nothing waiting', body: 'Tasks with no day planned show here.' }),
  trash: P.EmptyState({ title: 'Trash is empty', body: 'Tasks you delete wait here until you empty the Trash.' }),
};

const TABS = [{ id: 'inbox', label: 'Inbox', icon: 'inbox' }, { id: 'today', label: 'Today', icon: 'today' },
  { id: 'upcoming', label: 'Upcoming', icon: 'upcoming' }, { id: 'browse', label: 'Browse', icon: 'folder' }] as const;
/** The views Browse opens. Each shows a "‹ Browse" back button over its title. */
const BROWSED: readonly ViewId[] = ['anytime', 'trash'];

/** Draws the window and resolves once it shows the folder's Inbox, or the request to choose a folder. */
export async function mount(backend: Backend, phone?: PhoneShell): Promise<void> {
  const list = $('[data-list]'), head = $('[data-head]'), toasts = $('[data-toasts]'), scroll = $('[data-scroll]');
  let shown: ViewId = 'inbox';
  /** On a phone: the Browse screen shows in place of the list. */
  let browsing = false;
  const narrow = () => phone?.narrow.matches ?? false;
  const offer = (button: string) => backend.chooseFolder ? button : null;
  const shell = phone && (() => {
    const app = $('.app');
    app.insertAdjacentHTML('beforeend', '<div class="app__tabs" data-tabs>' + P.Fab({}) + P.TabBar({ tabs: TABS.map(tab => ({ ...tab, ...((tab.id === 'inbox' || tab.id === 'today') && { count: 0 }) })) }) + '</div>' +
      '<div class="pt-sheet-host app__sheet" data-sheet>' + P.Sheet({ title: 'New task', body: '' }) + '</div>');
    $('main', app).insertAdjacentHTML('beforeend', '<div class="app__browse" data-browse hidden>' +
      P.Sidebar({ items: BROWSED.map(id => ({ id, label: TITLE[id], icon: id })) }) + '</div>');
    return { tabs: $('[data-tabs] .pt-tabbar', app), fab: $('[data-tabs] .pt-fab', app), sheet: $('[data-sheet]', app), browse: $('[data-browse]', app),
      behindSheet: [$('main', app), $('[data-tabs]', app)] };
  })();
  /** Shows which tab is current, Browse or the list, and the add button where something can be added. */
  function showShell() {
    if (!shell) return;
    const tab = browsing || BROWSED.includes(shown) ? 'browse' : shown;
    for (const item of shell.tabs.querySelectorAll<HTMLElement>('[data-view]')) item.setAttribute('aria-selected', String(item.dataset.view === tab));
    shell.browse.hidden = !browsing;
    scroll.hidden = browsing;
    shell.fab.hidden = browsing || shown === 'trash' || text === null;
  }
  const picked: Partial<Record<ViewId, string>> = {};
  let day = localDate(new Date());   // the day the list and the header are drawn for
  /** In Trash and Upcoming: the heading over the first row of each group, by that row's key. */
  let headings = new Map<string, string>();
  const withHeading = (html: string, id: string) => html.replace(/^<li[^>]*>/, li => li + (headings.get(id) ?? ''));
  const rowHTML = (task: Task) => {
    const row = { id: rowKey(task), title: task.title, tags: [...task.tags], ...(task.repeat !== undefined && { repeat: repeatLabel(task.repeat) }) };
    if (shown === 'trash') return withHeading(P.TaskRow({ ...row, trashed: true }), row.id);
    const html = P.TaskRow({
      ...row,
      ...(task.when !== undefined && { when: whenLabel(task.when, day) }),
      ...(task.due !== undefined && { due: dueLabel(task.due, day), dueSoon: dueSoon(task.due, day) }),
    }, { showWhen: shown !== 'today' && !(shown === 'upcoming' && task.when!.length === 10 && upcomingGroup(task.when!, day).note) });
    return shown === 'upcoming' ? withHeading(html, row.id) : html;
  };
  /** One heading per day deleted, over that day's first row: "Yesterday Mon 30 Nov". */
  function trashHeadingsOf(trashed: readonly Task[]): Map<string, string> {
    const found = new Map<string, string>();
    let last: string | undefined | null = null;
    for (const task of trashed) {
      if (task.deleted === last) continue;
      last = task.deleted;
      const short = last === undefined ? '' : shortDate(last, day), label = last === undefined ? 'Unknown day' : pastDayLabel(last, day);
      found.set(rowKey(task), P.GroupHeader({ label, ...(short && short !== label && { note: short }) }));
    }
    return found;
  }
  /** One heading per group of days, over that group's first row: "Tomorrow 11 Dec", "January 2027", "2028". */
  function upcomingHeadingsOf(upcoming: readonly Task[]): Map<string, string> {
    const found = new Map<string, string>();
    let last: string | null = null;
    for (const task of upcoming) {
      const group = upcomingGroup(task.when!.slice(0, 10), day);
      if (group.key === last) continue;
      last = group.key;
      found.set(rowKey(task), P.GroupHeader({ label: group.label, ...(group.note && { note: group.note }) }));
    }
    return found;
  }
  const rows = rowList(list, $('[data-scroll]'), rowHTML, rowKey, () => EMPTY[shown]);
  $('[data-side]').innerHTML = P.Sidebar({ items: VIEWS.map((id, at) => ({ id, label: TITLE[id], icon: id, current: id === shown, kbd: P.shortcut(String(at + 1)) })) }) +
    (backend.sync ? '<p class="app__sync" role="status" data-sync-status></p>' : '');
  const nav = $('.pt-nav');
  P.moveIndicator(nav);
  const badgesOf = (counted: string) => [...document.querySelectorAll<HTMLElement>('[data-badge="' + counted + '"]')];
  const badges = { inbox: badgesOf('inbox'), today: badgesOf('today') };
  type Counted = keyof typeof badges;   // the views the sidebar counts
  const NONE: Record<OpenView, number> = { inbox: 0, today: 0, upcoming: 0, anytime: 0 };   // Trash has no count
  let counts = NONE;

  const composer = $('[data-composer]');
  $('div', composer).innerHTML = COMPOSER;
  const form = $<HTMLFormElement>('form', composer), input = $<HTMLInputElement>('input', form), error = $('.pt-error', form);
  let tagsFor: { readonly texts: Texts; readonly tags: readonly string[] } | null = null;
  const typing: RichSource = {
    today: () => localDate(new Date()),
    tags: () => {
      if (text === null) return [];
      if (tagsFor?.texts !== text) tagsFor = { texts: text, tags: tagsOf(entriesOf(text)) };
      return tagsFor.tags;
    },
  };
  const composerTyping = attachRich(input, typing);
  let lastFocusedInForm: HTMLElement = input;
  form.addEventListener('focusin', e => { lastFocusedInForm = e.target as HTMLElement; });

  const keys = $<HTMLDialogElement>('[data-keys]');
  keys.innerHTML = KEYS;
  const keysField = $<HTMLInputElement>('input', keys), found = $('[data-keys-found]', keys);
  const showShortcuts = () => { found.innerHTML = shortcutsHTML(keysField.value); };
  function openKeys() {
    keysField.value = '';
    showShortcuts();
    keys.showModal();
    keysField.focus();
  }
  keysField.addEventListener('input', showShortcuts);
  $('.app__keys-head button', keys).addEventListener('click', () => keys.close());

  const repeatDialog = $<HTMLDialogElement>('[data-repeat]');
  repeatDialog.innerHTML = REPEAT;
  const repeatForm = $<HTMLFormElement>('[data-repeat-form]', repeatDialog), repeatError = $('.pt-error', repeatForm);
  const repeatMode = $<HTMLSelectElement>('#repeat-mode', repeatForm), repeatCount = $<HTMLInputElement>('#repeat-count', repeatForm);
  const repeatUnit = $<HTMLSelectElement>('#repeat-unit', repeatForm), repeatDays = $('[data-repeat-days]', repeatForm);
  const repeatEnds = $<HTMLSelectElement>('#repeat-ends', repeatForm), repeatUntil = $<HTMLInputElement>('#repeat-until', repeatForm);
  const repeatLeft = $<HTMLInputElement>('#repeat-left', repeatForm), repeatPanel = $('.app__repeat-panel', repeatForm);
  const repeatHead = $('[data-repeat-task]', repeatForm), repeatActions = $('.app__repeat-actions', repeatForm);
  const keepFocusClearOfThePinnedParts = new ResizeObserver(() => {
    repeatForm.style.scrollPaddingTop = repeatHead.offsetHeight + 'px';
    repeatForm.style.scrollPaddingBottom = repeatActions.offsetHeight + 'px';
  });
  for (const pinned of [repeatHead, repeatActions]) keepFocusClearOfThePinnedParts.observe(pinned, { box: 'border-box' });
  const keyboardStartsOnRepeatDialog = phone !== undefined;
  if (keyboardStartsOnRepeatDialog) repeatDialog.tabIndex = -1;
  const opensAMenuOnIOS = (control: Element) => control.matches('select, input[type="date"]');
  function keysWithNoMenuOnIOS(e: KeyboardEvent) {
    const at = e.target instanceof HTMLElement ? e.target : null;
    if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      const controls = [...repeatForm.querySelectorAll<HTMLElement>('select, input, button')].filter(control => control.getClientRects().length > 0);
      const from = at ? controls.indexOf(at) : -1, step = e.shiftKey ? -1 : 1;
      const next = controls[from < 0 ? (step < 0 ? controls.length - 1 : 0) : (from + step + controls.length) % controls.length];
      setTimeout(() => {
        next?.focus();
        if (next instanceof HTMLInputElement && !opensAMenuOnIOS(next)) next.select();
      });
    } else if (e.key === 'Enter' && !(at instanceof HTMLButtonElement)) {
      e.preventDefault();
      repeatForm.requestSubmit();
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && at && opensAMenuOnIOS(at)) {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      if (at instanceof HTMLSelectElement) at.selectedIndex = Math.min(Math.max(at.selectedIndex + step, 0), at.options.length - 1);
      else if (at instanceof HTMLInputElement && !at.value) at.value = localDate(new Date());
      else if (at instanceof HTMLInputElement) at.stepUp(-step);
      at.dispatchEvent(new Event(at instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    }
  }
  if (keyboardStartsOnRepeatDialog) repeatDialog.addEventListener('keydown', keysWithNoMenuOnIOS);
  /** The named days the panel holds now, and a yearly rule's month. */
  function daysOfDialog(): { days: string[]; month: string } {
    const toggles = [...repeatDays.querySelectorAll<HTMLElement>('[data-weekday][aria-pressed="true"]')].map(b => b.dataset.weekday!);
    const lines = [...repeatDays.querySelectorAll('[data-day-row]')].map(row => dayName($<HTMLSelectElement>('[data-which]', row).value, $<HTMLSelectElement>('[data-kind]', row).value));
    return { days: [...toggles, ...lines], month: repeatDays.querySelector<HTMLSelectElement>('[data-month]')?.value ?? 'jan' };
  }
  let repeating: { li: HTMLElement; when?: string } | null = null;   // the row the open repeat dialog is for
  /** The rule the dialog holds now, or the field that stops it: a count or a number of times that is not a whole number
      from 1 to 999, or a last day that is not a date. */
  function repeatOfDialog(): string | HTMLInputElement {
    const count = repeatCount.value.trim(), left = repeatLeft.value.trim(), ends = repeatEnds.value;
    if (!/^[1-9]\d{0,2}$/.test(count)) return repeatCount;
    if (ends === 'left' && !/^[1-9]\d{0,2}$/.test(left)) return repeatLeft;
    if (ends === 'until' && !/^\d{4}-\d{2}-\d{2}$/.test(repeatUntil.value)) return repeatUntil;
    return repeatRule({
      mode: repeatMode.value as RepeatMode, count: Number(count), unit: repeatUnit.value as RepeatUnit, ...daysOfDialog(),
      ...(ends === 'until' && { until: repeatUntil.value }), ...(ends === 'left' && { left: Number(left) }),
    });
  }
  /** Shows the panel for the chosen mode: "Every 3 months" on a schedule, "10 days after completion" after it, the field
      of the chosen end, and the next dates: four at most, with "…" when more follow. A rule that is whole again takes the
      error message away. */
  function showRepeat() {
    const after = repeatMode.value === 'after', count = Number(repeatCount.value) || 1;
    const fixedUnit = UNIT_OF_MODE[repeatMode.value as RepeatMode];
    if (fixedUnit) repeatUnit.value = fixedUnit;
    const selected = repeatUnit.value;
    repeatUnit.innerHTML = UNITS.map(([u]) => '<option value="' + u + '"' + (u === selected ? ' selected' : '') + '>' + unitWord(u, count) + '</option>').join('');
    $('[data-repeat-every]', repeatForm).hidden = after;
    $('[data-repeat-wait]', repeatForm).hidden = !after;
    $('[data-repeat-unit-word]', repeatForm).hidden = after;
    $('[data-repeat-unit-word]', repeatForm).textContent = unitWord(repeatUnit.value as RepeatUnit, count);
    repeatUnit.hidden = !after;
    $('[data-repeat-after]', repeatForm).hidden = !after;
    repeatUntil.hidden = repeatEnds.value !== 'until';
    repeatLeft.hidden = repeatEnds.value !== 'left';
    $('[data-repeat-times]', repeatForm).hidden = repeatEnds.value !== 'left';
    $('[data-repeat-times]', repeatForm).textContent = repeatLeft.value.trim() === '1' ? 'time' : 'times';
    const rule = repeatOfDialog(), day = localDate(new Date()), next = $('[data-repeat-next]', repeatForm);
    if (typeof rule === 'string') { repeatError.textContent = ''; for (const field of [repeatCount, repeatUntil, repeatLeft]) field.removeAttribute('aria-invalid'); }
    if (typeof rule !== 'string' || !repeating) { next.textContent = ''; return; }
    const dates = repeatPreview(repeating.when, rule, day, 5).map(date => shortDate(date, day));
    next.textContent = !dates.length ? 'none: this is the last time' : after ? dates[0] + ', if done today' : dates.slice(0, 4).join(', ') + (dates.length > 4 ? ', …' : '');
  }
  function openRepeat(li: HTMLElement) {
    const task = rows.taskOf(li);
    if (!task || s.rename !== 'none') return;
    repeating = { li, ...(task.when !== undefined && { when: task.when }) };
    const choice = repeatChoice(task.repeat);
    $('[data-repeat-task]', repeatDialog).textContent = task.title;
    repeatMode.value = choice.mode;
    repeatCount.value = String(choice.count);
    repeatCount.removeAttribute('aria-invalid');
    repeatUnit.innerHTML = '<option value="' + choice.unit + '" selected></option>';
    repeatDays.innerHTML = daysHTML(choice.mode, choice.days ?? [], choice.month ?? 'jan');
    repeatEnds.value = choice.until !== undefined ? 'until' : choice.left !== undefined ? 'left' : 'never';
    repeatUntil.value = choice.until ?? '';
    repeatLeft.value = choice.left === undefined ? '' : String(choice.left);
    repeatUntil.removeAttribute('aria-invalid');
    repeatLeft.removeAttribute('aria-invalid');
    $('[data-repeat-stop]', repeatForm).hidden = task.repeat === undefined;
    repeatError.textContent = '';
    showRepeat();
    showRepeatDialog(keyboardStartsOnRepeatDialog ? repeatDialog : repeatMode);
    repeatDialog.scrollTop = 0;   // WKWebView keeps where the last task's dialog was scrolled to
    repeatForm.scrollTop = repeatPanel.scrollTop = 0;
  }
  function showRepeatDialog(focus: HTMLElement) {
    if (keyboardStartsOnRepeatDialog) repeatForm.inert = true;
    repeatDialog.showModal();
    if (keyboardStartsOnRepeatDialog) repeatForm.inert = false;
    focus.focus();
  }
  function closeRepeat(rule?: string | null) {
    const li = repeating?.li;
    repeating = null;
    repeatDialog.close();
    if (!li) return;
    if (li.isConnected) check(li).focus({ preventScroll: true });
    if (rule !== undefined) void saveRepeat(rows.taskOf(li), rule);
  }
  repeatForm.addEventListener('input', showRepeat);
  repeatForm.addEventListener('change', e => {
    if (e.target === repeatMode) repeatDays.innerHTML = daysHTML(repeatMode.value as RepeatMode, [], MONTH_NAMES[new Date().getMonth()]![0]);
    const kind = e.target instanceof HTMLSelectElement && e.target.matches('[data-kind]') ? e.target : null;
    if (kind) { const which = $<HTMLSelectElement>('[data-which]', kind.closest('[data-day-row]')!); const keep = which.value; which.innerHTML = whichOptions(keep, kind.value); if (!which.value) which.value = 'last'; }
    showRepeat();
  });
  repeatDialog.addEventListener('click', e => {
    const at = e.target instanceof Element ? e.target : null;
    if (e.target === repeatDialog || at?.closest('[data-repeat-cancel]')) closeRepeat();
    else if (at?.closest('[data-repeat-stop]')) void commitRepeat(null);
    const weekday = at?.closest<HTMLElement>('[data-weekday]');
    if (weekday) weekday.setAttribute('aria-pressed', String(weekday.getAttribute('aria-pressed') !== 'true'));
    if (at?.closest('[data-day-add]')) {
      const yearly = repeatMode.value === 'yearly';
      at.closest('[data-day-add]')!.insertAdjacentHTML('beforebegin', dayRowHTML('1', yearly ? MONTH_NAMES[new Date().getMonth()]![0] : undefined));
      if (yearly) at.closest('[data-day-add]')!.remove();
    }
    const removed = at?.closest('[data-day-remove]');
    if (removed) { removed.closest('[data-day-row]')!.remove(); if (repeatMode.value === 'yearly') repeatDays.innerHTML = ADD_DAY; }
    if (weekday || at?.closest('[data-day-add], [data-day-remove]')) showRepeat();
  });
  repeatDialog.addEventListener('cancel', e => { e.preventDefault(); closeRepeat(); });
  repeatForm.addEventListener('submit', e => {
    e.preventDefault();
    const rule = repeatOfDialog();
    if (typeof rule !== 'string') { repeatError.textContent = rule === repeatUntil ? NOT_A_DAY : NOT_A_COUNT; rule.setAttribute('aria-invalid', 'true'); P.shake(rule); rule.focus(); return; }
    void commitRepeat(rule);
  });

  const overwriteDialog = document.createElement('dialog');
  overwriteDialog.className = 'app__overwrite';
  overwriteDialog.dataset.overwrite = '';
  $('.app').append(overwriteDialog);
  const META_NAME: Record<MetaField, string> = { when: 'When', due: 'Due day', repeat: 'Repeat', done: 'Done', cancelled: 'Cancelled' };
  /** A field's value as a person reads it. A day is "Tue, Dec 8", the same words a move toast uses, with none for a clear. */
  const metaValue = (field: MetaField, value: string | null, today: string) => {
    if (value === null) return 'none';
    if (field === 'repeat') return repeatLabel(value);
    if (field === 'when' && value === 'someday') return 'Someday';
    const time = field === 'when' && value.length > 10 ? ' ' + value.slice(11) : '';
    return movedDay(value.slice(0, 10), today) + time;
  };
  const overwriteQuestion = (change: MetadataChange, today: string, movesTo: string | null) =>
    'Change ' + META_NAME[change.field] + ' from ' + metaValue(change.field, change.from, today) + ' to ' + metaValue(change.field, change.to, today) +
    (movesTo ? ' and move to ' + movesTo : '') + '?';
  function clearedWhenMovesTo(change: MetadataChange, changes: readonly MetadataChange[], task: Task | undefined): string | null {
    if (!task || change.field !== 'when' || change.to !== null || shown === 'trash') return null;
    const dueChange = changes.find(other => other.field === 'due');
    const due = dueChange ? dueChange.to ?? undefined : task.due;
    const view = viewOf(fileOf(shown) === 'inbox' ? 'inbox' : 'tasks', { due }, day);
    return view === 'anytime' && view !== shown ? TITLE.anytime : null;
  }
  /** Asks before a save replaces or clears a field that already has a value. Confirm applies it, and Return does when
      Confirm has the keyboard. Return on Cancel, Cancel, and Escape keep the old value. No changes resolves without a
      dialog. Focus starts on Confirm and stays in the dialog. */
  function askOverwrite(changes: readonly MetadataChange[], task?: Task): Promise<boolean> {
    if (!changes.length) return Promise.resolve(true);
    const questions = changes.map(change => overwriteQuestion(change, day, clearedWhenMovesTo(change, changes, task)));
    const heading = questions.length === 1 ? questions[0]! : 'Change these details?';
    const items = questions.length === 1 ? '' : '<ul class="app__overwrite-list">' + questions.map(q => '<li>' + esc(q) + '</li>').join('') + '</ul>';
    overwriteDialog.innerHTML = '<form class="app__overwrite-body">' +
      '<h2 id="overwrite-title">' + esc(heading) + '</h2>' + items +
      '<div class="pt-composer__actions">' + P.Button({ label: 'Cancel', variant: 'ghost' }) +
      P.Button({ label: 'Confirm', variant: 'primary', type: 'submit' }) + '</div></form>';
    overwriteDialog.setAttribute('aria-modal', 'true');
    overwriteDialog.setAttribute('aria-labelledby', 'overwrite-title');
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const confirmBtn = $<HTMLButtonElement>('.pt-btn--primary', overwriteDialog);
    const cancelBtn = $<HTMLButtonElement>('.pt-btn--ghost', overwriteDialog);
    confirmBtn.autofocus = true;
    return new Promise(resolve => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        overwriteDialog.removeEventListener('cancel', onCancel);
        overwriteDialog.removeEventListener('keydown', onKey);
        form.removeEventListener('submit', onSubmit);
        cancelBtn.removeEventListener('click', onCancelClick);
        if (overwriteDialog.open) overwriteDialog.close();
        if (!ok && previous && previous.isConnected && !overwriteDialog.contains(previous)) previous.focus();
        resolve(ok);
      };
      const onCancel = (e: Event) => { e.preventDefault(); finish(false); };
      const onCancelClick = () => finish(false);
      const onSubmit = (e: Event) => { e.preventDefault(); finish(true); };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); return; }
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(document.activeElement !== cancelBtn); return; }
        if (e.key !== 'Tab') return;
        const order = [cancelBtn, confirmBtn];
        const at = order.indexOf(document.activeElement as HTMLButtonElement);
        const next = order[(at + (e.shiftKey ? -1 : 1) + order.length) % order.length]!;
        if (at === -1 || next !== document.activeElement) { e.preventDefault(); next.focus(); }
      };
      const form = $<HTMLFormElement>('form', overwriteDialog);
      overwriteDialog.addEventListener('cancel', onCancel);
      overwriteDialog.addEventListener('keydown', onKey);
      form.addEventListener('submit', onSubmit);
      cancelBtn.addEventListener('click', onCancelClick);
      overwriteDialog.showModal();
      confirmBtn.focus();
    });
  }
  /** Metadata a save would replace or clear. An edit the file would refuse (no words, a new id) reports nothing here;
      the save itself reports that. */
  function overwritesFor(id: TaskId, edit: MetadataEdit): MetadataChange[] {
    if (!text) return [];
    try { return metadataEditOverwrites(parseAll(text)[fileOf(shown)], id, edit); } catch { return []; }
  }
  /** Ask in place of Repeat. Keep its task and form until the person answers. */
  async function commitRepeat(rule: string | null) {
    const li = repeating?.li;
    const task = li ? rows.taskOf(li) : undefined;
    if (task && rule !== (task.repeat ?? null)) {
      const changes = overwritesFor(task.id, { repeat: rule });
      if (changes.length) {
        const focus = document.activeElement;
        repeatDialog.close();
        if (!(await askOverwrite(changes))) {
          showRepeatDialog(focus instanceof HTMLElement && repeatDialog.contains(focus) ? focus : repeatDialog);
          return;
        }
      }
    }
    closeRepeat(rule);
  }

  /** R on a row, then a choice. Writes the task's `repeat` field, or removes it for null; Undo puts the old field, `when` and `due` back.
      A rule that moves the task out of the view on screen says where it went, instead of how it repeats.
      `file` is the file the task is in: a rename may already have moved an Inbox task into Tasks.md. */
  async function saveRepeat(task: Task | undefined, rule: string | null, file: FileId = fileOf(shown)) {
    if (!task || rule === (task.repeat ?? null)) return;
    const from = shown;
    const change = repeatChange(file, task, rule);
    const run = async (edited: Change) => {
      const saved = await edit(edited);
      if (!saved) return null;
      const at = showTasks(saved).findIndex(other => rowKey(other) === rowKey(task));
      const row = at >= 0 ? rows.reveal(at) : undefined;
      if (row) check(row).focus({ preventScroll: true });
      return saved;
    };
    try {
      const saved = await run(change.apply);
      if (!saved) return;
      const home = file === 'inbox' ? 'inbox' : 'tasks';
      const next = placed(saved, home, other => (other.ref !== undefined && other.ref === task.ref) || rowKey(other) === rowKey(task));
      const where = next ? movedToast(from, home, next.task, day) : null;
      const said = where ?? (rule === null ? 'Stopped repeating' : 'Repeats ' + repeatLabel(rule).replace(/^[A-Z]/, c => c.toLowerCase()));
      P.toast(toasts, said, 'Undo', () => { run(change.undo).catch(failed); });
    } catch (e) { await failed(e); }
  }
  keys.addEventListener('click', e => { if (e.target === keys) keys.close(); });

  const finder = $<HTMLDialogElement>('[data-find]');
  finder.innerHTML = FIND;
  const findField = $<HTMLInputElement>('input', finder), findFound = $('[data-find-found]', finder);
  attachRich(findField, typing);
  let findings: Found[] = [];
  function showFound() {
    const today = localDate(new Date());
    findings = text === null ? [] : findTasks(entriesOf(text), findField.value, today).filter(one => one.view);
    findFound.innerHTML = foundHTML(findings, findField.value, today);
  }
  function openFind() {
    if (text === null || finder.open) return;
    closeComposer(false);
    if (s.rename === 'editing') field?.keep();
    showFound();
    finder.showModal();
    findField.focus();
    findField.select();
  }
  function openFound(at: number) {
    const one = findings[at];
    if (!one?.view) return;
    finder.close();
    showMoved(one.view, one.task);
  }
  const foundButtons = () => [...findFound.querySelectorAll<HTMLElement>('[data-find-at]')];
  findField.addEventListener('input', showFound);
  findField.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); const first = foundButtons()[0]; if (first) openFound(Number(first.dataset.findAt)); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); foundButtons()[0]?.focus(); }
  });
  findFound.addEventListener('keydown', e => {
    const buttons = foundButtons(), at = buttons.indexOf(e.target as HTMLElement);
    if (at < 0 || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && at === 0) findField.focus();
    else buttons[Math.min(Math.max(at + (e.key === 'ArrowDown' ? 1 : -1), 0), buttons.length - 1)]?.focus();
  });
  findFound.addEventListener('click', e => {
    const item = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-find-at]') : null;
    if (item) openFound(Number(item.dataset.findAt));
  });
  $('.app__keys-head button', finder).addEventListener('click', () => finder.close());
  finder.addEventListener('click', e => { if (e.target === finder) finder.close(); });
  /** The day a field shows for a `when` or `due`: a date-time shows its day, `someday` shows none. */
  const dayOf = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : '');
  /** The file a task is in once `dates` are saved. An Inbox task given a `when` moves to Tasks.md; any other change stays in its file. */
  function fileAfter(file: FileId, dates: Dates): 'inbox' | 'tasks' {
    return file === 'inbox' && typeof dates.when !== 'string' ? 'inbox' : 'tasks';
  }
  /** The task's dates once `dates` are saved: a date sets the field, null removes it, and a field left out stays. */
  function dated(task: Task, dates: Dates): { when?: string; due?: string } {
    return {
      when: dates.when === undefined ? task.when : dates.when ?? undefined,
      due: dates.due === undefined ? task.due : dates.due ?? undefined,
    };
  }
  /** Writes the task's new `when` and `due`. An Inbox task given a `when` moves to Tasks.md, as T does; Undo puts it back.
      A change that leaves the task in the view on screen says nothing when it is a `when`, and says the due day when it is only a `due`.
      `file` is the file the task is in, which a rename may already have changed, and `li` is its row when that row is still in the view. */
  async function saveDates(li: HTMLElement | undefined, task: Task, dates: Dates, file: FileId) {
    const from = shown, at = li ? rows.indexOf(li) : -1, today = localDate(new Date());
    const change = schedule(file, task, dates);
    const run = async (edited: Change) => { const saved = await edit(edited); return saved && { docs: saved, listed: showTasks(saved) }; };
    try {
      const done = await run(change.apply);
      if (!done) return;
      const now = change.lands(done.docs, day);
      if (shown === from) {
        const index = now === from ? done.listed.findIndex(other => rowKey(other) === rowKey(task)) : at >= 0 ? Math.min(at, done.listed.length - 1) : -1;
        const next = index >= 0 ? rows.reveal(index) : undefined;
        if (next) check(next).focus({ preventScroll: true });
      }
      const where = movedToast(from, fileAfter(file, dates), dated(task, dates), day);
      const said = where ?? (dates.when !== undefined ? null : scheduledLine('due', dates.due ?? null, today).replace(/: $/, ''));
      if (said) P.toast(toasts, said, 'Undo', () => { run(change.undo).catch(failed); });
    } catch (e) { await failed(e); }
  }

  let text: Texts | null = null;    // the files as last read or written; null while no list is shown
  let s = initial;                  // the session: what shows, the form, a rename (session.ts)
  /** Moves the session on by one event, and returns it as it was. */
  const go = (event: SessionEvent) => { const was = s; s = step(s, event); return was; };
  let renamed: HTMLElement | null = null;   // the row whose title is a field or is saving, while s.rename is not 'none'
  /** A card save. `row` is the row at the index the card opened on, which Move to Trash still uses.
      `task` is the task a confirmed field edit applies to, in `file`. `li` is that task's row when it is still in the view. */
  type CardSave = { row?: HTMLElement; li?: HTMLElement; file: FileId; task: Task };
  /** The task's card open now, with its title field: drop() takes it away with no save, keep() puts the old title back,
      settle() saves the title as Return does and resolves with the task once the card is closed, or undefined while it stays
      or the person refuses a metadata change. A patch is a field the card's control is about to write, confirmed with the
      title in one dialog. leave() saves it as the keyboard leaving the card does. */
  let field: { drop(): void; keep(): void; settle(patch?: MetadataEdit): Promise<CardSave | undefined>; leave(): void; input: HTMLInputElement; tapped: boolean } | null = null;
  let titleSaving: Promise<unknown> = Promise.resolve();

  let trashed = 0;            // the number of tasks in Trash, as last drawn
  let confirming = false;     // Trash's header asks "Delete N tasks forever?" in place of its Empty Trash button
  let savingShown = false;    // a save has been waiting, so the header says Saving…
  /** Puts Saving… back after the header is drawn again, beside the title. */
  function paintSaving() {
    head.querySelector('[data-saving]')?.remove();
    if (!savingShown) return;
    const slot = head.querySelector('.pt-view-h > div') ?? head.querySelector('.pt-view-h');
    slot?.insertAdjacentHTML('beforeend', '<p class="app__saving" role="status" data-saving>Saving\u2026</p>');
  }
  function showHeader(canAdd: boolean) {
    showShell();
    const inTrash = shown === 'trash', asks = inTrash && canAdd && trashed > 0;
    confirming &&= asks;
    if (narrow()) {
      // A phone's large title has no action: the add button adds, and Empty Trash sits under the title.
      head.innerHTML = browsing ? P.ViewHeader({ title: 'Browse', large: true })
        : P.ViewHeader({ title: TITLE[shown], large: true, ...(shown === 'today' && { subtitle: shortDate(day, day) }), ...(BROWSED.includes(shown) && { back: 'Browse' }) });
      if (canAdd && !browsing && !inTrash) $('header', head).insertAdjacentHTML('beforeend', FIND_OPENER);
      if (browsing || !asks) { paintSaving(); return; }
      if (!confirming) { $('header', head).insertAdjacentHTML('beforeend', P.Button({ label: 'Empty Trash', variant: 'ghost' })); paintSaving(); return; }
    } else {
      head.innerHTML = P.ViewHeader({ title: TITLE[shown], ...(shown === 'today' && { subtitle: shortDate(day, day) }),
        ...(canAdd && !inTrash && { action: { label: 'New task', variant: 'primary', icon: 'plus', kbd: 'N' } }),
        ...(asks && !confirming && { action: { label: 'Empty Trash', variant: 'ghost' } }) });
      const action = head.querySelector<HTMLElement>('.pt-view-h > .pt-btn'), width = action?.getBoundingClientRect().width;
      if (action && width) action.style.width = Math.ceil(width) + 'px';
      if (canAdd && !inTrash) $('header', head).insertAdjacentHTML('beforeend', FIND_OPENER);
    }
    if (!confirming) { paintSaving(); return; }
    $('header', head).insertAdjacentHTML('beforeend', '<div class="app__confirm" role="group" aria-label="Empty Trash" data-confirm>' +
      '<span>Delete ' + trashed + (trashed === 1 ? ' task' : ' tasks') + ' forever?</span>' +
      P.Button({ label: 'Cancel', variant: 'ghost' }) + P.Button({ label: 'Delete forever', variant: 'danger' }) + '</div>');
    paintSaving();
  }
  /** Shows or takes away the question Empty Trash asks, and puts the keyboard on Cancel or back on Empty Trash. */
  function confirmEmpty(asks: boolean) {
    confirming = asks;
    showHeader(text !== null);
    head.querySelector<HTMLElement>('.pt-btn--ghost:not([data-find-open])')?.focus({ preventScroll: true });
  }
  /** Delete forever. Every task of Trash.md goes; nothing brings them back, so no toast offers Undo. */
  async function emptyTheTrash() {
    confirming = false;
    showHeader(text !== null);   // the question goes at once; a save that fails leaves the tasks and the button
    try {
      const saved = await edit(emptyTrash());
      if (saved) showTasks(saved);
    } catch (e) { await failed(e); }
  }
  /** The control of a row that takes the keyboard: its checkbox, or its Restore button in Trash. */
  const check = (li: Element) => $('.pt-check, .pt-restore', li);
  const showDockCount = (count: number) => { backend.badge(count).catch((e: unknown) => console.error('Dock badge:', reason(e))); };
  function showBadge(view: Counted, count: number, animate: boolean): boolean {
    const label = count ? String(count) : '', stale = badges[view].filter(badge => badge.textContent !== label);
    for (const badge of stale) {
      badge.textContent = label;
      if (animate) P.bump(badge);
    }
    return stale.length > 0;
  }
  /** The Dock icon counts the Inbox and Today together. */
  function showCounts(next: Record<OpenView, number>, animate: boolean) {
    const total = next.inbox + next.today;
    if (total !== counts.inbox + counts.today) showDockCount(total);
    counts = next;
    showBadge('inbox', next.inbox, animate);
    showBadge('today', next.today, animate);
  }

  /** Draws the shown view from the files and counts the views. Returns the tasks it draws. */
  function showTasks(docs: Docs, animate = true): Task[] {
    const views = viewsOf(docs, day), listed = views[shown];
    if (shown === 'trash') { headings = trashHeadingsOf(listed); rows.clear(''); }   // a heading belongs to its day's first row, so every row is drawn again
    if (shown === 'upcoming') {
      const next = upcomingHeadingsOf(listed);
      if (next.size !== headings.size || [...next].some(([id, html]) => headings.get(id) !== html)) { headings = next; rows.clear(''); }
    }
    const count = views.trash.length, changed = count !== trashed;
    trashed = count;
    if (shown === 'trash' && changed) showHeader(true);   // Empty Trash shows only while Trash holds a task, and its question names how many
    rows.show(listed);
    showCounts({ inbox: views.inbox.length, today: views.today.length, upcoming: views.upcoming.length, anytime: views.anytime.length }, animate);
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

  /** Reads the files and redraws the list if their text has changed since it was last drawn.
      `redraw` draws it from the files regardless: the way back after an edit that failed part-way. */
  const load = (redraw = false) => inTurn(async () => {
    let fresh: Texts | null;
    try { fresh = await readFiles(backend); }
    catch (e) { showNotice('unreadable', notice('Could not open ' + FILE_NAME[e instanceof Unreadable ? e.file : 'inbox'], reason(e), offer('Choose another folder'))); return; }
    if (fresh === null) { showNotice('gone', folderGone(offer('Choose folder'))); return; }
    go('shown');
    if (text && sameTexts(fresh, text) && !redraw) return;
    const drawn = text !== null;
    text = fresh;
    if (!drawn) showHeader(true);
    if (!drawn || redraw) rows.clear('');
    showTasks(parseAll(fresh), drawn);
  });
  const failed = (e: unknown) => { toast(reason(e)); return load(true); };

  let syncing: ProSync | null = null;
  let taskFolder: string | null = null;
  let rereadAfterRename = false;
  const reread = () => { if (can(s, 'reread')) { go('reread'); void load(); } else rereadAfterRename = true; };
  const renameEnded = () => { if (rereadAfterRename) { rereadAfterRename = false; reread(); } };
  let syncStarts = 0;
  async function startSync() {
    const thisStart = ++syncStarts;
    syncing?.stop();
    syncing = null;
    const sync = backend.sync;
    if (!sync || (await sync.readRecord('device.json').catch(() => null)) === null) return;
    const generation = await sync.generation().catch((e: unknown) => { console.error(reason(e)); return null; });
    if (generation === null) return;
    const session = sync.session(generation);
    const deviceName = await sync.deviceName().catch(() => '');
    if (thisStart !== syncStarts) return;
    syncing = proSync({
      folder: session.folder, store: session.store, server: sync.server, crypto: sync.crypto, deviceName, run: inTurn, now: Date.now, timers: window,
      onWritten: reread, taskFolder: async () => taskFolder, signOut: why => sync.signOut(why, generation),
      onStatus: status => { session.publish(status).catch((e: unknown) => { console.error(reason(e)); }); },
    });
    syncing.start();
  }
  const failedAfter = (said: HTMLElement) => (e: unknown) => { dismiss(said); return failed(e); };

  /** Saves one change, waits until no edit or read is left in the queue, and resolves with the files as they then are: this
      change and every one asked for while it waited, such as a tick clicked while a rename was saving. A caller draws that,
      never a file older than the screen. Null when a read failed meanwhile and the window shows why instead of the list.
      Rejects when this change cannot be made or saved. */
  const edit = async (change: Change): Promise<Docs | null> => {
    const waiting = setTimeout(() => { savingShown = true; paintSaving(); }, 2000);
    try {
      await inTurn(async () => {
        let out: Texts;
        try { out = await save(backend, change); }
        catch (e) { if (e instanceof FolderGone) showNotice('gone', folderGone(offer('Choose folder'))); throw e; }
        if (text !== null) text = out;   // over a notice the notice stays: only a read draws the list again
      });
      syncing?.changed();
    } finally {
      clearTimeout(waiting);
      if (savingShown) { savingShown = false; paintSaving(); }
    }
    let last: Promise<unknown>;
    do { last = queue; await last; } while (last !== queue);   // a turn queued while waiting is waited for too
    return text === null ? null : parseAll(text);
  };

  function openComposer() {
    if (shown === 'trash' || browsing || !can(s, 'openComposer')) return;
    go('openComposer');
    input.value = '';
    composerTyping.refresh();
    clearError();
    showComposer();
  }
  function showComposer() {
    if (shell && narrow()) {
      $('.pt-sheet', shell.sheet).append(form);
      shell.fab.setAttribute('aria-expanded', 'true');
      for (const el of shell.behindSheet) el.inert = true;
      P.openSheet(shell.sheet);
      return;
    }
    $('div', composer).append(form);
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
    if (shell?.sheet.classList.contains('is-open')) {
      P.closeSheet(shell.sheet);
      for (const el of shell.behindSheet) el.inert = false;
      shell.fab.setAttribute('aria-expanded', 'false');
      if (returnFocus) shell.fab.focus({ preventScroll: true });
    } else if (returnFocus) head.querySelector<HTMLElement>('.pt-btn')?.focus({ preventScroll: true });
    if (restartWaits) restartForUpdate();
  }
  function moveComposerToLayout() {
    const caret = [input.selectionStart, input.selectionEnd, input.selectionDirection ?? undefined] as const;
    const focused = lastFocusedInForm;
    hideComposer(false);
    showComposer();
    input.setSelectionRange(...caret);
    if (focused !== input) focused.focus({ preventScroll: true });
  }
  function clearError() {
    error.textContent = '';
    input.removeAttribute('aria-invalid');
  }

  async function add() {
    if (!can(s, 'startAdd')) return;
    const started = performance.now();
    const today = localDate(new Date());
    const title = resolveTypedWhen(cleanTitle(input.value), today);
    if (!titleOf(title)) {
      error.textContent = NO_TITLE;
      input.setAttribute('aria-invalid', 'true');
      P.shake(form);
      input.focus();
      return;
    }
    const to = shown;
    if (to === 'trash') return;
    go('startAdd');
    let next: Docs | null;
    try {
      next = await edit(addTask(to, title, today));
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
    const saved = added(next, to, title, day);
    if (!saved) {
      toast('"' + title + '" is saved at the end of ' + FILE_NAME[fileOf(to)] + ', but a line above it hides it.');
      performance.measure('plaintask:add', { start: started });
      return;
    }
    if (saved.view === shown) {
      const row = rows.reveal(listed.findIndex(other => rowKey(other) === rowKey(saved.task)));
      if (row) P.enter($('.pt-task', row));
    }
    // The same toast as a when that moves a task already on screen. Typed into the new task, so Show opens that list,
    // as a when typed into a title does. A when that leaves the task in the list on screen says nothing.
    const where = movedToast(to, saved.view === 'inbox' ? 'inbox' : 'tasks', saved.task, day);
    if (where) P.toast(toasts, where, 'Show', () => { showMoved(saved.view, saved.task); });
    performance.measure('plaintask:add', { start: started });
  }

  /** Marks a row as leaving its list and lowers that list's count. Returns what to run once the row has folded away. */
  function leave(li: HTMLElement, from: OpenView): () => void {
    const hadFocus = li.contains(document.activeElement);
    rows.leave(li);
    showCounts({ ...counts, [from]: counts[from] - 1 }, true);
    return () => {
      const next = hadFocus ? rows.beside(li) : undefined;
      if (!rows.drop(li)) return;   // the list was drawn again while the row was folding (Undo, or the file changed)
      // The fold moved the keyboard to the neighbouring row. If that row is leaving too, or there was none, find one that is staying.
      const at = rowOf(document.activeElement);
      const lost = document.activeElement === document.body || (at && !rows.taskOf(at));
      if (hadFocus && lost && next) check(next).focus({ preventScroll: true });
    };
  }

  function complete(li: HTMLElement) {
    const task = rows.taskOf(li), from = shown;
    if (!task || from === 'trash') return;
    const id = task.id, file = fileOf(from);
    const started = performance.now();
    P.complete($('.pt-task', li), leave(li, from));
    const done = completion(file, task, localDate(new Date()));
    const said = P.toast(toasts, 'Completed', 'Undo', () => { void undo(li, id, file, done.undo); });
    // Draws the list from the saved file, which holds what another editor changed since the last read. With no such
    // change the file's open tasks are the rows on screen less the ticked one, and rows.show() then changes nothing.
    edit(done.apply).then(saved => { if (saved) showTasks(saved); }).catch(failedAfter(said));
    performance.measure('plaintask:tick', { start: started });
  }

  /** Delete or Backspace on a row, Move to Trash in its menu or card, or a swipe left on a phone. Moves the task's lines to the end of Trash.md; Undo
      moves them back to where they were. */
  function moveToTrash(li: HTMLElement) {
    const task = rows.taskOf(li), from = shown;
    if (!task || from === 'trash' || (s.rename !== 'none' && li === renamed)) return;
    const file = fileOf(from);
    P.trash($('.pt-task', li), leave(li, from));
    const deleted = trashTask(file, task, localDate(new Date()));
    const said = P.toast(toasts, 'Moved to Trash', 'Undo', () => { void undo(li, task.id, file, deleted.undo); });
    edit(deleted.apply).then(saved => { if (saved) showTasks(saved); }).catch(failedAfter(said));
  }

  /** Restore on a Trash row. Moves the task's lines to the end of the list it was deleted from. */
  async function restoreTask(li: HTMLElement) {
    const task = rows.taskOf(li), at = rows.indexOf(li);
    if (!task) return;
    try {
      const saved = await edit(restore(task));
      if (!saved) return;
      const listed = showTasks(saved);
      const next = shown === 'trash' ? rows.reveal(Math.min(at, listed.length - 1)) : undefined;
      if (next) check(next).focus({ preventScroll: true });
      toast('Restored');
    } catch (e) { await failed(e); }
  }

  /** Takes a tick or a move to Trash back with its `undo`, which edits run after the change's own edit. */
  async function undo(li: HTMLElement, id: TaskId, file: FileId, undone: Change) {
    try {
      const saved = await edit(undone);
      if (!saved) return;
      rows.drop(li);
      const listed = showTasks(saved);
      const back = fileOf(shown) === file ? rows.row(listed.findIndex(task => rowKey(task) === key(id))) : undefined;
      if (back) P.enter($('.pt-task', back));
    } catch (e) { await failed(e); }
  }

  /** T on a row. In the Inbox it moves the task's lines to the end of Tasks.md with `when:<today>`, which puts it in
      Today; Undo moves them back to where they were. In the other lists it plans the task for today, or takes away
      the plan of a task planned for today or earlier. */
  async function planForToday(li: HTMLElement) {
    const task = rows.taskOf(li);
    if (!task || s.rename !== 'none') return;
    const from = shown, at = rows.indexOf(li), today = localDate(new Date());
    const plan = planTask(fileOf(from), task, today);
    const run = async (change: Change) => { const saved = await edit(change); return saved && { docs: saved, listed: showTasks(saved) }; };
    try {
      const done = await run(plan.apply);
      if (!done) return;
      const now = plan.lands(done.docs, day);
      if (shown === from) {
        const index = now === from ? done.listed.findIndex(other => rowKey(other) === rowKey(task)) : Math.min(at, done.listed.length - 1);
        const next = rows.reveal(index);
        if (next) check(next).focus({ preventScroll: true });
      }
      const where = movedToast(from, 'tasks', { when: plan.removes ? undefined : today, due: task.due }, day);
      const said = where ?? (plan.removes ? 'Plan removed' : 'Planned for today');
      P.toast(toasts, said, 'Undo', () => { run(plan.undo).catch(failed); });
    } catch (e) { await failed(e); }
  }

  /** The row a menu opened from a right-click is for, until the person picks a choice or opens another. */
  let menuFor: HTMLElement | null = null;
  function openMenu(li: HTMLElement) {
    if (!rows.taskOf(li) || (s.rename !== 'none' && li === renamed)) return;
    check(li).focus({ preventScroll: true });
    menuFor = li;
    const choices: (MenuChoice | null)[] = shown === 'trash' ? [{ id: 'restore', label: 'Restore' }] : [
      { id: 'when', label: 'When…' }, { id: 'due', label: 'Due…' }, { id: 'repeat', label: 'Repeat…' }, null,
      { id: 'rename', label: 'Rename' }, { id: 'complete', label: 'Complete' }, null,
      { id: 'trash', label: 'Move to Trash' },
    ];
    backend.showMenu(choices).catch((e: unknown) => { toast(reason(e)); });
  }
  function chooseFromMenu(id: string) {
    const li = menuFor;
    menuFor = null;
    if (!li?.isConnected || !rows.taskOf(li)) return;
    if (id === 'when' || id === 'due') openDayPicker(li, id);
    else if (id === 'repeat') openRepeat(li);
    else if (id === 'rename') startRename(li);
    else if (id === 'complete') complete(li);
    else if (id === 'trash') moveToTrash(li);
    else if (id === 'restore') void restoreTask(li);
  }
  await backend.onMenu(chooseFromMenu);

  /** A phone's Browse tab, or the back button over a list Browse opened. */
  function openBrowse() {
    closeComposer(false);
    if (s.rename === 'editing') field?.keep();
    confirming = false;
    browsing = true;
    showHeader(text !== null);
  }

  const VIEWS_IN = { inbox: ['inbox'], tasks: ['today', 'upcoming', 'anytime'] } as const;
  /** An open task `match` finds in `file`, and the view it is in. A task of the other file with the same title is not it. */
  function placed(docs: Docs, file: 'inbox' | 'tasks', match: (task: Task) => boolean): { view: OpenView; task: Task } | undefined {
    const views = viewsOf(docs, day);
    for (const view of VIEWS_IN[file]) {
      const found = views[view].find(match);
      if (found) return { view, task: found };
    }
    return undefined;
  }
  /** The task a rename left in `file`, found by its id when the words are unchanged, or by the new title when only one task there has it. */
  function afterRename(docs: Docs, file: 'inbox' | 'tasks', before: Task, words: string): { view: OpenView; task: Task } | undefined {
    if (before.ref !== undefined) {
      const byRef = placed(docs, file, other => other.ref === before.ref);
      if (byRef) return byRef;
    }
    if (words === before.title) return placed(docs, file, other => rowKey(other) === rowKey(before));
    const views = viewsOf(docs, day);
    const hits = VIEWS_IN[file].flatMap(view => views[view].filter(task => task.title === words).map(task => ({ view, task })));
    return hits.length === 1 ? hits[0] : undefined;
  }
  /** The task a confirmed field edit follows after a rename. A task with a ^id is that task in whichever file it is in now,
      including after an Inbox task moves to Tasks.md and another task takes its old place. A task with no ^id is the one
      afterRename finds in the file the rename left it in. */
  function savedTask(docs: Docs, before: Task, words: string, file: FileId): { file: 'inbox' | 'tasks'; view: OpenView; task: Task } | undefined {
    if (before.ref !== undefined) {
      for (const live of ['inbox', 'tasks'] as const) {
        const hit = placed(docs, live, other => other.ref === before.ref);
        if (hit) return { file: live, ...hit };
      }
    }
    const home = file === 'inbox' && afterRename(docs, 'inbox', before, words) === undefined ? 'tasks' : file;
    if (home === 'trash') return undefined;
    const found = afterRename(docs, home, before, words);
    return found ? { file: home, ...found } : undefined;
  }
  /** Opens `view` and marks the task's row, as Show on a move toast does. */
  function showMoved(view: ViewId, task: Task) {
    picked[view] = rowKey(task);
    select(view);
    const li = rowOf(document.activeElement, '.pt-check');
    if (li) P.enter($('.pt-task', li));
  }

  function select(next: ViewId) {
    const fromBrowse = browsing;
    browsing = false;
    if (next === shown && !fromBrowse) return;
    closeComposer(false);
    if (s.rename === 'editing') field?.keep();
    confirming = false;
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

  /** Opening grows the shell out of the row (240ms, a slight settle); closing folds it back (160ms). The layout takes its
      final size in the same turn, and the inverse transform hides that jump, so height is never animated. A second open
      or close starts again from what is on screen: Escape in the middle does not leave the card half open. */
  const CARD_OPEN_MS = 240, CARD_CLOSE_MS = 160;
  const CARD_OPEN_EASE = 'cubic-bezier(.22, 1.08, .36, 1)';   // a slight settle; the design system's spring bounces too far
  const CARD_CLOSE_EASE = 'cubic-bezier(.2, .8, .2, 1)';       // the same curve as --ease-out
  const RISE_MS = 24;
  let motionFrame = 0, motionGen = 0, motionPending = false;
  let cardAnims: Animation[] = [];
  const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function clearMoveMarks(): void {
    for (const el of list.querySelectorAll<HTMLElement>('[data-card-move]')) {
      el.style.transform = '';
      el.style.pointerEvents = '';
      delete el.dataset.cardMove;
    }
  }
  function haltMotion(): void {
    if (motionFrame) cancelAnimationFrame(motionFrame);
    motionFrame = 0;
    motionGen += 1;
    motionPending = false;
    for (const anim of cardAnims) anim.cancel();
    cardAnims = [];
    clearMoveMarks();
  }
  /** Drops a shell that has finished shrinking. An open card's shell stays: it is the card's surface. */
  function stripClosing(): void {
    for (const task of list.querySelectorAll<HTMLElement>('.pt-task.is-card-closing')) {
      task.classList.remove('is-card-closing');
      task.style.transform = '';
      task.querySelector('.app__card-shell')?.remove();
    }
    const app = $('.app');
    app.classList.remove('is-card-closing');
    if (!document.querySelector('.pt-task.is-card')) app.classList.remove('is-card-open');
  }
  function ensureShell(task: HTMLElement): void {
    if (task.querySelector('.app__card-shell')) return;
    const shell = document.createElement('div');
    shell.className = 'app__card-shell';
    shell.setAttribute('aria-hidden', 'true');
    task.prepend(shell);
  }
  /** The title, then When, Due day and Repeat, each a step after the shell starts growing.
      Reduced motion leaves them where they are: the card appears whole. */
  function riseIn(field: HTMLElement, card: HTMLElement): void {
    if (prefersReducedMotion()) return;
    const parts: HTMLElement[] = [field];
    for (const kind of ['when', 'due', 'repeat'] as const) {
      const part = card.querySelector<HTMLElement>('[data-chip="' + kind + '"]') ?? card.querySelector<HTMLElement>('[data-card-open="' + kind + '"]');
      if (part) parts.push(part);
    }
    parts.forEach((el, i) => { el.classList.add('app__card-rise'); el.style.animationDelay = (RISE_MS + i * RISE_MS) + 'ms'; });
  }
  /** Plays `mutate` (the card appearing or disappearing) and moves the shell and the other rows from where they were. */
  function playCardMotion(ms: number, ease: string, mutate: () => void, tasks: readonly HTMLElement[]): void {
    const app = $('.app');
    app.style.setProperty('--card-ms', ms + 'ms');
    app.style.setProperty('--card-ease', ease);
    if (prefersReducedMotion()) { haltMotion(); mutate(); stripClosing(); return; }
    const rowsBefore = new Map<HTMLElement, { top: number }>();
    for (const li of list.querySelectorAll<HTMLElement>('li[data-row]')) rowsBefore.set(li, { top: li.getBoundingClientRect().top });
    const shellsBefore = new Map<HTMLElement, { top: number; height: number }>();
    const seen = new Set<HTMLElement>(tasks);
    for (const task of list.querySelectorAll<HTMLElement>('.pt-task.is-card, .pt-task.is-card-closing')) seen.add(task);
    for (const task of seen) {
      if (!task.isConnected) continue;
      const shell = task.querySelector<HTMLElement>('.app__card-shell');
      const rect = task.getBoundingClientRect();
      shellsBefore.set(task, { top: rect.top, height: shell ? shell.getBoundingClientRect().height : rect.height });
    }
    haltMotion();
    const gen = motionGen;
    mutate();
    const moves: { el: HTMLElement; transform: string }[] = [];
    for (const li of list.querySelectorAll<HTMLElement>('li[data-row]')) {
      const before = rowsBefore.get(li);
      if (!before) continue;
      const dy = before.top - li.getBoundingClientRect().top;
      if (Math.abs(dy) >= 0.5) moves.push({ el: li, transform: 'translateY(' + dy + 'px)' });
    }
    for (const [task, before] of shellsBefore) {
      if (!task.isConnected) continue;
      const dy = before.top - task.getBoundingClientRect().top;
      if (Math.abs(dy) >= 0.5) moves.push({ el: task, transform: 'translateY(' + dy + 'px)' });
      const shell = task.querySelector<HTMLElement>('.app__card-shell');
      if (!shell) continue;
      const height = shell.getBoundingClientRect().height;
      const scale = height > 0 ? before.height / height : 1;
      if (Number.isFinite(scale) && Math.abs(scale - 1) >= 0.012) moves.push({ el: shell, transform: 'scaleY(' + scale + ')' });
      else if (!task.classList.contains('is-card')) { shell.remove(); task.classList.remove('is-card-closing'); }
    }
    for (const move of moves) {
      move.el.style.transform = move.transform;
      move.el.dataset.cardMove = '';
      if (move.el.tagName === 'LI') move.el.style.pointerEvents = 'none';   // a sliding row is not where the pointer sees it
    }
    motionPending = true;
    const stillMoving = (anim: Animation) => {
      const target = anim.effect instanceof KeyframeEffect ? anim.effect.target : null;
      const state = anim.playState as string;   // 'pending' until the first frame; the DOM lib here does not name it
      return target instanceof HTMLElement && target.isConnected && (state === 'running' || state === 'pending');
    };
    const clean = () => {
      if (gen !== motionGen || motionPending) return;
      if (cardAnims.some(stillMoving)) return;
      clearMoveMarks();
      stripClosing();
    };
    // The inverse transform is already on the element, so the first paint shows the row where it was. The animation
    // plays on top of that inline transform; clearing the inline style is what the finish does, once the animation
    // has arrived, so the row does not snap back to the start.
    motionFrame = requestAnimationFrame(() => {
      if (gen !== motionGen) return;
      motionFrame = 0;
      motionPending = false;
      for (const move of moves) {
        if (!move.el.isConnected || !move.el.style.transform) continue;
        const from = move.el.style.transform;
        const anim = move.el.animate([{ transform: from }, { transform: 'none' }], { duration: ms, easing: ease, fill: 'forwards' });
        anim.addEventListener('finish', () => {
          const target = anim.effect instanceof KeyframeEffect ? anim.effect.target : null;
          if (target instanceof HTMLElement) target.style.transform = '';
          anim.cancel();
          clean();
        });
        cardAnims.push(anim);
      }
      clean();
    });
    window.setTimeout(clean, ms + 100);
  }

  /** Return on a row, a double-click on the row, or a tap on a phone: opens the task's card in the row. Its title is a field
      holding the words and tags; under it are the task's plan, due day and repeat, with the buttons T and R have.
      Return, or the keyboard leaving the card, saves the title; Escape keeps the old one. False when the card cannot open. */
  function startRename(li: HTMLElement, focusTitle = true): boolean {
    const task = rows.taskOf(li), id = task?.id, file = fileOf(shown);
    if (shown === 'trash' || !can(s, 'startRename') || !task || !id) return false;
    const opened = [id.title, ...task.tags.map(tag => '#' + tag)].join(' ');
    const at = rows.indexOf(li), label = $('.pt-task__title', li), row = $('.pt-task', li), body = $('.pt-task__body', li);
    const input = document.createElement('input');
    input.className = 'app__rename';
    input.value = opened;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Rename: ' + id.title);
    const renameTyping = attachRich(input, typing);
    const fields: CardField[] = [];
    if (task.when !== undefined) { const label = whenLabel(task.when, day); fields.push({ kind: 'when', label, name: 'When: ' + label, clear: 'Remove plan' }); }
    if (task.due !== undefined) { const label = dueLabel(task.due, day); fields.push({ kind: 'due', label, name: label, soon: dueSoon(task.due, day), clear: 'Remove due day' }); }
    if (task.repeat !== undefined) { const label = repeatLabel(task.repeat); fields.push({ kind: 'repeat', label, name: 'Repeat: ' + label, clear: 'Stop repeating' }); }
    playCardMotion(CARD_OPEN_MS, CARD_OPEN_EASE, () => {
      label.hidden = true;
      label.after(renameTyping.box);
      body.insertAdjacentHTML('beforeend', cardHTML(fields));
      const openedCard = $('.app__card', body);
      row.classList.add('is-card');
      row.classList.remove('is-card-closing');
      ensureShell(row);
      $('.app').classList.add('is-card-open');
      $('.app').classList.remove('is-card-closing');
      // Whole-pixel widths, as the header's button has, so a chip's hover fill ends on a pixel edge.
      for (const chip of openedCard.querySelectorAll<HTMLElement>('.pt-chip')) { const width = chip.getBoundingClientRect().width; if (width) chip.style.width = Math.ceil(width) + 'px'; }
      riseIn(input, openedCard);
    }, [row]);
    const card = $('.app__card', body);
    renamed = li;
    go('startRename');
    if (focusTitle) {
      input.focus({ preventScroll: true });
      input.select();
    } else li.scrollIntoView({ block: 'nearest' });

    let settled = false, asking = false;   // asking: the overwrite dialog is up, so a blur must not save again
    const listening = new AbortController();
    /** The card's task as it was opened, still in the view, for a save that does not rename it. */
    const asOpened = (): CardSave => ({ row: li, li, file, task });
    /** Takes the card away and shows the title again. The shell shrinks back into the row after the field is gone. */
    const close = () => {
      closePicker();
      if (!row.isConnected) {
        renameTyping.remove();
        card.remove();
        row.classList.remove('is-card', 'is-card-closing');
        label.hidden = false;
        if (!document.querySelector('.pt-task.is-card')) $('.app').classList.remove('is-card-open', 'is-card-closing');
        return;
      }
      if (!row.classList.contains('is-card') && !row.classList.contains('is-card-closing')) return;
      playCardMotion(CARD_CLOSE_MS, CARD_CLOSE_EASE, () => {
        renameTyping.remove();
        card.remove();
        row.classList.remove('is-card');
        row.classList.add('is-card-closing');
        label.hidden = false;
        const app = $('.app');
        if (!document.querySelector('.pt-task.is-card')) { app.classList.remove('is-card-open'); app.classList.add('is-card-closing'); }
      }, [row]);
    };
    const drop = () => {
      settled = true;   // before the field leaves the page, so the blur that may cause does not save it
      field = null;
      listening.abort();
      close();
    };
    const keep = (returnFocus: boolean) => {
      drop();
      go('keepRename');
      renameEnded();
      if (returnFocus) check(li).focus({ preventScroll: true });
    };
    const save = async (byKey: boolean, patch?: MetadataEdit): Promise<CardSave | undefined> => {
      if (settled || asking) return undefined;
      const title = resolveTypedWhen(cleanTitle(input.value), day);
      const named = titleOf(title) !== '';
      if (!named && byKey) {
        row.getAnimations().forEach(anim => anim.cancel());   // the shake owns the row's transform; the shell keeps growing
        row.style.transform = '';
        input.setAttribute('aria-invalid', 'true');
        P.shake(row);
        input.focus();
        return undefined;
      }
      if (!named) { keep(byKey); return asOpened(); }
      const titleChanged = title !== opened;
      const hasPatch = patch !== undefined && (patch.when !== undefined || patch.due !== undefined || patch.repeat !== undefined);
      if (!titleChanged && !hasPatch) { keep(byKey); return asOpened(); }
      const changes = overwritesFor(id, { ...(titleChanged && { title }), ...patch });
      if (changes.length) {
        asking = true;
        const ok = await askOverwrite(changes, task);
        asking = false;
        if (settled) return undefined;
        if (!ok) { input.focus(); return undefined; }
      }
      if (!titleChanged) { keep(byKey); return asOpened(); }
      settled = true;
      field = null;
      listening.abort();
      const from = shown;
      go('saveRename');
      const written = write(title, byKey, from);
      titleSaving = written;
      return written;
    };
    const write = async (title: string, byKey: boolean, from: ViewId): Promise<CardSave | undefined> => {
      try {
        const saved = await edit(rename(file, id, title, day));
        go('renameSaved');
        renameEnded();
        // A redraw replaces the row, card and all, unless the row draws the same, as when only a tag moved before the words.
        close();
        if (!saved) return undefined;
        showTasks(saved);
        const home = file === 'inbox' && afterRename(saved, 'inbox', task, titleOf(title)) === undefined ? 'tasks' : file;
        const found = home === 'trash' ? undefined : afterRename(saved, home, task, titleOf(title));
        const where = found ? movedToast(from, home === 'inbox' ? 'inbox' : 'tasks', found.task, day) : null;
        // The toast has one action. A rename has no Undo, so Show opens the view the task moved to and marks its row.
        if (where && found) P.toast(toasts, where, 'Show', () => { showMoved(found.view, found.task); });
        const openedRow = byKey ? rows.reveal(at) : rows.row(at);
        if (openedRow && byKey) check(openedRow).focus({ preventScroll: true });
        // The row at the opened index is whoever is there now. A confirmed field edit follows the renamed task instead,
        // including after it leaves this view. Move to Trash still uses that row.
        const target = savedTask(saved, task, titleOf(title), file);
        if (target) {
          const still = target.view === shown ? rows.byKey(rowKey(target.task)) : undefined;
          return { row: openedRow, li: still, file: target.file, task: target.task };
        }
        const visible = openedRow ? rows.taskOf(openedRow) : undefined;
        if (!visible) return undefined;
        return { row: openedRow, li: openedRow, file: fileOf(shown), task: visible };
      } catch (e) {
        go('renameFailed');
        renameEnded();
        close();
        await failed(e);
        return undefined;
      }
    };
    field = { drop, keep: () => keep(false), settle: patch => save(true, patch), leave: () => void save(false), input, tapped: !focusTitle };
    const on = { signal: listening.signal };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); void save(true); } }, on);
    body.addEventListener('keydown', e => { if (e.key === 'Escape' && !overwriteDialog.open) { e.preventDefault(); e.stopPropagation(); keep(true); } }, on);
    input.addEventListener('input', () => input.removeAttribute('aria-invalid'), on);
    // A click on the card keeps the keyboard in the title field: WebKit gives a clicked button no focus, so the field would lose it to nothing.
    card.addEventListener('mousedown', e => { e.preventDefault(); }, on);
    // The day picker is the card's too, though it is drawn over the page so the row's fold does not clip it.
    body.addEventListener('focusout', e => {
      if (asking || overwriteDialog.open) return;
      if (!(e.relatedTarget instanceof Node && (body.contains(e.relatedTarget) || picker.contains(e.relatedTarget) || overwriteDialog.contains(e.relatedTarget)))) void save(false);
    }, on);
    if (!focusTitle) {
      document.addEventListener('click', e => { if (!(e.target instanceof Node && (body.contains(e.target) || picker.contains(e.target)))) void save(false); }, { ...on, capture: true });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); keep(true); } }, on);
    }
    return true;
  }

  /** A button on the open card that needs the row: saves the title as Return does, then acts on the row at the index
      the card opened on. `patch` is confirmed together with the title, so the action does not ask a second time. */
  async function fromCard(act: (li: HTMLElement, task: Task) => unknown, patch?: MetadataEdit) {
    const saved = await field?.settle(patch);
    const li = saved?.row;
    const task = li ? rows.taskOf(li) : undefined;
    if (li && task) act(li, task);
  }
  /** A confirmed When, Due or Repeat edit: saves the title as Return does, then applies the edit to that task
      even when the rename moved it out of the view. */
  async function fromCardEdit(act: (saved: CardSave) => unknown, patch?: MetadataEdit) {
    const saved = await field?.settle(patch);
    if (saved) act(saved);
  }
  /** A chip or icon on the card: When and Due open the day picker, Repeat the Repeat dialog. */
  function openField(kind: CardKind, opener: HTMLElement) {
    if (kind === 'repeat') void fromCard(li => openRepeat(li));
    else if (picking?.opener === opener) closePicker(true);
    else if (renamed) openPicker(kind, opener, renamed);
  }
  /** A chip's ×: takes the field off the task. Clearing a set field asks first; Cancel leaves the card and the field. */
  function clearField(kind: CardKind) {
    const patch: MetadataEdit = { [kind]: null };
    if (kind === 'repeat') void fromCardEdit(({ task, file }) => saveRepeat(task, null, file), patch);
    else void fromCardEdit(({ li, task, file }) => saveDates(li, task, { [kind]: null }, file), patch);
  }

  /** When… or Due… in a row's menu: opens the task's card with that field's day picker open. */
  function openDayPicker(li: HTMLElement, kind: 'when' | 'due') {
    if (!startRename(li)) return;
    const card = $('.app__card', li);
    openField(kind, card.querySelector<HTMLElement>('[data-chip="' + kind + '"] .pt-chip__open') ?? $<HTMLElement>('[data-card-open="' + kind + '"]', card));
  }

  /** The card's day picker for `when` or `due`: Today, then a month of days. It is drawn over the page under the button that opened it. */
  const picker = document.createElement('div');
  picker.className = 'app__picker';
  picker.hidden = true;
  document.body.append(picker);
  let picking: { kind: 'when' | 'due'; opener: HTMLElement; li: HTMLElement; month: string; chosen: string; typing: boolean } | null = null;
  function openPicker(kind: 'when' | 'due', opener: HTMLElement, li: HTMLElement) {
    const task = rows.taskOf(li);
    if (!task) return;
    const chosen = dayOf(task[kind]), today = localDate(new Date());
    picking = { kind, opener, li, month: (chosen || today).slice(0, 7), chosen, typing: !field?.tapped && document.activeElement === field?.input };
    drawPicker();
    picker.hidden = false;
    placePicker();
    $<HTMLElement>('.pt-daypicker__grid [data-pick="' + (chosen || today) + '"]', picker).focus();
  }
  /** Takes the picker away. With `back`, or when the title field did not have the keyboard or its card was opened by a tap, it goes to the button that opened it. */
  function closePicker(back = false) {
    if (!picking) return;
    const { opener, typing } = picking;
    picking = null;
    if (back && opener.isConnected) opener.focus();
    else if (picker.contains(document.activeElement)) (typing ? field?.input : opener)?.focus({ preventScroll: true });
    picker.hidden = true;
    picker.innerHTML = '';
  }
  let drawing = false;   // the picker's days are being drawn again, so the focus they lose does not close it
  function drawPicker() {
    if (!picking) return;
    drawing = true;
    const { kind, month, chosen } = picking;
    picker.innerHTML = P.DayPicker({ label: kind === 'when' ? 'When' : 'Due', month, today: localDate(new Date()), ...(chosen && { chosen }) });
    drawing = false;
  }
  /** Puts the picker under its button, or over it where there is no room below, inside the window. */
  function placePicker() {
    if (!picking) return;
    const at = picking.opener.getBoundingClientRect(), width = picker.offsetWidth, height = picker.offsetHeight, gap = 4;
    const main = $('.app__main'), box = main.getBoundingClientRect(), { paddingTop, paddingBottom } = getComputedStyle(main);
    const keep = getComputedStyle(picker), fromEdge = (margin: string) => 8 + parseFloat(margin);
    const right = Math.min(innerWidth - fromEdge(keep.scrollMarginRight), box.right - 8), first = Math.max(fromEdge(keep.scrollMarginTop), box.top + parseFloat(paddingTop) + 8), last = Math.min(innerHeight - fromEdge(keep.scrollMarginBottom), box.bottom - parseFloat(paddingBottom) - 8);
    const left = Math.round(Math.max(fromEdge(keep.scrollMarginLeft), Math.min(at.left, right - width)));
    const top = Math.round(at.bottom + gap + height <= last ? at.bottom + gap : Math.max(first, at.top - gap - height));
    picker.style.left = left + 'px';
    picker.style.top = top + 'px';
  }
  /** A day chosen in the picker: saves the title as Return does, then writes the day. A day that replaces one the task
      already has asks first, together with any field the title would replace. */
  function pick(date: string) {
    const kind = picking?.kind;
    if (!kind) return;
    closePicker();
    const patch: MetadataEdit = { [kind]: date };
    void fromCardEdit(({ li, task, file }) => { if (dayOf(task[kind]) !== date) void saveDates(li, task, { [kind]: date }, file); }, patch);
  }
  picker.addEventListener('mousedown', e => { e.preventDefault(); });   // WebKit gives a clicked button no focus: keep the keyboard where it is
  picker.addEventListener('click', e => {
    const at = e.target instanceof Element ? e.target : null;
    const day = at?.closest<HTMLElement>('[data-pick]'), step = at?.closest<HTMLElement>('[data-month-step]');
    if (day) pick(day.dataset.pick!);
    else if (step && picking) {
      const back = document.activeElement === step;
      picking.month = addMonths(picking.month, Number(step.dataset.monthStep));
      drawPicker();
      if (back) $<HTMLElement>('[data-month-step="' + step.dataset.monthStep + '"]', picker).focus();
      else if (!picker.contains(document.activeElement)) $<HTMLElement>('.pt-daypicker__grid [tabindex="0"]', picker).focus();
    }
  });
  picker.addEventListener('keydown', e => {
    e.stopPropagation();   // the page's own keys, such as j and Return on a row, are not the picker's
    if (!picking) return;
    if (e.key === 'Escape') { e.preventDefault(); closePicker(true); return; }
    const from = e.target instanceof HTMLElement && e.target.closest('.pt-daypicker__grid') ? e.target.dataset.pick : undefined;
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    const months = { PageUp: -1, PageDown: 1 }[e.key];
    if (!from || (by === undefined && months === undefined)) return;
    e.preventDefault();
    const to = by !== undefined ? addDays(from, by) : addMonths(from.slice(0, 7), months!) + from.slice(7);
    const day = to;
    picking.month = day.slice(0, 7);
    drawPicker();
    const next = picker.querySelector<HTMLElement>('.pt-daypicker__grid [data-pick="' + day + '"]') ?? [...picker.querySelectorAll<HTMLElement>('.pt-daypicker__grid [data-pick]')].at(-1)!;
    for (const other of picker.querySelectorAll<HTMLElement>('.pt-daypicker__grid [data-pick]')) other.tabIndex = other === next ? 0 : -1;
    next.focus();
  });
  picker.addEventListener('focusout', e => {
    const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (drawing || !picking || (to && picker.contains(to))) return;
    const inCard = to && renamed?.contains(to);
    closePicker();
    if (!inCard) field?.leave();
  });
  // A press anywhere else takes the picker away; the card stays open when the press is on it.
  document.addEventListener('mousedown', e => {
    if (picking && e.target instanceof Node && !picker.contains(e.target) && !picking.opener.contains(e.target)) closePicker();
  }, true);
  function showOpener() {
    if (!picking) return;
    const shown = scroll.getBoundingClientRect(), at = picking.opener.getBoundingClientRect();
    if (at.top >= shown.top && at.bottom <= shown.bottom) return;
    scroll.scrollTop += (picking.opener.closest('.pt-task') ?? picking.opener).getBoundingClientRect().top - shown.top;
  }
  addEventListener('resize', () => {
    if (!phone) { closePicker(); return; }
    requestAnimationFrame(() => { showOpener(); placePicker(); });
  });
  document.addEventListener('scroll', e => {
    if (e.target instanceof Node && picker.contains(e.target)) return;
    if (!phone) {
      if (!picking || !(e.target instanceof Node) || !e.target.contains(picking.opener)) return;
      if (e.target === document) placePicker();
      else closePicker();
      return;
    }
    showOpener();
    placePicker();
  }, true);
  for (const scrollByHand of ['wheel', 'touchmove']) document.addEventListener(scrollByHand, e => {
    if (phone && picking && e.target instanceof Node && !picker.contains(e.target)) closePicker();
  }, { capture: true, passive: true });

  /** The `plaintask` command's folder, while the notice offers it: the folder panel then opens on it. */
  let commandFolder: string | null = null;
  async function choose() {
    const picked = await backend.chooseFolder?.(commandFolder ?? undefined);
    if (!picked) return;
    taskFolder = picked;
    void startSync();
    commandFolder = null;
    go('folderPicked');
    await load();
  }

  await backend.onFolderChanged(() => {
    if (backend.sync) void backend.folder().then(path => { taskFolder = path; return startSync(); }, () => undefined);
    if (can(s, 'folderPicked')) { go('folderPicked'); void load(); }   // while starting, the launch's own read finds the folder
  });

  function tapRow(li: HTMLElement) {
    if (phone && s.rename === 'saving') void titleSaving.then(() => { if (li.isConnected && s.rename === 'none') startRename(li, false); });
    else if (!(phone && startRename(li, false))) check(li).focus();
  }

  form.addEventListener('submit', e => { e.preventDefault(); void add(); });
  input.addEventListener('input', clearError);

  const keyOfRow = (li: Element | null) => { const task = li && rows.taskOf(li); return task ? rowKey(task) : null; };
  let pressed: { key: string | null } | null = null;
  document.addEventListener('pointerdown', e => { pressed = { key: keyOfRow(rowOf(e.target)) }; }, true);
  document.addEventListener('click', e => {
    const aimed = pressed;
    pressed = null;
    const landed = rowOf(e.target);
    if (!aimed || e.detail === 0 || !landed || keyOfRow(landed) === aimed.key) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const li = aimed.key === null ? undefined : rows.byKey(aimed.key);
    const part = ['.pt-check', '.pt-restore'].find(selector => (e.target as Element).closest(selector));
    li?.querySelector(part ?? '.pt-task__title')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  }, true);

  document.addEventListener('click', e => {
    if (!(e.target instanceof Element)) return;
    const ticked = rowOf(e.target, '.pt-check');
    if (ticked) { if (s.rename === 'none' || ticked !== renamed) { check(ticked).focus({ preventScroll: true }); complete(ticked); } }
    else if (rowOf(e.target, '.pt-restore')) void restoreTask(rowOf(e.target)!);
    else if (e.target.closest('.app__card')) {
      const tool = e.target.closest<HTMLElement>('[data-card-open]'), chip = e.target.closest<HTMLElement>('[data-chip]');
      if (tool) openField(tool.dataset.cardOpen as CardKind, tool);
      else if (e.target.closest('[data-card-trash]')) void fromCard(li => moveToTrash(li));
      else if (chip && e.target.closest('.pt-chip__clear')) clearField(chip.dataset.chip as CardKind);
      else if (chip && e.target.closest('.pt-chip__open')) openField(chip.dataset.chip as CardKind, $('.pt-chip__open', chip));
    }
    // On a phone a tap on a row opens its card. With a mouse, one click selects the row and the second click of a
    // double-click opens the card. The title is only as wide as its words, so the rest of the row counts too.
    // WebKit sends no dblclick where the page sets user-select: none (the whole window), so that second click, detail 2,
    // is what opens the card there. The dblclick listener below covers the other browsers.
    else if (rowOf(e.target) && !e.target.closest('input')) {
      const li = rowOf(e.target)!;
      if (!phone && e.detail > 1) startRename(li);
      else tapRow(li);
    }
    else if (e.target.closest('[data-view]')) { const view = e.target.closest<HTMLElement>('[data-view]')?.dataset.view; if (isView(view)) select(view); else if (view === 'browse') openBrowse(); }
    else if (e.target.closest('[data-head] .pt-back')) openBrowse();
    else if (e.target.closest('[data-find-open]')) openFind();
    else if (e.target.closest('[data-tabs] .pt-fab')) { if (s.composer === 'open') closeComposer(); else openComposer(); }
    else if (e.target.closest('[data-sheet-close]')) closeComposer();
    else if (e.target.closest('[data-choose]')) void choose();
    // Delete forever sits where Empty Trash was, so the second click of a double-click on Empty Trash lands on it: that click deletes nothing.
    else if (e.target.closest('[data-confirm] .pt-btn--danger')) { if (e.detail < 2) void emptyTheTrash(); }
    else if (shown === 'trash' && e.target.closest('[data-head] .pt-btn')) confirmEmpty(!confirming);
    else if (e.target.closest('[data-head] .pt-btn')) openComposer();
    else if (e.target.closest('.pt-btn--ghost')?.closest('form') === form) closeComposer();
  });

  let scrolledToEnd = false, scrollerHeight = scroll.clientHeight;
  if (phone) {
    scroll.addEventListener('scroll', () => {
      const atEnd = scroll.scrollTop >= scroll.scrollHeight - scroll.clientHeight - 1;
      if (atEnd || scroll.clientHeight === scrollerHeight) scrolledToEnd = atEnd;
    }, { passive: true });
    const keepEnd = () => {
      scrollerHeight = scroll.clientHeight;
      if (scrolledToEnd) scroll.scrollTop = scroll.scrollHeight;
    };
    new ResizeObserver(keepEnd).observe(scroll);
    addEventListener('resize', keepEnd);
  }
  if (phone) {
    const SWIPE_START_PX = 10, SWIPE_TRASH_SHARE = 0.35;
    let swipe: { li: HTMLElement; task: HTMLElement; pointer: number; x: number; y: number; dx: number; moving: boolean } | null = null;
    let swiped: HTMLElement | null = null;
    const settleSwipe = (trashIt: boolean) => {
      if (!swipe) return;
      const { li, task } = swipe;
      swipe = null;
      if (trashIt) { moveToTrash(li); return; }
      task.style.transition = 'transform var(--d-2) var(--ease-out)';
      task.style.transform = '';
      task.addEventListener('transitionend', () => { task.style.transition = ''; delete li.dataset.swipe; li.querySelector('.app__swipe-trash')?.remove(); }, { once: true });
    };
    document.addEventListener('pointerdown', e => {
      swiped = null;
      if (e.pointerType !== 'touch' || !e.isPrimary || swipe || shown === 'trash' || !(e.target instanceof Element) || e.target.closest('input')) return;
      const li = rowOf(e.target);
      if (!li || !rows.taskOf(li) || li.dataset.leaving !== undefined || (s.rename !== 'none' && li === renamed)) return;
      swipe = { li, task: $('.pt-task', li), pointer: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, moving: false };
    });
    document.addEventListener('pointermove', e => {
      if (!swipe || e.pointerId !== swipe.pointer) return;
      const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
      if (!swipe.moving) {
        if (Math.abs(dy) > SWIPE_START_PX && Math.abs(dy) >= Math.abs(dx)) { swipe = null; return; }
        if (dx > -SWIPE_START_PX || Math.abs(dx) < Math.abs(dy)) return;
        swipe.moving = true;
        swipe.li.dataset.swipe = '';
        swipe.task.before(Object.assign(document.createElement('span'), { className: 'app__swipe-trash', ariaHidden: 'true', innerHTML: P.icon('trash') }));
      }
      swipe.dx = Math.min(0, dx);
      swipe.task.style.transform = 'translateX(' + swipe.dx + 'px)';
    });
    document.addEventListener('pointerup', e => {
      if (!swipe || e.pointerId !== swipe.pointer) return;
      if (!swipe.moving) { swipe = null; return; }
      swiped = swipe.li;
      settleSwipe(-swipe.dx > swipe.task.getBoundingClientRect().width * SWIPE_TRASH_SHARE);
    });
    document.addEventListener('pointercancel', e => { if (swipe?.pointer === e.pointerId) settleSwipe(false); });
    document.addEventListener('click', e => {
      if (!swiped || rowOf(e.target) !== swiped) return;
      swiped = null;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  }
  phone?.narrow.addEventListener('change', () => {
    const focusedInHeader = head.contains(document.activeElement) ? document.activeElement?.textContent : null;
    if (s.composer === 'open') moveComposerToLayout();
    browsing &&= narrow();
    P.moveIndicator(nav);
    showHeader(text !== null);
    rows.fit();
    if (focusedInHeader !== null) [...head.querySelectorAll<HTMLElement>('.pt-btn')].find(button => button.textContent === focusedInHeader)?.focus({ preventScroll: true });
  });

  document.addEventListener('focusin', e => {
    const li = rowOf(e.target, '.pt-check, .pt-restore');
    const task = li && rows.taskOf(li);
    if (task) picked[shown] = rowKey(task);
  });

  // A double-click anywhere on the row opens the card. The checkbox and Restore keep their own clicks.
  document.addEventListener('dblclick', e => {
    if (!(e.target instanceof Element) || e.target.closest('button, input')) return;
    const li = rowOf(e.target);
    if (li) startRename(li);
  });

  document.addEventListener('keydown', e => {
    if (overwriteDialog.open) return;
    if (keys.open) { if (e.key === 'Escape') { e.preventDefault(); keys.close(); } return; }
    if (finder.open) { if (e.key === 'Escape') { e.preventDefault(); finder.close(); } return; }
    if (repeatDialog.open) return;
    if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); openFind(); return; }
    if (e.key === '?' && !(e.target instanceof HTMLInputElement) && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); openKeys(); return; }
    if ((e.key === 'f' || e.key === 'F') && !(e.target instanceof HTMLInputElement) && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); openFind(); return; }
    if (e.key === 'Escape' && s.composer === 'open') { e.preventDefault(); closeComposer(); return; }
    if (e.key === 'Escape' && confirming) { e.preventDefault(); confirmEmpty(false); return; }
    if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) { const view = VIEWS[Number(e.key) - 1]; if (view) { e.preventDefault(); if (e.target instanceof HTMLInputElement) e.target.blur(); select(view); } return; }
    if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey || s.view !== 'inbox' || s.composer === 'open') return;
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openComposer(); return; }
    const focused = rowOf(e.target, '.pt-check');
    if (e.key === 'Enter' && focused) { e.preventDefault(); startRename(focused); return; }
    if ((e.key === 't' || e.key === 'T') && focused) { e.preventDefault(); void planForToday(focused); return; }
    if ((e.key === 'p' || e.key === 'P') && focused) { e.preventDefault(); openDayPicker(focused, 'when'); return; }
    if ((e.key === 'd' || e.key === 'D') && focused) { e.preventDefault(); openDayPicker(focused, 'due'); return; }
    if ((e.key === 'r' || e.key === 'R') && focused) { e.preventDefault(); openRepeat(focused); return; }
    if ((e.key === 'Backspace' || e.key === 'Delete') && focused) { e.preventDefault(); moveToTrash(focused); return; }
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

  document.addEventListener('contextmenu', e => {
    if (e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    const li = rowOf(e.target);
    if (li) openMenu(li);
  });

  window.addEventListener('focus', () => { newDay(); if (can(s, 'reread')) { go('reread'); void load(); } });
  await backend.sync?.onAccount(() => { void startSync(); });
  await backend.sync?.onStatus(status => { $('[data-sync-status]').textContent = syncStatusLine(status); });

  let folder: string | null;
  try { folder = await backend.folder(); }
  catch (e) { showNotice('folderFailed', notice('Could not open your task folder', reason(e), offer('Choose folder'))); return; }
  taskFolder = folder;
  if (folder !== null) { go('folderFound'); await load(); }
  else {
    commandFolder = await backend.cliFolder().catch(() => null);
    showNotice('folderNone', commandFolder === null
      ? notice('Choose a folder for your tasks', 'Plaintask keeps them there as plain Markdown files.', offer('Choose folder'))
      : notice('Use the plaintask command\'s folder?', 'Press Open in the folder panel to use ' + commandFolder, 'Use this folder'));
  }
  void startSync();
}
