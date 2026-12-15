// dates.ts - which tasks are for today, and how a task's dates read on screen. Pure: today is always an argument,
// a `YYYY-MM-DD` date in the device's time zone (docs/file-format.md 5.4), so two dates compare as text.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 86400000;
const DUE_SOON_DAYS = 2;

const two = (n: number) => String(n).padStart(2, '0');

/** The date of this moment where the device is. */
export function localDate(now: Date): string {
  return String(now.getFullYear()).padStart(4, '0') + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate());
}

/** The milliseconds from this moment to the next local midnight. */
export function untilMidnight(now: Date): number {
  const next = new Date(now);
  return next.setHours(24, 0, 0, 0) - now.getTime();
}

const utcParts = (year: number, month: number, day: number) => new Date(0).setUTCFullYear(year, month, day);
const utc = (date: string) => utcParts(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
const daysFrom = (today: string, date: string) => Math.round((utc(date) - utc(today)) / DAY_MS);

/** Whether a `when` field is a day on or before today: the person planned the task for today or earlier. */
export function plannedByToday(when: string | undefined, today: string): boolean {
  return when !== undefined && when !== 'someday' && when.slice(0, 10) <= today;
}

/** Whether a `when` field is a day after today. */
export function plannedLater(when: string | undefined, today: string): boolean {
  return when !== undefined && when !== 'someday' && when.slice(0, 10) > today;
}

/** The date after this one. */
export function nextDay(date: string): string {
  const at = new Date(utc(date) + DAY_MS);
  return String(at.getUTCFullYear()).padStart(4, '0') + '-' + two(at.getUTCMonth() + 1) + '-' + two(at.getUTCDate());
}

/** Weekday words a new task's `when:` may use, Sunday first so the index matches `Date.getUTCDay`. */
const WHEN_WEEKDAY: Readonly<Record<string, number>> = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
};

/** The date a word in a new task's `when:` means, or null when the word is not one. `today` is that day and
    `tomorrow` is the next. A weekday (`mon` or `monday`, in any case) is the next day of that name, and today
    when today is that day. */
export function dateOfWhenWord(word: string, today: string): string | null {
  const key = word.toLowerCase();
  if (key === 'today') return today;
  if (key === 'tomorrow') return nextDay(today);
  const wanted = Object.hasOwn(WHEN_WEEKDAY, key) ? WHEN_WEEKDAY[key] : undefined;
  if (wanted === undefined) return null;
  const delta = (wanted - new Date(utc(today)).getUTCDay() + 7) % 7;
  if (delta === 0) return today;
  const at = new Date(utc(today) + delta * DAY_MS);
  return String(at.getUTCFullYear()).padStart(4, '0') + '-' + two(at.getUTCMonth() + 1) + '-' + two(at.getUTCDate());
}

/** Whether an open task belongs in Today: planned for today or earlier, or due today or earlier. */
export function inToday(task: { readonly when?: string; readonly due?: string }, today: string): boolean {
  return plannedByToday(task.when, today) || (task.due !== undefined && task.due <= today);
}

/** "Sat 12 Dec", with the year when it is not today's. */
export function shortDate(date: string, today: string): string {
  const at = new Date(utc(date));
  const year = date.slice(0, 4) === today.slice(0, 4) ? '' : ' ' + date.slice(0, 4);
  return DAYS[at.getUTCDay()] + ' ' + at.getUTCDate() + ' ' + MONTHS[at.getUTCMonth()] + year;
}

/** "Fri, Dec 12", and "Fri, Dec 12, 2027" when the year is not today's. A move toast names a later day this way. */
export function movedDay(date: string, today: string): string {
  const at = new Date(utc(date));
  const year = date.slice(0, 4) === today.slice(0, 4) ? '' : ', ' + date.slice(0, 4);
  return DAYS[at.getUTCDay()] + ', ' + MONTHS[at.getUTCMonth()] + ' ' + at.getUTCDate() + year;
}

/** How a past day reads as a heading: "Today", "Yesterday", then the short date. */
export function pastDayLabel(date: string, today: string): string {
  const days = daysFrom(date, today);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : shortDate(date, today);
}

/** "Today", "Tomorrow", the weekday within a week ahead, then the short date. A past day is its short date. */
function dayLabel(date: string, today: string): string {
  const days = daysFrom(today, date);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days > 1 && days < 7) return DAYS[new Date(utc(date)).getUTCDay()]!;
  return shortDate(date, today);
}

