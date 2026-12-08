import { and, count, desc, eq, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { emailMessages, tenantSettings, tenants } from '../../db/schema/index.js';
import { recordAudit } from '../../platform/audit.js';
import { NotFoundError } from '../../shared/errors.js';
import { addDays, istDayStart } from '../../shared/time.js';
import { REASON_LABELS, reasonHint } from './email.service.js';
import { MailSettingsStore, schoolSentTodayOnShared } from './settings.js';
const m = emailMessages;
/** Failures that point at the mail server itself rather than at one recipient. */
const SERVER_REASONS = ['AUTH_FAILED', 'SERVER_UNREACHABLE', 'MAIL_NOT_SET_UP', 'OTHER'];
/**
 * Super admin › Email › Schools: what each school sends, how it performs, which server it uses
 * and how close it is to its daily limit. Schools that sent nothing are listed too.
 */
export async function schoolUsage(deps, days) {
    const now = deps.clock.now();
    const from = addDays(now, -days);
    const today = istDayStart(now);
    const [schools, totals, lastErrors] = await Promise.all([
        deps.db
            .select({
            id: tenants.id,
            name: tenants.name,
            status: tenants.status,
            allowed: tenantSettings.emailOwnServerAllowed,
            limit: tenantSettings.emailDailyLimit,
        })
            .from(tenants)
            .leftJoin(tenantSettings, eq(tenantSettings.tenantId, tenants.id))
            .orderBy(tenants.name),
        deps.db
            .select({
            tenantId: m.tenantId,
            total: count(),
            sent: sql `COALESCE(SUM(${m.status} = 'SENT'), 0)`,
            failed: sql `COALESCE(SUM(${m.status} = 'FAILED'), 0)`,
            skipped: sql `COALESCE(SUM(${m.status} = 'SKIPPED'), 0)`,
            queued: sql `COALESCE(SUM(${m.status} = 'QUEUED'), 0)`,
            opened: sql `COALESCE(SUM(${m.status} = 'SENT' AND ${m.firstOpenedAt} IS NOT NULL), 0)`,
            today: sql `COALESCE(SUM(${m.status} = 'SENT' AND ${m.sentAt} >= ${today}), 0)`,
            todayShared: sql `COALESCE(SUM(${m.status} = 'SENT' AND ${m.sentAt} >= ${today} AND (${m.server} IS NULL OR ${m.server} = 'SHARED')), 0)`,
            own: sql `COALESCE(SUM(${m.server} = 'OWN'), 0)`,
        })
            .from(m)
            .where(and(isNotNull(m.tenantId), gte(m.createdAt, from)))
            .groupBy(m.tenantId),
        deps.db
            .select({
            tenantId: m.tenantId,
            code: m.reasonCode,
            detail: m.reasonDetail,
            server: m.server,
            at: m.createdAt,
        })
            .from(m)
            .where(and(isNotNull(m.tenantId), eq(m.status, 'FAILED'), gte(m.createdAt, from)))
            .orderBy(desc(m.createdAt))
            .limit(2000),
    ]);
    const verified = await ownServersVerified(deps, schools.filter((s) => s.allowed).map((s) => s.id));
    const rows = schools.map((s) => {
        const t = totals.find((x) => x.tenantId === s.id);
        const n = (v) => Number(v ?? 0);
        const sent = n(t?.sent);
        const failed = n(t?.failed);
        const err = lastErrors.find((e) => e.tenantId === s.id);
        const usingOwn = !!s.allowed && verified.has(s.id);
        return {
            tenant_id: s.id,
            name: s.name,
            status: s.status,
            own_server_allowed: !!s.allowed,
            own_server_verified: verified.has(s.id),
            server: usingOwn ? 'OWN' : 'SHARED',
            daily_limit: s.limit ?? null,
            sent_today: n(t?.today),
            sent_today_shared: n(t?.todayShared),
            total: t?.total ?? 0,
            sent,
            failed,
            skipped: n(t?.skipped),
            queued: n(t?.queued),
            opened: n(t?.opened),
            failure_rate: sent + failed ? failed / (sent + failed) : 0,
            open_rate: sent ? n(t?.opened) / sent : 0,
            last_error: err
                ? {
                    reason_code: err.code,
                    reason_label: err.code ? REASON_LABELS[err.code] : null,
                    reason_hint: reasonHint(err.code, err.server),
                    reason_detail: err.detail,
                    server: err.server,
                    at: err.at,
                }
                : null,
        };
    });
    const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
    return {
        days,
        totals: {
            schools: rows.length,
            sending: rows.filter((r) => r.total > 0).length,
            sent: sum('sent'),
            failed: sum('failed'),
            opened: sum('opened'),
            sent_today: sum('sent_today'),
            on_own_server: rows.filter((r) => r.server === 'OWN').length,
        },
        schools: rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
    };
}
async function ownServersVerified(deps, ids) {
    const out = new Set();
    for (const id of ids)
        if ((await new MailSettingsStore(deps, id).server()).verified_at)
            out.add(id);
    return out;
}
/** Super admin: let a school use its own mail server, and its daily limit on the shared one. */
export async function updateSchoolEmail(deps, tenantId, input, actor) {
    const [t] = await deps.db
        .select({ id: tenants.id })
        .from(tenants)
        .where(eq(tenants.id, tenantId));
    if (!t)
        throw new NotFoundError('School');
    const [before] = await deps.db
        .select({
        allowed: tenantSettings.emailOwnServerAllowed,
        limit: tenantSettings.emailDailyLimit,
    })
        .from(tenantSettings)
        .where(eq(tenantSettings.tenantId, tenantId));
    if (!before)
        throw new NotFoundError('School settings');
    const set = {};
    if (input.own_server_allowed !== undefined)
        set.emailOwnServerAllowed = input.own_server_allowed;
    if (input.daily_limit !== undefined)
        set.emailDailyLimit = input.daily_limit;
    if (Object.keys(set).length)
        await deps.db.update(tenantSettings).set(set).where(eq(tenantSettings.tenantId, tenantId));
    await recordAudit(deps.db, { ...actor, tenantId: null }, {
        tenantId,
        action: 'SCHOOL_EMAIL_CONTROLS_UPDATED',
        entityType: 'tenant_settings',
        entityId: tenantId,
        before: { own_server_allowed: before.allowed, daily_limit: before.limit },
        after: input,
    });
    return schoolEmailState(deps, tenantId);
}
/** What a school sees in Email › Settings: which server sends, its limit and today's use. */
export async function schoolEmailState(deps, tenantId) {
    const [t] = await deps.db
        .select({
        allowed: tenantSettings.emailOwnServerAllowed,
        limit: tenantSettings.emailDailyLimit,
    })
        .from(tenantSettings)
        .where(eq(tenantSettings.tenantId, tenantId));
    const own = await new MailSettingsStore(deps, tenantId).server();
    const allowed = !!t?.allowed;
    return {
        own_server_allowed: allowed,
        using: allowed && own.verified_at ? 'OWN' : 'SHARED',
        daily_limit: t?.limit ?? null,
        sent_today_shared: await schoolSentTodayOnShared(deps, tenantId, deps.clock.now()),
        own_server: allowed ? own : null,
    };
}
/**
 * Health of one server for the last 24 h: when it last sent, its last server-side failure and
 * how many failed. `tenantId` null = the shared server (all owners); a school id = its own.
 */
export async function serverHealth(deps, tenantId) {
    const since = addDays(deps.clock.now(), -1);
    const owner = tenantId
        ? and(eq(m.tenantId, tenantId), eq(m.server, 'OWN'))
        : sql `(${m.server} IS NULL OR ${m.server} = 'SHARED')`;
    const [[last], [fail], [counts]] = await Promise.all([
        deps.db
            .select({ at: m.sentAt })
            .from(m)
            .where(and(owner, eq(m.status, 'SENT')))
            .orderBy(desc(m.sentAt))
            .limit(1),
        deps.db
            .select({ code: m.reasonCode, detail: m.reasonDetail, at: m.updatedAt })
            .from(m)
            .where(and(owner, inArray(m.reasonCode, [...SERVER_REASONS]), isNull(m.sentAt)))
            .orderBy(desc(m.updatedAt))
            .limit(1),
        deps.db
            .select({
            sent: sql `COALESCE(SUM(${m.status} = 'SENT'), 0)`,
            failed: sql `COALESCE(SUM(${m.reasonCode} IN ('AUTH_FAILED','SERVER_UNREACHABLE','MAIL_NOT_SET_UP','OTHER') AND ${m.sentAt} IS NULL), 0)`,
        })
            .from(m)
            .where(and(owner, gte(m.updatedAt, since))),
    ]);
    const server = tenantId ? 'OWN' : 'SHARED';
    const sent24 = Number(counts?.sent ?? 0);
    const failed24 = Number(counts?.failed ?? 0);
    const lastFailAfterSend = !!fail && (!last?.at || fail.at > last.at);
    return {
        server,
        last_sent_at: last?.at ?? null,
        sent_24h: sent24,
        server_failures_24h: failed24,
        // Healthy unless the latest thing that happened was a server-side failure.
        status: lastFailAfterSend ? 'FAILING' : sent24 ? 'OK' : 'IDLE',
        last_failure: fail
            ? {
                reason_code: fail.code,
                reason_label: fail.code ? REASON_LABELS[fail.code] : null,
                reason_hint: reasonHint(fail.code, server),
                reason_detail: fail.detail,
                at: fail.at,
            }
            : null,
    };
}
