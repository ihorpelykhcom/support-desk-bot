export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export function formatDateTime(timestamp: number, timeZone: string): string {
  return new Intl.DateTimeFormat('uk-UA', {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(timestamp * 1000));
}

export function isWithinWorkHours(
  timeZone: string,
  startHour: number,
  endHour: number,
  now = new Date(),
): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 12);
  if (startHour < endHour) {
    return hour >= startHour && hour < endHour;
  }
  return hour >= startHour || hour < endHour;
}