/** How a `when` field reads on a row: its day, with its time if it has one. */
export function whenLabel(when: string, today: string): string {
  if (when === 'someday') return 'Someday';
  const time = when.slice(11);
  return dayLabel(when.slice(0, 10), today) + (time ? ' ' + time : '');
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const UPCOMING_DAYS = 7;
const UPCOMING_MONTHS = 12;

/** The heading an Upcoming task's day sits under: one per day for a week ("Tomorrow", "Saturday" with "12 Dec"),
    then one per month for twelve months ("December", "January 2027"), then one per year ("2028", or "Later in 2027"
    for the rest of a year whose first months have headings of their own). A new `key` starts a new heading. */
export function upcomingGroup(date: string, today: string): { key: string; label: string; note?: string } {
  const at = new Date(utc(date)), year = date.slice(0, 4), sameYear = year === today.slice(0, 4);
  if (daysFrom(today, date) <= UPCOMING_DAYS) {
    const label = daysFrom(today, date) === 1 ? 'Tomorrow' : WEEKDAY_NAMES[at.getUTCDay()]!;
    return { key: date, label, note: at.getUTCDate() + ' ' + MONTHS[at.getUTCMonth()] + (sameYear ? '' : ' ' + year) };
  }
  const monthOf = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
  if (monthOf(date) - monthOf(today) < UPCOMING_MONTHS) {
    return { key: date.slice(0, 7), label: MONTH_NAMES[at.getUTCMonth()]! + (sameYear ? '' : ' ' + year) };
  }
  const lastMonthYear = String(Math.floor((monthOf(today) + UPCOMING_MONTHS - 1) / 12)).padStart(4, '0');
  return { key: year, label: year === lastMonthYear ? 'Later in ' + year : year };
}

/** Whether a due date is close enough to warn about: past, or two days away or less. */
export function dueSoon(due: string, today: string): boolean {
  return daysFrom(today, due) <= DUE_SOON_DAYS;
}

/** How a `due` field reads on a row: "Due Fri", "Due soon · Mon" at two days or less, "Overdue · Sat 28 Nov" once past. */
export function dueLabel(due: string, today: string): string {
  const days = daysFrom(today, due);
  if (days < 0) return 'Overdue · ' + shortDate(due, today);
  return (days <= DUE_SOON_DAYS ? 'Due soon · ' : 'Due ') + dayLabel(due, today);
}

interface Interval {
  readonly after: boolean; readonly count: number; readonly unit: 'd' | 'w' | 'm' | 'y';
  /** The named days after `@` (docs/file-format.md 5.9): `mon`, `15`, `last`, `2tue`, `lastfri`. Empty for none. */
  readonly days: readonly string[];
  /** A yearly rule's month: `may`. */
  readonly month?: string;
}

const NAMED: Readonly<Record<string, string>> = { daily: '1d', weekly: '1w', monthly: '1m', yearly: '1y' };
const UNIT_WORD = { d: 'day', w: 'week', m: 'month', y: 'year' } as const;

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const INTERVAL = /^(daily|weekly|monthly|yearly|(after-)?[1-9]\d*[dwmy])$/;
const MONTH_DAY = /^(?:([1-9]|[12]\d|3[01])|last|([1-4]|last)(mon|tue|wed|thu|fri|sat|sun))$/;
const YEAR_DAY = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)-(.+)$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const END = /^(?:until-(.+)|([1-9]\d*)x)$/;

/** Whether a value is a `YYYY-MM-DD` date that exists. */
export function isDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  return month >= 1 && month <= 12 && day >= 1 && day <= new Date(utcParts(year, month, 0)).getUTCDate();
}

/** A rule's end, after `/` (docs/file-format.md 5.10): the last day a copy may be planned for, or how many times are
    left, this one included. Neither for a rule that never ends. */
interface End { readonly until?: string; readonly left?: number }
const scheduleOf = (rule: string) => rule.split('/')[0]!;
function endOf(rule: string): End {
  const match = END.exec(rule.split('/')[1] ?? '');
  return !match ? {} : match[1] !== undefined ? { until: match[1] } : { left: Number(match[2]) };
}

function intervalOf(rule: string): Interval {
  const [base, named] = scheduleOf(rule).split('@') as [string, string | undefined];
  const after = base.startsWith('after-');
  const plain = NAMED[base] ?? (after ? base.slice(6) : base);
  const unit = plain.at(-1) as Interval['unit'], count = Number(plain.slice(0, -1));
  if (named === undefined) return { after, count, unit, days: [] };
  const year = unit === 'y' ? YEAR_DAY.exec(named) : null;
  return year ? { after, count, unit, days: [year[2]!], month: year[1]! } : { after, count, unit, days: named.split(',') };
}

