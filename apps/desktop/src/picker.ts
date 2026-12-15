// picker.ts - how the keyboard moves through a task card's day picker (the design system's DayPicker draws it). Pure: a month is `YYYY-MM`, a day `YYYY-MM-DD`, both local to the person.
const two = (n: number) => String(n).padStart(2, '0');
const utc = (date: string) => {
  const at = new Date(0);
  at.setUTCFullYear(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10) || 1));
  return at;
};
const dayOf = (at: Date) => String(at.getUTCFullYear()).padStart(4, '0') + '-' + two(at.getUTCMonth() + 1) + '-' + two(at.getUTCDate());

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
