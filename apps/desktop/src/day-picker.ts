import { localDate } from '@plaintask/core';
import { addDays, addMonths } from './picker.ts';
import type { Rows } from './rows.ts';
import { type PhoneShell, P, $, dayOf, type AppState } from './app-dom.ts';

export function createDayPicker(
  state: AppState,
  phone: PhoneShell | undefined,
  scroll: HTMLElement,
  rows: Rows,
  onPick: (kind: 'when' | 'due', date: string) => void,
) {
  /** The card's day picker for `when` or `due`: Today, then a month of days. It is drawn over the page under the button that opened it. */
  const picker = document.createElement('div');
  picker.className = 'app__picker';
  picker.hidden = true;
  document.body.append(picker);
  let picking: {
    kind: 'when' | 'due';
    opener: HTMLElement;
    li: HTMLElement;
    month: string;
    chosen: string;
    typing: boolean;
  } | null = null;
  function openPicker(kind: 'when' | 'due', opener: HTMLElement, li: HTMLElement) {
    const task = rows.taskOf(li);
    if (!task) return;
    const chosen = dayOf(task[kind]),
      today = localDate(new Date());
    picking = {
      kind,
      opener,
      li,
      month: (chosen || today).slice(0, 7),
      chosen,
      typing: !state.field?.tapped && document.activeElement === state.field?.input,
    };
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
    else if (picker.contains(document.activeElement))
      (typing ? state.field?.input : opener)?.focus({ preventScroll: true });
    picker.hidden = true;
    picker.innerHTML = '';
  }
  let drawing = false; // the picker's days are being drawn again, so the focus they lose does not close it
  function drawPicker() {
    if (!picking) return;
    drawing = true;
    const { kind, month, chosen } = picking;
    picker.innerHTML = P.DayPicker({
      label: kind === 'when' ? 'When' : 'Due',
      month,
      today: localDate(new Date()),
      ...(chosen && { chosen }),
    });
    drawing = false;
  }
  /** Puts the picker under its button, or over it where there is no room below, inside the window. */
  function placePicker() {
    if (!picking) return;
    const at = picking.opener.getBoundingClientRect(),
      width = picker.offsetWidth,
      height = picker.offsetHeight,
      gap = 4;
    const main = $('.app__main'),
      box = main.getBoundingClientRect(),
      { paddingTop, paddingBottom } = getComputedStyle(main);
    const keep = getComputedStyle(picker),
      fromEdge = (margin: string) => 8 + parseFloat(margin);
    const right = Math.min(innerWidth - fromEdge(keep.scrollMarginRight), box.right - 8),
      first = Math.max(fromEdge(keep.scrollMarginTop), box.top + parseFloat(paddingTop) + 8),
      last = Math.min(innerHeight - fromEdge(keep.scrollMarginBottom), box.bottom - parseFloat(paddingBottom) - 8);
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

    onPick(kind, date);
  }
  picker.addEventListener('mousedown', (e) => {
    e.preventDefault();
  }); // WebKit gives a clicked button no focus: keep the keyboard where it is
  picker.addEventListener('click', (e) => {
    const at = e.target instanceof Element ? e.target : null;
    const day = at?.closest<HTMLElement>('[data-pick]'),
      step = at?.closest<HTMLElement>('[data-month-step]');
    if (day) pick(day.dataset.pick!);
    else if (step && picking) {
      const back = document.activeElement === step;
      picking.month = addMonths(picking.month, Number(step.dataset.monthStep));
      drawPicker();
      if (back) $<HTMLElement>('[data-month-step="' + step.dataset.monthStep + '"]', picker).focus();
      else if (!picker.contains(document.activeElement))
        $<HTMLElement>('.pt-daypicker__grid [tabindex="0"]', picker).focus();
    }
  });
  picker.addEventListener('keydown', (e) => {
    e.stopPropagation(); // the page's own keys, such as j and Return on a row, are not the picker's
    if (!picking) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closePicker(true);
      return;
    }
    const from =
      e.target instanceof HTMLElement && e.target.closest('.pt-daypicker__grid') ? e.target.dataset.pick : undefined;
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    const months = { PageUp: -1, PageDown: 1 }[e.key];
    if (!from || (by === undefined && months === undefined)) return;
    e.preventDefault();
    const to = by !== undefined ? addDays(from, by) : addMonths(from.slice(0, 7), months!) + from.slice(7);
    const day = to;
    picking.month = day.slice(0, 7);
    drawPicker();
    const next =
      picker.querySelector<HTMLElement>('.pt-daypicker__grid [data-pick="' + day + '"]') ??
      [...picker.querySelectorAll<HTMLElement>('.pt-daypicker__grid [data-pick]')].at(-1)!;
    for (const other of picker.querySelectorAll<HTMLElement>('.pt-daypicker__grid [data-pick]'))
      other.tabIndex = other === next ? 0 : -1;
    next.focus();
  });
  picker.addEventListener('focusout', (e) => {
    const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (drawing || !picking || (to && picker.contains(to))) return;
    const inCard = to && state.renamed?.contains(to);
    closePicker();
    if (!inCard) state.field?.leave();
  });
  // A press anywhere else takes the picker away; the card stays open when the press is on it.
  document.addEventListener(
    'mousedown',
    (e) => {
      if (picking && e.target instanceof Node && !picker.contains(e.target) && !picking.opener.contains(e.target))
        closePicker();
    },
    true,
  );
  function showOpener() {
    if (!picking) return;
    const shown = scroll.getBoundingClientRect(),
      at = picking.opener.getBoundingClientRect();
    if (at.top >= shown.top && at.bottom <= shown.bottom) return;
    scroll.scrollTop += (picking.opener.closest('.pt-task') ?? picking.opener).getBoundingClientRect().top - shown.top;
  }
  addEventListener('resize', () => {
    if (!phone) {
      closePicker();
      return;
    }
    requestAnimationFrame(() => {
      showOpener();
      placePicker();
    });
  });
  document.addEventListener(
    'scroll',
    (e) => {
      if (e.target instanceof Node && picker.contains(e.target)) return;
      if (!phone) {
        if (!picking || !(e.target instanceof Node) || !e.target.contains(picking.opener)) return;
        if (e.target === document) placePicker();
        else closePicker();
        return;
      }
      showOpener();
      placePicker();
    },
    true,
  );
  for (const scrollByHand of ['wheel', 'touchmove'])
    document.addEventListener(
      scrollByHand,
      (e) => {
        if (phone && picking && e.target instanceof Node && !picker.contains(e.target)) closePicker();
      },
      { capture: true, passive: true },
    );

  return {
    picker,
    openPicker,
    closePicker,
    get picking() {
      return picking;
    },
  };
}
