// clock.mjs - the instant a test and the app it opens both call "now".
// The instant is read when the tests start, not when this file loads. A job that built its fixtures
// before midnight and asserted after it used to fail: the fixtures were still on yesterday and the
// page's own Date had already reached today (run 48191633793, 8 December 2026, 23:58 UTC).
// PLAINTASK_TEST_NOW, an ISO-8601 time, pins the instant, so a run can start at 23:59:30Z and keep
// that day after the real clock has passed midnight.

let frozen = null;
let anchoredAt = null;

/** The pin in PLAINTASK_TEST_NOW, or null when the run uses the real clock. */
export function pinnedInstant() {
  const raw = process.env.PLAINTASK_TEST_NOW;
  if (raw === undefined || raw === '') return null;
  const at = Date.parse(raw);
  if (Number.isNaN(at)) throw new Error('PLAINTASK_TEST_NOW is not a time: ' + raw);
  return at;
}

/** The instant for this process. The first call freezes it; later calls return the same one. */
export function freezeNow() {
  if (frozen === null) {
    frozen = pinnedInstant() ?? Date.now();
    anchoredAt = Date.now();
  }
  return frozen;
}

/** Real milliseconds when freezeNow() first ran. The pin plus the time since then is where a live clock would be. */
export function clockAnchor() {
  freezeNow();
  return anchoredAt;
}

const two = n => String(n).padStart(2, '0');

/** `YYYY-MM-DD`, `days` after the local date of the frozen instant. Pass `at` to read another instant and leave the freeze where it is. */
export function dayFromToday(days, at = freezeNow()) {
  const now = new Date(at);
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return day.getFullYear() + '-' + two(day.getMonth() + 1) + '-' + two(day.getDate());
}

/** Makes `target.Date`, called with no arguments, and `Date.now()` return `at`. A call with arguments still builds that date.
    The page runs this function's own source, so the body must not use anything declared in this file. */
export function applyFrozenDate(target, at) {
  const Native = target.Date;
  function Clock(...args) {
    if (!new.target) return args.length ? Native(...args) : new Native(at).toString();
    return args.length ? new Native(...args) : new Native(at);
  }
  Clock.now = () => at;
  Clock.parse = Native.parse.bind(Native);
  Clock.UTC = Native.UTC.bind(Native);
  Clock.prototype = Native.prototype;
  Object.setPrototypeOf(Clock, Native);
  target.Date = Clock;
}

/** JavaScript that runs in the page before the app, so the app's `new Date()` is the frozen instant. */
export function pageClockSource(at) {
  return '(' + applyFrozenDate + ')(globalThis,' + at + ')';
}