/** Whether a `repeat` value is a rule (docs/file-format.md 5.4, 5.9, 5.10). */
export function isRepeatRule(value: string): boolean {
  const [schedule, end, ...more] = value.split('/') as [string, ...string[]];
  if (more.length) return false;
  if (end !== undefined) { const match = END.exec(end); if (!match || (match[1] !== undefined && !isDate(match[1]))) return false; }
  const parts = schedule.split('@');
  if (parts.length > 2 || !INTERVAL.test(parts[0]!)) return false;
  if (parts.length === 1) return true;
  const { after, unit } = intervalOf(parts[0]!), named = parts[1]!;
  if (after || unit === 'd') return false;
  if (unit === 'w') return named.split(',').every(day => WEEKDAYS.includes(day));
  if (unit === 'm') return named.split(',').every(day => MONTH_DAY.test(day));
  const year = YEAR_DAY.exec(named);
  return !!year && MONTH_DAY.test(year[2]!);
}

const isoOf = (ms: number) => { const at = new Date(ms); return String(at.getUTCFullYear()).padStart(4, '0') + '-' + two(at.getUTCMonth() + 1) + '-' + two(at.getUTCDate()); };

/** A `YYYY-MM-DD` date plus `times` intervals of a repeat rule (docs/file-format.md 5.4). A month that lacks the day gives
    its last day, and the months are added to `date` itself, so 2026-01-31 plus two months is 2026-03-31. */
export function addInterval(date: string, rule: string, times: number): string {
  const { count, unit } = intervalOf(rule), n = count * times;
  if (unit === 'd' || unit === 'w') return isoOf(utc(date) + n * (unit === 'w' ? 7 : 1) * DAY_MS);
  const months = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + (unit === 'y' ? 12 * n : n);
  const year = Math.floor(months / 12), month = months % 12;
  const day = Math.min(Number(date.slice(8, 10)), new Date(utcParts(year, month + 1, 0)).getUTCDate());
  return isoOf(utcParts(year, month, day));
}

const dayOfWeek = (date: string) => (new Date(utc(date)).getUTCDay() + 6) % 7;   // Monday 0 to Sunday 6
const plusDays = (date: string, days: number) => isoOf(utc(date) + days * DAY_MS);
const later = (a: string, b: string) => (a > b ? a : b);

/** The first day of the week (Monday), month or year that holds `date`. */
function periodStart(date: string, unit: Interval['unit']): string {
  if (unit === 'w') return plusDays(date, -dayOfWeek(date));
  return unit === 'm' ? date.slice(0, 8) + '01' : date.slice(0, 5) + '01-01';
}

/** The day a month-day name (`15`, `last`, `2tue`, `lastfri`) falls on in a month. A number past the month's end is its last day. */
function monthDay(year: number, month: number, name: string): string {
  const match = MONTH_DAY.exec(name)!, last = new Date(utcParts(year, month + 1, 0)).getUTCDate();
  const first = isoOf(utcParts(year, month, 1));
  if (match[1]) return isoOf(utcParts(year, month, Math.min(Number(match[1]), last)));
  if (!match[3]) return isoOf(utcParts(year, month, last));
  const weekday = WEEKDAYS.indexOf(match[3]);
  if (match[2] === 'last') { const end = isoOf(utcParts(year, month, last)); return plusDays(end, -((dayOfWeek(end) - weekday + 7) % 7)); }
  return plusDays(first, (weekday - dayOfWeek(first) + 7) % 7 + 7 * (Number(match[2]) - 1));
}

/** A rule's named days in the period that starts on `start`, in order. */
function namedDays(start: string, interval: Interval): string[] {
  const year = Number(start.slice(0, 4));
  const days = interval.unit === 'w' ? interval.days.map(day => plusDays(start, WEEKDAYS.indexOf(day)))
    : interval.unit === 'm' ? interval.days.map(day => monthDay(year, Number(start.slice(5, 7)) - 1, day))
    : interval.days.map(day => monthDay(year, MONTH_KEYS.indexOf(interval.month!), day));
  return [...new Set(days)].sort();
}

