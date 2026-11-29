import {
  bigint,
  char,
  date,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  varchar,
} from 'drizzle-orm/mysql-core';
import { dt, id, ref } from './_columns.js';

/**
 * Monitoring (27 Nov 2026): traffic and errors for the Super Admin's Monitoring page.
 * `tenant_id` is '' (not NULL) for platform staff and signed-out calls, so it can be in a key.
 */

export const ISSUE_KIND = ['SERVER_ERROR', 'REJECTED', 'CRASH', 'NETWORK'] as const;
export type IssueKind = (typeof ISSUE_KIND)[number];
export const ISSUE_STATUS = ['OPEN', 'RESOLVED'] as const;

/** Requests per hour (UTC) per school, app and section. Kept 90 days. */
export const activityHourly = mysqlTable(
  'activity_hourly',
  {
    bucket: dt('bucket').notNull(),
    tenantId: varchar('tenant_id', { length: 36 }).notNull().default(''),
    app: varchar('app', { length: 16 }).notNull(),
    section: varchar('section', { length: 32 }).notNull(),
    requests: int('requests').notNull().default(0),
    failed: int('failed').notNull().default(0),
    errors: int('errors').notNull().default(0),
    /** App crashes and "couldn't reach the server" reported by the apps (no request behind them). */
    crashes: int('crashes').notNull().default(0),
    totalMs: bigint('total_ms', { mode: 'number' }).notNull().default(0),
    slow: int('slow').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.bucket, t.tenantId, t.app, t.section] }),
    index('activity_hourly_tenant_idx').on(t.tenantId, t.bucket),
  ],
);

/** Who used the platform each day (India date). Kept 400 days. */
export const activityUsersDaily = mysqlTable(
  'activity_users_daily',
  {
    day: date('day', { mode: 'string' }).notNull(),
    tenantId: varchar('tenant_id', { length: 36 }).notNull().default(''),
    userId: char('user_id', { length: 36 }).notNull(),
    app: varchar('app', { length: 16 }).notNull(),
    requests: int('requests').notNull().default(0),
    lastSeenAt: dt('last_seen_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.tenantId, t.userId, t.app] }),
    index('activity_users_daily_tenant_idx').on(t.tenantId, t.day),
  ],
);

/** One row per distinct problem (same kind, place and message). `id` is the fingerprint. */
export const errorIssues = mysqlTable(
  'error_issues',
  {
    id: char('id', { length: 40 }).primaryKey(),
    kind: mysqlEnum('kind', ISSUE_KIND).notNull(),
    source: varchar('source', { length: 16 }).notNull(),
    title: varchar('title', { length: 300 }).notNull(),
    code: varchar('code', { length: 64 }),
    place: varchar('place', { length: 200 }),
    section: varchar('section', { length: 32 }),
    occurrences: int('occurrences').notNull().default(0),
    firstSeenAt: dt('first_seen_at').notNull(),
    lastSeenAt: dt('last_seen_at').notNull(),
    status: mysqlEnum('status', ISSUE_STATUS).notNull().default('OPEN'),
    resolvedAt: dt('resolved_at'),
    resolvedBy: ref('resolved_by'),
  },
  (t) => [index('error_issues_last_seen_idx').on(t.status, t.lastSeenAt)],
);

/** Exact counts per issue, India day and school (charts and "schools affected"). */
export const errorIssueDaily = mysqlTable(
  'error_issue_daily',
  {
    issueId: char('issue_id', { length: 40 }).notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    tenantId: varchar('tenant_id', { length: 36 }).notNull().default(''),
    count: int('count').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.issueId, t.day, t.tenantId] }),
    index('error_issue_daily_day_idx').on(t.day),
  ],
);

/** Sample occurrences with details (at most a few per issue per hour). Kept 30 days. */
export const errorEvents = mysqlTable(
  'error_events',
  {
    id: id(),
    issueId: char('issue_id', { length: 40 }).notNull(),
    occurredAt: dt('occurred_at').notNull(),
    tenantId: ref('tenant_id'),
    userId: ref('user_id'),
    app: varchar('app', { length: 16 }).notNull(),
    requestId: varchar('request_id', { length: 64 }),
    method: varchar('method', { length: 8 }),
    path: varchar('path', { length: 300 }),
    status: int('status'),
    message: varchar('message', { length: 1000 }).notNull(),
    stack: text('stack'),
    context: json('context').$type<Record<string, unknown>>(),
  },
  (t) => [
    index('error_events_issue_idx').on(t.issueId, t.occurredAt),
    index('error_events_tenant_idx').on(t.tenantId, t.occurredAt),
    index('error_events_occurred_idx').on(t.occurredAt),
  ],
);

export const LOG_KIND = ['REQUEST', 'CRASH', 'NETWORK'] as const;

/**
 * The request log (29 Nov 2026): one row per API call, plus one per crash / connection failure
 * the apps report, so the Super Admin can see who did what, when, and why it failed.
 * Successful calls are kept 14 days, failures 30 days. Bodies are stored only for failed
 * writes, with passwords, tokens and PINs hidden.
 */
