import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { errorIssues } from '../../db/schema/index.js';
import { NotFoundError } from '../../shared/errors.js';
import { istDay } from './recorder.js';
import { dbTime } from './sections.js';
/**
 * Reports for the Super Admin's Monitoring page: how much each school uses the platform,
 * which sections and apps are used, and what fails (API errors, app crashes, rejections).
 * All times are UTC ISO strings; daily buckets are India dates.
 */
export const RANGES = { '24h': 1, '7d': 7, '30d': 30, '90d': 90 };
export const RangeQuery = z.object({
    range: z.enum(['24h', '7d', '30d', '90d']).default('7d'),
});
export const IssuesQuery = RangeQuery.extend({
    status: z.enum(['open', 'resolved', 'all']).default('open'),
    kind: z.enum(['SERVER_ERROR', 'REJECTED', 'CRASH', 'NETWORK']).optional(),
});
const HOUR = 3_600_000;
const DAY = 86_400_000;
const IST = 330 * 60_000;
const n = (v) => Number(v ?? 0);
const iso = (v) => (v == null ? null : dbTime(v).toISOString());
const dayStr = (v) => v instanceof Date
    ? istDay(new Date(v.getTime() - IST + 12 * HOUR)).slice(0, 10)
    : String(v).slice(0, 10);
function windowOf(range, now = new Date()) {
    const days = RANGES[range];
    if (range === '24h') {
        const end = Math.floor(now.getTime() / HOUR) * HOUR;
        const from = new Date(end - 23 * HOUR);
        const keys = Array.from({ length: 24 }, (_, i) => new Date(from.getTime() + i * HOUR).toISOString());
        return {
            range,
            bucket: 'hour',
            from,
            to: now,
            prevFrom: new Date(from.getTime() - 24 * HOUR),
            fromDay: istDay(from),
            prevFromDay: istDay(new Date(from.getTime() - 24 * HOUR)),
            keys,
        };
    }
    const today = istDay(now);
    const todayStart = Date.parse(`${today}T00:00:00Z`) - IST; // India midnight, in UTC
    const from = new Date(todayStart - (days - 1) * DAY);
    const keys = Array.from({ length: days }, (_, i) => istDay(new Date(from.getTime() + i * DAY + HOUR)));
    return {
        range,
        bucket: 'day',
        from,
        to: now,
        prevFrom: new Date(from.getTime() - days * DAY),
        fromDay: keys[0],
        prevFromDay: istDay(new Date(from.getTime() - days * DAY + HOUR)),
        keys,
    };
}
/** SQL expression for the bucket key of an activity_hourly row. */
const bucketKey = (w) => w.bucket === 'hour' ? sql `h.bucket` : sql `DATE(DATE_ADD(h.bucket, INTERVAL 330 MINUTE))`;
const keyOf = (w, v) => w.bucket === 'hour' ? dbTime(v).toISOString() : dayStr(v);
function totalsOf(r) {
    const requests = n(r?.requests);
    return {
        requests,
        failed: n(r?.failed),
        errors: n(r?.errors),
        crashes: n(r?.crashes),
        slow: n(r?.slow),
        avg_ms: requests ? Math.round(n(r?.total_ms) / requests) : 0,
    };
}
const SUMS = sql `SUM(h.requests) AS requests, SUM(h.failed) AS failed, SUM(h.errors) AS errors,
  SUM(h.crashes) AS crashes, SUM(h.slow) AS slow, SUM(h.total_ms) AS total_ms`;