/** The first of a rule's named days after `after`, counting the rule's periods from the one that holds `anchor`. */
function nextNamed(anchor: string, rule: string, after: string): string {
  const interval = intervalOf(rule), start = periodStart(anchor, interval.unit), step = '1' + interval.unit;
  for (let times = 0; ; times++) {
    const found = namedDays(addInterval(start, step, times * interval.count), interval).find(day => day > after);
    if (found) return found;
  }
}

/** The date plus the fewest intervals, at least one, that put it after `completed`. */
function nextAfter(date: string, rule: string, completed: string): string {
  for (let times = 1; ; times++) { const next = addInterval(date, rule, times); if (next > completed) return next; }
}

/** The `when` and `due` of a repeating task's next copy when it is completed on `completed` (docs/file-format.md 5.8).
    `when` keeps its time; `someday` counts as no `when`. */
export function nextDates(task: { readonly when?: string; readonly due?: string }, rule: string, completed: string): { when: string; due?: string } {
  const old = task.when && task.when !== 'someday' ? task.when : undefined;
  const day = old?.slice(0, 10), time = old?.slice(10) ?? '';
  if (intervalOf(rule).days.length) {
    if (day) {
      const when = nextNamed(day, rule, later(completed, day));
      return task.due === undefined ? { when: when + time } : { when: when + time, due: plusDays(task.due, (utc(when) - utc(day)) / DAY_MS) };
    }
    const when = nextNamed(completed, rule, completed);
    return task.due === undefined ? { when } : { when, due: nextNamed(task.due, rule, later(completed, task.due)) };
  }
  const fromCompleted = addInterval(completed, rule, 1);
  if (!intervalOf(rule).after) {
    const when = (day ? nextAfter(day, rule, completed) : fromCompleted) + time;
    return task.due === undefined ? { when } : { when, due: nextAfter(task.due, rule, completed) };
  }
  if (task.due === undefined) return { when: fromCompleted + time };
  const due = day ? isoOf(utc(task.due) + (utc(fromCompleted) - utc(day))) : fromCompleted;
  return { when: fromCompleted + time, due };
}

/** The rule a repeating task's next copy carries when that copy is planned for `when`: one time fewer, or the same end
    date. Null when the rule has ended, so there is no copy (docs/file-format.md 5.10). */
export function nextRule(rule: string, when: string): string | null {
  const { until, left } = endOf(rule);
  if (left !== undefined) return left === 1 ? null : scheduleOf(rule) + '/' + (left - 1) + 'x';
  return until !== undefined && when.slice(0, 10) > until ? null : rule;
}

/** How a repeat rule reads: "Weekly", "Every 2 weeks", "10 days after done", "Weekly until 30 Jun 2027", "Daily, 5 times left". */
export function repeatLabel(rule: string): string {
  const { until, left } = endOf(rule);
  if (until !== undefined) return scheduleLabel(rule) + ' until ' + Number(until.slice(8)) + ' ' + MONTHS[Number(until.slice(5, 7)) - 1] + ' ' + until.slice(0, 4);
  return scheduleLabel(rule) + (left === undefined ? '' : ', ' + left + (left === 1 ? ' time' : ' times') + ' left');
}

function scheduleLabel(rule: string): string {
  const interval = intervalOf(rule), base = scheduleOf(rule).split('@')[0]!;
  const { after, count, unit } = interval;
  const span = count + ' ' + UNIT_WORD[unit] + (count === 1 ? '' : 's');
  const every = base in NAMED ? base[0]!.toUpperCase() + base.slice(1) : after ? span + ' after done' : count === 1 ? 'Every ' + UNIT_WORD[unit] : 'Every ' + span;
  if (!interval.days.length) return every;
  if (unit === 'w') return every + ' on ' + interval.days.map(capital).join(', ');
  if (unit === 'm') return every + ' on the ' + interval.days.map(dayName).join(', ');
  const month = capital(interval.month!), day = interval.days[0]!;
  return every + (/^\d+$/.test(day) ? ' on ' + day + ' ' + month : ' on the ' + dayName(day) + ' of ' + month);
}

const capital = (word: string) => word[0]!.toUpperCase() + word.slice(1);
/** "1st", "22nd", "last day", "2nd Tue", "last Fri". */
function dayName(name: string): string {
  const match = MONTH_DAY.exec(name)!;
  if (match[1]) return ordinal(Number(match[1]));
  if (!match[3]) return 'last day';
  return (match[2] === 'last' ? 'last' : ordinal(Number(match[2]))) + ' ' + capital(match[3]);
}
export function ordinal(n: number): string {
  const tens = n % 100, ones = n % 10;
  return n + (tens > 10 && tens < 14 ? 'th' : ones === 1 ? 'st' : ones === 2 ? 'nd' : ones === 3 ? 'rd' : 'th');
}

