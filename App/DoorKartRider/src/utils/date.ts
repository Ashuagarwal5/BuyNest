/**
 * Dates and times in shop time (IST), whatever the phone's own time zone is, because the backend's days are IST
 * shop days. Worked out by hand instead of with the phone's locale data, so every phone shows the same.
 */
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A date whose UTC fields read as the IST clock. */
const inShopTime = (time: number) => new Date(time + IST_OFFSET_MS);

/** The IST shop day of a moment, e.g. "2026-12-23". */
export const shopDayKey = (time: number): string => inShopTime(time).toISOString().slice(0, 10);

/** The shop day `days` later (or earlier, when negative). */
export const addDays = (dayKey: string, days: number): string =>
  new Date(Date.parse(`${dayKey}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** "23 Dec 2026" */
export function formatDay(dayKey: string): string {
  const [year, month, day] = dayKey.split('-');
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? ''} ${year}`;
}

/** "9:10 pm"; empty for a time that cannot be read. */
export function formatTime(time: string | number): string {
  const at = inShopTime(typeof time === 'number' ? time : Date.parse(time));
  if (Number.isNaN(at.getTime())) return '';
  const hours = at.getUTCHours();
  return `${hours % 12 === 0 ? 12 : hours % 12}:${String(at.getUTCMinutes()).padStart(2, '0')} ${hours < 12 ? 'am' : 'pm'}`;
}

/** "23 Dec 2026, 9:10 pm" */
export function formatDateTime(isoTime: string): string {
  const time = Date.parse(isoTime);
  return Number.isNaN(time) ? '' : `${formatDay(shopDayKey(time))}, ${formatTime(time)}`;
}
