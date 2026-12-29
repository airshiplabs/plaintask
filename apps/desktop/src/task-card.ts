import {
  cleanTitle,
  dueLabel,
  dueSoon,
  fileOf,
  movedToast,
  renameTaskIn,
  repeatLabel,
  resolveTypedWhen,
  titleOf,
  whenLabel,
  type ViewId,
  type MetadataEdit,
} from '@plaintask/core';
import { attachRich, type RichSource } from './richInput.ts';
import { can, type Session, type SessionEvent } from './session.ts';
import {
  type PhoneShell,
  P,
  $,
  rowKey,
  type CardKind,
  type CardField,
  dayOf,
  type CardSave,
  check,
  type AppState,
  type TaskEdits,
} from './app-dom.ts';
import type { createOverwriteDialog } from './overwrite-dialog.ts';
import { createCardMotion } from './card-motion.ts';
import type { ViewChrome } from './view-chrome.ts';
import type { TaskActions } from './task-actions.ts';
import { createDayPicker } from './day-picker.ts';

const CARD_ICON: Record<CardKind, Parameters<typeof P.icon>[0]> = { when: 'today', due: 'upcoming', repeat: 'repeat' };
const CARD_TOOL: Record<CardKind, string> = { when: 'When', due: 'Due day', repeat: 'Repeat' };
/** A task's card under its title field: a chip for each field the task has, which opens that field's picker or dialog, with an ×
    that removes the field; then an icon button for each field it has not, and last a Move to Trash button. */
const cardHTML = (fields: readonly CardField[]) =>
  '<div class="app__card" role="group" aria-label="Details"><div class="app__card-chips">' +
  fields
    .map((field) =>
      P.Chip({
        key: field.kind,
        label: field.label,
        name: field.name,
        icon: CARD_ICON[field.kind],
        clear: field.clear,
        ...(field.soon && { soon: true }),
      }),
    )
    .join('') +
  '</div><div class="app__card-tools">' +
  (['when', 'due', 'repeat'] as const)
    .filter((kind) => !fields.some((field) => field.kind === kind))
    .map(
      (kind) =>
        '<button type="button" class="pt-btn pt-btn--ghost pt-btn--icon app__card-tool" data-card-open="' +
        kind +
        '" aria-label="' +
        CARD_TOOL[kind] +
        '" title="' +
        CARD_TOOL[kind] +
        '">' +
        P.icon(CARD_ICON[kind]) +
        '</button>',
    )
    .join('') +
  '<button type="button" class="pt-btn pt-btn--ghost pt-btn--icon app__card-tool app__card-trash" data-card-trash aria-label="Move to Trash" title="Move to Trash">' +
  P.icon('trash') +
  '</button>' +
  '</div></div>';

