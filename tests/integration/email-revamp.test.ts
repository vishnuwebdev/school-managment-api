import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emailMessages, platformSettings } from '../../src/db/schema/index.js';
import { emailTick } from '../../src/modules/email/mailings.js';
import { createHarness, uniq, type Api, type Harness } from '../helpers.js';

/**
 * Email revamp (5 Dec 2026): sending to anyone (roles, classes, people, outside addresses,
 * lists), attachments, important emails, list-level unsubscribe, a school's daily limit on the
 * shared server, a school's own mail server (allowed by the super admin, used once tested), the
 * connection test, and the super admin's per-school usage.
 */
let h: Harness;
let A: Awaited<ReturnType<Harness['provisionSchool']>>;
let B: Awaited<ReturnType<Harness['provisionSchool']>>;
let api: Api;
let root: Api;
let reception: { email: string };
let receptionB: { email: string; membershipId: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
function ok<T = Json>(res: { status: number; body: Json }, status = 200) {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res.body.data as T;
}

let yearId: string;
let classId: string;
let secA: string;
const mailA = `${uniq('ga')}@family.test`;
const mailOff = `${uniq('goff')}@family.test`;
const outside = `${uniq('out')}@elsewhere.test`;

const sentTo = (to: string) => h.mailer.sent.filter((m) => m.to === to.toLowerCase());
const fields = (subject: string) => ({ subject, headline: subject });

async function sendNow(a: Api, body: Json) {
  const m = ok(
    await a.post(a === root ? '/platform/email/mailings' : '/email/mailings', {
      name: body.fields.subject,
      kind: 'SEND',
      mode: 'MANUAL',
      ...body,
    }),
    201,
  );
  const r = ok(await a.post(`${a === root ? '/platform/email' : '/email'}/mailings/${m.id}/send`));
  await h.drainOutbox();
  return { mailing: m, recipients: r.recipients as number };
}

beforeAll(async () => {
  h = await createHarness();
  A = await h.provisionSchool({ plan: 'STANDARD' });
  B = await h.provisionSchool({ plan: 'STANDARD' });
  api = A.admin.api;
  root = A.root;
  yearId = ok(
    await api.post('/academic-years', {
      code: 'RY',
      name: '2026-27',
      start_date: daysAgo(120),
      end_date: inDays(200),
    }),
    201,
  ).id;
  ok(await api.post(`/academic-years/${yearId}/activate`, { complete_current: true }));
  classId = ok(await api.post('/academic-classes', { code: 'G5', name: '5', sequence: 5 }), 201).id;
  secA = ok(
    await api.post(`/academic-years/${yearId}/sections`, {
      class_id: classId,
      code: 'A',
      name: 'A',
    }),
    201,
  ).id;
  for (const g of [
    { email: mailA, phone: '+91 98765 30001' },
    { email: mailOff, phone: '+91 98765 30002', notify_email: false },
  ])
    ok(
      await api.post('/students', {
        first_name: 'Ira',
        last_name: uniq('Fam'),
        gender: 'FEMALE',
        date_of_birth: '2016-04-02',
        guardians: [
          {
            guardian: { first_name: 'Mira', last_name: uniq('P'), ...g },
            relationship_type: 'PARENT',
          },
        ],
        enrollment: {
          academic_year_id: yearId,
          class_id: classId,
          section_id: secA,
          start_date: daysAgo(60),
        },
      }),
      201,
    );
  // The shared server's sender addresses (the memory mailer stands in for the real server).
  ok(
    await root.put('/platform/email/settings', {
      smtp: {
        host: 'smtp.platform.test',
        port: 465,
        secure: 'ssl',
        user: 'login@platform.test',
        password: 'pw',
      },
      senders: { INFO: { email: 'info@platform.test', name: 'Manage Campus' } },
      brand: { name: 'Manage Campus', primary: '#1F4FD8', accent: '#F5A524' },
    }),
  );
  reception = await h.addMember(api, [{ role_id: await h.roleId(api, 'RECEPTIONIST') }]);
  receptionB = await h.addMember(B.admin.api, [
    { role_id: await h.roleId(B.admin.api, 'RECEPTIONIST') },
  ]);
  await h.drainOutbox();
}, 120_000);
afterAll(() => h.close());

describe('recipients', () => {
  it('offers the school’s roles, classes with sections, and lists', async () => {
    const o = ok(await api.get('/email/audience/options'));
    expect(o.roles.map((r: Json) => r.code)).toEqual(
      expect.arrayContaining(['RECEPTIONIST', 'TEACHER']),
    );
    expect(o.classes.find((c: Json) => c.id === classId).sections.map((s: Json) => s.id)).toContain(
      secA,
    );
    expect(o.schools).toEqual([]);
  });

  it('counts a role and a section, leaving out guardians who turned email off', async () => {
    const p = ok(
      await api.post('/email/audience/preview', {
        audience: [
          { type: 'role', codes: ['RECEPTIONIST'] },
          { type: 'section', ids: [secA] },
          { type: 'emails', items: [{ email: outside }, { email: mailA }] },
        ],
      }),
    );
    expect(p.count).toBe(3); // receptionist, guardian A, outside (mailA once)
    expect(p.skipped).toMatchObject({ email_off: 1, duplicate: 1 });
    const imp = ok(
      await api.post('/email/audience/preview', {
        audience: [{ type: 'section', ids: [secA] }],
        important: true,
      }),
    );
    expect(imp.count).toBe(2); // important reaches the guardian who turned email off
  });

  it('never reaches another school’s people', async () => {
    const own = ok(
      await api.get(`/email/audience/people?search=${encodeURIComponent(reception.email)}`),
    );
    expect(own.map((p: Json) => p.email)).toContain(reception.email);
    const other = ok(
      await api.get(`/email/audience/people?search=${encodeURIComponent(receptionB.email)}`),
    );
    expect(other).toEqual([]);
    const usersB = ok(
      await B.admin.api.get(
        `/email/audience/people?search=${encodeURIComponent(receptionB.email)}`,
      ),
    );
    const p = ok(
      await api.post('/email/audience/preview', {
        audience: [{ type: 'people', items: [{ kind: 'USER', id: usersB[0].id }] }],
      }),
    );
    expect(p.count).toBe(0);
  });

  it('lets the super admin reach a role across chosen schools, but not a school’s classes', async () => {
    const p = ok(
      await root.post('/platform/email/audience/preview', {
        audience: [{ type: 'role', codes: ['RECEPTIONIST'], tenant_ids: [A.tenantId, B.tenantId] }],
      }),
    );
    expect(p.count).toBe(2);
    const bad = await root.post('/platform/email/audience/preview', {
      audience: [{ type: 'section', ids: [secA] }],
    });
    expect(bad.status).toBe(422);
  });
});

describe('sending', () => {
  it('sends a written email to a role and outside addresses, in the school’s name', async () => {
    const { recipients } = await sendNow(api, {
      fields: {
        ...fields('Annual Day'),
        button_label: 'RSVP',
        button_url: 'https://school.test/rsvp',
      },
      body: 'Dear all,\n\nJoin us **on Friday**. Details [here](https://school.test/day).\n\n- Bring ID\n- Arrive by 9',
      audience: [
        { type: 'role', codes: ['RECEPTIONIST'] },
        { type: 'emails', items: [{ email: outside, name: 'Guest' }] },
      ],
    });
    expect(recipients).toBe(2);
    const mail = sentTo(reception.email).at(-1);
    expect(mail!.subject).toBe('Annual Day');
    expect(mail!.from).toBe(`"School ${A.code}" <info@platform.test>`);
    expect(mail!.replyTo).toBeUndefined(); // the school has no contact email in this test
    expect(mail!.html).toContain('<strong>on Friday</strong>');
    expect(mail!.html).toContain('<li');
    expect(mail!.html).not.toContain('https://school.test/day'); // links are tracked
    expect(mail!.html).toContain('/e/u/'); // not important: unsubscribe link
    expect(mail!.text).toContain('here (https://school.test/day)');
    expect(sentTo(outside)).toHaveLength(1);
    const [row] = await h.deps.db
      .select()
      .from(emailMessages)
      .where(and(eq(emailMessages.toEmail, outside), eq(emailMessages.tenantId, A.tenantId)));
    expect(row).toMatchObject({ status: 'SENT', server: 'SHARED', recipientType: 'OTHER' });
  });

  it('sends attachments, and refuses files that are not documents or images', async () => {
    const pdf = Buffer.from('%PDF-1.4\n%test\n');
    const up = await h.http
      .post('/api/v1/email/attachments?filename=invite.pdf')
      .set('Authorization', `Bearer ${api.token}`)
      .set('Content-Type', 'application/pdf')
      .send(pdf);
    const file = ok(up, 201);
    expect(file).toMatchObject({ name: 'invite.pdf', mime: 'application/pdf', size: pdf.length });
    const exe = await h.http
      .post('/api/v1/email/attachments?filename=run.exe')
      .set('Authorization', `Bearer ${api.token}`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('MZ\x90\x00binary'));
    expect(exe.status).toBe(422);

    const to = `${uniq('att')}@family.test`;
    await sendNow(api, {
      fields: fields('With file'),
      body: 'See attached.',
      attachments: [file],
      audience: [{ type: 'emails', items: [{ email: to }] }],
    });
    const [mail] = sentTo(to);
    expect(mail!.attachments?.[0]).toMatchObject({
      filename: 'invite.pdf',
      contentType: 'application/pdf',
    });
    // Another school's file key is refused.
    const res = await B.admin.api.post('/email/mailings', {
      name: 'x',
      kind: 'SEND',
      mode: 'MANUAL',
      fields: fields('x'),
      attachments: [file],
      audience: [{ type: 'emails', items: [{ email: to }] }],
    });
    expect(res.status).toBe(422);
  });
});

describe('lists and unsubscribe', () => {
  let listId: string;
  const member = `${uniq('sub')}@family.test`;
  const other = `${uniq('sub2')}@family.test`;

  it('keeps several named lists and sends a subscription email to one', async () => {
    listId = ok(await api.post('/email/lists', { name: 'Newsletter' }), 201).id;
    ok(await api.post('/email/lists', { name: 'Alumni' }), 201);
    const dup = await api.post('/email/lists', { name: 'Newsletter' });
    expect(dup.status).toBe(409);
    ok(
      await api.post(`/email/lists/${listId}/members`, {
        items: [{ email: member }, { email: other }],
      }),
    );
    const lists = ok<Json[]>(await api.get('/email/lists'));
    expect(lists.find((l) => l.id === listId)).toMatchObject({ subscribed: 2, unsubscribed: 0 });
    await sendNow(api, {
      kind: 'SUBSCRIPTION',
      fields: fields('December news'),
      body: 'Hello!',
      audience: [{ type: 'lists', ids: [listId] }],
    });
    expect(sentTo(member)).toHaveLength(1);
  });

  it('“leave this list” stops that list only; “stop all” stops every email but important ones', async () => {
    const token = /\/e\/o\/([\w-]+)\.gif/.exec(sentTo(member).at(-1)!.html!)![1];
    const page = await h.http.get(`/api/v1/e/u/${token}`);
    expect(page.text).toContain('Only “Newsletter”');
    await h.http.get(`/api/v1/e/u/${token}?confirm=1&scope=LIST&reason=TOO_MANY`);
    const left = ok<Json[]>(await api.get('/email/lists'));
    expect(left.find((l) => l.id === listId)).toMatchObject({ subscribed: 1, unsubscribed: 1 });
    const unsub = await api.get('/email/unsubscribes');
    expect(unsub.body.data[0]).toMatchObject({
      email: member,
      scope: 'LIST',
      list: 'Newsletter',
      reason: 'TOO_MANY',
    });

    // A one-off email still reaches them.
    await sendNow(api, {
      fields: fields('Open day'),
      audience: [{ type: 'emails', items: [{ email: member }] }],
    });
    expect(sentTo(member)).toHaveLength(2);

    // Stop all: later normal emails skip them, important ones do not.
    const t2 = /\/e\/o\/([\w-]+)\.gif/.exec(sentTo(member).at(-1)!.html!)![1];
    await h.http.get(`/api/v1/e/u/${t2}?confirm=1&reason=NOT_RELEVANT`);
    const p = ok(
      await api.post('/email/audience/preview', {
        audience: [{ type: 'emails', items: [{ email: member }] }],
      }),
    );
    expect(p).toMatchObject({ count: 0, skipped: { unsubscribed: 1 } });
    await sendNow(api, {
      important: true,
      fields: fields('School closed tomorrow'),
      audience: [{ type: 'emails', items: [{ email: member }] }],
    });
    const last = sentTo(member).at(-1)!;
    expect(last.subject).toBe('School closed tomorrow');
    expect(last.html).not.toContain('/e/u/'); // important: no unsubscribe link
  });

  it('a list in use by a subscription email cannot be deleted', async () => {
    const sub = ok(
      await api.post('/email/mailings', {
        name: 'Weekly',
        kind: 'SUBSCRIPTION',
        mode: 'AUTO',
        frequency: 'WEEKLY',
        weekday: 1,
        send_time: '09:00',
        start_date: inDays(1),
        fields: fields('Weekly'),
        audience: [{ type: 'lists', ids: [listId] }],
      }),
      201,
    );
    ok(await api.post(`/email/mailings/${sub.id}/activate`));
    const del = await api.delete(`/email/lists/${listId}`);
    expect(del.status).toBe(422);
  });
});

describe('school daily limit on the shared server', () => {
  it('holds a school’s emails past its limit until midnight, but never account emails', async () => {
    // The invitations sent today already count: allow exactly one more.
    const used = ok(await B.admin.api.get('/email/server')).sent_today_shared as number;
    ok(await root.put(`/platform/email/schools/${B.tenantId}`, { daily_limit: used + 1 }));
    const a = `${uniq('l1')}@family.test`;
    const b = `${uniq('l2')}@family.test`;
    await sendNow(B.admin.api, {
      fields: fields('Two people'),
      audience: [{ type: 'emails', items: [{ email: a }, { email: b }] }],
    });
    const rows = await h.deps.db
      .select()
      .from(emailMessages)
      .where(eq(emailMessages.tenantId, B.tenantId));
    const held = rows.filter((r) => r.reasonCode === 'SCHOOL_LIMIT');
    expect(held).toHaveLength(1);
    expect(held[0]!.status).toBe('QUEUED');
    // An invitation still goes out.
    await h.addMember(B.admin.api, [{ role_id: await h.roleId(B.admin.api, 'TEACHER') }]);
    const inv = await h.deps.db
      .select()
      .from(emailMessages)
      .where(
        and(eq(emailMessages.tenantId, B.tenantId), eq(emailMessages.templateKey, 'invitation')),
      );
    expect(inv.at(-1)!.status).toBe('SENT');
    const msgs = await B.admin.api.get('/email/messages?status=QUEUED');
    expect(msgs.body.data[0]).toMatchObject({ reason_code: 'SCHOOL_LIMIT', server: 'SHARED' });
    expect(msgs.body.data[0].reason_hint).toContain('daily allowance');
    ok(await root.put(`/platform/email/schools/${B.tenantId}`, { daily_limit: null }));
  });
});

describe('a school’s own mail server', () => {
  const smtp = {
    host: 'smtp.school-a.invalid',
    port: 465,
    secure: 'ssl',
    user: 'mail@school-a.test',
    password: 'pw',
  };

  it('can be set up only when the super admin allows it', async () => {
    const st = ok(await api.get('/email/server'));
    expect(st).toMatchObject({ own_server_allowed: false, using: 'SHARED', own_server: null });
    const res = await api.put('/email/server', { smtp, senders: {} });
    expect(res.status).toBe(422);
    ok(await root.put(`/platform/email/schools/${A.tenantId}`, { own_server_allowed: true }));
    const saved = ok(
      await api.put('/email/server', {
        smtp,
        senders: { INFO: { email: 'office@school-a.test', name: 'School A Office' } },
      }),
    );
    // Saved but not tested: still the shared server.
    expect(saved).toMatchObject({ own_server_allowed: true, using: 'SHARED' });
    expect(saved.own_server).toMatchObject({ configured: true, verified_at: null });
    expect(saved.own_server.smtp.password_set).toBe(true);
  });

  it('the connection test says which step fails', async () => {
    const r = ok(await api.post('/email/server/test-connection', {}));
    expect(r.ok).toBe(false);
    expect(r.steps[0]).toMatchObject({ step: 'LOOKUP', ok: false });
    expect(r.steps[1]).toMatchObject({ step: 'CONNECT', ok: null });
    expect(r.advice).toContain('server name');
    const c = ok(
      await api.post('/email/server/test-connection', {
        smtp: { host: '127.0.0.1', port: 1, secure: 'none', user: '' },
      }),
    );
    expect(c.steps.slice(0, 2).map((s: Json) => s.ok)).toEqual([true, false]);
  });

  it('once tested, sends through it (and the log says so)', async () => {
    // A real SMTP server is not available in tests: mark the saved details as verified.
    const key = `mail:${A.tenantId}`;
    const [row] = await h.deps.db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.settingKey, key));
    await h.deps.db
      .update(platformSettings)
      .set({ value: { ...(row!.value as Json), verified_at: new Date().toISOString() } })
      .where(eq(platformSettings.settingKey, key));
    expect(ok(await api.get('/email/server')).using).toBe('OWN');
    const to = `${uniq('own')}@family.test`;
    await sendNow(api, {
      fields: fields('Via own'),
      audience: [{ type: 'emails', items: [{ email: to }] }],
    });
    const [mail] = sentTo(to);
    expect(mail!.owner).toBe(A.tenantId);
    expect(mail!.from).toBe('School A Office <office@school-a.test>');
    const log = await api.get('/email/messages?server=OWN');
    expect(log.body.data[0]).toMatchObject({ to_email: to, server: 'OWN' });
    // Changing the password needs a new test.
    const again = ok(
      await api.put('/email/server', { smtp: { ...smtp, password: 'new' }, senders: {} }),
    );
    expect(again.using).toBe('SHARED');
    // The super admin turning it off sends through the shared server at once.
    ok(await root.put(`/platform/email/schools/${A.tenantId}`, { own_server_allowed: false }));
    expect(ok(await api.get('/email/server')).using).toBe('SHARED');
  });
});

