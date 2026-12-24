/** The two units that matter: days and hours, hours and minutes, or minutes and seconds. */
export function timeLeft(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(seconds / 86_400);
  if (days > 0) return { unit: 'days' as const, a: days, b: Math.floor((seconds % 86_400) / 3600) };
  const hours = Math.floor(seconds / 3600);
  if (hours > 0) return { unit: 'hours' as const, a: hours, b: Math.floor((seconds % 3600) / 60) };
  return { unit: 'minutes' as const, a: Math.floor(seconds / 60), b: seconds % 60 };
}
