export const addSeconds = (d: Date, s: number) => new Date(d.getTime() + s * 1000);
export const addMinutes = (d: Date, m: number) => addSeconds(d, m * 60);
export const addHours = (d: Date, h: number) => addMinutes(d, h * 60);
export const addDays = (d: Date, days: number) => addHours(d, days * 24);

/** Injectable clock so lifecycle rules (trials, grace periods) are testable. */
export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };

/** India has no daylight saving, so IST is always UTC+5:30. */
const IST_MS = 330 * 60_000;
/** UTC instant of the most recent midnight in India. */
export const istDayStart = (d: Date) =>
  new Date(Math.floor((d.getTime() + IST_MS) / 86_400_000) * 86_400_000 - IST_MS);
export const nextIstMidnight = (d: Date) => addDays(istDayStart(d), 1);
