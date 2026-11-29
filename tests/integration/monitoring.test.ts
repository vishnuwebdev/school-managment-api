import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { code, createHarness, uniq, type Api, type Harness } from '../helpers.js';
import { sectionOf, appOf } from '../../src/modules/monitoring/sections.js';
import { HealthMonitor } from '../../src/modules/monitoring/health.js';
import { systemEvents, systemHeartbeats } from '../../src/db/schema/index.js';

/**
 * Monitoring: every API call is counted per school / app / section, failures are grouped into
 * issues, the admin panel reports crashes, and only platform staff can read any of it.
 */
let h: Harness;
let root: Api;
let school: Api;
let tenantId: string;
let schoolName: string;
let adminEmail: string;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
function ok<T = Json>(res: { status: number; body: Json }, status = 200) {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res.body.data as T;
}

beforeAll(async () => {
  h = await createHarness({ mode: 'simple', monitoring: true });
  root = await h.superAdmin();
  const c = uniq('mon');
  schoolName = `School ${c}`;
  tenantId = ok(await root.post('/platform/tenants', { code: c, name: schoolName }), 201).id;
  const email = `${c}-admin@school.test`;
  adminEmail = email;
  ok(
    await root.post(`/platform/tenants/${tenantId}/provision`, {
      admin: { email, first_name: 'Asha', password: 'School12345' },
    }),
  );
  school = h.as((await h.login(email, 'School12345')).access_token);
}, 60_000);
afterAll(() => h.close());

describe('sections and apps', () => {
  it('names sections in plain words', () => {
    expect(sectionOf('/students/:id')).toBe('Students');
    expect(sectionOf('/parent/children/:childId/fees')).toBe('Fees');
    expect(sectionOf('/teacher-attendance/register')).toBe('Staff attendance');
    expect(sectionOf('/teacher/registers')).toBe('Attendance');
    expect(sectionOf('/platform/tenants')).toBe('Super Admin');
    expect(appOf('/teacher/today', undefined, null)).toBe('teacher');
    expect(appOf('/students', 'admin-web', null)).toBe('admin');
    expect(appOf('/students', undefined, 'Dart/3.5 (dart:io)')).toBe('mobile');
  });
});

describe('traffic', () => {
  it('counts a school’s calls by section and person', async () => {
    for (let i = 0; i < 3; i++) ok(await school.get('/students').set('X-Client-App', 'admin'));
    // A refused action (unknown student) is a failed call and a REJECTED issue.
    const miss = await school
      .get('/students/0190c3a0-0000-7000-8000-000000000000')
      .set('X-Client-App', 'admin');
    expect(miss.status).toBe(404);

    const o = ok(await root.get('/platform/monitoring/overview?range=24h'));
    expect(o.bucket).toBe('hour');
    expect(o.series).toHaveLength(24);
    // The current hour is the last bucket (catches time-zone mistakes).
    expect(o.series[23].requests).toBeGreaterThan(0);
    expect(o.totals.requests).toBeGreaterThanOrEqual(4);
    expect(o.totals.active_users).toBeGreaterThanOrEqual(1);
    expect(o.totals.failed).toBeGreaterThanOrEqual(1);
    expect(o.sections.find((s: Json) => s.section === 'Students')?.requests).toBeGreaterThanOrEqual(
      4,
    );
    const top = o.top_schools.find((s: Json) => s.id === tenantId);
    expect(top).toMatchObject({ name: schoolName, users: 1 });
    expect(top.requests).toBeGreaterThanOrEqual(4);

    const list = ok(await root.get('/platform/monitoring/schools?range=7d'));
    const row = list.schools.find((s: Json) => s.id === tenantId);
    expect(row.trend).toHaveLength(7);
    expect(row.top_sections[0].section).toBe('Students');
    expect(row.apps.admin).toBeGreaterThanOrEqual(4);

    const one = ok(await root.get(`/platform/monitoring/schools/${tenantId}?range=30d`));
    expect(one.series).toHaveLength(30);
    expect(one.people[0]).toMatchObject({ name: 'Asha', apps: ['admin'] });
  });

  it('keeps platform staff traffic out of the school’s numbers', async () => {
    const inSchool = h.as(root.token, tenantId);
    ok(await inSchool.get('/students'));
    const one = ok(await root.get(`/platform/monitoring/schools/${tenantId}?range=24h`));
    expect(one.people.map((p: Json) => p.name)).not.toContain('Platform');
    expect(one.totals.users).toBe(1);
  });
});

