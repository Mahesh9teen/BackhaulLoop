export function deliveryPlanTimes(start: string, end: string, due: string, now: number) {
  const dates = [start, end, due].map(Date.parse);
  if (!Number.isFinite(now) || !dates.every(Number.isFinite) || dates[0] <= now || dates[0] > dates[1] || dates[1] > dates[2]) {
    throw new Error("Provide a future pickup opening, a closing at or after it and a deadline at or after closing.");
  }
  return dates.map((date) => new Date(date).toISOString());
}
