// It knows nothing of Tauri: everything outside the page comes through the Backend it is mounted with.
import {
  conflictCopyWarning,
  viewConflictCopies,
  tagsOf,
  FILE_NAME,
  FolderGone,
  localDate,
  parseAll,
  readFiles,
  sameTexts,
  save,
  Unreadable,
  untilMidnight,
  proSync,
  syncStatusLine,
  type Change,
  type Docs,
  type ViewId,
  type ProSync,
  type Texts,
} from '@plaintask/core';
import type { RichSource } from './richInput.ts';
import { can, initial, step, type SessionEvent } from './session.ts';
import {
  type Backend,
  type PhoneShell,
  P,
  $,
  reason,
  rowKey,
  rowOf,
  notice,
  entriesOf,
  type CardKind,
  folderGone,
  isView,
  check,
  type AppState,
} from './app-dom.ts';
import { createOverwriteDialog } from './overwrite-dialog.ts';
import { createPhoneShell } from './phone-shell.ts';
import { createViewChrome } from './view-chrome.ts';
import { createRepeatDialog } from './repeat-dialog.ts';
import { createNewTaskForm } from './new-task-form.ts';
import { createTaskActions } from './task-actions.ts';
import { createTaskCard } from './task-card.ts';
import { createDialogs } from './find-and-keys.ts';

