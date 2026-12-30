/** Days are YYYY-MM-DD where the user is; toISOString() would give the day in Greenwich. */
export function dayOf(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** The day so many days later (or earlier). Counted at noon, so a clock change cannot skip or repeat one. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + days);
  return dayOf(date);
}

/** The week a day is in, Monday to Sunday. */
export function weekOf(day: string): { from: string; to: string } {
  const from = addDays(day, -((new Date(`${day}T12:00:00`).getDay() + 6) % 7));
  return { from, to: addDays(from, 6) };
}

/** The month a day is in. */
export function monthOf(day: string): { from: string; to: string } {
  const [year, month] = day.split('-').map(Number);
  return { from: `${day.slice(0, 8)}01`, to: dayOf(new Date(year, month, 0, 12)) };
}

/** Whether this is a day of the calendar, for what comes from the address bar. */
export function isDay(text: string | undefined): text is string {
  return text !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) && addDays(text, 0) === text;
}

/** Date and time as an <input type="datetime-local"> has them. */
export function localDateTime(date: Date): string {
  return `${dayOf(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
