/** Helpers for recurring trip and delivery schedules. */

export const WEEKDAYS = [
  { n: 1, short: "Mon", long: "Monday" }, { n: 2, short: "Tue", long: "Tuesday" }, { n: 3, short: "Wed", long: "Wednesday" },
  { n: 4, short: "Thu", long: "Thursday" }, { n: 5, short: "Fri", long: "Friday" }, { n: 6, short: "Sat", long: "Saturday" }, { n: 7, short: "Sun", long: "Sunday" },
] as const;

export const MAX_SCHEDULES = 10;

export interface Schedule {
  id: string;
  name: string;
  kind: "trip" | "delivery";
  weekdays: number[];
  local_time: string;
  tz: string;
  window_minutes: number;
  due_minutes: number;
  active: boolean;
  last_error: string | null;
}

export const toggleWeekday = (days: readonly number[], n: number): number[] =>
  (days.includes(n) ? days.filter((d) => d !== n) : [...days, n]).sort((a, b) => a - b);

/** "Mon, Wed, Fri" — or "Every day" / "Weekdays" / "Weekends" when that is exactly the set. */
export function describeDays(days: readonly number[]): string {
  const set = [...new Set(days)].sort((a, b) => a - b);
  const key = set.join(",");
  if (key === "1,2,3,4,5,6,7") return "Every day";
  if (key === "1,2,3,4,5") return "Weekdays";
  if (key === "6,7") return "Weekends";
  return set.map((n) => WEEKDAYS.find((w) => w.n === n)?.short ?? "").filter(Boolean).join(", ");
}

/** Postgres returns "07:30:00"; people read "07:30". */
export const shortTime = (value: string) => /^\d{2}:\d{2}/.test(value) ? value.slice(0, 5) : value;

export function describeSchedule(s: Pick<Schedule, "weekdays" | "local_time" | "tz" | "kind" | "window_minutes">): string {
  const base = `${describeDays(s.weekdays)} at ${shortTime(s.local_time)} (${s.tz})`;
  return s.kind === "delivery" ? `${base} · pickup window ${s.window_minutes} min` : base;
}

/** The browser's own zone first, then the rest; falls back to a short list where the platform cannot enumerate zones. */
export function timeZoneChoices(current: string, supported?: () => string[]): string[] {
  let all: string[];
  try { all = (supported ? supported() : (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone")) ?? []; } catch { all = []; }
  const fallback = ["UTC", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "Europe/London", "Europe/Berlin", "Asia/Kolkata", "Asia/Tokyo", "Australia/Sydney"];
  return [...new Set([current, "UTC", ...(all.length ? all : fallback)])];
}

export function browserTimeZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}

const ERRORS: Record<string, string> = {
  invalid_timezone: "That time zone is not recognised.",
  weekdays_required: "Pick at least one day.",
  template_not_found: "That saved template no longer exists. Save it again first.",
  too_many_schedules: `You can have up to ${MAX_SCHEDULES} schedules. Delete one first.`,
  invalid_kind: "Choose trip or delivery.",
  schedule_not_found: "That schedule no longer exists.",
};
export function scheduleErrorMessage(message: string | undefined): string {
  const hit = Object.keys(ERRORS).find((code) => (message ?? "").includes(code));
  return hit ? ERRORS[hit] : "We could not save that schedule. Check the fields and try again.";
}

export interface ScheduleInput { kind: "trip" | "delivery"; templateId: string; name: string; weekdays: number[]; time: string; tz: string; windowMinutes: number; dueMinutes: number }

/** Checks the form before it goes to the database, which checks it again. */
export function validateSchedule(i: ScheduleInput): string | null {
  if (!i.templateId) return i.kind === "trip" ? "Choose a saved trip." : "Choose a saved delivery.";
  if (i.name.trim().length < 1 || i.name.trim().length > 80) return "Give the schedule a name (up to 80 characters).";
  if (i.weekdays.length === 0) return "Pick at least one day.";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(i.time)) return "Enter a time like 07:30.";
  if (i.kind === "delivery") {
    if (!Number.isInteger(i.windowMinutes) || i.windowMinutes < 15 || i.windowMinutes > 720) return "The pickup window must be 15 to 720 minutes.";
    if (!Number.isInteger(i.dueMinutes) || i.dueMinutes < 15 || i.dueMinutes > 1440) return "The delivery allowance must be 15 to 1440 minutes.";
  }
  return null;
}
