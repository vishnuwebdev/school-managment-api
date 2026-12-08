/**
 * Plain names for where traffic and errors happen. A request's section comes from its route
 * pattern (e.g. "/parent/children/:id/fees" → Fees), its app from the path or the
 * X-Client-App header the apps send.
 */

export const APPS = ['admin', 'teacher', 'parent', 'mobile', 'other'] as const;
export type AppName = (typeof APPS)[number];

/** First match wins, so specific words come before general ones. */
const RULES: [RegExp, string][] = [
  [/^\/platform\//, 'Super Admin'],
  [/^\/public\//, 'Sign-in'],
  [/^\/auth\//, 'Sign-in'],
  [/teacher-attendance|my-attendance/, 'Staff attendance'],
  [/attendance|registers?\b/, 'Attendance'],
  [/fees|receipts|payment/, 'Fees'],
  [/exams|papers|tests|remarks|grading|exam-duties|results/, 'Exams'],
  [/timetable/, 'Timetable'],
  [/notices|notifications/, 'Notices'],
  [/feedback|messages|change-requests/, 'Requests & feedback'],
  [/calendar|holidays|working-days/, 'Calendar'],
  [/dashboard|\/home\b|\/today\b/, 'Dashboard'],
  [/teachers|staff|teaching-assignments|class-teachers|qualifications|documents/, 'Teachers'],
  [/students|student-|guardians|admissions|enrollments|children|roll-numbers/, 'Students'],
  [/academic|sections|subjects|subject-offerings|classes/, 'Classes & subjects'],
  [/tenants\/current|members|roles|permissions|files/, 'School settings'],
  [/\/me\b|profile|pin|verify-password/, 'Account'],
];

export function sectionOf(routePath: string): string {
  for (const [re, name] of RULES) if (re.test(routePath)) return name;
  return 'Other';
}

/** Which app made the call. Teacher/parent routes say it themselves; others use the header. */
export function appOf(
  routePath: string,
  header: string | undefined,
  userAgent: string | null,
): AppName {
  if (routePath.startsWith('/teacher/') || routePath === '/auth/pin-login') return 'teacher';
  if (routePath.startsWith('/parent/')) return 'parent';
  const h = header?.trim().toLowerCase();
  if (h === 'admin' || h === 'admin-web') return 'admin';
  if (h === 'teacher' || h === 'teacher-app') return 'teacher';
  if (h === 'parent' || h === 'parent-app') return 'parent';
  if (userAgent?.includes('Dart/')) return 'mobile';
  if (userAgent?.includes('Mozilla/')) return 'admin';
  return 'other';
}

/**
 * A DATETIME from a raw query. Drizzle's mysql2 driver returns them as UTC strings
 * ("2026-11-29 04:23:51.029"), which `new Date()` would read as local time.
 */
export function dbTime(v: unknown): Date {
  if (v instanceof Date) return v;
  const s = String(v);
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`);
}