describe('issues', () => {
  let crashId: string;

  it('takes crash reports from the admin panel, with the school from the token only', async () => {
    const res = await h.http
      .post('/api/v1/telemetry/errors')
      .set('Authorization', `Bearer ${school.token}`)
      .send({
        app: 'admin',
        app_version: '1.0.0',
        tenant_id: '0190c3a0-0000-7000-8000-000000000001', // ignored
        errors: [
          {
            kind: 'CRASH',
            message: 'Null check operator used on a null value',
            stack: '#0 main',
            screen: '/students/0190c3a0-0000-7000-8000-000000000009',
          },
          {
            kind: 'CRASH',
            message: 'Null check operator used on a null value',
            screen: '/students/0190c3a0-0000-7000-8000-000000000009',
          },
        ],
      });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    // Signed out (sign-in page) is accepted too.
    const anon = await h.http.post('/api/v1/telemetry/errors').send({
      app: 'admin',
      errors: [
        {
          kind: 'NETWORK',
          message: 'Could not reach the server',
          request: { method: 'POST', path: '/auth/login' },
        },
      ],
    });
    expect(anon.status).toBe(202);

    const list = ok(await root.get('/platform/monitoring/issues?range=7d&status=open'));
    const crash = list.issues.find((i: Json) => i.kind === 'CRASH');
    expect(crash).toMatchObject({
      source: 'admin',
      count: 2,
      schools: 1,
      section: 'Students',
      place: '/students/:id',
      last_school: schoolName,
    });
    expect(list.issues.some((i: Json) => i.kind === 'NETWORK')).toBe(true);
    // Refusals are listed separately.
    expect(list.issues.some((i: Json) => i.kind === 'REJECTED')).toBe(false);
    const rejected = ok(
      await root.get('/platform/monitoring/issues?range=7d&status=open&kind=REJECTED'),
    );
    expect(rejected.issues.find((i: Json) => i.code === 'RESOURCE_NOT_FOUND')?.place).toBe(
      'GET /students/:id',
    );
    crashId = crash.id;

    const detail = ok(await root.get(`/platform/monitoring/issues/${crashId}`));
    expect(detail.schools[0]).toMatchObject({ id: tenantId, count: 2 });
    expect(detail.events[0]).toMatchObject({ school: schoolName, user: 'Asha', app: 'admin' });
    expect(detail.events[0].context).toMatchObject({ app_version: '1.0.0' });
    expect(detail.trend).toHaveLength(30);

    const o = ok(await root.get('/platform/monitoring/overview?range=24h'));
    expect(o.totals.crashes).toBeGreaterThanOrEqual(2);
    expect(o.health.status).not.toBe('good');
  });

  it('marks an issue fixed, and opens it again when it comes back', async () => {
    expect(ok(await root.post(`/platform/monitoring/issues/${crashId}/resolve`)).status).toBe(
      'RESOLVED',
    );
    expect(ok(await root.get(`/platform/monitoring/issues/${crashId}`)).resolved_by).toBeTruthy();
    await h.http
      .post('/api/v1/telemetry/errors')
      .set('Authorization', `Bearer ${school.token}`)
      .send({
        app: 'admin',
        errors: [
          {
            kind: 'CRASH',
            message: 'Null check operator used on a null value',
            screen: '/students/0190c3a0-0000-7000-8000-000000000003',
          },
        ],
      })
      .expect(202);
    expect(ok(await root.get(`/platform/monitoring/issues/${crashId}`)).status).toBe('OPEN');
  });

  it('is for platform staff only', async () => {
    const res = await school.get('/platform/monitoring/overview');
    expect(res.status).toBe(403);
    expect(code(await school.get('/platform/monitoring/issues'))).toBe('PERMISSION_DENIED');
    expect((await h.http.get('/api/v1/platform/monitoring/overview')).status).toBe(401);
  });

  it('rejects bad reports', async () => {
    const res = await h.http.post('/api/v1/telemetry/errors').send({ app: 'admin', errors: [] });
    expect(res.status).toBe(422);
  });
});

