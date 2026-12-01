// dates.ts - which tasks are for today, and how a task's dates read on screen. Pure: today is always an argument,
// a `YYYY-MM-DD` date in the device's time zone (docs/file-format.md 5.4), so two dates compare as text.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 86400000;
const DUE_SOON_DAYS = 2;

const two = (n: number) => String(n).padStart(2, '0');

/** The date of this moment where the device is. */
export function localDate(now: Date): string {
  return now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate());
}

/** The milliseconds from this moment to the next local midnight. */
export function untilMidnight(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}

const utc = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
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
  return at.getUTCFullYear() + '-' + two(at.getUTCMonth() + 1) + '-' + two(at.getUTCDate());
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
