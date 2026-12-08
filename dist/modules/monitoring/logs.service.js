import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { NotFoundError } from '../../shared/errors.js';
import { dbTime } from './sections.js';
/**
 * The request log for Monitoring › Logs: every API call and app crash report, newest first,
 * with who made it, for which school, and why it failed. Platform staff only.
 */
const uuid = z.string().uuid();
export const LogsQuery = z.object({
    /** ISO times. Default: the last 24 hours. */
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    school_id: uuid.optional(),
    user_id: uuid.optional(),
    request_id: z.string().max(64).optional(),
    issue_id: z
        .string()
        .regex(/^[0-9a-f]{40}$/)
        .optional(),
    app: z.enum(['admin', 'teacher', 'parent', 'mobile', 'other']).optional(),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'APP']).optional(),
    /** all · failed (4xx/5xx and app reports) · errors (5xx) · refused (4xx) · crashes (app reports) · ok */
    status: z.enum(['all', 'failed', 'errors', 'refused', 'crashes', 'ok']).default('all'),
    /** Words in the path, error message or code, or a request id. */
    q: z.string().trim().max(200).optional(),
    /** next_cursor from the previous page. */
    cursor: z.string().max(80).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
});
export const PeopleQuery = z.object({ q: z.string().trim().min(2).max(100) });
const iso = (v) => (v == null ? null : dbTime(v).toISOString());
const num = (v) => (v == null ? null : Number(v));
const name = (first, last) => [first, last].filter(Boolean).join(' ') || null;
const LIST_COLUMNS = sql `l.id, l.at, l.kind, l.tenant_id, t.name AS school_name, l.user_id, u.first_name, u.last_name,
  u.email, u.login_phone, l.actor, l.app, l.section, l.method, l.route, l.path, l.status, l.duration_ms,
  l.request_id, l.error_code, l.error_message, l.issue_id`;
