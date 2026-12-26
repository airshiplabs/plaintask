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

test('days and months preserve years before 0100 and their four digits', () => {
  assert.equal(addDays('0001-01-01', 1), '0001-01-02');
  assert.equal(addDays('0099-12-31', 1), '0100-01-01');
  assert.equal(addDays('0100-01-01', -1), '0099-12-31');
  assert.equal(addDays('0004-02-28', 1), '0004-02-29');
  assert.equal(addMonths('0099-12', 1), '0100-01');
  assert.equal(addMonths('0100-01', -1), '0099-12');
});

test('the picker stays on its date when a step would leave the four-digit year range', () => {
  assert.equal(addDays('0000-01-01', -1), '0000-01-01');
  assert.equal(addDays('9999-12-31', 1), '9999-12-31');
  assert.equal(addMonths('0000-01', -1), '0000-01');
  assert.equal(addMonths('9999-12', 1), '9999-12');
});