export class MonitoringService {
    deps;
    recorder;
    constructor(deps, recorder) {
        this.deps = deps;
        this.recorder = recorder;
    }
    async rows(query) {
        const [rows] = (await this.deps.db.execute(query));
        return rows;
    }
    /** Make the latest counts visible before reporting (they are written every 15 s). */
    async fresh() {
        await this.recorder?.flush();
    }
    series(w, rows) {
        const by = new Map(rows.map((r) => [keyOf(w, r.k), r]));
        return w.keys.map((k) => {
            const r = by.get(k);
            return {
                t: k,
                requests: n(r?.requests),
                failed: n(r?.failed),
                errors: n(r?.errors),
                crashes: n(r?.crashes),
            };
        });
    }
    // ---------------------------------------------------------------- overview
    async overview(range) {
        await this.fresh();
        const w = windowOf(range);
        const [cur, prev, seriesRows, appRows, sectionRows, users, prevUsers, appUsers, schoolCount, issues,] = await Promise.all([
            this
                .rows(sql `SELECT ${SUMS}, COUNT(DISTINCT CASE WHEN h.tenant_id <> '' AND h.requests > 0 THEN h.tenant_id END) AS schools
          FROM activity_hourly h WHERE h.bucket >= ${w.from}`),
            this.rows(sql `SELECT ${SUMS} FROM activity_hourly h WHERE h.bucket >= ${w.prevFrom} AND h.bucket < ${w.from}`),
            this.rows(sql `SELECT ${bucketKey(w)} AS k, ${SUMS} FROM activity_hourly h WHERE h.bucket >= ${w.from} GROUP BY k`),
            this.rows(sql `SELECT h.app, ${SUMS} FROM activity_hourly h WHERE h.bucket >= ${w.from} GROUP BY h.app`),
            this.rows(sql `SELECT h.section, ${SUMS} FROM activity_hourly h WHERE h.bucket >= ${w.from} AND h.tenant_id <> '' GROUP BY h.section`),
            this.rows(sql `SELECT COUNT(DISTINCT user_id) AS n FROM activity_users_daily WHERE day >= ${w.fromDay}`),
            this.rows(sql `SELECT COUNT(DISTINCT user_id) AS n FROM activity_users_daily WHERE day >= ${w.prevFromDay} AND day < ${w.fromDay}`),
            this.rows(sql `SELECT app, COUNT(DISTINCT user_id) AS n FROM activity_users_daily WHERE day >= ${w.fromDay} GROUP BY app`),
            this.rows(sql `SELECT COUNT(*) AS n FROM tenants WHERE status <> 'ARCHIVED'`),
            this.issueSummaries(w, 'open', undefined, 5),
        ]);
        const totals = totalsOf(cur[0]);
        const usersOfApp = new Map(appUsers.map((r) => [String(r.app), n(r.n)]));
        const schools = (await this.schoolRows(w)).filter((s) => s.requests > 0).slice(0, 6);
        const openCounts = await this.rows(sql `SELECT COUNT(*) AS open_n, SUM(CASE WHEN first_seen_at >= ${w.from} THEN 1 ELSE 0 END) AS new_n
        FROM error_issues WHERE status = 'OPEN' AND kind <> 'REJECTED'`);
        const problems = totals.errors + totals.crashes;
        const errorRate = totals.requests ? totals.errors / totals.requests : 0;
        const newIssues = n(openCounts[0]?.new_n);
        return {
            range,
            bucket: w.bucket,
            from: w.from.toISOString(),
            to: w.to.toISOString(),
            health: {
                status: errorRate >= 0.02 || newIssues >= 5
                    ? 'bad'
                    : problems > 0 || newIssues > 0
                        ? 'watch'
                        : 'good',
                error_rate: errorRate,
                open_issues: n(openCounts[0]?.open_n),
                new_issues: newIssues,
            },
            totals: {
                ...totals,
                active_users: n(users[0]?.n),
                active_schools: n(cur[0]?.schools),
                schools_total: n(schoolCount[0]?.n),
            },
            previous: { ...totalsOf(prev[0]), active_users: n(prevUsers[0]?.n) },
            series: this.series(w, seriesRows),
            apps: appRows
                .map((r) => ({
                app: String(r.app),
                ...totalsOf(r),
                users: usersOfApp.get(String(r.app)) ?? 0,
            }))
                .sort((a, b) => b.requests - a.requests),
            sections: sectionRows
                .map((r) => ({ section: String(r.section), ...totalsOf(r) }))
                .sort((a, b) => b.requests - a.requests),
            attention: issues,
            top_schools: schools,
        };
    }
    // ---------------------------------------------------------------- schools
    async schools(range) {
        await this.fresh();
        const w = windowOf(range);
        return { range, bucket: w.bucket, keys: w.keys, schools: await this.schoolRows(w) };
    }
    async schoolRows(w) {
        const [schools, sums, trend, users, sections, apps, last] = await Promise.all([
            this.rows(sql `SELECT id, name, code, city, status FROM tenants WHERE status <> 'ARCHIVED'`),
            this.rows(sql `SELECT h.tenant_id, ${SUMS} FROM activity_hourly h WHERE h.bucket >= ${w.from} AND h.tenant_id <> '' GROUP BY h.tenant_id`),
            this
                .rows(sql `SELECT h.tenant_id, ${bucketKey(w)} AS k, SUM(h.requests) AS requests FROM activity_hourly h
        WHERE h.bucket >= ${w.from} AND h.tenant_id <> '' GROUP BY h.tenant_id, k`),
            this.rows(sql `SELECT tenant_id, COUNT(DISTINCT user_id) AS n FROM activity_users_daily WHERE day >= ${w.fromDay} AND tenant_id <> '' GROUP BY tenant_id`),
            this
                .rows(sql `SELECT h.tenant_id, h.section, SUM(h.requests) AS requests FROM activity_hourly h
        WHERE h.bucket >= ${w.from} AND h.tenant_id <> '' GROUP BY h.tenant_id, h.section`),
            this.rows(sql `SELECT h.tenant_id, h.app, SUM(h.requests) AS requests FROM activity_hourly h
        WHERE h.bucket >= ${w.from} AND h.tenant_id <> '' GROUP BY h.tenant_id, h.app`),
            this.rows(sql `SELECT tenant_id, MAX(last_seen_at) AS at FROM activity_users_daily WHERE tenant_id <> '' GROUP BY tenant_id`),
        ]);
        const sumOf = new Map(sums.map((r) => [String(r.tenant_id), r]));
        const usersOf = new Map(users.map((r) => [String(r.tenant_id), n(r.n)]));
        const lastOf = new Map(last.map((r) => [String(r.tenant_id), iso(r.at)]));
        const group = (rows, key) => {
            const m = new Map();
            for (const r of rows) {
                const t = String(r.tenant_id);
                const o = m.get(t) ?? {};
                o[key === 'k' ? keyOf(w, r.k) : String(r[key])] = n(r.requests);
                m.set(t, o);
            }
            return m;
        };
        const trendOf = group(trend, 'k');
        const sectionsOf = group(sections, 'section');
        const appsOf = group(apps, 'app');
        return schools
            .map((s) => {
            const id = String(s.id);
            const t = totalsOf(sumOf.get(id));
            const secs = Object.entries(sectionsOf.get(id) ?? {}).sort((a, b) => b[1] - a[1]);
            const tr = trendOf.get(id) ?? {};
            return {
                id,
                name: String(s.name),
                code: String(s.code),
                city: s.city ?? null,
                status: String(s.status),
                ...t,
                users: usersOf.get(id) ?? 0,
                last_active_at: lastOf.get(id) ?? null,
                top_sections: secs.slice(0, 3).map(([section, requests]) => ({ section, requests })),
                apps: appsOf.get(id) ?? {},
                trend: w.keys.map((k) => tr[k] ?? 0),
            };
        })
            .sort((a, b) => b.requests - a.requests || a.name.localeCompare(b.name));
    }
    /** One school: activity over time, sections, apps, its most active people and its problems. */
    async school(id, range) {
        await this.fresh();
        const w = windowOf(range);
        const [school] = await this.rows(sql `SELECT id, name, code, city, status FROM tenants WHERE id = ${id}`);
        if (!school)
            throw new NotFoundError('School');
        const [cur, seriesRows, sectionRows, appRows, people, issues] = await Promise.all([
            this.rows(sql `SELECT ${SUMS} FROM activity_hourly h WHERE h.bucket >= ${w.from} AND h.tenant_id = ${id}`),
            this.rows(sql `SELECT ${bucketKey(w)} AS k, ${SUMS} FROM activity_hourly h WHERE h.bucket >= ${w.from} AND h.tenant_id = ${id} GROUP BY k`),
            this.rows(sql `SELECT h.section, ${SUMS} FROM activity_hourly h WHERE h.bucket >= ${w.from} AND h.tenant_id = ${id} GROUP BY h.section`),
            this.rows(sql `SELECT h.app, ${SUMS} FROM activity_hourly h WHERE h.bucket >= ${w.from} AND h.tenant_id = ${id} GROUP BY h.app`),
            this
                .rows(sql `SELECT a.user_id, u.first_name, u.last_name, GROUP_CONCAT(DISTINCT a.app) AS apps,
          SUM(a.requests) AS requests, COUNT(DISTINCT a.day) AS days, MAX(a.last_seen_at) AS last_seen_at
        FROM activity_users_daily a LEFT JOIN users u ON u.id = a.user_id
        WHERE a.tenant_id = ${id} AND a.day >= ${w.fromDay}
        GROUP BY a.user_id, u.first_name, u.last_name ORDER BY requests DESC LIMIT 12`),
            this.issueSummaries(w, 'all', undefined, 8, id),
        ]);
        const [userCount] = await this.rows(sql `SELECT COUNT(DISTINCT user_id) AS n FROM activity_users_daily WHERE tenant_id = ${id} AND day >= ${w.fromDay}`);
        return {
            range,
            bucket: w.bucket,
            school: {
                id,
                name: String(school.name),
                code: String(school.code),
                city: school.city ?? null,
                status: String(school.status),
            },
            totals: { ...totalsOf(cur[0]), users: n(userCount?.n) },
            series: this.series(w, seriesRows),
            sections: sectionRows
                .map((r) => ({ section: String(r.section), ...totalsOf(r) }))
                .sort((a, b) => b.requests - a.requests),
            apps: appRows
                .map((r) => ({ app: String(r.app), ...totalsOf(r) }))
                .sort((a, b) => b.requests - a.requests),
            people: people.map((p) => ({
                user_id: String(p.user_id),
                name: [p.first_name, p.last_name].filter(Boolean).join(' ') || 'Unknown user',
                apps: String(p.apps ?? '')
                    .split(',')
                    .filter(Boolean),
                requests: n(p.requests),
                days: n(p.days),
                last_seen_at: iso(p.last_seen_at),
            })),
            issues,
        };
    }
    // ---------------------------------------------------------------- issues
    async issues(range, status, kind) {
        await this.fresh();
        const w = windowOf(range === '24h' ? '7d' : range);
        const [counts] = await this.rows(sql `SELECT
        SUM(CASE WHEN status = 'OPEN' AND kind <> 'REJECTED' THEN 1 ELSE 0 END) AS open_errors,
        SUM(CASE WHEN status = 'OPEN' AND kind = 'REJECTED' THEN 1 ELSE 0 END) AS open_rejected,
        SUM(CASE WHEN status = 'RESOLVED' THEN 1 ELSE 0 END) AS resolved,
        SUM(CASE WHEN first_seen_at >= ${w.from} THEN 1 ELSE 0 END) AS new_n
      FROM error_issues`);
        return {
            range,
            keys: w.keys,
            counts: {
                open_errors: n(counts?.open_errors),
                open_rejected: n(counts?.open_rejected),
                resolved: n(counts?.resolved),
                new: n(counts?.new_n),
            },
            issues: await this.issueSummaries(w, status, kind, 200),
        };
    }
    /** Issues with their counts in the window. `kind` undefined = errors and crashes (not rejections). */
    async issueSummaries(w, status, kind, limit = 50, tenantId) {
        const dayFrom = w.bucket === 'hour' ? w.fromDay : w.keys[0];
        const statusSql = status === 'all' ? sql `1=1` : sql `i.status = ${status === 'open' ? 'OPEN' : 'RESOLVED'}`;
        const kindSql = kind ? sql `i.kind = ${kind}` : tenantId ? sql `1=1` : sql `i.kind <> 'REJECTED'`;
        const tenantSql = tenantId ? sql `d.tenant_id = ${tenantId}` : sql `1=1`;
        const rows = await this
            .rows(sql `SELECT i.id, i.kind, i.source, i.title, i.code, i.place, i.section, i.status,
        i.occurrences, i.first_seen_at, i.last_seen_at, SUM(d.count) AS cnt,
        COUNT(DISTINCT CASE WHEN d.tenant_id <> '' THEN d.tenant_id END) AS schools
      FROM error_issues i JOIN error_issue_daily d ON d.issue_id = i.id
      WHERE d.day >= ${dayFrom} AND ${statusSql} AND ${kindSql} AND ${tenantSql}
      GROUP BY i.id, i.kind, i.source, i.title, i.code, i.place, i.section, i.status, i.occurrences, i.first_seen_at, i.last_seen_at
      ORDER BY (i.status = 'OPEN') DESC, cnt DESC, i.last_seen_at DESC LIMIT ${sql.raw(String(Math.floor(limit)))}`);
        if (!rows.length)
            return [];
        const ids = rows.map((r) => String(r.id));
        const idList = sql.join(ids.map((i) => sql `${i}`), sql `, `);
        const days = w.bucket === 'day' ? w.keys : windowOf('7d').keys;
        const [trend, lastSchool] = await Promise.all([
            this.rows(sql `SELECT issue_id, day, SUM(count) AS c FROM error_issue_daily
        WHERE issue_id IN (${idList}) AND day >= ${days[0]} ${tenantId ? sql `AND tenant_id = ${tenantId}` : sql ``}
        GROUP BY issue_id, day`),
            this
                .rows(sql `SELECT e.issue_id, t.name FROM error_events e JOIN tenants t ON t.id = e.tenant_id
        JOIN (SELECT issue_id, MAX(occurred_at) AS at FROM error_events WHERE issue_id IN (${idList}) AND tenant_id IS NOT NULL GROUP BY issue_id) x
          ON x.issue_id = e.issue_id AND x.at = e.occurred_at`),
        ]);
        const trendOf = new Map();
        for (const r of trend) {
            const m = trendOf.get(String(r.issue_id)) ?? new Map();
            m.set(dayStr(r.day), n(r.c));
            trendOf.set(String(r.issue_id), m);
        }
        const schoolOf = new Map(lastSchool.map((r) => [String(r.issue_id), String(r.name)]));
        return rows.map((r) => {
            const id = String(r.id);
            const tr = trendOf.get(id);
            return {
                id,
                kind: String(r.kind),
                source: String(r.source),
                title: String(r.title),
                code: r.code ?? null,
                place: r.place ?? null,
                section: r.section ?? null,
                status: String(r.status),
                occurrences: n(r.occurrences),
                count: n(r.cnt),
                schools: n(r.schools),
                last_school: schoolOf.get(id) ?? null,
                first_seen_at: iso(r.first_seen_at),
                last_seen_at: iso(r.last_seen_at),
                trend: days.map((d) => tr?.get(d) ?? 0),
            };
        });
    }
    async issue(id) {
        await this.fresh();
        const [issue] = await this.rows(sql `SELECT i.*, u.first_name AS rb_first, u.last_name AS rb_last
      FROM error_issues i LEFT JOIN users u ON u.id = i.resolved_by WHERE i.id = ${id}`);
        if (!issue)
            throw new NotFoundError('Issue');
        const w = windowOf('30d');
        const [trend, schools, events, users] = await Promise.all([
            this.rows(sql `SELECT day, SUM(count) AS c FROM error_issue_daily WHERE issue_id = ${id} AND day >= ${w.keys[0]} GROUP BY day`),
            this
                .rows(sql `SELECT d.tenant_id, t.name, SUM(d.count) AS c, MAX(d.day) AS last_day FROM error_issue_daily d
        LEFT JOIN tenants t ON t.id = d.tenant_id WHERE d.issue_id = ${id} GROUP BY d.tenant_id, t.name ORDER BY c DESC LIMIT 20`),
            this.rows(sql `SELECT e.*, t.name AS school_name, u.first_name, u.last_name FROM error_events e
        LEFT JOIN tenants t ON t.id = e.tenant_id LEFT JOIN users u ON u.id = e.user_id
        WHERE e.issue_id = ${id} ORDER BY e.occurred_at DESC LIMIT 25`),
            this.rows(sql `SELECT COUNT(DISTINCT user_id) AS n FROM error_events WHERE issue_id = ${id}`),
        ]);
        const tr = new Map(trend.map((r) => [dayStr(r.day), n(r.c)]));
        return {
            id,
            kind: String(issue.kind),
            source: String(issue.source),
            title: String(issue.title),
            code: issue.code ?? null,
            place: issue.place ?? null,
            section: issue.section ?? null,
            status: String(issue.status),
            occurrences: n(issue.occurrences),
            first_seen_at: iso(issue.first_seen_at),
            last_seen_at: iso(issue.last_seen_at),
            resolved_at: iso(issue.resolved_at),
            resolved_by: issue.rb_first
                ? [issue.rb_first, issue.rb_last].filter(Boolean).join(' ')
                : null,
            people_affected: n(users[0]?.n),
            trend: w.keys.map((k) => ({ day: k, count: tr.get(k) ?? 0 })),
            schools: schools.map((s) => ({
                id: s.tenant_id ? String(s.tenant_id) : null,
                name: s.tenant_id ? String(s.name ?? 'Deleted school') : 'Platform / signed out',
                count: n(s.c),
                last_day: dayStr(s.last_day),
            })),
            events: events.map((e) => ({
                id: String(e.id),
                occurred_at: iso(e.occurred_at),
                school: e.school_name ?? null,
                user: e.first_name ? [e.first_name, e.last_name].filter(Boolean).join(' ') : null,
                app: String(e.app),
                request_id: e.request_id ?? null,
                method: e.method ?? null,
                path: e.path ?? null,
                status: e.status == null ? null : n(e.status),
                message: String(e.message),
                stack: e.stack ?? null,
                context: typeof e.context === 'string' ? safeJson(e.context) : (e.context ?? null),
            })),
        };
    }
    async setStatus(id, status, userId) {
        const res = await this.deps.db
            .update(errorIssues)
            .set(status === 'RESOLVED'
            ? { status, resolvedAt: new Date(), resolvedBy: userId }
            : { status, resolvedAt: null, resolvedBy: null })
            .where(eq(errorIssues.id, id));
        if (!res[0].affectedRows)
            throw new NotFoundError('Issue');
        return { id, status };
    }
}
function safeJson(s) {
    try {
        return JSON.parse(s);
    }
    catch {
        return s;
    }
}
