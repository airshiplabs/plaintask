// dates.test.ts - which tasks are for today and how dates read on a row (packages/core/src/dates.ts).
//   node --experimental-strip-types --test "tests/*.test.ts"
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dueLabel, dueSoon, inToday, localDate, plannedByToday, shortDate, untilMidnight, whenLabel } from '../packages/core/src/dates.ts';

const TODAY = '2026-11-30';   // a Monday

test('today\'s date is the device\'s own, not UTC\'s', () => {
  assert.equal(localDate(new Date(2026, 10, 30, 0, 0, 0)), '2026-11-30', 'the first second of the day');
  assert.equal(localDate(new Date(2026, 10, 30, 23, 59, 59)), '2026-11-30', 'the last second of the day');
  assert.equal(localDate(new Date(2026, 0, 5, 12)), '2026-01-05', 'month and day are two digits');
});

test('the next midnight is the start of the next local day', () => {
  assert.equal(untilMidnight(new Date(2026, 10, 30, 23, 59, 0)), 60000);
  assert.equal(untilMidnight(new Date(2026, 11, 31, 23, 0, 0)), 3600000, 'across a year end');
});

test('a task is in Today when it is planned for today or earlier, or due today or earlier', () => {
  const cases: [string, { when?: string; due?: string }, boolean][] = [
    ['planned today', { when: '2026-11-30' }, true],
    ['planned today at a time', { when: '2026-11-30T18:00' }, true],
    ['planned yesterday', { when: '2026-11-29' }, true],
    ['planned last year', { when: '2025-12-31' }, true],
    ['planned tomorrow', { when: '2026-12-01' }, false],
    ['planned tomorrow at midnight', { when: '2026-12-01T00:00' }, false],
    ['someday', { when: 'someday' }, false],
    ['no dates', {}, false],
    ['due today', { due: '2026-11-30' }, true],
    ['overdue', { due: '2026-11-28' }, true],
    ['due tomorrow', { due: '2026-12-01' }, false],
    ['due today but planned for later', { when: '2026-12-20', due: '2026-11-30' }, true],
    ['overdue but for someday', { when: 'someday', due: '2026-11-01' }, true],
    ['planned later and due later', { when: '2026-12-02', due: '2026-12-05' }, false],
  ];
  for (const [what, task, expected] of cases) assert.equal(inToday(task, TODAY), expected, what);
  assert.equal(plannedByToday('2026-11-30', TODAY), true);
  assert.equal(plannedByToday(undefined, TODAY), false);
});

test('a when reads as a day relative to today within a week, then as a short date', () => {
  const cases: [string, string][] = [
    ['2026-11-30', 'Today'], ['2026-12-01', 'Tomorrow'], ['2026-12-02', 'Wed'], ['2026-12-06', 'Sun'],
    ['2026-12-07', 'Mon 7 Dec'], ['2026-12-12', 'Sat 12 Dec'], ['2027-01-04', 'Mon 4 Jan 2027'],
    ['2026-11-29', 'Sun 29 Nov'], ['2026-11-30T18:00', 'Today 18:00'], ['2026-12-12T09:30', 'Sat 12 Dec 09:30'], ['someday', 'Someday'],
  ];
  for (const [when, label] of cases) assert.equal(whenLabel(when, TODAY), label, when);
  assert.equal(shortDate('2026-03-01', '2026-02-28'), 'Sun 1 Mar', 'a short date does not depend on the day it is read');
});

test('a due date warns at two days or less and once it is past', () => {
  const cases: [string, string, boolean][] = [
    ['2026-12-12', 'Due Sat 12 Dec', false], ['2026-12-04', 'Due Fri', false], ['2026-12-03', 'Due Thu', false],
    ['2026-12-02', 'Due soon · Wed', true], ['2026-12-01', 'Due soon · Tomorrow', true], ['2026-11-30', 'Due soon · Today', true],
    ['2026-11-28', 'Overdue · Sat 28 Nov', true], ['2025-11-28', 'Overdue · Fri 28 Nov 2025', true],
  ];
  for (const [due, label, soon] of cases) {
    assert.equal(dueLabel(due, TODAY), label, due);
    assert.equal(dueSoon(due, TODAY), soon, due + ' due soon');
  }
});