export const requestLogs = mysqlTable(
  'request_logs',
  {
    /** UUIDv7: sorts by time, used as the paging cursor. */
    id: id(),
    at: dt('at').notNull(),
    kind: mysqlEnum('kind', LOG_KIND).notNull().default('REQUEST'),
    /** The school the call was about (also when platform staff act inside it). */
    tenantId: ref('tenant_id'),
    userId: ref('user_id'),
    /** school · platform · anonymous */
    actor: varchar('actor', { length: 12 }).notNull(),
    app: varchar('app', { length: 16 }).notNull(),
    section: varchar('section', { length: 32 }),
    method: varchar('method', { length: 8 }).notNull(),
    route: varchar('route', { length: 200 }),
    path: varchar('path', { length: 500 }).notNull(),
    query: varchar('query', { length: 1000 }),
    status: int('status'),
    durationMs: int('duration_ms'),
    requestId: varchar('request_id', { length: 64 }),
    ip: varchar('ip', { length: 45 }),
    userAgent: varchar('user_agent', { length: 300 }),
    appVersion: varchar('app_version', { length: 40 }),
    errorCode: varchar('error_code', { length: 64 }),
    errorMessage: varchar('error_message', { length: 1000 }),
    /** Stack trace of a server error or app crash. */
    errorDetail: text('error_detail'),
    /** The grouped problem (error_issues.id) this failure belongs to. */
    issueId: char('issue_id', { length: 40 }),
    body: json('body').$type<unknown>(),
  },
  (t) => [
    index('request_logs_at_idx').on(t.at),
    index('request_logs_tenant_idx').on(t.tenantId, t.at),
    index('request_logs_user_idx').on(t.userId, t.at),
    index('request_logs_status_idx').on(t.status, t.at),
    index('request_logs_request_idx').on(t.requestId),
    index('request_logs_issue_idx').on(t.issueId, t.at),
  ],
);

/**
 * Server health (29 Nov 2026). Every running API writes a heartbeat every 30 s; a gap in the
 * heartbeats is downtime. Start, stop and crash events give the reason, and `system_outages`
 * keeps each period the API (or its database) was down.
 */
export const systemHeartbeats = mysqlTable(
  'system_heartbeats',
  {
    at: dt('at').notNull(),
    instanceId: char('instance_id', { length: 36 }).notNull(),
    rssMb: int('rss_mb').notNull(),
    heapMb: int('heap_mb').notNull(),
    /** CPU used by the API process since the last beat, % of one core. */
    cpuPct: int('cpu_pct').notNull(),
    /** How late the event loop ran (ms, mean): high = the server is struggling. */
    lagMs: int('lag_ms').notNull(),
    requests: int('requests').notNull().default(0),
    errors: int('errors').notNull().default(0),
    version: varchar('version', { length: 64 }),
  },
  (t) => [
    primaryKey({ columns: [t.at, t.instanceId] }),
    index('system_heartbeats_instance_idx').on(t.instanceId, t.at),
  ],
);

export const SYSTEM_EVENT = ['STARTED', 'STOPPED', 'CRASHED', 'DB_DOWN', 'DB_UP'] as const;
export const systemEvents = mysqlTable(
  'system_events',
  {
    id: id(),
    at: dt('at').notNull(),
    instanceId: char('instance_id', { length: 36 }).notNull(),
    kind: mysqlEnum('kind', SYSTEM_EVENT).notNull(),
    detail: text('detail'),
    version: varchar('version', { length: 64 }),
    host: varchar('host', { length: 120 }),
  },
  (t) => [
    index('system_events_at_idx').on(t.at),
    index('system_events_instance_idx').on(t.instanceId, t.at),
  ],
);

export const OUTAGE_KIND = ['SERVER', 'DATABASE'] as const;
export const OUTAGE_REASON = ['DEPLOY', 'SHUTDOWN', 'CRASH', 'UNKNOWN', 'DATABASE'] as const;
export const systemOutages = mysqlTable(
  'system_outages',
  {
    id: id(),
    kind: mysqlEnum('kind', OUTAGE_KIND).notNull(),
    startedAt: dt('started_at').notNull(),
    endedAt: dt('ended_at').notNull(),
    durationMs: int('duration_ms').notNull(),
    reasonKind: mysqlEnum('reason_kind', OUTAGE_REASON).notNull(),
    /** One plain sentence. */
    reason: varchar('reason', { length: 500 }).notNull(),
    /** Error message and stack, signal, or what the database said. */
    detail: text('detail'),
    versionBefore: varchar('version_before', { length: 64 }),
    versionAfter: varchar('version_after', { length: 64 }),
    /** Memory just before it went down (MB), from the last heartbeat. */
    lastRssMb: int('last_rss_mb'),
    lastLagMs: int('last_lag_ms'),
  },
  (t) => [index('system_outages_started_idx').on(t.startedAt)],
);
