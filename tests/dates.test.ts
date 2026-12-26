// dates.test.ts - which tasks are for today and how dates read on a row (packages/core/src/dates.ts).
//   node --experimental-strip-types --test "tests/*.test.ts"
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addInterval, dateOfWhenWord, datesForRule, dueLabel, isRepeatRule, dueSoon, inToday, localDate, nextDates, nextDay, nextRule, plannedByToday, repeatChoice, repeatLabel, repeatPreview, repeatRule, shortDate, untilMidnight, upcomingGroup, whenLabel } from '../packages/core/src/dates.ts';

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

test('dates before 0100 keep their year through labels, day words and repeats', () => {
  const local = new Date(0);
  local.setFullYear(99, 11, 31);
  local.setHours(23, 59, 0, 0);
  assert.equal(localDate(local), '0099-12-31');
  assert.equal(untilMidnight(local), 60000);
  assert.equal(nextDay('0099-12-31'), '0100-01-01');
  assert.equal(dateOfWhenWord('tuesday', '0001-01-01'), '0001-01-02');
  assert.equal(shortDate('0001-01-01', TODAY), 'Mon 1 Jan 0001');
  assert.equal(addInterval('0004-01-31', 'monthly', 1), '0004-02-29');
  assert.equal(addInterval('0099-12-31', 'yearly', 1), '0100-12-31');
  assert.deepEqual(nextDates({ when: '0001-01-01' }, 'weekly@tue', '0001-01-01'), { when: '0001-01-02' });
  assert.deepEqual(nextDates({ when: '0001-01-01' }, 'monthly@1tue', '0001-01-01'), { when: '0001-01-02' });
  assert.deepEqual(upcomingGroup('0099-11-01', '0098-11-30'), { key: '0099', label: 'Later in 0099' });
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

test('a when word is a date, and a word this writer does not know is not', () => {
  const today = '2026-12-01'; // a Tuesday
  const known: [string, string][] = [
    ['today', today], ['TODAY', today], ['tomorrow', '2026-12-02'], ['Tomorrow', '2026-12-02'],
    ['tue', today], ['Tuesday', today], ['wed', '2026-12-02'], ['thu', '2026-12-03'], ['friday', '2026-12-04'],
    ['sat', '2026-12-05'], ['sunday', '2026-12-06'], ['mon', '2026-12-07'], ['monday', '2026-12-07'],
  ];
  for (const [word, date] of known) assert.equal(dateOfWhenWord(word, today), date, word);
  for (const word of ['nextweek', 'yesterday', 'tues', 'tomorrows', '2026-12-20', 'someday', 'constructor', '__proto__', '']) assert.equal(dateOfWhenWord(word, today), null, word);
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

test('an Upcoming day sits under its day for a week, then its month for twelve months, then its year', () => {
  const cases: [string, string, string, string | undefined][] = [
    ['2026-12-01', '2026-12-01', 'Tomorrow', '1 Dec'], ['2026-12-02', '2026-12-02', 'Wednesday', '2 Dec'],
    ['2026-12-07', '2026-12-07', 'Monday', '7 Dec'], ['2026-12-08', '2026-12', 'December', undefined],
    ['2026-12-31', '2026-12', 'December', undefined], ['2027-01-01', '2027-01', 'January 2027', undefined],
    ['2027-10-31', '2027-10', 'October 2027', undefined], ['2027-11-01', '2027', 'Later in 2027', undefined],
    ['2028-02-29', '2028', '2028', undefined],
  ];
  for (const [date, key, label, note] of cases) assert.deepEqual(upcomingGroup(date, TODAY), { key, label, ...(note && { note }) }, date);
  assert.deepEqual(upcomingGroup('2027-01-02', '2026-12-28'), { key: '2027-01-02', label: 'Saturday', note: '2 Jan 2027' }, 'a day in next year names its year');
  assert.deepEqual(upcomingGroup('2027-03-01', '2026-01-15'), { key: '2027', label: '2027' }, 'a year with no month headings reads as its number');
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

test('an interval adds days, weeks, months or years, and a month the day is missing from gives its last day', () => {
  const cases: [string, string, number, string][] = [
    ['2026-11-30', 'daily', 1, '2026-12-01'], ['2026-12-31', '3d', 1, '2027-01-03'], ['2026-11-30', 'weekly', 1, '2026-12-07'],
    ['2026-11-30', '2w', 2, '2026-12-28'], ['2026-01-31', 'monthly', 1, '2026-02-28'], ['2028-01-31', 'monthly', 1, '2028-02-29'],
    ['2026-01-31', 'monthly', 2, '2026-03-31'], ['2026-11-15', '3m', 1, '2027-02-15'], ['2028-02-29', 'yearly', 1, '2029-02-28'],
    ['2028-02-29', 'yearly', 4, '2032-02-29'], ['2026-11-30', 'after-1w', 1, '2026-12-07'], ['2026-11-30', 'after-2m', 1, '2027-01-30'],
  ];
  for (const [date, rule, times, expected] of cases) assert.equal(addInterval(date, rule, times), expected, date + ' + ' + times + ' x ' + rule);
});

test('a fixed-schedule repeat moves when and due to their next dates after the day it was completed', () => {
  const cases: [string, { when?: string; due?: string }, string, { when: string; due?: string }][] = [
    ['done on its day', { when: '2026-11-30' }, 'weekly', { when: '2026-12-07' }],
    ['done early', { when: '2026-12-03' }, 'weekly', { when: '2026-12-10' }],
    ['done three weeks late skips the missed weeks', { when: '2026-11-09' }, 'weekly', { when: '2026-12-07' }],
    ['done late on a month-end schedule', { when: '2026-08-31' }, 'monthly', { when: '2026-12-31' }],
    ['a time stays', { when: '2026-11-30T18:00' }, 'daily', { when: '2026-12-01T18:00' }],
    ['due moves on its own schedule', { when: '2026-11-27', due: '2026-11-28' }, 'weekly', { when: '2026-12-04', due: '2026-12-05' }],
    ['no when: when is one interval after completion', { due: '2026-12-01' }, 'monthly', { when: '2026-12-30', due: '2027-01-01' }],
    ['no dates', {}, '2d', { when: '2026-12-02' }],
    ['someday is replaced', { when: 'someday' }, 'weekly', { when: '2026-12-07' }],
  ];
  for (const [what, task, rule, expected] of cases) assert.deepEqual(nextDates(task, rule, TODAY), expected, what);
});

test('an after-completion repeat counts from the day it was completed, and due moves with when', () => {
  const cases: [string, { when?: string; due?: string }, string, { when: string; due?: string }][] = [
    ['done late', { when: '2026-11-09' }, 'after-1w', { when: '2026-12-07' }],
    ['done early', { when: '2026-12-20' }, 'after-10d', { when: '2026-12-10' }],
    ['due keeps its gap to when', { when: '2026-11-20', due: '2026-11-23' }, 'after-1w', { when: '2026-12-07', due: '2026-12-10' }],
    ['no when: due is the new when', { due: '2026-11-01' }, 'after-1m', { when: '2026-12-30', due: '2026-12-30' }],
    ['a time stays', { when: '2026-11-28T07:30' }, 'after-1d', { when: '2026-12-01T07:30' }],
  ];
  for (const [what, task, rule, expected] of cases) assert.deepEqual(nextDates(task, rule, TODAY), expected, what);
});

test('a repeat rule reads in words', () => {
  const cases: [string, string][] = [
    ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly'],
    ['1d', 'Every day'], ['2w', 'Every 2 weeks'], ['3m', 'Every 3 months'], ['10y', 'Every 10 years'],
    ['after-1w', '1 week after done'], ['after-3d', '3 days after done'], ['after-1y', '1 year after done'],
  ];
  for (const [rule, label] of cases) assert.equal(repeatLabel(rule), label, rule);
});

test('a repeat rule reads as the dialog\'s mode, count and unit, and those write back the shortest rule', () => {
  const cases: [string | undefined, object, string][] = [
    [undefined, { mode: 'weekly', count: 1, unit: 'w' }, 'weekly'],
    ['daily', { mode: 'daily', count: 1, unit: 'd' }, 'daily'],
    ['yearly', { mode: 'yearly', count: 1, unit: 'y' }, 'yearly'],
    ['1w', { mode: 'weekly', count: 1, unit: 'w' }, 'weekly'],
    ['3m', { mode: 'monthly', count: 3, unit: 'm' }, '3m'],
    ['10d', { mode: 'daily', count: 10, unit: 'd' }, '10d'],
    ['after-10d', { mode: 'after', count: 10, unit: 'd' }, 'after-10d'],
    ['after-1y', { mode: 'after', count: 1, unit: 'y' }, 'after-1y'],
    ['weekly@mon,thu', { mode: 'weekly', count: 1, unit: 'w', days: ['mon', 'thu'] }, 'weekly@mon,thu'],
    ['3m@2tue,last', { mode: 'monthly', count: 3, unit: 'm', days: ['2tue', 'last'] }, '3m@2tue,last'],
    ['yearly@may-lastmon', { mode: 'yearly', count: 1, unit: 'y', days: ['lastmon'], month: 'may' }, 'yearly@may-lastmon'],
  ];
  for (const [rule, choice, written] of cases) {
    assert.deepEqual(repeatChoice(rule), choice, String(rule));
    assert.equal(repeatRule(repeatChoice(rule)), written, String(rule) + ' written back');
  }
});

test('the dialog previews the task\'s date and the ones after it, or the day it comes back after completion', () => {
  assert.deepEqual(repeatPreview('2026-12-04', '2w', TODAY), ['2026-12-04', '2026-12-18', '2027-01-01', '2027-01-15'], 'from the task\'s when');
  assert.deepEqual(repeatPreview('2026-12-04T09:00', 'weekly', TODAY), ['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25'], 'a time is left out');
  assert.deepEqual(repeatPreview(undefined, 'monthly', TODAY), ['2026-12-30', '2027-01-30', '2027-02-28', '2027-03-30'], 'no when: one interval from today');
  assert.deepEqual(repeatPreview('someday', 'daily', TODAY), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], 'someday counts as no when');
  assert.deepEqual(repeatPreview('2026-12-04', 'after-10d', TODAY), ['2026-12-10'], 'after completion: done today, back in 10 days');
});

test('a rule may name its days after @, for weeks, months and years only', () => {
  const valid = ['weekly@mon', 'weekly@mon,wed,fri', '2w@sun', 'monthly@1', 'monthly@1,15,31', 'monthly@last', '3m@2tue', 'monthly@lastfri',
    'monthly@4sat,last', 'yearly@may-25', 'yearly@feb-last', 'yearly@may-lastmon', '2y@dec-1mon', 'weekly', '3m', 'after-10d'];
  const invalid = ['daily@mon', '3d@mon', 'after-1w@mon', 'weekly@', 'weekly@1', 'weekly@Mon', 'weekly@mon,', 'monthly@0', 'monthly@32',
    'monthly@5tue', 'monthly@mon', 'yearly@25', 'yearly@may', 'yearly@may-25,26', 'yearly@foo-1', 'monthly@1@2'];
  for (const rule of valid) assert.equal(isRepeatRule(rule), true, rule);
  for (const rule of invalid) assert.equal(isRepeatRule(rule), false, rule);
});

test('a rule with named days moves when to its first named day after the completion date and the old when', () => {
  const TICKED = '2026-12-01';
  const cases: [string, { when?: string; due?: string }, string, { when: string; due?: string }][] = [
    ['later in the same week', { when: '2026-11-30' }, 'weekly@mon,thu', { when: '2026-12-03' }],
    ['ticked early moves on, never to its own day', { when: '2026-12-03' }, 'weekly@mon,thu', { when: '2026-12-07' }],
    ['every 2 weeks counts weeks from the when', { when: '2026-11-16' }, '2w@mon', { when: '2026-12-14' }],
    ['no when: from the completion date', {}, 'monthly@1', { when: '2027-01-01' }],
    ['last Friday', { when: '2026-11-27' }, 'monthly@lastfri', { when: '2026-12-25' }],
    ['last Monday of May', {}, 'yearly@may-lastmon', { when: '2027-05-31' }],
    ['the 31st in a short month', { when: '2026-01-31' }, 'monthly@31', { when: '2027-01-31' }],
    ['the 31st lands on the last day', { when: '2026-11-30' }, 'monthly@31', { when: '2026-12-31' }],
    ['February\'s last day', { when: '2027-01-31' }, 'monthly@31', { when: '2027-02-28' }],
    ['a time stays and due keeps its gap', { when: '2026-11-30T08:00', due: '2026-12-02' }, 'weekly@mon,thu', { when: '2026-12-03T08:00', due: '2026-12-05' }],
    ['no when: due follows its own named day', { due: '2026-11-15' }, 'monthly@15', { when: '2026-12-15', due: '2026-12-15' }],
    ['someday counts as no when', { when: 'someday' }, 'weekly@fri', { when: '2026-12-04' }],
  ];
  for (const [what, task, rule, expected] of cases) assert.deepEqual(nextDates(task, rule, what === 'the 31st in a short month' ? '2026-12-31' : TICKED), expected, what);
});

test('setting a rule with named days moves when to its first named day on or after it, and due by as many days', () => {
  assert.deepEqual(datesForRule({ when: '2026-12-03', due: '2026-12-04' }, 'weekly@mon'), { when: '2026-12-07', due: '2026-12-08' }, 'Thursday to Monday');
  assert.deepEqual(datesForRule({ when: '2026-12-07T09:30' }, 'weekly@mon,thu'), { when: '2026-12-07T09:30' }, 'a named day stays');
  assert.deepEqual(datesForRule({ when: '2026-12-20' }, 'monthly@1,15'), { when: '2027-01-01' });
  assert.deepEqual(datesForRule({ due: '2026-12-04' }, 'weekly@mon'), { due: '2026-12-04' }, 'no when: nothing moves');
  assert.deepEqual(datesForRule({ when: 'someday' }, 'weekly@mon'), { when: 'someday' });
  assert.deepEqual(datesForRule({ when: '2026-12-03' }, 'weekly'), { when: '2026-12-03' }, 'a rule with no named days moves nothing');
});

test('a rule with named days reads in words, and the dialog previews its days', () => {
  const cases: [string, string][] = [
    ['weekly@mon,wed,fri', 'Weekly on Mon, Wed, Fri'], ['2w@tue', 'Every 2 weeks on Tue'], ['monthly@1,15', 'Monthly on the 1st, 15th'],
    ['monthly@last', 'Monthly on the last day'], ['3m@2tue', 'Every 3 months on the 2nd Tue'], ['monthly@lastfri,22', 'Monthly on the last Fri, 22nd'],
    ['yearly@may-25', 'Yearly on 25 May'], ['yearly@may-lastmon', 'Yearly on the last Mon of May'], ['monthly@3,21,23', 'Monthly on the 3rd, 21st, 23rd'],
  ];
  for (const [rule, label] of cases) assert.equal(repeatLabel(rule), label, rule);
  assert.deepEqual(repeatPreview('2026-12-03', 'weekly@mon,thu', TODAY), ['2026-12-03', '2026-12-07', '2026-12-10', '2026-12-14']);
  assert.deepEqual(repeatPreview('2026-12-02', 'weekly@mon', TODAY), ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'], 'from the day setting the rule moves it to');
  assert.deepEqual(repeatPreview(undefined, 'monthly@1', TODAY), ['2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01'], 'no when: from the first named day after today');
});

test('a rule may end on a date or after a number of times, written after /', () => {
  const valid = ['weekly/until-2027-06-30', 'weekly@mon,thu/until-2027-06-30', 'daily/5x', 'after-10d/3x', '2w/1x', 'yearly@may-25/until-2030-05-25', 'monthly@1,lastfri/12x'];
  const invalid = ['weekly/', 'weekly/5', 'weekly/0x', 'weekly/05x', 'weekly/x', 'weekly/5X', 'weekly/-1x', 'weekly/until-', 'weekly/until-someday',
    'weekly/until-2027-02-30', 'weekly/until-2027-6-30', 'weekly/5x/until-2027-06-30', 'weekly/5x@mon', '/5x', 'hourly/5x'];
  for (const rule of valid) assert.equal(isRepeatRule(rule), true, rule);
  for (const rule of invalid) assert.equal(isRepeatRule(rule), false, rule);
});

test('an end changes no date of the next copy', () => {
  assert.deepEqual(nextDates({ when: '2026-11-30' }, 'weekly/5x', TODAY), { when: '2026-12-07' });
  assert.deepEqual(nextDates({ when: '2026-11-30', due: '2026-12-01' }, 'weekly@mon,thu/until-2027-06-30', TODAY), { when: '2026-12-03', due: '2026-12-04' });
  assert.deepEqual(nextDates({}, 'after-10d/until-2027-06-30', TODAY), { when: '2026-12-10' });
  assert.deepEqual(datesForRule({ when: '2026-12-03' }, 'weekly@mon/3x'), { when: '2026-12-07' });
});

test('the next copy carries one time fewer or the same end date, and none once the rule has ended', () => {
  const cases: [string, string, string | null][] = [
    ['weekly', '2026-12-07', 'weekly'],
    ['daily/5x', '2026-12-01', 'daily/4x'],
    ['weekly@mon,thu/2x', '2026-12-03', 'weekly@mon,thu/1x'],
    ['daily/1x', '2026-12-01', null],
    ['weekly/until-2026-12-07', '2026-12-07', 'weekly/until-2026-12-07'],
    ['weekly/until-2026-12-07', '2026-12-07T09:00', 'weekly/until-2026-12-07'],
    ['weekly/until-2026-12-07', '2026-12-08', null],
    ['after-10d/until-2026-12-09', '2026-12-10T08:30', null],
  ];
  for (const [rule, when, next] of cases) assert.equal(nextRule(rule, when), next, rule + ' with the copy on ' + when);
});

test('a rule with an end reads in words, opens the dialog on its end and is written back as it was', () => {
  const labels: [string, string][] = [
    ['weekly/until-2027-06-30', 'Weekly until 30 Jun 2027'], ['weekly@mon,thu/until-2027-06-30', 'Weekly on Mon, Thu until 30 Jun 2027'],
    ['daily/5x', 'Daily, 5 times left'], ['after-10d/1x', '10 days after done, 1 time left'], ['2w/until-2026-12-01', 'Every 2 weeks until 1 Dec 2026'],
  ];
  for (const [rule, label] of labels) assert.equal(repeatLabel(rule), label, rule);
  const choices: [string, object][] = [
    ['daily/5x', { mode: 'daily', count: 1, unit: 'd', left: 5 }],
    ['2w@mon/until-2027-06-30', { mode: 'weekly', count: 2, unit: 'w', days: ['mon'], until: '2027-06-30' }],
    ['after-10d/3x', { mode: 'after', count: 10, unit: 'd', left: 3 }],
    ['yearly@may-25/until-2030-05-25', { mode: 'yearly', count: 1, unit: 'y', days: ['25'], month: 'may', until: '2030-05-25' }],
  ];
  for (const [rule, choice] of choices) {
    assert.deepEqual(repeatChoice(rule), choice, rule);
    assert.equal(repeatRule(repeatChoice(rule)), rule, rule + ' written back');
  }
});

test('the dialog previews no date past a rule\'s end, and as many dates as it is asked for', () => {
  assert.deepEqual(repeatPreview('2026-12-04', 'weekly', TODAY, 5), ['2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25', '2027-01-01']);
  assert.deepEqual(repeatPreview('2026-12-04', 'weekly/2x', TODAY), ['2026-12-04', '2026-12-11'], 'the task\'s own day is one of the times');
  assert.deepEqual(repeatPreview(undefined, 'weekly/2x', TODAY), ['2026-12-07'], 'no when: the task is one of the times, so one copy');
  assert.deepEqual(repeatPreview('2026-12-03', 'weekly@mon,thu/3x', TODAY), ['2026-12-03', '2026-12-07', '2026-12-10']);
  assert.deepEqual(repeatPreview(undefined, 'monthly@1/2x', TODAY), ['2026-12-01']);
  assert.deepEqual(repeatPreview('2026-12-04', 'weekly/until-2026-12-18', TODAY), ['2026-12-04', '2026-12-11', '2026-12-18'], 'the end date is in');
  assert.deepEqual(repeatPreview('2026-12-03', 'weekly@mon,thu/until-2026-12-08', TODAY), ['2026-12-03', '2026-12-07']);
  assert.deepEqual(repeatPreview('2026-12-04', 'weekly/until-2026-12-01', TODAY), [], 'an end before the first date');
  assert.deepEqual(repeatPreview('2026-12-04', 'after-10d/2x', TODAY), ['2026-12-10']);
  assert.deepEqual(repeatPreview('2026-12-04', 'after-10d/1x', TODAY), [], 'the last time: it does not come back');
  assert.deepEqual(repeatPreview('2026-12-04', 'after-10d/until-2026-12-09', TODAY), []);
});

test('repeat calculations reject dates outside years 0000 to 9999 instead of looping', () => {
  for (const [when, rule] of [['2026-12-14', '100000000d'], ['2026-12-14', '300000y'], ['0000-01-01', 'weekly@tue']]) {
    assert.throws(() => nextDates({ when }, rule!, '2026-12-15'), RangeError);
  }
});
