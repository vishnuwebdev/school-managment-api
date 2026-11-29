import { createHash } from 'node:crypto';
import { and, eq, lt, sql } from 'drizzle-orm';
import { activityHourly, activityUsersDaily, errorEvents, errorIssueDaily, errorIssues, requestLogs, systemEvents, systemHeartbeats, systemOutages, } from '../../db/schema/index.js';
import { AppError } from '../../shared/errors.js';
import { appOf, sectionOf } from './sections.js';
/**
 * Records traffic and errors for the Monitoring page. Everything is counted in memory and
 * written in batches (every 15 s), so a request never waits for monitoring and a monitoring
 * failure never breaks a request.
 */
const FLUSH_MS = 15_000;
const CLEANUP_MS = 6 * 60 * 60 * 1000;
const SLOW_MS = 2_000;
/** Detailed samples stored per issue per hour; every occurrence is still counted. */
const SAMPLES_PER_HOUR = 5;
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 86_400_000;
export const RETENTION = {
    hourlyDays: 90,
    usersDays: 400,
    issueDays: 90,
    eventDays: 30,
    /** Request log: successful calls, and failures / crash reports. */
    logOkDays: 14,
    logFailedDays: 30,
    heartbeatDays: 30,
    systemDays: 400,
};
/** If the database is unreachable, keep at most this many log rows waiting in memory. */
const MAX_PENDING_LOGS = 20_000;
/** India date (YYYY-MM-DD) of a moment. */
export const istDay = (d) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
const hourOf = (d) => new Date(Math.floor(d.getTime() / 3_600_000) * 3_600_000);
/** Ids and numbers vary per occurrence; strip them so the same problem groups together. */
export function normalise(text) {
    return text
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
        .replace(/\b\d+(\.\d+)?\b/g, '#')
        .replace(/\s+/g, ' ')
        .trim();
}
const cut = (s, n) => s == null ? null : s.length > n ? s.slice(0, n) : s;
/** 401 is a normal "sign in again"; it isn't a failed action. */
const IGNORED_STATUS = new Set([401]);
export class MonitoringRecorder {
    deps;
    hourly = new Map();
    users = new Map();
    issues = new Map();
    issueDaily = new Map();
    events = [];
    logs = [];
    /** Since the last heartbeat (see takeCounts). */
    beatRequests = 0;
    beatErrors = 0;
    samples = new Map();
    sampleHour = 0;
    timers = [];
    flushing = null;
    warned = false;
    constructor(deps) {
        this.deps = deps;
    }
    start() {
        this.timers.push(setInterval(() => void this.flush(), FLUSH_MS).unref());
        this.timers.push(setInterval(() => void this.cleanup(), CLEANUP_MS).unref());
        setTimeout(() => void this.cleanup(), 60_000).unref();
        return this;
    }
    async stop() {
        for (const t of this.timers)
            clearInterval(t);
        this.timers = [];
        await this.flush();
    }
    /** Express middleware: times every /api/v1 request and records it when the response ends. */
    middleware() {
        return (req, res, next) => {
            if (!req.originalUrl.startsWith('/api/v1/') || req.method === 'OPTIONS')
                return next();
            const started = process.hrtime.bigint();
            res.on('finish', () => {
                try {
                    const ms = Number((process.hrtime.bigint() - started) / 1000000n);
                    this.onFinish(req, res, ms);
                }
                catch (err) {
                    this.warn(err);
                }
            });
            next();
        };
    }
    onFinish(req, res, ms) {
        const route = req.ctx?.meta.route;
        if (route === '/telemetry/errors')
            return; // the apps' own reports aren't traffic
        const place = route ?? '(no route)';
        const now = new Date();
        const principal = req.ctx?.principal;
        // Platform staff working inside a school count as platform use, not the school's own.
        const tenantId = principal?.actorType === 'PLATFORM_USER' ? '' : (req.ctx?.tenant?.tenantId ?? '');
        const app = appOf(place, req.header('x-client-app'), req.ctx?.meta.userAgent ?? null);
        const section = route ? sectionOf(route) : 'Other';
        const status = res.statusCode;
        const key = [hourOf(now).getTime(), tenantId, app, section].join('|');
        const c = this.hourly.get(key) ?? {
            requests: 0,
            failed: 0,
            errors: 0,
            crashes: 0,
            totalMs: 0,
            slow: 0,
        };
        c.requests++;
        c.totalMs += ms;
        this.beatRequests++;
        if (status >= 500)
            this.beatErrors++;
        if (ms >= SLOW_MS)
            c.slow++;
        if (status >= 500)
            c.errors++;
        else if (status >= 400 && !IGNORED_STATUS.has(status))
            c.failed++;
        this.hourly.set(key, c);
        if (principal) {
            const ukey = [istDay(now), tenantId, principal.userId, app].join('|');
            const u = this.users.get(ukey) ?? { requests: 0, last: now };
            u.requests++;
            u.last = now;
            this.users.set(ukey, u);
        }
        const failed = status >= 400 && !IGNORED_STATUS.has(status);
        const err = res.locals.monitorError;
        const issueId = failed
            ? this.captureFailure(req, res, { now, principal, tenantId, app, section, place, status })
            : null;
        const e = err instanceof Error ? err : null;
        const fullQuery = req.originalUrl.includes('?')
            ? req.originalUrl.slice(req.originalUrl.indexOf('?') + 1)
            : '';
        this.pushLog({
            at: new Date(now.getTime() - ms),
            kind: 'REQUEST',
            tenantId: req.ctx?.tenant?.tenantId ?? null,
            userId: principal?.userId ?? null,
            actor: !principal
                ? 'anonymous'
                : principal.actorType === 'PLATFORM_USER'
                    ? 'platform'
                    : 'school',
            app,
            section,
            method: req.method,
            route: route ?? null,
            path: cut(req.originalUrl.split('?')[0] ?? req.originalUrl, 500) ?? '',
            query: fullQuery ? cut(redactQuery(fullQuery), 1000) : null,
            status,
            durationMs: ms,
            requestId: req.ctx?.meta.requestId ?? null,
            ip: cut(req.ctx?.meta.ip, 45),
            userAgent: cut(req.ctx?.meta.userAgent, 300),
            appVersion: cut(req.header('x-client-version') ?? null, 40),
            errorCode: status >= 400
                ? cut(res.locals.monitorCode ?? (err instanceof AppError ? err.code : null), 64)
                : null,
            errorMessage: status >= 400
                ? cut(status >= 500 && e && !(e instanceof AppError)
                    ? `${e.name}: ${e.message}`
                    : (res.locals.monitorMessage ?? null), 1000)
                : null,
            errorDetail: status >= 500 ? cut(e?.stack ?? null, 8000) : null,
            issueId,
            body: status >= 400 && req.method !== 'GET' ? bodyForLog(req) : null,
        });
    }
    /** Group a failed call into a problem; returns the problem's id. */
    captureFailure(req, res, f) {
        const { now, principal, tenantId, app, section, place, status } = f;
        const err = res.locals.monitorError;
        const code = res.locals.monitorCode ?? (err instanceof AppError ? err.code : null);
        const common = {
            source: 'api',
            code,
            place: `${req.method} ${place}`,
            section,
            at: now,
            tenantId: tenantId || null,
            userId: principal?.userId ?? null,
            app,
            requestId: req.ctx?.meta.requestId ?? null,
            method: req.method,
            path: req.originalUrl.split('?')[0] ?? null,
            status,
            context: {
                user_agent: cut(req.ctx?.meta.userAgent, 300),
                app_version: cut(req.header('x-client-version') ?? null, 40),
                acting_in_school: principal?.actorType === 'PLATFORM_USER'
                    ? (req.ctx?.tenant?.tenantId ?? null)
                    : undefined,
                details: res.locals.monitorDetails ?? undefined,
            },
        };
        if (status >= 500) {
            const e = err instanceof Error ? err : null;
            const message = e
                ? `${e.name}: ${e.message}`
                : (res.locals.monitorMessage ?? `HTTP ${status}`);
            return this.capture({
                ...common,
                kind: 'SERVER_ERROR',
                title: message.split('\n')[0] ?? message,
                message,
                stack: e?.stack ?? null,
            });
        }
        const message = res.locals.monitorMessage ?? `HTTP ${status}`;
        return this.capture({ ...common, kind: 'REJECTED', title: message, message });
    }
    pushLog(row) {
        if (this.logs.length >= MAX_PENDING_LOGS)
            this.logs.shift();
        this.logs.push(row);
    }
    /** Count one occurrence of a problem (API failure, app crash, network failure). */
    capture(input) {
        const at = input.at ?? new Date();
        // Rejections group by code and place (messages carry names and values); the rest by message.
        const what = input.kind === 'REJECTED' ? (input.code ?? input.title) : normalise(input.title);
        const fp = createHash('sha1')
            .update([input.kind, input.source, input.place ?? '', what].join('|'))
            .digest('hex');
        const issue = this.issues.get(fp);
        if (issue) {
            issue.count++;
            issue.last = at;
        }
        else
            this.issues.set(fp, { input, count: 1, first: at, last: at });
        if (input.kind === 'CRASH' || input.kind === 'NETWORK') {
            const app = input.app === 'api' ? 'other' : input.app;
            const key = [hourOf(at).getTime(), input.tenantId ?? '', app, input.section ?? 'Other'].join('|');
            const c = this.hourly.get(key) ?? {
                requests: 0,
                failed: 0,
                errors: 0,
                crashes: 0,
                totalMs: 0,
                slow: 0,
            };
            c.crashes++;
            this.hourly.set(key, c);
            const ctx = input.context ?? {};
            this.pushLog({
                at,
                kind: input.kind,
                tenantId: input.tenantId ?? null,
                userId: input.userId ?? null,
                actor: input.userId ? (input.tenantId ? 'school' : 'platform') : 'anonymous',
                app,
                section: cut(input.section ?? null, 32),
                method: cut(input.method ?? 'APP', 8) ?? 'APP',
                route: cut(input.place ?? null, 200),
                path: cut(input.path ?? (typeof ctx.screen === 'string' ? ctx.screen : null) ?? '(app)', 500) ??
                    '(app)',
                status: null,
                requestId: cut(input.requestId, 64),
                userAgent: cut(typeof ctx.user_agent === 'string' ? ctx.user_agent : null, 300),
                appVersion: cut(typeof ctx.app_version === 'string' ? ctx.app_version : null, 40),
                errorCode: input.kind,
                errorMessage: cut(input.message, 1000),
                errorDetail: cut(input.stack, 8000),
                issueId: fp,
                body: (() => {
                    const rest = { ...ctx };
                    delete rest.user_agent;
                    delete rest.app_version;
                    return Object.keys(rest).length ? clean(rest) : null;
                })(),
            });
        }
        const dkey = [fp, istDay(at), input.tenantId ?? ''].join('|');
        this.issueDaily.set(dkey, (this.issueDaily.get(dkey) ?? 0) + 1);
        const hour = hourOf(at).getTime();
        if (hour !== this.sampleHour) {
            this.samples.clear();
            this.sampleHour = hour;
        }
        const taken = this.samples.get(fp) ?? 0;
        if (taken < SAMPLES_PER_HOUR) {
            this.samples.set(fp, taken + 1);
            this.events.push({
                issueId: fp,
                occurredAt: at,
                tenantId: input.tenantId ?? null,
                userId: input.userId ?? null,
                app: input.app,
                requestId: cut(input.requestId, 64),
                method: cut(input.method, 8),
                path: cut(input.path, 300),
                status: input.status ?? null,
                message: cut(input.message, 1000) ?? '',
                stack: cut(input.stack, 8000),
                context: input.context ? clean(input.context) : null,
            });
        }
        return fp;
    }
    /** Requests and server errors since the last call (for the server heartbeat). */
    takeCounts() {
        const out = { requests: this.beatRequests, errors: this.beatErrors };
        this.beatRequests = 0;
        this.beatErrors = 0;
        return out;
    }
    /** Write everything counted so far. Safe to call at any time. */
    flush() {
        if (this.flushing)
            return this.flushing;
        this.flushing = this.write()
            .catch((err) => this.warn(err))
            .finally(() => {
            this.flushing = null;
        });
        return this.flushing;
    }
    async write() {
        const hourly = this.hourly;
        const users = this.users;
        const issues = this.issues;
        const issueDaily = this.issueDaily;
        const events = this.events;
        const logs = this.logs;
        this.logs = [];
        this.hourly = new Map();
        this.users = new Map();
        this.issues = new Map();
        this.issueDaily = new Map();
        this.events = [];
        const db = this.deps.db;
        const add = (col) => sql.raw(`\`${col}\` + VALUES(\`${col}\`)`);
        if (hourly.size) {
            const rows = [...hourly].map(([k, c]) => {
                const [bucket, tenantId, app, section] = k.split('|');
                return { bucket: new Date(Number(bucket)), tenantId, app, section, ...c };
            });
            for (const part of chunks(rows, 500))
                await db
                    .insert(activityHourly)
                    .values(part)
                    .onDuplicateKeyUpdate({
                    set: {
                        requests: add('requests'),
                        failed: add('failed'),
                        errors: add('errors'),
                        crashes: add('crashes'),
                        totalMs: add('total_ms'),
                        slow: add('slow'),
                    },
                });
        }
        if (users.size) {
            const rows = [...users].map(([k, u]) => {
                const [day, tenantId, userId, app] = k.split('|');
                return { day, tenantId, userId, app, requests: u.requests, lastSeenAt: u.last };
            });
            for (const part of chunks(rows, 500))
                await db
                    .insert(activityUsersDaily)
                    .values(part)
                    .onDuplicateKeyUpdate({
                    set: {
                        requests: add('requests'),
                        lastSeenAt: sql.raw('GREATEST(`last_seen_at`, VALUES(`last_seen_at`))'),
                    },
                });
        }
        if (issues.size) {
            const rows = [...issues].map(([id, i]) => ({
                id,
                kind: i.input.kind,
                source: i.input.source,
                title: cut(i.input.title, 300) || '(no message)',
                code: cut(i.input.code ?? null, 64),
                place: cut(i.input.place ?? null, 200),
                section: cut(i.input.section ?? null, 32),
                occurrences: i.count,
                firstSeenAt: i.first,
                lastSeenAt: i.last,
            }));
            for (const part of chunks(rows, 200))
                await db
                    .insert(errorIssues)
                    .values(part)
                    .onDuplicateKeyUpdate({
                    set: {
                        occurrences: add('occurrences'),
                        lastSeenAt: sql.raw('GREATEST(`last_seen_at`, VALUES(`last_seen_at`))'),
                        // It happened again after being marked fixed: open it again.
                        status: sql.raw(`'OPEN'`),
                        resolvedAt: sql.raw('NULL'),
                        resolvedBy: sql.raw('NULL'),
                    },
                });
        }
        if (issueDaily.size) {
            const rows = [...issueDaily].map(([k, count]) => {
                const [issueId, day, tenantId] = k.split('|');
                return { issueId, day, tenantId, count };
            });
            for (const part of chunks(rows, 500))
                await db
                    .insert(errorIssueDaily)
                    .values(part)
                    .onDuplicateKeyUpdate({ set: { count: add('count') } });
        }
        for (const part of chunks(events, 100))
            await db.insert(errorEvents).values(part);
        for (const part of chunks(logs, 500))
            await db.insert(requestLogs).values(part);
    }
    /** Drop old detail so the tables stay small. */
    async cleanup() {
        try {
            const now = Date.now();
            const before = (days) => new Date(now - days * DAY_MS);
            const db = this.deps.db;
            await db
                .delete(activityHourly)
                .where(lt(activityHourly.bucket, before(RETENTION.hourlyDays)));
            await db
                .delete(activityUsersDaily)
                .where(lt(activityUsersDaily.day, istDay(before(RETENTION.usersDays))));
            await db
                .delete(errorIssueDaily)
                .where(lt(errorIssueDaily.day, istDay(before(RETENTION.issueDays))));
            await db.delete(errorEvents).where(lt(errorEvents.occurredAt, before(RETENTION.eventDays)));
            await db
                .delete(requestLogs)
                .where(and(lt(requestLogs.at, before(RETENTION.logOkDays)), eq(requestLogs.kind, 'REQUEST'), lt(requestLogs.status, 400)));
            await db.delete(requestLogs).where(lt(requestLogs.at, before(RETENTION.logFailedDays)));
            await db
                .delete(systemHeartbeats)
                .where(lt(systemHeartbeats.at, before(RETENTION.heartbeatDays)));
            await db.delete(systemEvents).where(lt(systemEvents.at, before(RETENTION.systemDays)));
            await db
                .delete(systemOutages)
                .where(lt(systemOutages.startedAt, before(RETENTION.systemDays)));
            await db
                .delete(errorIssues)
                .where(and(eq(errorIssues.status, 'RESOLVED'), lt(errorIssues.lastSeenAt, before(RETENTION.issueDays))));
        }
        catch (err) {
            this.warn(err);
        }
    }
    warn(err) {
        // Usually the tables don't exist yet (migration not run). Say it once, not every 15 s.
        if (this.warned)
            return;
        this.warned = true;
        this.deps.log.warn({ err }, 'Monitoring could not save data (run npm run db:migrate?)');
        setTimeout(() => (this.warned = false), 10 * 60_000).unref();
    }
}
function chunks(rows, size) {
    const out = [];
    for (let i = 0; i < rows.length; i += size)
        out.push(rows.slice(i, i + size));
    return out;
}
/** Drop undefined values and cap the size of what the apps send. */
function clean(ctx) {
    const json = JSON.stringify(ctx, (_k, v) => (v === undefined ? undefined : v));
    if (!json || json === '{}')
        return null;
    return json.length > 4000
        ? { truncated: json.slice(0, 4000) }
        : JSON.parse(json);
}
/** Never store secrets: passwords, tokens, PINs, OTPs and the like. */
const SECRET_KEY = /pass|token|secret|pin\b|^pin|otp|authorization|cookie|api_?key/i;
function redact(v, depth = 0) {
    if (v == null || typeof v === 'number' || typeof v === 'boolean')
        return v;
    if (typeof v === 'string')
        return v.length > 300 ? `${v.slice(0, 300)}…` : v;
    if (depth > 4)
        return '…';
    if (Array.isArray(v)) {
        const out = v.slice(0, 20).map((x) => redact(x, depth + 1));
        if (v.length > 20)
            out.push(`… ${v.length - 20} more`);
        return out;
    }
    if (typeof v === 'object') {
        const out = {};
        for (const [k, x] of Object.entries(v).slice(0, 60))
            out[k] = SECRET_KEY.test(k) ? '[hidden]' : redact(x, depth + 1);
        return out;
    }
    return String(v);
}
function redactQuery(q) {
    const params = new URLSearchParams(q);
    for (const k of [...params.keys()])
        if (SECRET_KEY.test(k))
            params.set(k, '[hidden]');
    return decodeURIComponent(params.toString());
}
/** What a failed write sent, for debugging (JSON only; uploads are described, not stored). */
function bodyForLog(req) {
    const b = req.body;
    if (b == null)
        return null;
    if (Buffer.isBuffer(b))
        return { file: `${b.length} bytes`, type: req.header('content-type') ?? null };
    if (typeof b !== 'object' || Object.keys(b).length === 0)
        return null;
    const json = JSON.stringify(redact(b));
    return json.length > 6000 ? { truncated: json.slice(0, 6000) } : JSON.parse(json);
}
