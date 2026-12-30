import {
  FOLDER_GONE,
  VIEWS,
  type FileId,
  type ViewId,
  type Storage,
  type ProSync,
  type SyncCrypto,
  type SyncFolder,
  type SyncServer,
  type SyncStatus,
  type SyncStore,
  type Task,
  type TaskId,
  type Texts,
  type TreeEntry,
  type MetadataEdit,
  type Change,
  type Docs,
} from '@plaintask/core';
import type { Session } from './session.ts';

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

export interface MenuChoice {
  readonly id: string;
  readonly label: string;
}

/** The phone layout, which only the mobile app mounts with. While `narrow` matches, a tab bar takes the sidebar's place,
    Browse opens Anytime and Trash, and the add button opens the new-task form in a bottom sheet. */
export interface PhoneShell {
  onEngine?(engine: ProSync | null): void;
  onWritten?(): void;
  readonly narrow: MediaQueryList;
}

export const P = window.Plaintask;

export const $ = <E extends HTMLElement = HTMLElement>(selector: string, within: ParentNode = document): E => {
  const el = within.querySelector<E>(selector);
  if (!el) throw new Error('the page has no ' + selector);
  return el;
};
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
export const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A row's key: its task's id as one string, so it can sit in a data attribute. */
export const key = (id: TaskId) => id.occurrence + ':' + id.title;
export const rowKey = (task: Task) => key(task.id);
/** The task row `target` is in, or null. With `part`, only when `target` is inside that part of the row, such as its checkbox. */
export function rowOf(target: EventTarget | null, part?: string): HTMLElement | null {
  if (!(target instanceof Element) || (part && !target.closest(part))) return null;
  return target.closest<HTMLElement>('li[data-row]');
}

export const notice = (title: string, body: string, button: string | null) =>
  '<div class="pt-empty" role="status"><span class="pt-empty__mark">' +
  P.icon('folder') +
  '</span><strong>' +
  esc(title) +
  '</strong><span>' +
  esc(body) +
  '</span>' +
  (button === null
    ? ''
    : '<span class="app__choose" data-choose>' + P.Button({ label: button, variant: 'primary' }) + '</span>') +
  '</div>';

export const SETTINGS_OPENER =
  '<button type="button" class="pt-btn--icon pt-btn--ghost app__settings" data-open-settings aria-label="Settings" title="Settings" aria-haspopup="dialog">' +
  P.icon('settings') +
  '</button>';

export const FIND_OPENER =
  '<button type="button" class="pt-btn pt-btn--ghost pt-btn--icon app__find-open" data-find-open aria-label="Find" title="Find">' +
  P.icon('find') +
  '</button>';
export const entriesOf = (texts: Texts): TreeEntry[] => [
  { path: 'Inbox.md', kind: 'file', text: texts.inbox },
  { path: 'Tasks.md', kind: 'file', text: texts.tasks },
  { path: 'Trash.md', kind: 'file', text: texts.trash },
];

export type CardKind = 'when' | 'due' | 'repeat';
/** What a task's card shows of one field: its words, its name for a screen reader, whether it warns, and the × button's name. */
export interface CardField {
  kind: CardKind;
  label: string;
  name: string;
  soon?: boolean;
  clear: string;
}

export const folderGone = (button: string | null) =>
  notice(FOLDER_GONE, 'It may have been moved, renamed or deleted, or its disk is not connected.', button);

export const isView = (id: string | undefined): id is ViewId => VIEWS.includes(id as ViewId);
export const EMPTY: Record<ViewId, string> = {
  inbox: P.EmptyState({ title: 'Inbox zero', body: 'New tasks you capture land here first.' }),
  today: P.EmptyState({ title: 'All clear for today' }),
  upcoming: P.EmptyState({ title: 'Nothing coming up', body: 'Tasks planned for a later day show here.' }),
  anytime: P.EmptyState({ title: 'Nothing waiting', body: 'Tasks with no day planned show here.' }),
  trash: P.EmptyState({ title: 'Trash is empty', body: 'Tasks you delete wait here until you empty the Trash.' }),
};

/** The day a field shows for a `when` or `due`: a date-time shows its day, `someday` shows none. */
export const dayOf = (value: string | undefined) =>
  value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : '';

/** A confirmed field edit follows the saved task. Its row exists only while the task stays in this view. */
export type CardSave = { li?: HTMLElement; file: FileId; task: Task };

/** The control of a row that takes the keyboard: its checkbox, or its Restore button in Trash. */
export const check = (li: Element) => $('.pt-check, .pt-restore', li);

/** Live values shared by the controls in one mounted window. */
export interface AppState {
  shown: ViewId;
  browsing: boolean;
  day: string;
  text: Texts | null;
  session: Session;
  renamed: HTMLElement | null;
  /** The task's card open now, with its title field: drop() takes it away with no save, keep() puts the old title back,
      settle() saves the title as Return does and resolves with the task once the card is closed, or undefined while it stays
      or the person refuses a metadata change. A patch is a field the card's control is about to write, confirmed with the
      title in one dialog. leave() saves it as the keyboard leaving the card does. */
  field: {
    drop(): void;
    keep(): void;
    settle(patch?: MetadataEdit): Promise<CardSave | undefined>;
    leave(): void;
    input: HTMLInputElement;
    tapped: boolean;
  } | null;

  titleSaving: Promise<unknown>;
}

export interface TaskEdits {
  edit(change: Change): Promise<Docs | null>;
  failed(error: unknown): Promise<void>;
  toast(message: string): void;
  toasts: HTMLElement;
}
export interface CardControls {
  openDayPicker(li: HTMLElement, kind: 'when' | 'due'): void;
  startRename(li: HTMLElement, focusTitle?: boolean): boolean;
  openRepeat(li: HTMLElement): void;
}
