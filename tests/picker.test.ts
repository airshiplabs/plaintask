import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, addMonths } from '../apps/desktop/src/picker.ts';

test('days and months step across the ends of months and years', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-03-01', -1), '2027-02-28');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29', 'a leap year');
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2027-01', -1), '2026-12');
});