export type { Backend, SyncSession, SyncBackend, MenuChoice, PhoneShell } from './app-dom.ts';
/** Draws the window and resolves once it shows the folder's Inbox, or the request to choose a folder. */
export async function mount(backend: Backend, phone?: PhoneShell): Promise<void> {
  const list = $('[data-list]'),
    head = $('[data-head]'),
    toasts = $('[data-toasts]'),
    scroll = $('[data-scroll]');

  const state: AppState = {
    shown: 'inbox',
    browsing: false,
    day: localDate(new Date()),
    session: initial,
    text: null,
    renamed: null,
    field: null,
    titleSaving: Promise.resolve(),
  };
  const narrow = () => phone?.narrow.matches ?? false;
  const offer = (button: string) => (backend.chooseFolder ? button : null);

  const picked: Partial<Record<ViewId, string>> = {};

  let tagsFor: { readonly texts: Texts; readonly tags: readonly string[] } | null = null;
  const typing: RichSource = {
    today: () => localDate(new Date()),
    tags: () => {
      if (state.text === null) return [];
      if (tagsFor?.texts !== state.text) tagsFor = { texts: state.text, tags: tagsOf(entriesOf(state.text)) };
      return tagsFor.tags;
    },
  };

  /** Moves the session on by one event, and returns it as it was. */
  const go = (event: SessionEvent) => {
    const was = state.session;
    state.session = step(state.session, event);
    return was;
  };

  const toast = (message: string) => {
    P.toast(toasts, message);
  };

  const layout = createPhoneShell(state, phone, scroll, head, narrow);
  const chrome = createViewChrome(state, backend, {
    list,
    scroll,
    head,
    toasts,
    narrow,
    toast,
    showShell: layout.showShell,
    hasBackButton: layout.hasBackButton,
  });
  const {
    rows,
    nav,
    showHeader,
    showTasks,
    showCopies,
    showCounts,
    NONE,
    offerUpdate,
    restartForUpdate,
    confirmEmpty,
  } = chrome;
  /** What to say of the conflict copies. The tasks still show when the folder's file names cannot be read. */
  const copyWarnings = () =>
    viewConflictCopies(backend).then(
      (found) => found.map(conflictCopyWarning),
      (e: unknown) => {
        console.error(reason(e));
        return [];
      },
    );
  let noticeShown: string | null = null;
  function showNotice(event: 'folderNone' | 'folderFailed' | 'gone' | 'unreadable', html: string) {
    if (state.session.rename === 'editing') state.field?.drop(); // the field goes with the rows
    const was = go(event);
    if (state.text === null && html === noticeShown) return; // the same notice again, as after a reread on focus: keep it, and the keyboard on its button
    noticeShown = html;
    state.text = null;
    if (was.composer === 'open') hideComposer(false);
    showHeader(false);
    showCopies([]);
    rows.clear(html);
    showCounts(NONE, false);
  }

  let queue: Promise<unknown> = Promise.resolve();
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work);
    queue = run.catch(() => undefined);
    return run;
  }

  /** Reads the files and redraws the list if their text has changed since it was last drawn.
      `redraw` draws it from the files regardless: the way back after an edit that failed part-way. */
  const load = (redraw = false) =>
    inTurn(async () => {
      let fresh: Texts | null;
      try {
        fresh = await readFiles(backend);
      } catch (e) {
        showNotice(
          'unreadable',
          notice(
            'Could not open ' + FILE_NAME[e instanceof Unreadable ? e.file : 'inbox'],
            reason(e),
            offer('Choose another folder'),
          ),
        );
        return;
      }
      if (fresh === null) {
        showNotice('gone', folderGone(offer('Choose folder')));
        return;
      }
      const said = await copyWarnings();
      go('shown');
      showCopies(said);
      if (state.text && sameTexts(fresh, state.text) && !redraw) return;
      const drawn = state.text !== null;
      state.text = fresh;
      if (!drawn) showHeader(true);
      if (!drawn || redraw) rows.clear('');
      showTasks(parseAll(fresh), drawn);
    });
  const failed = (e: unknown) => {
    toast(reason(e));
    return load(true);
  };

  let syncing: ProSync | null = null;
  let taskFolder: string | null = null;
  let rereadAfterRename = false;
  const reread = () => {
    if (can(state.session, 'reread')) {
      go('reread');
      void load();
    } else rereadAfterRename = true;
  };
  const renameEnded = () => {
    if (rereadAfterRename) {
      rereadAfterRename = false;
      reread();
    }
  };
  let syncStarts = 0;
  async function startSync() {
    const thisStart = ++syncStarts;
    syncing?.stop();
    syncing = null;
    phone?.onEngine?.(null);
    const sync = backend.sync;
    if (!sync || (await sync.readRecord('device.json').catch(() => null)) === null) return;
    const generation = await sync.generation().catch((e: unknown) => {
      console.error(reason(e));
      return null;
    });
    if (generation === null) return;
    const session = sync.session(generation);
    const deviceName = await sync.deviceName().catch(() => '');
    if (thisStart !== syncStarts) return;
    syncing = proSync({
      folder: session.folder,
      store: session.store,
      server: sync.server,
      crypto: sync.crypto,
      deviceName,
      run: inTurn,
      now: Date.now,
      timers: window,
      ...(phone && { windowMs: 1500, isOnline: () => navigator.onLine !== false }),
      onWritten: () => {
        reread();
        phone?.onWritten?.();
      },
      taskFolder: async () => taskFolder,
      signOut: (why) => sync.signOut(why, generation),
      onStatus: (status) => {
        session.publish(status).catch((e: unknown) => {
          console.error(reason(e));
        });
      },
    });
    phone?.onEngine?.(syncing);
    syncing.start();
  }

  /** Saves one change, waits until no edit or read is left in the queue, and resolves with the files as they then are: this
      change and every one asked for while it waited, such as a tick clicked while a rename was saving. A caller draws that,
      never a file older than the screen. Null when a read failed meanwhile and the window shows why instead of the list.
      Rejects when this change cannot be made or saved. */
  const edit = async (change: Change): Promise<Docs | null> => {
    const waiting = setTimeout(() => {
      chrome.showSaving(true);
    }, 2000);
    try {
      await inTurn(async () => {
        let out: Texts;
        try {
          out = await save(backend, change);
        } catch (e) {
          if (e instanceof FolderGone) showNotice('gone', folderGone(offer('Choose folder')));
          throw e;
        }
        if (state.text !== null) state.text = out; // over a notice the notice stays: only a read draws the list again
      });
      syncing?.changed();
    } finally {
      clearTimeout(waiting);
      chrome.showSaving(false);
    }
    let last: Promise<unknown>;
    do {
      last = queue;
      await last;
    } while (last !== queue); // a turn queued while waiting is waited for too
    return state.text === null ? null : parseAll(state.text);
  };

  const edits = { edit, failed, toast, toasts };
  const actions = createTaskActions(state, chrome, edits, backend, picked, select);
  const { showMoved, complete, restoreTask, moveToTrash, emptyTheTrash, openMenu, planForToday } = actions;
  const composer = createNewTaskForm(state, chrome, edits, {
    shell: layout.shell,
    typing,
    head,
    narrow,
    go,
    load,
    showMoved,
  });
  const { form, openComposer, closeComposer, hideComposer } = composer;
  const { bindKeys, openFind } = createDialogs(state, typing, closeComposer, showMoved);
  const overwrite = createOverwriteDialog(state);
  const { repeatDialog, openRepeat } = createRepeatDialog(state, phone, rows, overwrite, actions.saveRepeat);
  await backend.onUpdate({ offer: offerUpdate, restart: restartForUpdate });

  const card = createTaskCard(state, chrome, edits, actions, overwrite, {
    typing,
    go,
    renameEnded,
    openRepeat,
    list,
    phone,
    scroll,
  });
  const { startRename, openField, fromCard, clearField } = card;
  await backend.onMenu((id) => actions.chooseFromMenu(id, card));
  /** A phone's Browse tab, or the back button over a list Browse opened. */
  function openBrowse() {
    closeComposer(false);
    if (state.session.rename === 'editing') state.field?.keep();
    chrome.cancelConfirmation();
    state.browsing = true;
    showHeader(state.text !== null);
  }

  function select(next: ViewId) {
    const fromBrowse = state.browsing;
    state.browsing = false;
    if (next === state.shown && !fromBrowse) return;
    closeComposer(false);
    if (state.session.rename === 'editing') state.field?.keep();
    chrome.cancelConfirmation();
    state.shown = next;
    for (const item of nav.querySelectorAll('[data-view]'))
      item.setAttribute('aria-current', String(item.getAttribute('data-view') === state.shown));
    P.moveIndicator(nav);
    const listed = redraw();
    const at = listed?.findIndex((task) => rowKey(task) === picked[state.shown]) ?? -1;
    const row = at >= 0 ? rows.reveal(at) : undefined;
    if (row) check(row).focus({ preventScroll: true });
  }

  /** Draws the header and the list again from the files as last read: after another list is chosen, or the day changes. */
  function redraw() {
    showHeader(state.text !== null);
    if (state.text === null) return null;
    rows.clear('');
    return showTasks(parseAll(state.text), false);
  }

  function newDay() {
    const now = localDate(new Date());
    if (now === state.day) return;
    state.day = now;
    redraw();
  }
  const atMidnight = () => {
    newDay();
    setTimeout(atMidnight, untilMidnight(new Date()) + 1000);
  };
  setTimeout(atMidnight, untilMidnight(new Date()) + 1000);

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
    if (backend.sync)
      void backend.folder().then(
        (path) => {
          taskFolder = path;
          return startSync();
        },
        () => undefined,
      );
    if (can(state.session, 'folderPicked')) {
      go('folderPicked');
      void load();
    } // while starting, the launch's own read finds the folder
  });

  function tapRow(li: HTMLElement) {
    if (phone && state.session.rename === 'saving')
      void state.titleSaving.then(() => {
        if (li.isConnected && state.session.rename === 'none') startRename(li, false);
      });
    else if (!(phone && startRename(li, false))) check(li).focus();
  }

  composer.listen();
  const keyOfRow = (li: Element | null) => {
    const task = li && rows.taskOf(li);
    return task ? rowKey(task) : null;
  };
  let pressed: { key: string | null } | null = null;
  document.addEventListener(
    'pointerdown',
    (e) => {
      pressed = { key: keyOfRow(rowOf(e.target)) };
    },
    true,
  );
  document.addEventListener(
    'click',
    (e) => {
      const aimed = pressed;
      pressed = null;
      const landed = rowOf(e.target);
      if (!aimed || e.detail === 0 || !landed || keyOfRow(landed) === aimed.key) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const li = aimed.key === null ? undefined : rows.byKey(aimed.key);
      const part = ['.pt-check', '.pt-restore'].find((selector) => (e.target as Element).closest(selector));
      li?.querySelector(part ?? '.pt-task__title')?.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true }),
      );
    },
    true,
  );

  document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const ticked = rowOf(e.target, '.pt-check');
    if (ticked) {
      if (state.session.rename === 'none' || ticked !== state.renamed) {
        check(ticked).focus({ preventScroll: true });
        complete(ticked);
      }
    } else if (rowOf(e.target, '.pt-restore')) void restoreTask(rowOf(e.target)!);
    else if (e.target.closest('.app__card')) {
      const tool = e.target.closest<HTMLElement>('[data-card-open]'),
        chip = e.target.closest<HTMLElement>('[data-chip]');
      if (tool) openField(tool.dataset.cardOpen as CardKind, tool);
      else if (e.target.closest('[data-card-trash]')) void fromCard((li) => moveToTrash(li));
      else if (chip && e.target.closest('.pt-chip__clear')) clearField(chip.dataset.chip as CardKind);
      else if (chip && e.target.closest('.pt-chip__open'))
        openField(chip.dataset.chip as CardKind, $('.pt-chip__open', chip));
    }
    // On a phone a tap on a row opens its card. With a mouse, one click selects the row and the second click of a
    // double-click opens the card. The title is only as wide as its words, so the rest of the row counts too.
    // WebKit sends no dblclick where the page sets user-select: none (the whole window), so that second click, detail 2,
    // is what opens the card there. The dblclick listener below covers the other browsers.
    else if (rowOf(e.target) && !e.target.closest('input')) {
      const li = rowOf(e.target)!;
      if (!phone && e.detail > 1) startRename(li);
      else tapRow(li);
    } else if (e.target.closest('[data-view]')) {
      const view = e.target.closest<HTMLElement>('[data-view]')?.dataset.view;
      if (isView(view)) select(view);
      else if (view === 'browse') openBrowse();
    } else if (e.target.closest('[data-head] .pt-back')) openBrowse();
    else if (e.target.closest('[data-find-open]')) openFind();
    else if (e.target.closest('[data-tabs] .pt-fab')) {
      if (state.session.composer === 'open') closeComposer();
      else openComposer();
    } else if (e.target.closest('[data-sheet-close]')) closeComposer();
    else if (e.target.closest('[data-choose]')) void choose();
    // Delete forever sits where Empty Trash was, so the second click of a double-click on Empty Trash lands on it: that click deletes nothing.
    else if (e.target.closest('[data-confirm] .pt-btn--danger')) {
      if (e.detail < 2) void emptyTheTrash();
    } else if (state.shown === 'trash' && e.target.closest('[data-head] .pt-btn')) confirmEmpty(!chrome.confirming);
    else if (e.target.closest('[data-head] .pt-btn')) openComposer();
    else if (e.target.closest('.pt-btn--ghost')?.closest('form') === form) closeComposer();
  });

  layout.listen(chrome, composer.moveComposerToLayout, moveToTrash);
  document.addEventListener('focusin', (e) => {
    const li = rowOf(e.target, '.pt-check, .pt-restore');
    const task = li && rows.taskOf(li);
    if (task) picked[state.shown] = rowKey(task);
  });

  // A double-click anywhere on the row opens the card. The checkbox and Restore keep their own clicks.
  document.addEventListener('dblclick', (e) => {
    if (!(e.target instanceof Element) || e.target.closest('button, input')) return;
    const li = rowOf(e.target);
    if (li) startRename(li);
  });

  bindKeys(chrome, card, {
    overwriteDialog: overwrite.overwriteDialog,
    repeatDialog,
    select,
    openComposer,
    planForToday,
    moveToTrash,
  });

  document.addEventListener('contextmenu', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    const li = rowOf(e.target);
    if (li) openMenu(li);
  });

  window.addEventListener('focus', () => {
    newDay();
    if (can(state.session, 'reread')) {
      go('reread');
      void load();
    }
  });
  await backend.sync?.onAccount(() => {
    void startSync();
  });
  await backend.sync?.onStatus((status) => {
    $('[data-sync-status]').textContent = syncStatusLine(status);
  });

  let folder: string | null;
  try {
    folder = await backend.folder();
  } catch (e) {
    showNotice('folderFailed', notice('Could not open your task folder', reason(e), offer('Choose folder')));
    return;
  }
  taskFolder = folder;
  if (folder !== null) {
    go('folderFound');
    await load();
  } else {
    commandFolder = await backend.cliFolder().catch(() => null);
    showNotice(
      'folderNone',
      commandFolder === null
        ? notice(
            'Choose a folder for your tasks',
            'Plaintask keeps them there as plain Markdown files.',
            offer('Choose folder'),
          )
        : notice(
            "Use the plaintask command's folder?",
            'Press Open in the folder panel to use ' + commandFolder,
            'Use this folder',
          ),
    );
  }
  void startSync();
}