describe('tracking', () => {
  it('the super admin sees usage per school and server health', async () => {
    const u = ok(await root.get('/platform/email/schools?days=30'));
    const a = u.schools.find((s: Json) => s.tenant_id === A.tenantId);
    expect(a.sent).toBeGreaterThan(3);
    expect(a).toMatchObject({ own_server_allowed: false, server: 'SHARED' });
    expect(u.totals.sent).toBeGreaterThanOrEqual(a.sent);
    const health = ok(await root.get('/platform/email/health'));
    expect(health).toMatchObject({ server: 'SHARED', status: 'OK' });
    const sh = ok(await api.get('/email/health'));
    expect(sh.server).toBe('SHARED');
  });

  it('a school sees what it sent per day and per action', async () => {
    const mtr = ok(await api.get('/email/metrics?days=7'));
    const own = mtr.trend_by_action.filter((r: Json) => r.action === 'own');
    expect(own.reduce((n: number, r: Json) => n + r.sent, 0)).toBeGreaterThan(3);
    expect(own[0].action_label).toBe('Your emails');
  });

  it('a scheduled one-off goes out at its time', async () => {
    const to = `${uniq('sched')}@family.test`;
    const m = ok(
      await api.post('/email/mailings', {
        name: 'Later',
        kind: 'SEND',
        mode: 'AUTO',
        frequency: 'ONCE',
        send_time: '10:00',
        start_date: inDays(1),
        fields: fields('Later'),
        audience: [{ type: 'emails', items: [{ email: to }] }],
      }),
      201,
    );
    ok(await api.post(`/email/mailings/${m.id}/activate`));
    h.clock.advanceDays(2);
    await emailTick(h.deps);
    expect(sentTo(to)).toHaveLength(1);
  });
});
