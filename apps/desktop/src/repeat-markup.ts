import { ordinal, type RepeatMode, type RepeatUnit } from '@plaintask/core';
import { P } from './app-dom.ts';

const MODES: [RepeatMode, string][] = [
  ['after', 'after completion'],
  ['daily', 'daily'],
  ['weekly', 'weekly'],
  ['monthly', 'monthly'],
  ['yearly', 'yearly'],
];
export const UNITS: [RepeatUnit, string][] = [
  ['d', 'day'],
  ['w', 'week'],
  ['m', 'month'],
  ['y', 'year'],
];
export const UNIT_OF_MODE: Record<RepeatMode, RepeatUnit | null> = {
  after: null,
  daily: 'd',
  weekly: 'w',
  monthly: 'm',
  yearly: 'y',
};
export const unitWord = (unit: RepeatUnit, count: number) =>
  UNITS.find(([u]) => u === unit)![1] + (count === 1 ? '' : 's');
/** How a rule ends: never, after a last day (`until`), or after a number of times, this one included (`left`). */
const ENDS: [string, string][] = [
  ['never', 'never'],
  ['until', 'on date'],
  ['left', 'after'],
];
export const REPEAT =
  '<form class="app__repeat-body pt-sheet-dialog__body" data-repeat-form novalidate>' +
  '<h2 class="app__repeat-task pt-sheet-dialog__head" data-repeat-task></h2>' +
  '<div class="app__repeat-head"><label class="app__repeat-label" for="repeat-mode">Repeat</label>' +
  '<select class="pt-select" id="repeat-mode" name="mode">' +
  MODES.map(([value, label]) => '<option value="' + value + '">' + label + '</option>').join('') +
  '</select></div>' +
  '<div class="app__repeat-panel"><div class="app__repeat-line">' +
  '<span class="app__repeat-label" data-repeat-every>Every</span><span class="app__repeat-label" data-repeat-wait>Wait</span><input class="pt-input app__repeat-count" id="repeat-count" name="count" inputmode="numeric" autocomplete="off" aria-label="Count">' +
  '<span data-repeat-unit-word></span>' +
  '<select class="pt-select app__repeat-unit" id="repeat-unit" name="unit" aria-label="Unit"></select>' +
  '<span data-repeat-after>after completion</span></div>' +
  '<div class="app__repeat-days" data-repeat-days></div>' +
  '<div class="app__repeat-line"><label class="app__repeat-label" for="repeat-ends">Ends</label>' +
  '<select class="pt-select app__repeat-ends" id="repeat-ends" name="ends">' +
  ENDS.map(([value, label]) => '<option value="' + value + '">' + label + '</option>').join('') +
  '</select>' +
  '<input class="pt-input app__repeat-until" id="repeat-until" name="until" type="date" max="9999-12-31" aria-label="Last day">' +
  '<input class="pt-input app__repeat-count" id="repeat-left" name="left" inputmode="numeric" autocomplete="off" aria-label="Times">' +
  '<span data-repeat-times></span></div>' +
  '<div class="app__repeat-line app__repeat-next"><span class="app__repeat-label">Next:</span><span data-repeat-next></span></div></div>' +
  '<p class="pt-error" aria-live="polite"></p>' +
  '<div class="pt-composer__actions app__repeat-actions pt-sheet-dialog__actions">' +
  '<span data-repeat-stop>' +
  P.Button({ label: "Don't repeat", variant: 'ghost' }) +
  '</span>' +
  '<span data-repeat-cancel>' +
  P.Button({ label: 'Cancel', variant: 'ghost' }) +
  '</span>' +
  P.Button({ label: 'OK', variant: 'primary', type: 'submit' }) +
  '</div></form>';
export const NOT_A_COUNT = 'Enter a whole number from 1 to 999.';
export const NOT_A_DAY = 'Enter the last day it repeats.';
const WEEKDAY_NAMES: [string, string, string][] = [
  ['mon', 'Mon', 'Monday'],
  ['tue', 'Tue', 'Tuesday'],
  ['wed', 'Wed', 'Wednesday'],
  ['thu', 'Thu', 'Thursday'],
  ['fri', 'Fri', 'Friday'],
  ['sat', 'Sat', 'Saturday'],
  ['sun', 'Sun', 'Sunday'],
];
export const MONTH_NAMES: [string, string][] = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
].map((name) => [name.slice(0, 3).toLowerCase(), name]);
const option = (value: string, label: string, selected: boolean) =>
  '<option value="' + value + '"' + (selected ? ' selected' : '') + '>' + label + '</option>';
/** A named month day split for the two menus "on the [2nd] [Tuesday]": `15` is 15 + day, `lastfri` is last + fri. */
const dayParts = (name: string) => {
  const match = /^(\d+|last)([a-z]*)$/.exec(name)!;
  return { which: match[1]!, kind: match[2] || 'day' };
};
export const dayName = (which: string, kind: string) => (kind === 'day' ? which : which + kind);
export const whichOptions = (which: string, kind: string) =>
  [...Array.from({ length: kind === 'day' ? 31 : 4 }, (_, i) => String(i + 1)), 'last']
    .map((n) => option(n, n === 'last' ? 'last' : ordinal(Number(n)), n === which))
    .join('');
export const dayRowHTML = (name: string, month?: string) => {
  const { which, kind } = dayParts(name);
  return (
    '<div class="app__repeat-line" data-day-row><span class="app__repeat-label">on the</span>' +
    '<select class="pt-select app__repeat-which" data-which aria-label="Which day">' +
    whichOptions(which, kind) +
    '</select>' +
    '<select class="pt-select app__repeat-kind" data-kind aria-label="Day">' +
    option('day', 'day', kind === 'day') +
    WEEKDAY_NAMES.map(([v, , long]) => option(v, long, v === kind)).join('') +
    '</select>' +
    (month === undefined
      ? ''
      : '<span class="app__repeat-of">of</span><select class="pt-select app__repeat-month" data-month aria-label="Month">' +
        MONTH_NAMES.map(([v, long]) => option(v, long, v === month)).join('') +
        '</select>') +
    '<button type="button" class="pt-btn pt-btn--ghost pt-btn--icon" data-day-remove aria-label="Remove this day">' +
    P.icon('close') +
    '</button></div>'
  );
};
export const ADD_DAY =
  '<button type="button" class="pt-btn pt-btn--ghost app__repeat-add" data-day-add>' +
  P.icon('plus') +
  ' Add a day</button>';
/** The panel's days for a mode: weekday toggles for weekly, "on the …" lines for monthly, one line with a month for yearly. */
export function daysHTML(mode: RepeatMode, days: readonly string[], month: string): string {
  if (mode === 'weekly')
    return (
      '<div class="app__repeat-line app__repeat-weekdays" role="group" aria-label="On these days"><span class="app__repeat-label">on</span>' +
      WEEKDAY_NAMES.map(
        ([v, short, long]) =>
          '<button type="button" class="app__repeat-weekday" data-weekday="' +
          v +
          '" aria-label="' +
          long +
          '" aria-pressed="' +
          days.includes(v) +
          '">' +
          short +
          '</button>',
      ).join('') +
      '</div>'
    );
  if (mode === 'monthly') return days.map((day) => dayRowHTML(day)).join('') + ADD_DAY;
  if (mode === 'yearly') return days.length ? dayRowHTML(days[0]!, month) : ADD_DAY;
  return '';
}
