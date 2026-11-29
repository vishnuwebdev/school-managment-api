import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { memberships } from '../../db/schema/index.js';
import { defineRoute } from '../../http/route.js';
import { AppError } from '../../shared/errors.js';
import { PeaksQuery } from './insights.service.js';
import { LogsQuery, PeopleQuery } from './logs.service.js';
import { IssuesQuery, RangeQuery } from './monitoring.service.js';
import { sectionOf } from './sections.js';
const TAG = ['Platform · Monitoring'];
const SchoolParams = z.object({ id: z.string().uuid() });
const IssueParams = z.object({ id: z.string().regex(/^[0-9a-f]{40}$/) });
/** Super Admin: traffic per school and section, and what is failing. */
export function platformMonitoringRoutes(svc, logs, insights) {
    return [
        defineRoute({
            method: 'get',
            path: '/platform/monitoring/uptime',
            summary: 'Uptime: % up, each outage with its reason (new version, stopped, crashed, database, unknown), restarts, server memory / CPU / delay over time.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            query: RangeQuery,
            handler: async ({ query }) => ({ data: await insights.uptime(query.range) }),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/monitoring/uptime/:id',
            summary: 'One outage: the reason in full, the server just before it, and the failed requests just before.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            params: z.object({ id: z.string().uuid() }),
            handler: async ({ params }) => ({ data: await insights.outage(params.id) }),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/monitoring/peaks',
            summary: 'When the platform is busiest: requests by weekday × hour (India time), by hour, by day, and the busiest hours.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            query: PeaksQuery,
            handler: async ({ query }) => ({ data: await insights.peaks(query.range, query.school_id) }),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/monitoring/load',
            summary: "Each school against the others (requests, server time, file storage); flagged when it uses 2× or more of the other schools' average.",
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            query: RangeQuery,
            handler: async ({ query }) => ({ data: await insights.load(query.range) }),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/monitoring/requests',
            summary: 'The request log: every API call and app crash report, newest first, with who, which school, status and error. ' +
                'Filters: time, school, person, request id, problem, app, method, status, text. Paged with next_cursor.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            query: LogsQuery,
            handler: async ({ query }) => ({ data: await logs.list(query) }),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/monitoring/requests/:id',
            summary: 'One log entry in full (query, body of a failed write with secrets hidden, error and stack) and what the same person did 15 minutes either side.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            params: z.object({ id: z.string().uuid() }),
            handler: async ({ params }) => ({ data: await logs.get(params.id) }),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/monitoring/people',
            summary: 'Find people by name, email or mobile number to filter the request log.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            query: PeopleQuery,
            handler: async ({ query }) => ({ data: await logs.people(query.q) }),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/monitoring/overview',
            summary: 'Health, traffic, active users and schools, sections and apps, and issues that need attention.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            query: RangeQuery,
            handler: async ({ query }) => ({ data: await svc.overview(query.range) }),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/monitoring/schools',
            summary: 'Activity of every school: requests, active people, problems, top sections, apps, trend.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            query: RangeQuery,
            handler: async ({ query }) => ({ data: await svc.schools(query.range) }),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/monitoring/schools/:id',
            summary: "One school's activity over time, sections, apps, most active people and problems.",
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            params: SchoolParams,
            query: RangeQuery,
            handler: async ({ params, query }) => ({ data: await svc.school(params.id, query.range) }),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/monitoring/issues',
            summary: 'Problems grouped by cause: API errors, admin panel crashes, network failures and (kind=REJECTED) refused actions.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            query: IssuesQuery,
            handler: async ({ query }) => ({
                data: await svc.issues(query.range, query.status, query.kind),
            }),
        }),
        defineRoute({
            method: 'get',
            path: '/platform/monitoring/issues/:id',
            summary: 'One problem: schools affected, daily count, and recent occurrences with technical details.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.read'],
            params: IssueParams,
            handler: async ({ params }) => ({ data: await svc.issue(params.id) }),
        }),
        defineRoute({
            method: 'post',
            path: '/platform/monitoring/issues/:id/resolve',
            summary: 'Mark a problem as fixed. It opens again by itself if it happens again.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.update'],
            params: IssueParams,
            handler: async ({ params, req }) => ({
                data: await svc.setStatus(params.id, 'RESOLVED', req.ctx.principal?.userId ?? null),
            }),
        }),
        defineRoute({
            method: 'post',
            path: '/platform/monitoring/issues/:id/reopen',
            summary: 'Open a problem marked as fixed again.',
            tags: TAG,
            access: 'platform',
            permissions: ['platform.tenants.update'],
            params: IssueParams,
            handler: async ({ params }) => ({ data: await svc.setStatus(params.id, 'OPEN', null) }),
        }),
    ];
}
const ClientError = z.object({
    kind: z.enum(['CRASH', 'NETWORK']),
    message: z.string().min(1).max(2000),
    stack: z.string().max(10_000).optional(),
    /** The app screen (route) where it happened, e.g. "/students/123". */
    screen: z.string().max(300).optional(),
    occurred_at: z.string().datetime().optional(),
    /** The API call that failed, for NETWORK. */
    request: z
        .object({ method: z.string().max(8).optional(), path: z.string().max(300).optional() })
        .optional(),
    context: z.record(z.string(), z.unknown()).optional(),
});
const TelemetryBody = z.object({
    app: z.enum(['admin', 'teacher', 'parent']),
    app_version: z.string().max(40).optional(),
    errors: z.array(ClientError).min(1).max(20),
});
/** Per IP: at most 30 reports a minute (each up to 20 errors). */
const LIMIT = 30;
const hits = new Map();
function allow(ip) {
    const now = Date.now();
    const h = hits.get(ip);
    if (!h || h.reset < now) {
        if (hits.size > 10_000)
            hits.clear();
        hits.set(ip, { n: 1, reset: now + 60_000 });
        return true;
    }
    return ++h.n <= LIMIT;
}
/**
 * The apps report crashes and "couldn't reach the server" here. Open to signed-out screens too
 * (a crash on the sign-in page matters). The school and user come only from a valid token,
 * never from the body.
 */
