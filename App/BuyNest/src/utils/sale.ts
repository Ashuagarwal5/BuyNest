/** Milliseconds left as "2d 04h", "07h 59m" or "12m 05s": the two biggest units that still matter. */
export function formatRemaining(milliseconds: number): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}d ${pad(hours)}h`;
  if (hours > 0) return `${pad(hours)}h ${pad(minutes)}m`;
  return `${pad(minutes)}m ${pad(seconds)}s`;
}
