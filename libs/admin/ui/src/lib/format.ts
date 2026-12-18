const DATE_TIME = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** A moment as the admin reads it, in their own time zone; a dash for never. */
export function dateTime(iso: string | null): string {
  return iso ? DATE_TIME.format(new Date(iso)) : '–';
}

/** "1 h 5 min", "12 min", "under a minute". */
export function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return ms > 0 ? 'under a minute' : '–';
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}
