import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { AnyMySqlColumn } from 'drizzle-orm/mysql-core';
import type { Executor } from '../../db/client.js';
import {
  academicClasses,
  academicSections,
  academicYears,
  attendanceSettings,
  attendanceStatuses,
  tenantSettings,
  type AttendanceType,
} from '../../db/schema/index.js';
import type { Actor, Principal } from '../../platform/context.js';
import {
  AuthorizationError,
  BusinessRuleError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors.js';
import type { Clock } from '../../shared/time.js';
import { hasTenantWideScope, scopesFor } from '../access/authorization.service.js';

/** Everything a service call needs from the request. The tenant comes from the session, never input. */
export interface Caller {
  tenantId: string;
  principal: Principal;
  actor: Actor;
  /** Entitled feature codes of the school. */
  features: readonly string[];
}

export type StatusRow = typeof attendanceStatuses.$inferSelect;
export type SettingsRow = typeof attendanceSettings.$inferSelect;

export const SUBJECT_FEATURE = 'attendance.subject';

/** Raw SQL rows. Reports use aliased raw SQL: drizzle renders correlated subqueries unqualified. */
export async function rows<T>(ex: Executor, q: SQL): Promise<T[]> {
  const res = (await ex.execute(q)) as unknown as [T[], unknown];
  return res[0];
}

export const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
/** Two-decimal rounding that survives float noise (12.345 → 12.35). */
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
export const weight = (n: number): string => n.toFixed(2);

/** `present units / marked units × 100`, rounded to two decimals; null when nothing was marked. */
export const percentage = (presentUnits: number, markedUnits: number): number | null =>
  markedUnits > 0 ? round2((presentUnits / markedUnits) * 100) : null;

/** Calendar date "today" in the school's own time zone (falls back to UTC). */
export async function schoolToday(ex: Executor, tenantId: string, clock: Clock): Promise<string> {
  const [s] = await ex
    .select({ tz: tenantSettings.timezone })
    .from(tenantSettings)
    .where(eq(tenantSettings.tenantId, tenantId));
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: s?.tz ?? 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(clock.now());
  } catch {
    return clock.now().toISOString().slice(0, 10);
  }
}

const DAY_MS = 86_400_000;
export const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);
export const addDaysIso = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const eachDate = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDaysIso(d, 1)) out.push(d);
  return out;
};
/** First and last day of a `YYYY-MM` month. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

export function validationIssue(path: string, message: string, code = 'custom'): ValidationError {
  return new ValidationError('The request is invalid', {
    location: 'body',
    issues: [{ path, code, message }],
  });
}

/** SUBJECT attendance is a separate product feature; the permission alone only covers `attendance`. */
export function requireSubjectFeature(features: readonly string[]) {
  if (!features.includes(SUBJECT_FEATURE))
    throw new AuthorizationError(
      'FEATURE_NOT_ENABLED',
      'Subject attendance is not enabled for your school',
      { feature: SUBJECT_FEATURE },
    );
}
export const canUseType = (features: readonly string[], type: AttendanceType) =>
  type === 'DAILY' || features.includes(SUBJECT_FEATURE);

type Col = AnyMySqlColumn | SQL;
const inList = (col: Col, ids: string[]) =>
  sql`${col} in (${sql.join(
    ids.map((i) => sql`${i}`),
    sql`, `,
  )})`;

/**
 * Row-level scope for an attendance permission, expressed on a section / class
 * column pair. Tenant-wide grants return `undefined` (no narrowing); a grant we
 * cannot resolve denies. Derived from the signed-in principal — never client input.
 */
export function placementScope(
  principal: Principal,
  permission: string,
  cols: { section: Col; klass: Col },
): SQL | undefined {
  if (hasTenantWideScope(principal, permission)) return undefined;
  const grants = scopesFor(principal, permission);
  const sectionIds = grants.flatMap((g) =>
    g.type === 'ASSIGNED_SECTION' ? (g.ref?.section_ids ?? []) : [],
  );
  const classIds = grants.flatMap((g) =>
    g.type === 'ASSIGNED_CLASS' ? (g.ref?.class_ids ?? []) : [],
  );
  const parts: SQL[] = [];
  if (sectionIds.length) parts.push(inList(cols.section, sectionIds));
  if (classIds.length) parts.push(inList(cols.klass, classIds));
  if (parts.length === 0) return sql`1 = 0`;
  return sql`(${sql.join(parts, sql` or `)})`;
}

