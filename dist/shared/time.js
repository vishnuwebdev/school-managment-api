export const addSeconds = (d, s) => new Date(d.getTime() + s * 1000);
export const addMinutes = (d, m) => addSeconds(d, m * 60);
export const addHours = (d, h) => addMinutes(d, h * 60);
export const addDays = (d, days) => addHours(d, days * 24);
export const systemClock = { now: () => new Date() };
/** India has no daylight saving, so IST is always UTC+5:30. */
const IST_MS = 330 * 60_000;
/** UTC instant of the most recent midnight in India. */
export const istDayStart = (d) => new Date(Math.floor((d.getTime() + IST_MS) / 86_400_000) * 86_400_000 - IST_MS);
export const nextIstMidnight = (d) => addDays(istDayStart(d), 1);