describe('request log', () => {
  const items = async (q: string) =>
    ok<{ items: Json[]; next_cursor: string | null }>(
      await root.get(`/platform/monitoring/requests?${q}`),
    );

  it('lists who called what, when, for which school', async () => {
    const page = await items(`school_id=${tenantId}&method=GET`);
    const call = page.items.find(
      (i) => i.path === '/api/v1/students' && i.status === 200 && i.actor === 'school',
    );
    expect(call).toMatchObject({
      kind: 'REQUEST',
      method: 'GET',
      route: '/students',
      app: 'admin',
      actor: 'school',
      section: 'Students',
      school: { id: tenantId, name: schoolName },
      user: { name: 'Asha' },
    });
    expect(call!.duration_ms).toBeGreaterThanOrEqual(0);
    // Support work inside the school is logged against the school, marked as platform.
    expect(page.items.some((i) => i.actor === 'platform')).toBe(true);
  });

  it('shows failures with their error, and hides secrets in what was sent', async () => {
    const bad = await school
      .post('/students', { first_name: '', password: 'Secret123', nested: { token: 'abc' } })
      .set('X-Client-App', 'admin');
    expect(bad.status).toBeGreaterThanOrEqual(400);
    const failed = await items(`school_id=${tenantId}&status=failed`);
    expect(failed.items.every((i) => i.status === null || i.status >= 400)).toBe(true);
    const notFound = failed.items.find((i) => i.error_code === 'RESOURCE_NOT_FOUND');
    expect(notFound?.issue_id).toMatch(/^[0-9a-f]{40}$/);
    const post = failed.items.find((i) => i.method === 'POST' && i.path === '/api/v1/students');
    expect(post?.error_message).toBeTruthy();

    const detail = ok(await root.get(`/platform/monitoring/requests/${post!.id}`));
    expect(detail.body).toMatchObject({
      first_name: '',
      password: '[hidden]',
      nested: { token: '[hidden]' },
    });
    expect(detail.request_id).toBe(bad.headers['x-request-id']);
    expect(detail.issue).toMatchObject({ kind: 'REJECTED' });
    // What the same person did around that time.
    expect(detail.timeline.length).toBeGreaterThan(1);
    expect(detail.timeline.some((t: Json) => t.id === post!.id)).toBe(true);
    expect(detail.timeline.every((t: Json) => t.user?.name === 'Asha')).toBe(true);

    const byRequest = await items(`q=${bad.headers['x-request-id']}`);
    expect(byRequest.items.map((i) => i.id)).toEqual([post!.id]);
  });

  it('includes app crash reports', async () => {
    const crashes = await items(`school_id=${tenantId}&status=crashes`);
    expect(crashes.items[0]!).toMatchObject({
      kind: 'CRASH',
      method: 'APP',
      user: { name: 'Asha' },
    });
    expect(crashes.items[0]!.path).toContain('/students/');
    const d = ok(await root.get(`/platform/monitoring/requests/${crashes.items[0]!.id}`));
    expect(d.error_message).toContain('Null check');
  });

  it('pages newest first', async () => {
    const first = await items(`school_id=${tenantId}&limit=2`);
    expect(first.items).toHaveLength(2);
    expect(first.next_cursor).toBeTruthy();
    const second = await items(
      `school_id=${tenantId}&limit=2&cursor=${encodeURIComponent(first.next_cursor!)}`,
    );
    expect(second.items[0]!.at <= first.items[1]!.at).toBe(true);
    expect(second.items.map((i) => i.id)).not.toContain(first.items[0]!.id);
  });

  it('finds people to filter by', async () => {
    const people = ok<Json[]>(
      await root.get(`/platform/monitoring/people?q=${encodeURIComponent(adminEmail)}`),
    );
    expect(people.find((p) => p.name === 'Asha')?.schools).toContain(schoolName);
  });

  it('is for platform staff only', async () => {
    expect((await school.get('/platform/monitoring/requests')).status).toBe(403);
  });
});