/** Same rule for a section already loaded in memory. */
export function sectionInScope(
  principal: Principal,
  permission: string,
  s: { id: string; classId: string },
): boolean {
  if (hasTenantWideScope(principal, permission)) return true;
  return scopesFor(principal, permission).some(
    (g) =>
      (g.type === 'ASSIGNED_SECTION' && (g.ref?.section_ids ?? []).includes(s.id)) ||
      (g.type === 'ASSIGNED_CLASS' && (g.ref?.class_ids ?? []).includes(s.classId)),
  );
}

/** Statuses and settings a request works with. */
export const statusPresent = (s: StatusRow) => ({
  id: s.id,
  code: s.code,
  name: s.name,
  category: s.category,
  counts_as_present: Number(s.countsAsPresent),
  counts_as_absent: Number(s.countsAsAbsent),
  requires_reason: s.requiresReason,
  sort_order: s.sortOrder,
  status: s.status,
  is_system: s.isSystem,
  version: s.version,
  created_at: s.createdAt.toISOString(),
  updated_at: s.updatedAt.toISOString(),
});

export const settingsPresent = (s: SettingsRow) => ({
  approval_required: s.approvalRequired,
  correction_requires_approval: s.correctionRequiresApproval,
  edit_window_days: s.editWindowDays,
  defaulter_threshold_percent: Number(s.defaulterThresholdPercent),
  late_counts_as_present: s.lateCountsAsPresent,
  version: s.version,
  updated_at: s.updatedAt.toISOString(),
});

/** Locking read of the school's settings (they gate submit / edit / correction decisions). */
export async function readSettings(
  ex: Executor,
  tenantId: string,
  lock: 'update' | false = false,
): Promise<SettingsRow> {
  const q = ex.select().from(attendanceSettings).where(eq(attendanceSettings.tenantId, tenantId));
  const [row] = await (lock ? q.for(lock) : q);
  if (!row) throw new Error('Attendance settings missing: ensureDefaults must run first');
  return row;
}

export async function loadStatuses(
  ex: Executor,
  tenantId: string,
  ids: string[],
  lock: 'update' | false = false,
): Promise<Map<string, StatusRow>> {
  const out = new Map<string, StatusRow>();
  if (!ids.length) return out;
  const q = ex
    .select()
    .from(attendanceStatuses)
    .where(and(eq(attendanceStatuses.tenantId, tenantId), inList(attendanceStatuses.id, ids)));
  for (const r of await (lock ? q.for(lock) : q)) out.set(r.id, r);
  return out;
}

/**
 * Sessions older than `edit_window_days` cannot be opened or edited — unless an
 * approver (holder of `attendance.approve`) does it, or an approver reopened
 * the session on purpose.
 */
export function assertEditWindow(
  principal: Principal,
  settings: SettingsRow,
  session: { sessionDate: string; reopenedAt: Date | null },
  today: string,
) {
  if (session.reopenedAt) return;
  if (principal.permissions.has('attendance.approve')) return;
  if (daysBetween(session.sessionDate, today) > settings.editWindowDays)
    throw new BusinessRuleError(
      'OPERATION_NOT_ALLOWED',
      `Attendance can only be edited within ${settings.editWindowDays} days of the session date`,
      { reason: 'EDIT_WINDOW_CLOSED', edit_window_days: settings.editWindowDays },
    );
}

/**
 * Whose register a session is: a section, or a class that has no sections that year
 * (`sectionId` null; its students are enrolled in the class only).
 */
export interface Place {
  classId: string;
  classCode: string;
  className: string;
  sectionId: string | null;
  sectionCode: string | null;
  sectionName: string | null;
  academicYearId: string;
  yearCode: string;
  /** The section's status, or the class's for a class without sections. */
  status: string;
}

