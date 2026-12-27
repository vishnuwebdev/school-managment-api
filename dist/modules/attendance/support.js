import { and, eq, inArray, sql } from 'drizzle-orm';
import { academicClasses, academicSections, academicYears, attendanceSettings, attendanceStatuses, tenantSettings, } from '../../db/schema/index.js';
import { AuthorizationError, BusinessRuleError, NotFoundError, ValidationError, } from '../../shared/errors.js';
import { hasTenantWideScope, scopesFor } from '../access/authorization.service.js';
export const SUBJECT_FEATURE = 'attendance.subject';
/** Raw SQL rows. Reports use aliased raw SQL: drizzle renders correlated subqueries unqualified. */
export async function rows(ex, q) {
    const res = (await ex.execute(q));
    return res[0];
}
export const num = (v) => (v === null || v === undefined ? 0 : Number(v));
/** Two-decimal rounding that survives float noise (12.345 → 12.35). */
export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const weight = (n) => n.toFixed(2);
/** `present units / marked units × 100`, rounded to two decimals; null when nothing was marked. */
export const percentage = (presentUnits, markedUnits) => markedUnits > 0 ? round2((presentUnits / markedUnits) * 100) : null;
/** Calendar date "today" in the school's own time zone (falls back to UTC). */
export async function schoolToday(ex, tenantId, clock) {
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
    }
    catch {
        return clock.now().toISOString().slice(0, 10);
    }
}
const DAY_MS = 86_400_000;
export const dayNumber = (iso) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
export const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);
export const addDaysIso = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const eachDate = (from, to) => {
    const out = [];
    for (let d = from; d <= to; d = addDaysIso(d, 1))
        out.push(d);
    return out;
};
/** First and last day of a `YYYY-MM` month. */
export function monthRange(month) {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
export function validationIssue(path, message, code = 'custom') {
    return new ValidationError('The request is invalid', {
        location: 'body',
        issues: [{ path, code, message }],
    });
}
/** SUBJECT attendance is a separate product feature; the permission alone only covers `attendance`. */
export function requireSubjectFeature(features) {
    if (!features.includes(SUBJECT_FEATURE))
        throw new AuthorizationError('FEATURE_NOT_ENABLED', 'Subject attendance is not enabled for your school', { feature: SUBJECT_FEATURE });
}
export const canUseType = (features, type) => type === 'DAILY' || features.includes(SUBJECT_FEATURE);
const inList = (col, ids) => sql `${col} in (${sql.join(ids.map((i) => sql `${i}`), sql `, `)})`;
/**
 * Row-level scope for an attendance permission, expressed on a section / class
 * column pair. Tenant-wide grants return `undefined` (no narrowing); a grant we
 * cannot resolve denies. Derived from the signed-in principal — never client input.
 */
export function placementScope(principal, permission, cols) {
    if (hasTenantWideScope(principal, permission))
        return undefined;
    const grants = scopesFor(principal, permission);
    const sectionIds = grants.flatMap((g) => g.type === 'ASSIGNED_SECTION' ? (g.ref?.section_ids ?? []) : []);
    const classIds = grants.flatMap((g) => g.type === 'ASSIGNED_CLASS' ? (g.ref?.class_ids ?? []) : []);
    const parts = [];
    if (sectionIds.length)
        parts.push(inList(cols.section, sectionIds));
    if (classIds.length)
        parts.push(inList(cols.klass, classIds));
    if (parts.length === 0)
        return sql `1 = 0`;
    return sql `(${sql.join(parts, sql ` or `)})`;
}
/** Same rule for a section already loaded in memory. */
export function sectionInScope(principal, permission, s) {
    if (hasTenantWideScope(principal, permission))
        return true;
    return scopesFor(principal, permission).some((g) => (g.type === 'ASSIGNED_SECTION' && (g.ref?.section_ids ?? []).includes(s.id)) ||
        (g.type === 'ASSIGNED_CLASS' && (g.ref?.class_ids ?? []).includes(s.classId)));
}
/** Statuses and settings a request works with. */
export const statusPresent = (s) => ({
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
export const settingsPresent = (s) => ({
    approval_required: s.approvalRequired,
    correction_requires_approval: s.correctionRequiresApproval,
    edit_window_days: s.editWindowDays,
    defaulter_threshold_percent: Number(s.defaulterThresholdPercent),
    late_counts_as_present: s.lateCountsAsPresent,
    version: s.version,
    updated_at: s.updatedAt.toISOString(),
});
/** Locking read of the school's settings (they gate submit / edit / correction decisions). */
export async function readSettings(ex, tenantId, lock = false) {
    const q = ex.select().from(attendanceSettings).where(eq(attendanceSettings.tenantId, tenantId));
    const [row] = await (lock ? q.for(lock) : q);
    if (!row)
        throw new Error('Attendance settings missing: ensureDefaults must run first');
    return row;
}
export async function loadStatuses(ex, tenantId, ids, lock = false) {
    const out = new Map();
    if (!ids.length)
        return out;
    const q = ex
        .select()
        .from(attendanceStatuses)
        .where(and(eq(attendanceStatuses.tenantId, tenantId), inList(attendanceStatuses.id, ids)));
    for (const r of await (lock ? q.for(lock) : q))
        out.set(r.id, r);
    return out;
}
/**
 * Sessions older than `edit_window_days` cannot be opened or edited — unless an
 * approver (holder of `attendance.approve`) does it, or an approver reopened
 * the session on purpose.
 */
export function assertEditWindow(principal, settings, session, today) {
    if (session.reopenedAt)
        return;
    if (principal.permissions.has('attendance.approve'))
        return;
    if (daysBetween(session.sessionDate, today) > settings.editWindowDays)
        throw new BusinessRuleError('OPERATION_NOT_ALLOWED', `Attendance can only be edited within ${settings.editWindowDays} days of the session date`, { reason: 'EDIT_WINDOW_CLOSED', edit_window_days: settings.editWindowDays });
}
/**
 * Resolve `{section_id}` or `{class_id, academic_year_id?}` to a place the caller may use
 * with `permission`, or 404. A class that has sections that year is refused: its
 * attendance is taken per section.
 */
export async function loadPlace(ex, tenantId, principal, permission, input, lock = false, 
/** Reports may still read a class's own registers from before it got sections. */
allowSplit = false) {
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
            .where(and(eq(academicSections.id, input.section_id), eq(academicSections.tenantId, tenantId)));
        const [r] = await (lock ? q.for(lock) : q);
        if (!r || !sectionInScope(principal, permission, r.sec))
            throw new NotFoundError('Section');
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
        .where(and(eq(academicYears.tenantId, tenantId), input.academic_year_id
        ? eq(academicYears.id, input.academic_year_id)
        : eq(academicYears.isCurrent, true)));
    if (!year)
        throw new NotFoundError('Academic year');
    const q = ex
        .select()
        .from(academicClasses)
        .where(and(eq(academicClasses.id, input.class_id ?? ''), eq(academicClasses.tenantId, tenantId)));
    const [k] = await (lock ? q.for(lock) : q);
    if (!k || !sectionInScope(principal, permission, { id: '', classId: k.id }))
        throw new NotFoundError('Class');
    const [split] = await ex
        .select({ id: academicSections.id })
        .from(academicSections)
        .where(and(eq(academicSections.tenantId, tenantId), eq(academicSections.classId, k.id), eq(academicSections.academicYearId, year.id), inArray(academicSections.status, ['ACTIVE', 'DRAFT'])))
        .limit(1);
    if (split && !allowSplit)
        throw new BusinessRuleError('OPERATION_NOT_ALLOWED', `${k.name} has sections: take attendance for each section`, { reason: 'CLASS_HAS_SECTIONS', class_id: k.id });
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
export const placeSql = (alias, p) => {
    const a = sql.raw(alias);
    return p.sectionId
        ? sql `${a}.section_id = ${p.sectionId}`
        : sql `${a}.class_id = ${p.classId} and ${a}.section_id is null and ${a}.academic_year_id = ${p.academicYearId}`;
};
/** How a place's section is shown: null for a class without sections. */
export const placeSection = (p) => p.sectionId ? { id: p.sectionId, code: p.sectionCode, name: p.sectionName } : null;