export function telemetryRoutes(deps) {
    async function who(req) {
        const header = req.header('authorization');
        if (!header?.startsWith('Bearer '))
            return { userId: null, tenantId: null };
        try {
            const claims = await deps.tokens.verifyAccess(header.slice(7).trim());
            const [m] = await deps.db
                .select({ kind: memberships.kind, tenantId: memberships.tenantId })
                .from(memberships)
                .where(eq(memberships.id, claims.mid));
            return { userId: claims.sub, tenantId: m?.kind === 'TENANT' ? (m.tenantId ?? null) : null };
        }
        catch {
            return { userId: null, tenantId: null }; // expired token: still record, without a school
        }
    }
    return [
        defineRoute({
            method: 'post',
            path: '/telemetry/errors',
            summary: 'Apps report crashes and network failures (batched, max 20). Shown on the Monitoring page.',
            tags: ['Telemetry'],
            access: 'public',
            body: TelemetryBody,
            status: 202,
            handler: async ({ body, req }) => {
                if (!allow(req.ip ?? 'unknown'))
                    throw new AppError(429, 'RATE_LIMITED', 'Too many reports. Try again in a minute.');
                const { userId, tenantId } = await who(req);
                const app = body.app;
                const now = Date.now();
                for (const e of body.errors) {
                    const screen = e.screen?.split('?')[0] ?? null;
                    const at = e.occurred_at
                        ? new Date(Math.min(Date.parse(e.occurred_at), now))
                        : new Date(now);
                    const message = e.message.trim();
                    const place = e.kind === 'NETWORK' && e.request?.path
                        ? `${e.request.method ?? ''} ${e.request.path}`
                            .trim()
                            .replace(/[0-9a-f-]{36}/gi, ':id')
                        : (screen?.replace(/[0-9a-f-]{36}/gi, ':id') ?? null);
                    deps.recorder.capture({
                        kind: e.kind,
                        source: app,
                        title: (message.split('\n')[0] ?? message).slice(0, 300),
                        place,
                        section: screen ? sectionOf(screen) : null,
                        at: Number.isNaN(at.getTime()) ? new Date(now) : at,
                        tenantId,
                        userId,
                        app,
                        requestId: req.ctx.meta.requestId,
                        method: e.request?.method ?? null,
                        path: e.request?.path ?? null,
                        message,
                        stack: e.stack ?? null,
                        context: {
                            ...e.context,
                            screen,
                            app_version: body.app_version,
                            user_agent: req.ctx.meta.userAgent?.slice(0, 300),
                        },
                    });
                }
                return { data: { accepted: body.errors.length } };
            },
        }),
    ];
}