describe('uptime', () => {
  async function priorRun(opts: {
    version: string;
    event?: 'CRASHED' | 'STOPPED';
    detail?: string;
    rss?: number;
  }) {
    const db = h.deps.db;
    await db.delete(systemHeartbeats);
    const prev = randomUUID();
    const at = new Date(Date.now() - 10 * 60_000);
    await db
      .insert(systemHeartbeats)
      .values({
        at,
        instanceId: prev,
        rssMb: opts.rss ?? 150,
        heapMb: 80,
        cpuPct: 5,
        lagMs: 3,
        version: opts.version,
      });
    if (opts.event)
      await db
        .insert(systemEvents)
        .values({
          at: new Date(at.getTime() + 5_000),
          instanceId: prev,
          kind: opts.event,
          detail: opts.detail ?? null,
          version: opts.version,
        });
  }

  it('records an outage with the reason when the API comes back', async () => {
    await priorRun({ version: 'v1', event: 'CRASHED', detail: 'TypeError: boom\n    at x.ts:1' });
    const monitor = await new HealthMonitor(h.deps, undefined, 'v1').start({ schedule: false });
    await monitor.beat();

    await priorRun({ version: 'v1', rss: 900 });
    await new HealthMonitor(h.deps, undefined, 'v2').start({ schedule: false });
    await priorRun({ version: 'v2' });
    const latest = await new HealthMonitor(h.deps, undefined, 'v2').start({ schedule: false });
    await latest.beat();

    const up = ok(await root.get('/platform/monitoring/uptime?range=24h'));
    const kinds = up.incidents.map((i: Json) => i.reason_kind);
    expect(kinds).toEqual(expect.arrayContaining(['CRASH', 'DEPLOY', 'UNKNOWN']));
    const crash = up.incidents.find((i: Json) => i.reason_kind === 'CRASH');
    expect(crash.reason).toContain('TypeError: boom');
    expect(crash.duration_ms).toBeGreaterThan(9 * 60_000);
    expect(up.incidents.find((i: Json) => i.reason_kind === 'UNKNOWN').reason).toMatch(
      /without warning/,
    );
    expect(up.uptime_pct).toBeLessThan(1);
    expect(up.bars).toHaveLength(24);
    expect(up.bars.some((b: Json) => b.downtime_ms > 0)).toBe(true);
    expect(up.current).toMatchObject({ status: 'up' });
    expect(up.restarts.length).toBeGreaterThanOrEqual(3);

    const detail = ok(await root.get(`/platform/monitoring/uptime/${crash.id}`));
    expect(detail.detail).toContain('at x.ts:1');
  });

  it('records a database outage once the database is back', async () => {
    let fail = true;
    const flaky = {
      insert: (table: never) => {
        if (fail)
          throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:3306'), {
            code: 'ECONNREFUSED',
          });
        return h.deps.db.insert(table);
      },
    };
    const monitor = new HealthMonitor({ db: flaky as never, log: h.deps.log }, undefined, 'v2');
    await monitor.beat(new Date(Date.now() - 60_000));
    fail = false;
    await monitor.beat();
    const up = ok(await root.get('/platform/monitoring/uptime?range=24h'));
    const db = up.incidents.find((i: Json) => i.kind === 'DATABASE');
    expect(db.reason).toContain('ECONNREFUSED');
    expect(db.duration_ms).toBeGreaterThanOrEqual(59_000);
  });
});

describe('peaks and load', () => {
  it('shows when the platform is busiest', async () => {
    const p = ok(await root.get('/platform/monitoring/peaks?range=7d'));
    expect(p.grid).toHaveLength(7);
    expect(p.grid[0]).toHaveLength(24);
    expect(p.total).toBeGreaterThan(0);
    expect(p.peak_hour).not.toBeNull();
    expect(p.busiest[0].requests).toBeGreaterThan(0);
    const one = ok(await root.get(`/platform/monitoring/peaks?range=7d&school_id=${tenantId}`));
    expect(one.total).toBeLessThanOrEqual(p.total);
  });

  it('flags a school that uses far more than the others', async () => {
    const c = uniq('mon2');
    const other = ok(
      await root.post('/platform/tenants', { code: c, name: `School ${c}` }),
      201,
    ).id;
    ok(
      await root.post(`/platform/tenants/${other}/provision`, {
        admin: { email: `${c}@school.test`, first_name: 'Ravi', password: 'School12345' },
      }),
    );
    const small = h.as((await h.login(`${c}@school.test`, 'School12345')).access_token);
    for (let i = 0; i < 3; i++) await small.get('/students');
    for (let i = 0; i < 120; i++) await school.get('/students');

    const load = ok(await root.get('/platform/monitoring/load?range=24h'));
    const big = load.schools.find((s: Json) => s.id === tenantId);
    expect(big.level).not.toBe('normal');
    expect(big.reasons.join(' ')).toMatch(/requests of the other schools/);
    expect(load.schools[0].id).toBe(tenantId);
    expect(load.schools.find((s: Json) => s.id === other).level).toBe('normal');
    expect(load.flagged).toBeGreaterThanOrEqual(1);
  });
});