/**
 * Resolve `{section_id}` or `{class_id, academic_year_id?}` to a place the caller may use
 * with `permission`, or 404. A class that has sections that year is refused: its
 * attendance is taken per section.
 */
export async function loadPlace(
  ex: Executor,
  tenantId: string,
  principal: Principal,
  permission: string,
  input: { section_id?: string; class_id?: string; academic_year_id?: string },
  lock: 'update' | false = false,
  /** Reports may still read a class's own registers from before it got sections. */
  allowSplit = false,
): Promise<Place> {
  if (input.section_id) {
    const q = ex
      .select({
        sec: academicSections,
        classCode: academicClasses.code,
        className: academicClasses.name,
        yearCode: academicYears.code,
      })
      .from(academicSections)
      .innerJoin(academicClasses, eq(academicClasses.id, academicSections.classId))
      .innerJoin(academicYears, eq(academicYears.id, academicSections.academicYearId))
      .where(
        and(eq(academicSections.id, input.section_id), eq(academicSections.tenantId, tenantId)),
      );
    const [r] = await (lock ? q.for(lock) : q);
    if (!r || !sectionInScope(principal, permission, r.sec)) throw new NotFoundError('Section');
    return {
      classId: r.sec.classId,
      classCode: r.classCode,
      className: r.className,
      sectionId: r.sec.id,
      sectionCode: r.sec.code,
      sectionName: r.sec.name,
      academicYearId: r.sec.academicYearId,
      yearCode: r.yearCode,
      status: r.sec.status,
    };
  }
  const [year] = await ex
    .select({ id: academicYears.id, code: academicYears.code })
    .from(academicYears)
    .where(
      and(
        eq(academicYears.tenantId, tenantId),
        input.academic_year_id
          ? eq(academicYears.id, input.academic_year_id)
          : eq(academicYears.isCurrent, true),
      ),
    );
  if (!year) throw new NotFoundError('Academic year');
  const q = ex
    .select()
    .from(academicClasses)
    .where(
      and(eq(academicClasses.id, input.class_id ?? ''), eq(academicClasses.tenantId, tenantId)),
    );
  const [k] = await (lock ? q.for(lock) : q);
  if (!k || !sectionInScope(principal, permission, { id: '', classId: k.id }))
    throw new NotFoundError('Class');
  const [split] = await ex
    .select({ id: academicSections.id })
    .from(academicSections)
    .where(
      and(
        eq(academicSections.tenantId, tenantId),
        eq(academicSections.classId, k.id),
        eq(academicSections.academicYearId, year.id),
        inArray(academicSections.status, ['ACTIVE', 'DRAFT']),
      ),
    )
    .limit(1);
  if (split && !allowSplit)
    throw new BusinessRuleError(
      'OPERATION_NOT_ALLOWED',
      `${k.name} has sections: take attendance for each section`,
      { reason: 'CLASS_HAS_SECTIONS', class_id: k.id },
    );
  return {
    classId: k.id,
    classCode: k.code,
    className: k.name,
    sectionId: null,
    sectionCode: null,
    sectionName: null,
    academicYearId: year.id,
    yearCode: year.code,
    status: k.status,
  };
}

/** SQL filter for a place's rows on a table aliased `alias` (section_id / class_id / academic_year_id). */
export const placeSql = (
  alias: string,
  p: Pick<Place, 'sectionId' | 'classId' | 'academicYearId'>,
): SQL => {
  const a = sql.raw(alias);
  return p.sectionId
    ? sql`${a}.section_id = ${p.sectionId}`
    : sql`${a}.class_id = ${p.classId} and ${a}.section_id is null and ${a}.academic_year_id = ${p.academicYearId}`;
};

/** How a place's section is shown: null for a class without sections. */
export const placeSection = (p: Pick<Place, 'sectionId' | 'sectionCode' | 'sectionName'>) =>
  p.sectionId ? { id: p.sectionId, code: p.sectionCode, name: p.sectionName } : null;