export function createTaskCard(
  state: AppState,
  { rows, showTasks }: ViewChrome,
  { edit, failed, toasts }: TaskEdits,
  { placed, showMoved, saveRepeat, saveDates }: TaskActions,
  { overwritesFor, askOverwrite, overwriteDialog }: ReturnType<typeof createOverwriteDialog>,
  {
    typing,
    go,
    renameEnded,
    openRepeat,
    list,
    phone,
    scroll,
  }: {
    typing: RichSource;
    go(event: SessionEvent): Session;
    renameEnded(): void;
    openRepeat(li: HTMLElement): void;
    list: HTMLElement;
    phone?: PhoneShell;
    scroll: HTMLElement;
  },
) {
  const { playCardMotion, CARD_OPEN_MS, CARD_OPEN_EASE, ensureShell, riseIn, CARD_CLOSE_MS, CARD_CLOSE_EASE } =
    createCardMotion(list);
  const dayPicker = createDayPicker(state, phone, scroll, rows, (kind, date) => {
    const patch: MetadataEdit = { [kind]: date };
    void fromCardEdit(({ li, task, file }) => {
      if (dayOf(task[kind]) !== date) void saveDates(li, task, { [kind]: date }, file);
    }, patch);
  });
  const { picker, openPicker, closePicker } = dayPicker;
  /** Return on a row, a double-click on the row, or a tap on a phone: opens the task's card in the row. Its title is a field
      holding the words and tags; under it are the task's plan, due day and repeat, with the buttons T and R have.
      Return, or the keyboard leaving the card, saves the title; Escape keeps the old one. False when the card cannot open. */
  function startRename(li: HTMLElement, focusTitle = true): boolean {
    const task = rows.taskOf(li),
      id = task?.id,
      file = fileOf(state.shown);
    if (state.shown === 'trash' || !can(state.session, 'startRename') || !task || !id) return false;
    const opened = [id.title, ...task.tags.map((tag) => '#' + tag)].join(' ');
    const at = rows.indexOf(li),
      label = $('.pt-task__title', li),
      row = $('.pt-task', li),
      body = $('.pt-task__body', li);
    const input = document.createElement('input');
    input.className = 'app__rename';
    input.value = opened;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Rename: ' + id.title);
    const renameTyping = attachRich(input, typing);
    const fields: CardField[] = [];
    if (task.when !== undefined) {
      const label = whenLabel(task.when, state.day);
      fields.push({ kind: 'when', label, name: 'When: ' + label, clear: 'Remove plan' });
    }
    if (task.due !== undefined) {
      const label = dueLabel(task.due, state.day);
      fields.push({ kind: 'due', label, name: label, soon: dueSoon(task.due, state.day), clear: 'Remove due day' });
    }
    if (task.repeat !== undefined) {
      const label = repeatLabel(task.repeat);
      fields.push({ kind: 'repeat', label, name: 'Repeat: ' + label, clear: 'Stop repeating' });
    }
    playCardMotion(
      CARD_OPEN_MS,
      CARD_OPEN_EASE,
      () => {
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
        for (const chip of openedCard.querySelectorAll<HTMLElement>('.pt-chip')) {
          const width = chip.getBoundingClientRect().width;
          if (width) chip.style.width = Math.ceil(width) + 'px';
        }
        riseIn(input, openedCard);
      },
      [row],
    );
    const card = $('.app__card', body);
    state.renamed = li;
    go('startRename');
    if (focusTitle) {
      input.focus({ preventScroll: true });
      input.select();
    } else li.scrollIntoView({ block: 'nearest' });

    let settled = false,
      asking = false; // asking: the overwrite dialog is up, so a blur must not save again
    const listening = new AbortController();
    /** The card's task as it was opened, still in the view, for a save that does not rename it. */
    const asOpened = (): CardSave => ({ li, file, task });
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
      playCardMotion(
        CARD_CLOSE_MS,
        CARD_CLOSE_EASE,
        () => {
          renameTyping.remove();
          card.remove();
          row.classList.remove('is-card');
          row.classList.add('is-card-closing');
          label.hidden = false;
          const app = $('.app');
          if (!document.querySelector('.pt-task.is-card')) {
            app.classList.remove('is-card-open');
            app.classList.add('is-card-closing');
          }
        },
        [row],
      );
    };
    const drop = () => {
      settled = true; // before the field leaves the page, so the blur that may cause does not save it
      state.field = null;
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
      const title = resolveTypedWhen(cleanTitle(input.value), state.day);
      const named = titleOf(title) !== '';
      if (!named && byKey) {
        row.getAnimations().forEach((anim) => anim.cancel()); // the shake owns the row's transform; the shell keeps growing
        row.style.transform = '';
        input.setAttribute('aria-invalid', 'true');
        P.shake(row);
        input.focus();
        return undefined;
      }
      if (!named) {
        keep(byKey);
        return asOpened();
      }
      const titleChanged = title !== opened;
      const hasPatch =
        patch !== undefined && (patch.when !== undefined || patch.due !== undefined || patch.repeat !== undefined);
      if (!titleChanged && !hasPatch) {
        keep(byKey);
        return asOpened();
      }
      const changes = overwritesFor(id, { ...(titleChanged && { title }), ...patch });
      if (changes.length) {
        asking = true;
        const ok = await askOverwrite(changes, task);
        asking = false;
        if (settled) return undefined;
        if (!ok) {
          input.focus();
          return undefined;
        }
      }
      if (!titleChanged) {
        keep(byKey);
        return asOpened();
      }
      settled = true;
      state.field = null;
      listening.abort();
      const from = state.shown;
      go('saveRename');
      const written = write(title, byKey, from);
      state.titleSaving = written;
      return written;
    };
    const write = async (title: string, byKey: boolean, from: ViewId): Promise<CardSave | undefined> => {
      try {
        let target: ReturnType<typeof renameTaskIn> | undefined;
        const saved = await edit((docs) => {
          target = renameTaskIn(docs, file, id, title, state.day);
          return target.docs;
        });
        go('renameSaved');
        renameEnded();
        // A redraw replaces the row, card and all, unless the row draws the same, as when only a tag moved before the words.
        close();
        if (!saved) return undefined;
        const listed = showTasks(saved);
        const home = target?.file,
          renamedTask = target?.task;
        const found =
          !renamedTask || !home || home === 'trash'
            ? undefined
            : placed(saved, home, (other) =>
                renamedTask.ref !== undefined ? other.ref === renamedTask.ref : rowKey(other) === rowKey(renamedTask),
              );
        const where = found ? movedToast(from, home === 'inbox' ? 'inbox' : 'tasks', found.task, state.day) : null;
        // The toast has one action. A rename has no Undo, so Show opens the view the task moved to and marks its row.
        if (where && found)
          P.toast(toasts, where, 'Show', () => {
            showMoved(found.view, found.task);
          });
        const renamedAt =
          found?.view === state.shown ? listed.findIndex((other) => rowKey(other) === rowKey(found.task)) : -1;
        const renamed = byKey ? rows.reveal(renamedAt) : rows.row(renamedAt);
        if (byKey) {
          const focused = renamed ?? rows.reveal(Math.min(at, listed.length - 1));
          if (focused) check(focused).focus({ preventScroll: true });
        }
        return found && home ? { li: renamed, file: home, task: found.task } : undefined;
      } catch (e) {
        go('renameFailed');
        renameEnded();
        close();
        await failed(e);
        return undefined;
      }
    };
    state.field = {
      drop,
      keep: () => keep(false),
      settle: (patch) => save(true, patch),
      leave: () => void save(false),
      input,
      tapped: !focusTitle,
    };
    const on = { signal: listening.signal };
    input.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          void save(true);
        }
      },
      on,
    );
    body.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && !overwriteDialog.open) {
          e.preventDefault();
          e.stopPropagation();
          keep(true);
        }
      },
      on,
    );
    input.addEventListener('input', () => input.removeAttribute('aria-invalid'), on);
    // A click on the card keeps the keyboard in the title field: WebKit gives a clicked button no focus, so the field would lose it to nothing.
    card.addEventListener(
      'mousedown',
      (e) => {
        e.preventDefault();
      },
      on,
    );
    // The day picker is the card's too, though it is drawn over the page so the row's fold does not clip it.
    body.addEventListener(
      'focusout',
      (e) => {
        if (asking || overwriteDialog.open) return;
        if (!(
          e.relatedTarget instanceof Node &&
          (body.contains(e.relatedTarget) ||
            picker.contains(e.relatedTarget) ||
            overwriteDialog.contains(e.relatedTarget))
        ))
          void save(false);
      },
      on,
    );
    if (!focusTitle) {
      document.addEventListener(
        'click',
        (e) => {
          if (!(e.target instanceof Node && (body.contains(e.target) || picker.contains(e.target)))) void save(false);
        },
        { ...on, capture: true },
      );
      document.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Escape' && !e.defaultPrevented) {
            e.preventDefault();
            keep(true);
          }
        },
        on,
      );
    }
    return true;
  }

  /** Move to Trash and the Repeat dialog need the saved task's row. Stop when it leaves this view. */
  async function fromCard(act: (li: HTMLElement) => unknown) {
    const saved = await state.field?.settle();
    if (saved?.li) act(saved.li);
  }
  /** A confirmed When, Due or Repeat edit: saves the title as Return does, then applies the edit to that task
      even when the rename moved it out of the view. */
  async function fromCardEdit(act: (saved: CardSave) => unknown, patch?: MetadataEdit) {
    const saved = await state.field?.settle(patch);
    if (saved) act(saved);
  }
  /** A chip or icon on the card: When and Due open the day picker, Repeat the Repeat dialog. */
  function openField(kind: CardKind, opener: HTMLElement) {
    if (kind === 'repeat') void fromCard((li) => openRepeat(li));
    else if (dayPicker.picking?.opener === opener) closePicker(true);
    else if (state.renamed) openPicker(kind, opener, state.renamed);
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
    openField(
      kind,
      card.querySelector<HTMLElement>('[data-chip="' + kind + '"] .pt-chip__open') ??
        $<HTMLElement>('[data-card-open="' + kind + '"]', card),
    );
  }

  return { startRename, openField, clearField, openDayPicker, fromCard, openRepeat };
}