/** A task's `when` and `due` once it is given a rule (docs/file-format.md 5.9): a rule with named days moves a `when` day
    that is not one of them to the first one on or after it, and `due` by as many days. Otherwise nothing moves. */
export function datesForRule<T extends { readonly when?: string; readonly due?: string }>(task: T, rule: string): { when?: string; due?: string } {
  const dates = { ...(task.when !== undefined && { when: task.when }), ...(task.due !== undefined && { due: task.due }) };
  const day = task.when && task.when !== 'someday' ? task.when.slice(0, 10) : undefined;
  if (!day || !intervalOf(rule).days.length) return dates;
  const moved = nextNamed(day, rule, plusDays(day, -1)), shift = (utc(moved) - utc(day)) / DAY_MS;
  return { when: moved + task.when!.slice(10), ...(task.due !== undefined && { due: plusDays(task.due, shift) }) };
}

export type RepeatMode = 'after' | 'daily' | 'weekly' | 'monthly' | 'yearly';
export type RepeatUnit = Interval['unit'];
/** What the repeat dialog shows: how the task repeats, every how many units, the unit, and its end: the last day
    (`until`) or the times left, this one included (`left`). A fixed mode fixes the unit. */
export interface RepeatChoice {
  readonly mode: RepeatMode; readonly count: number; readonly unit: RepeatUnit; readonly days?: readonly string[]; readonly month?: string;
  readonly until?: string; readonly left?: number;
}
const MODE_OF_UNIT: Readonly<Record<RepeatUnit, Exclude<RepeatMode, 'after'>>> = { d: 'daily', w: 'weekly', m: 'monthly', y: 'yearly' };

/** The dialog's choice for a rule; a task with no rule starts on every week. */
export function repeatChoice(rule: string | undefined): RepeatChoice {
  if (rule === undefined) return { mode: 'weekly', count: 1, unit: 'w' };
  const { after, count, unit, days, month } = intervalOf(rule);
  return { mode: after ? 'after' : MODE_OF_UNIT[unit], count, unit, ...(days.length && { days }), ...(month !== undefined && { month }), ...endOf(rule) };
}

/** The rule a choice writes: `weekly` for every 1 week, `3m` for every 3 months, `after-10d`, `daily/5x`. */
export function repeatRule(choice: RepeatChoice): string {
  const end = choice.until !== undefined ? '/until-' + choice.until : choice.left !== undefined ? '/' + choice.left + 'x' : '';
  if (choice.mode === 'after') return 'after-' + choice.count + choice.unit + end;
  const unit = (Object.keys(MODE_OF_UNIT) as RepeatUnit[]).find(u => MODE_OF_UNIT[u] === choice.mode)!;
  const base = choice.count === 1 ? choice.mode : choice.count + unit;
  if (!choice.days?.length || choice.mode === 'daily') return base + end;
  return base + '@' + (choice.mode === 'yearly' ? choice.month + '-' + choice.days[0] : choice.days.join(',')) + end;
}

/** The dates the dialog shows for a rule, `shown` at most: the task's `when` day and the ones after it, or, with no
    `when` day, one interval from today and the ones after that. An after-completion rule shows one date: when the task
    comes back if it is done today. A rule with an end shows no date past it: none after its last day, and with n times
    left n dates, the task itself being one of them when the first date is not its own day. */
export function repeatPreview(when: string | undefined, rule: string, today: string, shown = 4): string[] {
  const { after, days } = intervalOf(rule), { until, left } = endOf(rule);
  const day = when && when !== 'someday' ? when.slice(0, 10) : undefined;
  const own = day !== undefined && !after;
  const most = Math.min(after ? 1 : shown, left === undefined ? shown : own ? left : left - 1);
  const first = after ? addInterval(today, rule, 1)
    : !days.length ? day ?? addInterval(today, rule, 1)
    : day ? nextNamed(day, rule, plusDays(day, -1)) : nextNamed(today, rule, today);
  const dates = [first];
  while (dates.length < most) dates.push(days.length ? nextNamed(dates.at(-1)!, rule, dates.at(-1)!) : addInterval(first, rule, dates.length));
  return dates.slice(0, most).filter(date => until === undefined || date <= until);
}
