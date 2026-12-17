/** The date `days` working days (Mon–Fri) after `from`, at 09:00 local time. Public holidays are not counted. */
export function addWorkingDays(from: Date, days: number): Date {
  const d = new Date(from);
  let left = days;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) left--;
  }
  d.setHours(9, 0, 0, 0);
  return d;
}
