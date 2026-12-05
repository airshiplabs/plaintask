// picker.ts - the days a task card's day picker shows. Pure: a month is `YYYY-MM`, a day `YYYY-MM-DD`, both local to the person.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const two = (n: number) => String(n).padStart(2, '0');
const utc = (date: string) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10) || 1)));
const dayOf = (at: Date) => at.getUTCFullYear() + '-' + two(at.getUTCMonth() + 1) + '-' + two(at.getUTCDate());

/** The day `days` days after this one, or before it for a negative number. */
export function addDays(date: string, days: number): string {
  const at = utc(date);
  at.setUTCDate(at.getUTCDate() + days);
  return dayOf(at);
}

/** The month `months` months after this one, or before it for a negative number. */
export function addMonths(month: string, months: number): string {
  const at = utc(month);
  at.setUTCMonth(at.getUTCMonth() + months);
  return dayOf(at).slice(0, 7);
}

/** "December 2026". */
export const monthTitle = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1] + ' ' + month.slice(0, 4);

/** "Friday 11 December 2026", a day button's name. */
export function dayName(date: string): string {
  const at = utc(date);
  return DAY_NAMES[at.getUTCDay()] + ' ' + at.getUTCDate() + ' ' + MONTHS[at.getUTCMonth()] + ' ' + at.getUTCFullYear();
}

/** The month's weeks, Monday first: each a row of seven, null before its first day and after its last. */
export function monthWeeks(month: string): (string | null)[][] {
  const first = month + '-01', lead = (utc(first).getUTCDay() + 6) % 7;
  const days: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let day = first; day.startsWith(month); day = addDays(day, 1)) days.push(day);
  while (days.length % 7) days.push(null);
  return Array.from({ length: days.length / 7 }, (_, week) => days.slice(week * 7, week * 7 + 7));
}
