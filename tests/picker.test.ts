import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, addMonths, dayName, monthTitle, monthWeeks } from '../apps/desktop/src/picker.ts';

test('a month\'s weeks start on Monday, with blanks before its first day and after its last', () => {
  const weeks = monthWeeks('2026-12');
  assert.deepEqual(weeks[0], [null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'], '1 December 2026 is a Tuesday');
  assert.deepEqual(weeks.at(-1), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null, null]);
  assert.equal(weeks.flat().filter(Boolean).length, 31);
  assert.equal(monthWeeks('2027-02').flat().filter(Boolean).length, 28);
  assert.equal(monthWeeks('2028-02').flat().filter(Boolean).length, 29, 'a leap year');
});

test('days and months step across the ends of months and years', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-03-01', -1), '2027-02-28');
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2027-01', -1), '2026-12');
});

test('a month and a day read in full', () => {
  assert.equal(monthTitle('2026-12'), 'December 2026');
  assert.equal(dayName('2026-12-11'), 'Friday 11 December 2026');
});
