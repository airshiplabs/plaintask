import {
  localDate,
  repeatChoice,
  repeatPreview,
  repeatRule,
  shortDate,
  type RepeatMode,
  type RepeatUnit,
  type Task,
} from '@plaintask/core';
import type { Rows } from './rows.ts';
import { type PhoneShell, P, $, check, type AppState } from './app-dom.ts';
import {
  UNITS,
  UNIT_OF_MODE,
  unitWord,
  REPEAT,
  NOT_A_COUNT,
  NOT_A_DAY,
  MONTH_NAMES,
  dayName,
  whichOptions,
  dayRowHTML,
  ADD_DAY,
  daysHTML,
} from './repeat-markup.ts';
import type { createOverwriteDialog } from './overwrite-dialog.ts';

export function createRepeatDialog(
  state: AppState,
  phone: PhoneShell | undefined,
  rows: Rows,
  { askOverwrite, overwritesFor }: ReturnType<typeof createOverwriteDialog>,
  saveRepeat: (task: Task | undefined, rule: string | null) => Promise<void>,
) {
  const repeatDialog = $<HTMLDialogElement>('[data-repeat]');
  repeatDialog.innerHTML = REPEAT;
  const repeatForm = $<HTMLFormElement>('[data-repeat-form]', repeatDialog),
    repeatError = $('.pt-error', repeatForm);
  const repeatMode = $<HTMLSelectElement>('#repeat-mode', repeatForm),
    repeatCount = $<HTMLInputElement>('#repeat-count', repeatForm);
  const repeatUnit = $<HTMLSelectElement>('#repeat-unit', repeatForm),
    repeatDays = $('[data-repeat-days]', repeatForm);
  const repeatEnds = $<HTMLSelectElement>('#repeat-ends', repeatForm),
    repeatUntil = $<HTMLInputElement>('#repeat-until', repeatForm);
  const repeatLeft = $<HTMLInputElement>('#repeat-left', repeatForm),
    repeatPanel = $('.app__repeat-panel', repeatForm);
  const repeatHead = $('[data-repeat-task]', repeatForm),
    repeatActions = $('.app__repeat-actions', repeatForm);
  const keepFocusClearOfThePinnedParts = new ResizeObserver(() => {
    repeatForm.style.scrollPaddingTop = repeatHead.offsetHeight + 'px';
    repeatForm.style.scrollPaddingBottom = repeatActions.offsetHeight + 'px';
  });
  for (const pinned of [repeatHead, repeatActions])
    keepFocusClearOfThePinnedParts.observe(pinned, { box: 'border-box' });
  const keyboardStartsOnRepeatDialog = phone !== undefined;
  if (keyboardStartsOnRepeatDialog) repeatDialog.tabIndex = -1;
  const opensAMenuOnIOS = (control: Element) => control.matches('select, input[type="date"]');
  function keysWithNoMenuOnIOS(e: KeyboardEvent) {
    const at = e.target instanceof HTMLElement ? e.target : null;
    if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      const controls = [...repeatForm.querySelectorAll<HTMLElement>('select, input, button')].filter(
        (control) => control.getClientRects().length > 0,
      );
      const from = at ? controls.indexOf(at) : -1,
        step = e.shiftKey ? -1 : 1;
      const next =
        controls[from < 0 ? (step < 0 ? controls.length - 1 : 0) : (from + step + controls.length) % controls.length];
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
      if (at instanceof HTMLSelectElement)
        at.selectedIndex = Math.min(Math.max(at.selectedIndex + step, 0), at.options.length - 1);
      else if (at instanceof HTMLInputElement && !at.value) at.value = localDate(new Date());
      else if (at instanceof HTMLInputElement) at.stepUp(-step);
      at.dispatchEvent(new Event(at instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    }
  }
  if (keyboardStartsOnRepeatDialog) repeatDialog.addEventListener('keydown', keysWithNoMenuOnIOS);
  /** The named days the panel holds now, and a yearly rule's month. */
  function daysOfDialog(): { days: string[]; month: string } {
    const toggles = [...repeatDays.querySelectorAll<HTMLElement>('[data-weekday][aria-pressed="true"]')].map(
      (b) => b.dataset.weekday!,
    );
    const lines = [...repeatDays.querySelectorAll('[data-day-row]')].map((row) =>
      dayName($<HTMLSelectElement>('[data-which]', row).value, $<HTMLSelectElement>('[data-kind]', row).value),
    );
    return {
      days: [...toggles, ...lines],
      month: repeatDays.querySelector<HTMLSelectElement>('[data-month]')?.value ?? 'jan',
    };
  }
  let repeating: { li: HTMLElement; when?: string } | null = null; // the row the open repeat dialog is for
  /** The rule the dialog holds now, or the field that stops it: a count or a number of times that is not a whole number
      from 1 to 999, or a last day that is not a date. */
  function repeatOfDialog(): string | HTMLInputElement {
    const count = repeatCount.value.trim(),
      left = repeatLeft.value.trim(),
      ends = repeatEnds.value;
    if (!/^[1-9]\d{0,2}$/.test(count)) return repeatCount;
    if (ends === 'left' && !/^[1-9]\d{0,2}$/.test(left)) return repeatLeft;
    if (ends === 'until' && !/^\d{4}-\d{2}-\d{2}$/.test(repeatUntil.value)) return repeatUntil;
    return repeatRule({
      mode: repeatMode.value as RepeatMode,
      count: Number(count),
      unit: repeatUnit.value as RepeatUnit,
      ...daysOfDialog(),
      ...(ends === 'until' && { until: repeatUntil.value }),
      ...(ends === 'left' && { left: Number(left) }),
    });
  }
  /** Shows the panel for the chosen mode: "Every 3 months" on a schedule, "10 days after completion" after it, the field
      of the chosen end, and the next dates: four at most, with "…" when more follow. A rule that is whole again takes the
      error message away. */
  function showRepeat() {
    const after = repeatMode.value === 'after',
      count = Number(repeatCount.value) || 1;
    const fixedUnit = UNIT_OF_MODE[repeatMode.value as RepeatMode];
    if (fixedUnit) repeatUnit.value = fixedUnit;
    const selected = repeatUnit.value;
    repeatUnit.innerHTML = UNITS.map(
      ([u]) =>
        '<option value="' + u + '"' + (u === selected ? ' selected' : '') + '>' + unitWord(u, count) + '</option>',
    ).join('');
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
    const rule = repeatOfDialog(),
      day = localDate(new Date()),
      next = $('[data-repeat-next]', repeatForm);
    if (typeof rule === 'string') {
      repeatError.textContent = '';
      for (const field of [repeatCount, repeatUntil, repeatLeft]) field.removeAttribute('aria-invalid');
    }
    if (typeof rule !== 'string' || !repeating) {
      next.textContent = '';
      return;
    }
    const dates = repeatPreview(repeating.when, rule, day, 5).map((date) => shortDate(date, day));
    next.textContent = !dates.length
      ? 'none: this is the last time'
      : after
        ? dates[0] + ', if done today'
        : dates.slice(0, 4).join(', ') + (dates.length > 4 ? ', …' : '');
  }
  function openRepeat(li: HTMLElement) {
    const task = rows.taskOf(li);
    if (!task || state.session.rename !== 'none') return;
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
    repeatDialog.scrollTop = 0; // WKWebView keeps where the last task's dialog was scrolled to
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
  repeatForm.addEventListener('change', (e) => {
    if (e.target === repeatMode)
      repeatDays.innerHTML = daysHTML(repeatMode.value as RepeatMode, [], MONTH_NAMES[new Date().getMonth()]![0]);
    const kind = e.target instanceof HTMLSelectElement && e.target.matches('[data-kind]') ? e.target : null;
    if (kind) {
      const which = $<HTMLSelectElement>('[data-which]', kind.closest('[data-day-row]')!);
      const keep = which.value;
      which.innerHTML = whichOptions(keep, kind.value);
      if (!which.value) which.value = 'last';
    }
    showRepeat();
  });
  repeatDialog.addEventListener('click', (e) => {
    const at = e.target instanceof Element ? e.target : null;
    if (e.target === repeatDialog || at?.closest('[data-repeat-cancel]')) closeRepeat();
    else if (at?.closest('[data-repeat-stop]')) void commitRepeat(null);
    const weekday = at?.closest<HTMLElement>('[data-weekday]');
    if (weekday) weekday.setAttribute('aria-pressed', String(weekday.getAttribute('aria-pressed') !== 'true'));
    if (at?.closest('[data-day-add]')) {
      const yearly = repeatMode.value === 'yearly';
      at.closest('[data-day-add]')!.insertAdjacentHTML(
        'beforebegin',
        dayRowHTML('1', yearly ? MONTH_NAMES[new Date().getMonth()]![0] : undefined),
      );
      if (yearly) at.closest('[data-day-add]')!.remove();
    }
    const removed = at?.closest('[data-day-remove]');
    if (removed) {
      removed.closest('[data-day-row]')!.remove();
      if (repeatMode.value === 'yearly') repeatDays.innerHTML = ADD_DAY;
    }
    if (weekday || at?.closest('[data-day-add], [data-day-remove]')) showRepeat();
  });
  repeatDialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeRepeat();
  });
  repeatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const rule = repeatOfDialog();
    if (typeof rule !== 'string') {
      repeatError.textContent = rule === repeatUntil ? NOT_A_DAY : NOT_A_COUNT;
      rule.setAttribute('aria-invalid', 'true');
      P.shake(rule);
      rule.focus();
      return;
    }
    void commitRepeat(rule);
  });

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

  return { repeatDialog, openRepeat };
}