function listItem(r) {
    return {
        id: String(r.id),
        at: iso(r.at),
        kind: String(r.kind),
        school: r.tenant_id
            ? { id: String(r.tenant_id), name: r.school_name ?? 'Deleted school' }
            : null,
        user: r.user_id
            ? {
                id: String(r.user_id),
                name: name(r.first_name, r.last_name) ?? 'Unknown user',
                contact: r.email ?? (r.login_phone ? `+${String(r.login_phone)}` : null),
            }
            : null,
        actor: String(r.actor),
        app: String(r.app),
        section: r.section ?? null,
        method: String(r.method),
        route: r.route ?? null,
        path: String(r.path),
        status: num(r.status),
        duration_ms: num(r.duration_ms),
        request_id: r.request_id ?? null,
        error_code: r.error_code ?? null,
        error_message: r.error_message ?? null,
        issue_id: r.issue_id ?? null,
    };
}
export class RequestLogService {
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
    async list(f) {
        await this.recorder?.flush();
        const to = f.to ? new Date(f.to) : new Date();
        const from = f.from ? new Date(f.from) : new Date(to.getTime() - 86_400_000);
        const where = [sql `l.at >= ${from}`, sql `l.at <= ${to}`];
        if (f.school_id)
            where.push(sql `l.tenant_id = ${f.school_id}`);
        if (f.user_id)
            where.push(sql `l.user_id = ${f.user_id}`);
        if (f.request_id)
            where.push(sql `l.request_id = ${f.request_id}`);
        if (f.issue_id)
            where.push(sql `l.issue_id = ${f.issue_id}`);
        if (f.app)
            where.push(sql `l.app = ${f.app}`);
        if (f.method)
            where.push(sql `l.method = ${f.method}`);
        switch (f.status) {
            case 'failed':
                where.push(sql `(l.status >= 400 AND l.status <> 401 OR l.kind <> 'REQUEST')`);
                break;
            case 'errors':
                where.push(sql `l.status >= 500`);
                break;
            case 'refused':
                where.push(sql `l.status >= 400 AND l.status < 500 AND l.status <> 401`);
                break;
            case 'crashes':
                where.push(sql `l.kind <> 'REQUEST'`);
                break;
            case 'ok':
                where.push(sql `l.status < 400`);
                break;
        }
        if (f.q) {
            const like = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
            where.push(sql `(l.path LIKE ${like} OR l.error_message LIKE ${like} OR l.error_code LIKE ${like} OR l.request_id = ${f.q})`);
        }
        if (f.cursor) {
            const [at, id] = f.cursor.split('_');
            const atDate = at ? new Date(at) : null;
            if (atDate && !Number.isNaN(atDate.getTime()) && id)
                where.push(sql `(l.at < ${atDate} OR (l.at = ${atDate} AND l.id < ${id}))`);
        }
        const limit = f.limit;
        const rows = await this.rows(sql `SELECT ${LIST_COLUMNS}
      FROM request_logs l
      LEFT JOIN tenants t ON t.id = l.tenant_id
      LEFT JOIN users u ON u.id = l.user_id
      WHERE ${sql.join(where, sql ` AND `)}
      ORDER BY l.at DESC, l.id DESC
      LIMIT ${sql.raw(String(limit + 1))}`);
        const more = rows.length > limit;
        const items = rows.slice(0, limit).map(listItem);
        const last = items[items.length - 1];
        return {
            from: from.toISOString(),
            to: to.toISOString(),
            items,
            next_cursor: more && last ? `${last.at}_${last.id}` : null,
        };
    }
    /** One entry in full, plus what the same person did 15 minutes either side. */
    async get(id) {
        await this.recorder?.flush();
        const [r] = await this
            .rows(sql `SELECT l.*, t.name AS school_name, u.first_name, u.last_name, u.email, u.login_phone,
        i.title AS issue_title, i.kind AS issue_kind, i.status AS issue_status, i.occurrences AS issue_occurrences
      FROM request_logs l
      LEFT JOIN tenants t ON t.id = l.tenant_id
      LEFT JOIN users u ON u.id = l.user_id
      LEFT JOIN error_issues i ON i.id = l.issue_id
      WHERE l.id = ${id}`);
        if (!r)
            throw new NotFoundError('Log entry');
        const at = dbTime(r.at);
        const before = new Date(at.getTime() - 15 * 60_000);
        const after = new Date(at.getTime() + 15 * 60_000);
        // The same person; for a signed-out call, the same device (IP + browser).
        const who = r.user_id
            ? sql `l.user_id = ${r.user_id}`
            : r.ip
                ? sql `l.user_id IS NULL AND l.ip = ${r.ip} AND l.user_agent <=> ${r.user_agent ?? null}`
                : null;
        const timeline = who
            ? await this.rows(sql `SELECT ${LIST_COLUMNS} FROM request_logs l
          LEFT JOIN tenants t ON t.id = l.tenant_id
          LEFT JOIN users u ON u.id = l.user_id
          WHERE ${who} AND l.at BETWEEN ${before} AND ${after}
          ORDER BY l.at ASC, l.id ASC LIMIT 80`)
            : [];
        let body = r.body ?? null;
        if (typeof body === 'string') {
            try {
                body = JSON.parse(body);
            }
            catch {
                /* keep text */
            }
        }
        return {
            ...listItem(r),
            query: r.query ?? null,
            ip: r.ip ?? null,
            user_agent: r.user_agent ?? null,
            app_version: r.app_version ?? null,
            error_detail: r.error_detail ?? null,
            body,
            issue: r.issue_id && r.issue_title
                ? {
                    id: String(r.issue_id),
                    title: String(r.issue_title),
                    kind: String(r.issue_kind),
                    status: String(r.issue_status),
                    occurrences: Number(r.issue_occurrences ?? 0),
                }
                : null,
            timeline: timeline.map(listItem),
        };
    }
    /** Find people to filter the log by (name, email or mobile number), with their schools. */
    async people(q) {
        const digits = q.replace(/\D/g, '');
        const like = `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        const rows = await this.rows(sql `SELECT u.id, u.first_name, u.last_name, u.email, u.login_phone,
        GROUP_CONCAT(DISTINCT t.name ORDER BY t.name SEPARATOR ', ') AS schools,
        MAX(CASE WHEN m.kind = 'PLATFORM' THEN 1 ELSE 0 END) AS platform
      FROM users u
      LEFT JOIN memberships m ON m.user_id = u.id
      LEFT JOIN tenants t ON t.id = m.tenant_id
      WHERE u.first_name LIKE ${like} OR u.last_name LIKE ${like} OR CONCAT(u.first_name, ' ', u.last_name) LIKE ${like}
        OR u.email LIKE ${like} ${digits.length >= 4 ? sql `OR u.login_phone LIKE ${`%${digits}%`}` : sql ``}
      GROUP BY u.id, u.first_name, u.last_name, u.email, u.login_phone
      ORDER BY u.first_name, u.last_name LIMIT 12`);
        return rows.map((r) => ({
            id: String(r.id),
            name: name(r.first_name, r.last_name) ?? 'Unknown user',
            contact: r.email ?? (r.login_phone ? `+${String(r.login_phone)}` : null),
            schools: r.schools ?? null,
            platform: Number(r.platform) === 1,
        }));
    }
}
