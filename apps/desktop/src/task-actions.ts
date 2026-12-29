import {
  completion,
  emptyTrash,
  fileOf,
  viewsOf,
  movedToast,
  localDate,
  planForToday as planTask,
  repeatChange,
  repeatLabel,
  restore,
  schedule,
  scheduledLine,
  trash as trashTask,
  type Change,
  type Dates,
  type Docs,
  type FileId,
  type ViewId,
  type OpenView,
  type Task,
  type TaskId,
} from '@plaintask/core';
import {
  type Backend,
  type MenuChoice,
  P,
  $,
  reason,
  key,
  rowKey,
  rowOf,
  check,
  type AppState,
  type TaskEdits,
  type CardControls,
} from './app-dom.ts';
import type { ViewChrome } from './view-chrome.ts';

export function createTaskActions(
  state: AppState,
  chrome: ViewChrome,
  { edit, failed, toast, toasts }: TaskEdits,
  backend: Backend,
  picked: Partial<Record<ViewId, string>>,
  select: (view: ViewId) => void,
) {
  const { rows, showTasks, showHeader, showCounts, dismiss } = chrome;
  const failedAfter = (said: HTMLElement) => (e: unknown) => {
    dismiss(said);
    return failed(e);
  };

  /** R on a row, then a choice. Writes the task's `repeat` field, or removes it for null; Undo puts the old field, `when` and `due` back.
      A rule that moves the task out of the view on screen says where it went, instead of how it repeats.
      `file` is the file the task is in: a rename may already have moved an Inbox task into Tasks.md. */
  async function saveRepeat(task: Task | undefined, rule: string | null, file: FileId = fileOf(state.shown)) {
    if (!task || rule === (task.repeat ?? null)) return;
    const from = state.shown;
    const change = repeatChange(file, task, rule);
    const run = async (edited: Change) => {
      const saved = await edit(edited);
      if (!saved) return null;
      const at = showTasks(saved).findIndex((other) => rowKey(other) === rowKey(task));
      const row = at >= 0 ? rows.reveal(at) : undefined;
      if (row) check(row).focus({ preventScroll: true });
      return saved;
    };
    try {
      const saved = await run(change.apply);
      if (!saved) return;
      const home = file === 'inbox' ? 'inbox' : 'tasks';
      const next = placed(
        saved,
        home,
        (other) => (other.ref !== undefined && other.ref === task.ref) || rowKey(other) === rowKey(task),
      );
      const where = next ? movedToast(from, home, next.task, state.day) : null;
      const said =
        where ??
        (rule === null
          ? 'Stopped repeating'
          : 'Repeats ' + repeatLabel(rule).replace(/^[A-Z]/, (c) => c.toLowerCase()));
      P.toast(toasts, said, 'Undo', () => {
        run(change.undo).catch(failed);
      });
    } catch (e) {
      await failed(e);
    }
  }

  /** The file a task is in once `dates` are saved. An Inbox task given a `when` moves to Tasks.md; any other change stays in its file. */
  function fileAfter(file: FileId, dates: Dates): 'inbox' | 'tasks' {
    return file === 'inbox' && typeof dates.when !== 'string' ? 'inbox' : 'tasks';
  }
  /** The task's dates once `dates` are saved: a date sets the field, null removes it, and a field left out stays. */
  function dated(task: Task, dates: Dates): { when?: string; due?: string } {
    return {
      when: dates.when === undefined ? task.when : (dates.when ?? undefined),
      due: dates.due === undefined ? task.due : (dates.due ?? undefined),
    };
  }
  /** Writes the task's new `when` and `due`. An Inbox task given a `when` moves to Tasks.md, as T does; Undo puts it back.
      A change that leaves the task in the view on screen says nothing when it is a `when`, and says the due day when it is only a `due`.
      `file` is the file the task is in, which a rename may already have changed, and `li` is its row when that row is still in the view. */
  async function saveDates(li: HTMLElement | undefined, task: Task, dates: Dates, file: FileId) {
    const from = state.shown,
      at = li ? rows.indexOf(li) : -1,
      today = localDate(new Date());
    const change = schedule(file, task, dates);
    const run = async (edited: Change) => {
      const saved = await edit(edited);
      return saved && { docs: saved, listed: showTasks(saved) };
    };
    try {
      const done = await run(change.apply);
      if (!done) return;
      const now = change.lands(done.docs, state.day);
      if (state.shown === from) {
        const index =
          now === from
            ? done.listed.findIndex((other) => rowKey(other) === rowKey(task))
            : at >= 0
              ? Math.min(at, done.listed.length - 1)
              : -1;
        const next = index >= 0 ? rows.reveal(index) : undefined;
        if (next) check(next).focus({ preventScroll: true });
      }
      const where = movedToast(from, fileAfter(file, dates), dated(task, dates), state.day);
      const said =
        where ?? (dates.when !== undefined ? null : scheduledLine('due', dates.due ?? null, today).replace(/: $/, ''));
      if (said)
        P.toast(toasts, said, 'Undo', () => {
          run(change.undo).catch(failed);
        });
    } catch (e) {
      await failed(e);
    }
  }

  /** Delete forever. Every task of Trash.md goes; nothing brings them back, so no toast offers Undo. */
  async function emptyTheTrash() {
    chrome.cancelConfirmation();
    showHeader(state.text !== null); // the question goes at once; a save that fails leaves the tasks and the button
    try {
      const saved = await edit(emptyTrash());
      if (saved) showTasks(saved);
    } catch (e) {
      await failed(e);
    }
  }

  /** Marks a row as leaving its list and lowers that list's count. Returns what to run once the row has folded away. */
  function leave(li: HTMLElement, from: OpenView): () => void {
    const hadFocus = li.contains(document.activeElement);
    rows.leave(li);
    const { counts } = chrome;
    showCounts({ ...counts, [from]: counts[from] - 1 }, true);
    return () => {
      const next = hadFocus ? rows.beside(li) : undefined;
      if (!rows.drop(li)) return; // the list was drawn again while the row was folding (Undo, or the file changed)
      // The fold moved the keyboard to the neighbouring row. If that row is leaving too, or there was none, find one that is staying.
      const at = rowOf(document.activeElement);
      const lost = document.activeElement === document.body || (at && !rows.taskOf(at));
      if (hadFocus && lost && next) check(next).focus({ preventScroll: true });
    };
  }

  function complete(li: HTMLElement) {
    const task = rows.taskOf(li),
      from = state.shown;
    if (!task || from === 'trash') return;
    const id = task.id,
      file = fileOf(from);
    const started = performance.now();
    P.complete($('.pt-task', li), leave(li, from));
    const done = completion(file, task, localDate(new Date()));
    const said = P.toast(toasts, 'Completed', 'Undo', () => {
      void undo(li, id, file, done.undo);
    });
    // Draws the list from the saved file, which holds what another editor changed since the last read. With no such
    // change the file's open tasks are the rows on screen less the ticked one, and rows.show() then changes nothing.
    edit(done.apply)
      .then((saved) => {
        if (saved) showTasks(saved);
      })
      .catch(failedAfter(said));
    performance.measure('plaintask:tick', { start: started });
  }

  /** Delete or Backspace on a row, Move to Trash in its menu or card, or a swipe left on a phone. Moves the task's lines to the end of Trash.md; Undo
      moves them back to where they were. */
  function moveToTrash(li: HTMLElement) {
    const task = rows.taskOf(li),
      from = state.shown;
    if (!task || from === 'trash' || (state.session.rename !== 'none' && li === state.renamed)) return;
    const file = fileOf(from);
    P.trash($('.pt-task', li), leave(li, from));
    const deleted = trashTask(file, task, localDate(new Date()));
    const said = P.toast(toasts, 'Moved to Trash', 'Undo', () => {
      void undo(li, task.id, file, deleted.undo);
    });
    edit(deleted.apply)
      .then((saved) => {
        if (saved) showTasks(saved);
      })
      .catch(failedAfter(said));
  }

  /** Restore on a Trash row. Moves the task's lines to the end of the list it was deleted from. */
  async function restoreTask(li: HTMLElement) {
    const task = rows.taskOf(li),
      at = rows.indexOf(li);
    if (!task) return;
    try {
      const saved = await edit(restore(task));
      if (!saved) return;
      const listed = showTasks(saved);
      const next = state.shown === 'trash' ? rows.reveal(Math.min(at, listed.length - 1)) : undefined;
      if (next) check(next).focus({ preventScroll: true });
      toast('Restored');
    } catch (e) {
      await failed(e);
    }
  }

  /** Takes a tick or a move to Trash back with its `undo`, which edits run after the change's own edit. */
  async function undo(li: HTMLElement, id: TaskId, file: FileId, undone: Change) {
    try {
      const saved = await edit(undone);
      if (!saved) return;
      rows.drop(li);
      const listed = showTasks(saved);
      const back =
        fileOf(state.shown) === file ? rows.row(listed.findIndex((task) => rowKey(task) === key(id))) : undefined;
      if (back) P.enter($('.pt-task', back));
    } catch (e) {
      await failed(e);
    }
  }

  /** T on a row. In the Inbox it moves the task's lines to the end of Tasks.md with `when:<today>`, which puts it in
      Today; Undo moves them back to where they were. In the other lists it plans the task for today, or takes away
      the plan of a task planned for today or earlier. */
  async function planForToday(li: HTMLElement) {
    const task = rows.taskOf(li);
    if (!task || state.session.rename !== 'none') return;
    const from = state.shown,
      at = rows.indexOf(li),
      today = localDate(new Date());
    const plan = planTask(fileOf(from), task, today);
    const run = async (change: Change) => {
      const saved = await edit(change);
      return saved && { docs: saved, listed: showTasks(saved) };
    };
    try {
      const done = await run(plan.apply);
      if (!done) return;
      const now = plan.lands(done.docs, state.day);
      if (state.shown === from) {
        const index =
          now === from
            ? done.listed.findIndex((other) => rowKey(other) === rowKey(task))
            : Math.min(at, done.listed.length - 1);
        const next = rows.reveal(index);
        if (next) check(next).focus({ preventScroll: true });
      }
      const where = movedToast(from, 'tasks', { when: plan.removes ? undefined : today, due: task.due }, state.day);
      const said = where ?? (plan.removes ? 'Plan removed' : 'Planned for today');
      P.toast(toasts, said, 'Undo', () => {
        run(plan.undo).catch(failed);
      });
    } catch (e) {
      await failed(e);
    }
  }

  /** The row a menu opened from a right-click is for, until the person picks a choice or opens another. */
  let menuFor: HTMLElement | null = null;
  function openMenu(li: HTMLElement) {
    if (!rows.taskOf(li) || (state.session.rename !== 'none' && li === state.renamed)) return;
    check(li).focus({ preventScroll: true });
    menuFor = li;
    const choices: (MenuChoice | null)[] =
      state.shown === 'trash'
        ? [{ id: 'restore', label: 'Restore' }]
        : [
            { id: 'when', label: 'When…' },
            { id: 'due', label: 'Due…' },
            { id: 'repeat', label: 'Repeat…' },
            null,
            { id: 'rename', label: 'Rename' },
            { id: 'complete', label: 'Complete' },
            null,
            { id: 'trash', label: 'Move to Trash' },
          ];
    backend.showMenu(choices).catch((e: unknown) => {
      toast(reason(e));
    });
  }

  function chooseFromMenu(id: string, { openDayPicker, startRename, openRepeat }: CardControls) {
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

  const VIEWS_IN = { inbox: ['inbox'], tasks: ['today', 'upcoming', 'anytime'] } as const;
  /** An open task `match` finds in `file`, and the view it is in. A task of the other file with the same title is not it. */
  function placed(
    docs: Docs,
    file: 'inbox' | 'tasks',
    match: (task: Task) => boolean,
  ): { view: OpenView; task: Task } | undefined {
    const views = viewsOf(docs, state.day);
    for (const view of VIEWS_IN[file]) {
      const found = views[view].find(match);
      if (found) return { view, task: found };
    }
    return undefined;
  }
  /** Opens `view` and marks the task's row, as Show on a move toast does. */
  function showMoved(view: ViewId, task: Task) {
    picked[view] = rowKey(task);
    select(view);
    const li = rowOf(document.activeElement, '.pt-check');
    if (li) P.enter($('.pt-task', li));
  }

  return {
    openMenu,
    chooseFromMenu,
    complete,
    restoreTask,
    moveToTrash,
    emptyTheTrash,
    planForToday,
    showMoved,
    saveRepeat,
    saveDates,
    placed,
  };
}
export type TaskActions = ReturnType<typeof createTaskActions>;
