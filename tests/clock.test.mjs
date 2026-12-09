// clock.test.mjs - the frozen instant stays on its day when thirty seconds later is the next one.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { applyFrozenDate, dayFromToday, freezeNow, pageClockSource, pinnedInstant } from './clock.mjs';

/** Local 23:59:30.000, thirty seconds before the next midnight. */
const thirtySecondsBeforeMidnight = () => {
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  return midnight.getTime() - 30_000;
};

test('a clock frozen at 23:59:30 stays on that day after midnight would have passed', () => {
  const at = thirtySecondsBeforeMidnight();
  const now = new Date(at);
  assert.equal(now.getHours(), 23);
  assert.equal(now.getMinutes(), 59);
  assert.equal(now.getSeconds(), 30);

  const today = dayFromToday(0, at);
  const afterMidnight = dayFromToday(0, at + 31_000);
  assert.notEqual(afterMidnight, today, '31 seconds later is the next local day');

  const sandbox = vm.createContext({ Date });
  sandbox.globalThis = sandbox;
  vm.runInContext(pageClockSource(at), sandbox);
  assert.equal(sandbox.Date.now(), at);
  const frozen = new sandbox.Date();
  assert.equal(frozen.getTime(), at);
  assert.equal(frozen instanceof sandbox.Date, true);
  assert.equal(dayFromToday(0, sandbox.Date.now()), today, 'the page clock does not follow the real one past midnight');
  assert.equal(typeof sandbox.Date(), 'string');
  assert.equal(new sandbox.Date(2026, 0, 5, 12).getMonth(), 0, 'a date built from parts is that date');
  assert.equal(sandbox.Date.UTC(2026, 0, 5), Date.UTC(2026, 0, 5));
  assert.equal(sandbox.Date.parse('2026-12-08T00:00:00.000Z'), Date.parse('2026-12-08T00:00:00.000Z'));

  const nextMidnight = new sandbox.Date(frozen.getFullYear(), frozen.getMonth(), frozen.getDate() + 1);
  assert.equal(nextMidnight.getTime() - frozen.getTime(), 30_000, 'the app\'s wait until midnight is the thirty seconds left on the frozen clock');

  applyFrozenDate(sandbox, at);
  assert.equal(sandbox.Date.now(), at, 'applying the freeze again keeps the same instant');
});

test('PLAINTASK_TEST_NOW pins the instant the fixtures read, and a later read does not move it', () => {
  const at = thirtySecondsBeforeMidnight();
  process.env.PLAINTASK_TEST_NOW = new Date(at).toISOString();
  assert.equal(pinnedInstant(), at);
  assert.equal(freezeNow(), at);
  assert.equal(dayFromToday(0), dayFromToday(0, at));
  assert.equal(dayFromToday(1), dayFromToday(0, at + 31_000), 'tomorrow on the frozen clock is the day after midnight');
  assert.notEqual(dayFromToday(0, at + 31_000), dayFromToday(0));
  assert.equal(freezeNow(), at, 'a second read stays on the pin');
});
