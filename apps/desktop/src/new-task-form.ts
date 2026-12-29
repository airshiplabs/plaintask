import {
  add as addTask,
  added,
  cleanTitle,
  FILE_NAME,
  fileOf,
  movedToast,
  localDate,
  NO_TITLE,
  resolveTypedWhen,
  titleOf,
  type Docs,
  type ViewId,
  type Task,
} from '@plaintask/core';
import { attachRich, type RichSource } from './richInput.ts';
import { can, type Session, type SessionEvent } from './session.ts';
import { P, $, reason, rowKey, type AppState, type TaskEdits } from './app-dom.ts';
import type { createPhoneShell } from './phone-shell.ts';
import type { ViewChrome } from './view-chrome.ts';

const COMPOSER =
  '<form class="pt-composer pt-composer--card" novalidate>' +
  P.Field({ id: 'composer-title', name: 'title', label: 'Task', placeholder: 'e.g. Call the tiler' }) +
  '<p class="pt-error" aria-live="polite"></p><div class="pt-composer__actions">' +
  P.Button({ label: 'Cancel', variant: 'ghost' }) +
  P.Button({ label: 'Add task', variant: 'primary', type: 'submit' }) +
  '</div></form>';

export function createNewTaskForm(
  state: AppState,
  chrome: ViewChrome,
  { edit, toast, toasts }: TaskEdits,
  {
    shell,
    typing,
    head,
    narrow,
    go,
    load,
    showMoved,
  }: {
    shell: ReturnType<typeof createPhoneShell>['shell'];
    typing: RichSource;
    head: HTMLElement;
    narrow(): boolean;
    go(event: SessionEvent): Session;
    load(redraw?: boolean): Promise<void>;
    showMoved(view: ViewId, task: Task): void;
  },
) {
  const { rows, showTasks, restartForUpdate } = chrome;
  const composer = $('[data-composer]');
  $('div', composer).innerHTML = COMPOSER;
  const form = $<HTMLFormElement>('form', composer),
    input = $<HTMLInputElement>('input', form),
    error = $('.pt-error', form);

  const composerTyping = attachRich(input, typing);
  let lastFocusedInForm: HTMLElement = input;
  form.addEventListener('focusin', (e) => {
    lastFocusedInForm = e.target as HTMLElement;
  });

  function openComposer() {
    if (state.shown === 'trash' || state.browsing || !can(state.session, 'openComposer')) return;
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
    if (!can(state.session, 'closeComposer')) return;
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
    if (chrome.restartWaits) restartForUpdate();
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
    if (!can(state.session, 'startAdd')) return;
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
    const to = state.shown;
    if (to === 'trash') return;
    go('startAdd');
    let next: Docs | null;
    try {
      next = await edit(addTask(to, title, today));
    } catch (e) {
      go('addFailed');
      toast(reason(e)); // the file could not be read or saved: the reason is for the person
      void load(); // a folder that went away after the read shows its notice
      return;
    }
    const was = go('addSaved');
    if (!next) return; // a reread failed while the add waited: its notice stays
    if (was.composer === 'open') hideComposer(true);
    const listed = showTasks(next);
    const saved = added(next, to, title, state.day);
    if (!saved) {
      toast('"' + title + '" is saved at the end of ' + FILE_NAME[fileOf(to)] + ', but a line above it hides it.');
      performance.measure('plaintask:add', { start: started });
      return;
    }
    if (saved.view === state.shown) {
      const row = rows.reveal(listed.findIndex((other) => rowKey(other) === rowKey(saved.task)));
      if (row) P.enter($('.pt-task', row));
    }
    // The same toast as a when that moves a task already on screen. Typed into the new task, so Show opens that list,
    // as a when typed into a title does. A when that leaves the task in the list on screen says nothing.
    const where = movedToast(to, saved.view === 'inbox' ? 'inbox' : 'tasks', saved.task, state.day);
    if (where)
      P.toast(toasts, where, 'Show', () => {
        showMoved(saved.view, saved.task);
      });
    performance.measure('plaintask:add', { start: started });
  }

  function listen() {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      void add();
    });
    input.addEventListener('input', clearError);
  }
  return { form, openComposer, closeComposer, hideComposer, moveComposerToLayout, listen };
}
