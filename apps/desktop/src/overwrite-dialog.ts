import {
  fileOf,
  viewOf,
  metadataEditOverwrites,
  movedDay,
  parseAll,
  repeatLabel,
  TITLE,
  type MetadataChange,
  type MetadataEdit,
  type MetaField,
  type Task,
  type TaskId,
} from '@plaintask/core';
import { P, $, esc, type AppState } from './app-dom.ts';

export function createOverwriteDialog(state: AppState) {
  const overwriteDialog = document.createElement('dialog');
  overwriteDialog.className = 'app__overwrite';
  overwriteDialog.dataset.overwrite = '';
  $('.app').append(overwriteDialog);
  const META_NAME: Record<MetaField, string> = {
    when: 'When',
    due: 'Due day',
    repeat: 'Repeat',
    done: 'Done',
    cancelled: 'Cancelled',
  };
  /** A field's value as a person reads it. A day is "Tue, Dec 8", the same words a move toast uses, with none for a clear. */
  const metaValue = (field: MetaField, value: string | null, today: string) => {
    if (value === null) return 'none';
    if (field === 'repeat') return repeatLabel(value);
    if (field === 'when' && value === 'someday') return 'Someday';
    const time = field === 'when' && value.length > 10 ? ' ' + value.slice(11) : '';
    return movedDay(value.slice(0, 10), today) + time;
  };
  const overwriteQuestion = (change: MetadataChange, today: string, movesTo: string | null) =>
    'Change ' +
    META_NAME[change.field] +
    ' from ' +
    metaValue(change.field, change.from, today) +
    ' to ' +
    metaValue(change.field, change.to, today) +
    (movesTo ? ' and move to ' + movesTo : '') +
    '?';
  function clearedWhenMovesTo(
    change: MetadataChange,
    changes: readonly MetadataChange[],
    task: Task | undefined,
  ): string | null {
    if (!task || change.field !== 'when' || change.to !== null || state.shown === 'trash') return null;
    const dueChange = changes.find((other) => other.field === 'due');
    const due = dueChange ? (dueChange.to ?? undefined) : task.due;
    const view = viewOf(fileOf(state.shown) === 'inbox' ? 'inbox' : 'tasks', { due }, state.day);
    return view === 'anytime' && view !== state.shown ? TITLE.anytime : null;
  }
  /** Asks before a save replaces or clears a field that already has a value. Confirm applies it, and Return does when
      Confirm has the keyboard. Return on Cancel, Cancel, and Escape keep the old value. No changes resolves without a
      dialog. Focus starts on Confirm and stays in the dialog. */
  function askOverwrite(changes: readonly MetadataChange[], task?: Task): Promise<boolean> {
    if (!changes.length) return Promise.resolve(true);
    const questions = changes.map((change) =>
      overwriteQuestion(change, state.day, clearedWhenMovesTo(change, changes, task)),
    );
    const heading = questions.length === 1 ? questions[0]! : 'Change these details?';
    const items =
      questions.length === 1
        ? ''
        : '<ul class="app__overwrite-list">' + questions.map((q) => '<li>' + esc(q) + '</li>').join('') + '</ul>';
    overwriteDialog.innerHTML =
      '<form class="app__overwrite-body">' +
      '<h2 id="overwrite-title">' +
      esc(heading) +
      '</h2>' +
      items +
      '<div class="pt-composer__actions">' +
      P.Button({ label: 'Cancel', variant: 'ghost' }) +
      P.Button({ label: 'Confirm', variant: 'primary', type: 'submit' }) +
      '</div></form>';
    overwriteDialog.setAttribute('aria-modal', 'true');
    overwriteDialog.setAttribute('aria-labelledby', 'overwrite-title');
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const confirmBtn = $<HTMLButtonElement>('.pt-btn--primary', overwriteDialog);
    const cancelBtn = $<HTMLButtonElement>('.pt-btn--ghost', overwriteDialog);
    confirmBtn.autofocus = true;
    return new Promise((resolve) => {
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
      const onCancel = (e: Event) => {
        e.preventDefault();
        finish(false);
      };
      const onCancelClick = () => finish(false);
      const onSubmit = (e: Event) => {
        e.preventDefault();
        finish(true);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          finish(document.activeElement !== cancelBtn);
          return;
        }
        if (e.key !== 'Tab') return;
        const order = [cancelBtn, confirmBtn];
        const at = order.indexOf(document.activeElement as HTMLButtonElement);
        const next = order[(at + (e.shiftKey ? -1 : 1) + order.length) % order.length]!;
        if (at === -1 || next !== document.activeElement) {
          e.preventDefault();
          next.focus();
        }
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
    if (!state.text) return [];
    try {
      return metadataEditOverwrites(parseAll(state.text)[fileOf(state.shown)], id, edit);
    } catch {
      return [];
    }
  }

  return { overwriteDialog, overwritesFor, askOverwrite };
}
