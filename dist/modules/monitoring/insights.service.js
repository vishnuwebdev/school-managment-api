import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { NotFoundError } from '../../shared/errors.js';
import { RANGES } from './monitoring.service.js';
import { dbTime } from './sections.js';
/**
 * Monitoring insights: uptime and outages (with reasons), when the platform is busiest, and
 * which schools use far more than the others.
 */
export const PeaksQuery = z.object({
    range: z.enum(['24h', '7d', '30d', '90d']).default('30d'),
    school_id: z.string().uuid().optional(),
});
const n = (v) => Number(v ?? 0);
const iso = (v) => (v == null ? null : dbTime(v).toISOString());
const DAY = 86_400_000;
const IST = 330 * 60_000;
/** Heartbeat chart bucket per range (seconds). */
const SERVER_BUCKET = {
    '24h': 900,
    '7d': 3600,
    '30d': 14_400,
    '90d': 86_400,
};
/** "Uses a lot more" = at least this many times the other schools' average... */
const HIGH = 2;
const VERY_HIGH = 4;
/** ...and enough activity to matter. */
const MIN_REQUESTS = 100;
export class InsightsService {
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
    // ------------------------------------------------------------------ uptime
    async uptime(range) {
        const now = new Date();
        const span = RANGES[range] * DAY;
        const from = new Date(now.getTime() - span);
        const hourly = range === '24h';
        const [first] = await this.rows(sql `SELECT MIN(at) AS at FROM system_heartbeats`);
        const trackedFrom = first?.at ? dbTime(first.at) : null;
        const [outages, starts, current, series] = await Promise.all([
            this.rows(sql `SELECT * FROM system_outages WHERE ended_at > ${from} ORDER BY started_at DESC LIMIT 200`),
            this.rows(sql `SELECT at, version, host FROM system_events WHERE kind = 'STARTED' AND at > ${from} ORDER BY at DESC LIMIT 200`),
            this
                .rows(sql `SELECT h.*, (SELECT MAX(e.at) FROM system_events e WHERE e.instance_id = h.instance_id AND e.kind = 'STARTED') AS up_since
        FROM system_heartbeats h ORDER BY h.at DESC LIMIT 1`),
            this
                .rows(sql `SELECT FLOOR(TIMESTAMPDIFF(SECOND, '1970-01-01 00:00:00', at) / ${SERVER_BUCKET[range]}) AS b,
          ROUND(AVG(rss_mb)) AS rss, MAX(rss_mb) AS rss_max, ROUND(AVG(cpu_pct)) AS cpu, MAX(cpu_pct) AS cpu_max,
          ROUND(AVG(lag_ms)) AS lag_avg, MAX(lag_ms) AS lag_max, SUM(requests) AS requests, SUM(errors) AS errors
        FROM system_heartbeats WHERE at >= ${from} GROUP BY b ORDER BY b`),
        ]);
        const incidents = outages.map((o) => this.outageItem(o));
        // Down time inside the window (overlaps clipped, server and database outages merged).
        const spans = incidents
            .map((o) => [
            Math.max(Date.parse(o.started_at), from.getTime()),
            Math.min(Date.parse(o.ended_at), now.getTime()),
        ])
            .filter(([a, b]) => b > a)
            .sort((a, b) => a[0] - b[0]);
        const merged = [];
        for (const s of spans) {
            const last = merged[merged.length - 1];
            if (last && s[0] <= last[1])
                last[1] = Math.max(last[1], s[1]);
            else
                merged.push([...s]);
        }
        const downMs = merged.reduce((t, [a, b]) => t + (b - a), 0);
        const trackedStart = trackedFrom
            ? Math.max(trackedFrom.getTime(), from.getTime())
            : now.getTime();
        const trackedMs = Math.max(0, now.getTime() - trackedStart);
        // Bars: one per hour (24h) or per India day.
        const bars = [];
        const count = hourly ? 24 : RANGES[range];
        for (let i = count - 1; i >= 0; i--) {
            let a;
            let b;
            let key;
            if (hourly) {
                b = Math.floor(now.getTime() / 3_600_000) * 3_600_000 + 3_600_000 - i * 3_600_000;
                a = b - 3_600_000;
                key = new Date(a).toISOString();
            }
            else {
                const todayIst = new Date(now.getTime() + IST).toISOString().slice(0, 10);
                a = Date.parse(`${todayIst}T00:00:00Z`) - IST - i * DAY;
                b = a + DAY;
                key = new Date(a + IST).toISOString().slice(0, 10);
            }
            let down = 0;
            let inc = 0;
            for (const [s, e] of merged) {
                const o = Math.min(e, b) - Math.max(s, a);
                if (o > 0)
                    down += o;
            }
            for (const o of incidents)
                if (Date.parse(o.started_at) >= a && Date.parse(o.started_at) < b)
                    inc++;
            bars.push({
                t: key,
                tracked: !!trackedFrom && b > trackedFrom.getTime(),
                downtime_ms: down,
                incidents: inc,
            });
        }
        const cur = current[0];
        const lastBeat = cur ? dbTime(cur.at) : null;
        return {
            range,
            tracked_from: trackedFrom?.toISOString() ?? null,
            uptime_pct: trackedMs > 0 ? Math.max(0, 1 - downMs / trackedMs) : null,
            downtime_ms: downMs,
            incidents_count: incidents.length,
            restarts: starts.map((s) => ({
                at: iso(s.at),
                version: s.version ?? null,
            })),
            current: cur
                ? {
                    status: lastBeat && now.getTime() - lastBeat.getTime() < 90_000 ? 'up' : 'unknown',
                    last_heartbeat_at: lastBeat.toISOString(),
                    up_since: iso(cur.up_since),
                    version: cur.version ?? null,
                    rss_mb: n(cur.rss_mb),
                    heap_mb: n(cur.heap_mb),
                    cpu_pct: n(cur.cpu_pct),
                    lag_ms: n(cur.lag_ms),
                }
                : null,
            bars,
            bucket_seconds: SERVER_BUCKET[range],
            server: series.map((r) => ({
                t: new Date(n(r.b) * SERVER_BUCKET[range] * 1000).toISOString(),
                rss_mb: n(r.rss),
                rss_max_mb: n(r.rss_max),
                cpu_pct: n(r.cpu),
                cpu_max_pct: n(r.cpu_max),
                lag_ms: n(r.lag_avg),
                lag_max_ms: n(r.lag_max),
                requests: n(r.requests),
                errors: n(r.errors),
            })),
            incidents,
        };
    }
    outageItem(o) {
        return {
            id: String(o.id),
            kind: String(o.kind),
            reason_kind: String(o.reason_kind),
            reason: String(o.reason),
            started_at: iso(o.started_at),
            ended_at: iso(o.ended_at),
            duration_ms: n(o.duration_ms),
            version_before: o.version_before ?? null,
            version_after: o.version_after ?? null,
            last_rss_mb: o.last_rss_mb == null ? null : n(o.last_rss_mb),
            last_lag_ms: o.last_lag_ms == null ? null : n(o.last_lag_ms),
        };
    }
    /** One outage: the reason in full, the server just before, and what was failing just before. */
    async outage(id) {
        await this.recorder?.flush();
        const [o] = await this.rows(sql `SELECT * FROM system_outages WHERE id = ${id}`);
        if (!o)
            throw new NotFoundError('Outage');
        const start = dbTime(o.started_at);
        const end = dbTime(o.ended_at);
        const before = new Date(start.getTime() - 30 * 60_000);
        const recent = new Date(start.getTime() - 10 * 60_000);
        const [beats, failures, activity] = await Promise.all([
            this.rows(sql `SELECT at, rss_mb, cpu_pct, lag_ms, requests, errors FROM system_heartbeats
        WHERE at BETWEEN ${before} AND ${start} ORDER BY at`),
            this
                .rows(sql `SELECT l.id, l.at, l.method, l.path, l.status, l.kind, l.error_message, t.name AS school
        FROM request_logs l LEFT JOIN tenants t ON t.id = l.tenant_id
        WHERE l.at BETWEEN ${recent} AND ${end} AND (l.status >= 500 OR l.kind <> 'REQUEST')
        ORDER BY l.at DESC LIMIT 30`),
            this.rows(sql `SELECT COUNT(*) AS n, SUM(CASE WHEN status >= 500 THEN 1 ELSE 0 END) AS errors
        FROM request_logs WHERE at BETWEEN ${recent} AND ${start}`),
        ]);
        return {
            ...this.outageItem(o),
            detail: o.detail ?? null,
            before: beats.map((b) => ({
                at: iso(b.at),
                rss_mb: n(b.rss_mb),
                cpu_pct: n(b.cpu_pct),
                lag_ms: n(b.lag_ms),
                requests: n(b.requests),
                errors: n(b.errors),
            })),
            requests_before: n(activity[0]?.n),
            errors_before: n(activity[0]?.errors),
            failures: failures.map((f) => ({
                id: String(f.id),
                at: iso(f.at),
                method: String(f.method),
                path: String(f.path),
                status: f.status == null ? null : n(f.status),
                kind: String(f.kind),
                error_message: f.error_message ?? null,
                school: f.school ?? null,
            })),
        };
    }
    // ------------------------------------------------------------------ peaks
    /** Requests by weekday × hour (India time), busiest hours, and the shape of a day and week. */
    async peaks(range, schoolId) {
        await this.recorder?.flush();
        const days = Math.max(7, RANGES[range]);
        const from = new Date(Date.now() - days * DAY);
        const school = schoolId ? sql `AND h.tenant_id = ${schoolId}` : sql ``;
        const local = sql `DATE_ADD(h.bucket, INTERVAL 330 MINUTE)`;
        const [cells, top] = await Promise.all([
            this
                .rows(sql `SELECT DAYOFWEEK(${local}) AS dow, HOUR(${local}) AS hr, SUM(h.requests) AS requests,
          SUM(h.errors) + SUM(h.crashes) AS problems, SUM(h.total_ms) AS server_ms
        FROM activity_hourly h WHERE h.bucket >= ${from} ${school} GROUP BY dow, hr`),
            this
                .rows(sql `SELECT h.bucket, SUM(h.requests) AS requests, SUM(h.errors) + SUM(h.crashes) AS problems,
          COUNT(DISTINCT CASE WHEN h.tenant_id <> '' THEN h.tenant_id END) AS schools
        FROM activity_hourly h WHERE h.bucket >= ${from} ${school}
        GROUP BY h.bucket ORDER BY requests DESC LIMIT 6`),
        ]);
        const weeks = days / 7;
        // Monday first: MySQL DAYOFWEEK is 1 = Sunday … 7 = Saturday.
        const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ requests: 0, problems: 0, server_ms: 0 })));
        for (const c of cells) {
            const d = (n(c.dow) + 5) % 7;
            const cell = grid[d][n(c.hr)];
            cell.requests = n(c.requests);
            cell.problems = n(c.problems);
            cell.server_ms = n(c.server_ms);
        }
        const byHour = Array.from({ length: 24 }, (_, h) => grid.reduce((t, row) => t + row[h].requests, 0));
        const byDay = grid.map((row) => row.reduce((t, c) => t + c.requests, 0));
        const peakHour = byHour.indexOf(Math.max(...byHour));
        const peakDay = byDay.indexOf(Math.max(...byDay));
        const total = byHour.reduce((a, b) => a + b, 0);
        return {
            range,
            days,
            weeks,
            total,
            /** grid[day][hour], Monday = 0; values are totals over the period. */
            grid: grid.map((row) => row.map((c) => ({
                requests: c.requests,
                problems: c.problems,
                avg_ms: c.requests ? Math.round(c.server_ms / c.requests) : 0,
            }))),
            by_hour: byHour,
            by_day: byDay,
            peak_hour: total ? peakHour : null,
            peak_day: total ? peakDay : null,
            busiest: top.map((t) => ({
                at: iso(t.bucket),
                requests: n(t.requests),
                problems: n(t.problems),
                schools: n(t.schools),
            })),
        };
    }
    // ------------------------------------------------------------------ load
    /** Each school against the others: requests, server time and storage, flagged when far above. */
    async load(range) {
        await this.recorder?.flush();
        const from = new Date(Date.now() - RANGES[range] * DAY);
        const [schools, traffic, users, storage] = await Promise.all([
            this.rows(sql `SELECT id, name, code, city FROM tenants WHERE status <> 'ARCHIVED'`),
            this
                .rows(sql `SELECT tenant_id, SUM(requests) AS requests, SUM(total_ms) AS server_ms, SUM(errors) + SUM(crashes) AS problems
        FROM activity_hourly WHERE bucket >= ${from} AND tenant_id <> '' GROUP BY tenant_id`),
            this.rows(sql `SELECT tenant_id, COUNT(DISTINCT user_id) AS n FROM activity_users_daily
        WHERE day >= ${new Date(from.getTime() + IST).toISOString().slice(0, 10)} AND tenant_id <> '' GROUP BY tenant_id`),
            this.rows(sql `SELECT tenant_id, SUM(size_bytes) AS bytes FROM files GROUP BY tenant_id`),
        ]);
        const t = new Map(traffic.map((r) => [String(r.tenant_id), r]));
        const u = new Map(users.map((r) => [String(r.tenant_id), n(r.n)]));
        const s = new Map(storage.map((r) => [String(r.tenant_id), n(r.bytes)]));
        const list = schools.map((x) => {
            const id = String(x.id);
            const r = t.get(id);
            return {
                id,
                name: String(x.name),
                code: String(x.code),
                city: x.city ?? null,
                requests: n(r?.requests),
                server_ms: n(r?.server_ms),
                problems: n(r?.problems),
                users: u.get(id) ?? 0,
                storage_bytes: s.get(id) ?? 0,
            };
        });
        const sum = (k) => list.reduce((a, b) => a + b[k], 0);
        const active = (k) => list.filter((x) => x[k] > 0);
        /** Average of the OTHER schools that use this at all, so one big school can't hide itself. */
        const ratio = (x, k) => {
            const others = active(k).filter((o) => o.id !== x.id);
            if (others.length === 0 || x[k] === 0)
                return null;
            const avg = others.reduce((a, b) => a + b[k], 0) / others.length;
            return avg > 0 ? x[k] / avg : null;
        };
        const totals = {
            requests: sum('requests'),
            server_ms: sum('server_ms'),
            storage_bytes: sum('storage_bytes'),
        };
        const out = list.map((x) => {
            const ratios = {
                requests: ratio(x, 'requests'),
                server: ratio(x, 'server_ms'),
                storage: ratio(x, 'storage_bytes'),
            };
            const busy = x.requests >= MIN_REQUESTS;
            const reasons = [];
            const label = (r) => `${r >= 10 ? Math.round(r) : r.toFixed(1)}×`;
            if (busy && ratios.server != null && ratios.server >= HIGH)
                reasons.push(`${label(ratios.server)} the server time of the other schools`);
            if (busy && ratios.requests != null && ratios.requests >= HIGH)
                reasons.push(`${label(ratios.requests)} the requests of the other schools`);
            if (ratios.storage != null && ratios.storage >= HIGH && x.storage_bytes >= 50 * 1024 * 1024)
                reasons.push(`${label(ratios.storage)} the file storage of the other schools`);
            const top = Math.max(busy ? (ratios.server ?? 0) : 0, busy ? (ratios.requests ?? 0) : 0, x.storage_bytes >= 50 * 1024 * 1024 ? (ratios.storage ?? 0) : 0);
            return {
                ...x,
                share: {
                    requests: totals.requests ? x.requests / totals.requests : 0,
                    server: totals.server_ms ? x.server_ms / totals.server_ms : 0,
                    storage: totals.storage_bytes ? x.storage_bytes / totals.storage_bytes : 0,
                },
                ratios,
                score: top,
                level: top >= VERY_HIGH ? 'very_high' : top >= HIGH ? 'high' : 'normal',
                reasons,
            };
        });
        out.sort((a, b) => b.score - a.score || b.server_ms - a.server_ms);
        const avg = (k) => {
            const a = active(k);
            return a.length ? a.reduce((p, c) => p + c[k], 0) / a.length : 0;
        };
        return {
            range,
            totals,
            averages: {
                requests: avg('requests'),
                server_ms: avg('server_ms'),
                storage_bytes: avg('storage_bytes'),
            },
            flagged: out.filter((x) => x.level !== 'normal').length,
            schools: out,
        };
    }
}
