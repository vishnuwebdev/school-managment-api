import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emailMailings, emailMessages, notices } from '../../src/db/schema/index.js';
import { emailTick } from '../../src/modules/email/mailings.js';
import { sendFeeReminders } from '../../src/modules/email/actions.js';
import { applyBounce } from '../../src/modules/email/bounces.js';
import { deliver } from '../../src/modules/email/deliver.js';
import { tenants } from '../../src/db/schema/index.js';
import { createHarness, uniq, type Api, type Harness } from '../helpers.js';

/**
 * Email suite: action emails with editable templates, subscribers and mailings (manual and
 * scheduled), unsubscribe with a reason, tracking (opens, clicks, helpful votes), questions
 * from emails, retries, and the metrics page. Each school sees only its own.
 */
let h: Harness;
let A: Awaited<ReturnType<Harness['provisionSchool']>>;
let B: Awaited<ReturnType<Harness['provisionSchool']>>;
let api: Api;
let root: Api;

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
let secB: string;
const mailA = `${uniq('ga')}@family.test`;
const mailOff = `${uniq('goff')}@family.test`;
const mailB = `${uniq('gb')}@family.test`;

async function student(section: string, guardian: Json) {
  return ok(
    await api.post('/students', {
      first_name: 'Aarav',
      last_name: uniq('Fam'),
      gender: 'MALE',
      date_of_birth: '2015-04-02',
      guardians: [
        {
          guardian: { first_name: 'Priya', last_name: uniq('P'), ...guardian },
          relationship_type: 'PARENT',
        },
      ],
      enrollment: {
        academic_year_id: yearId,
        class_id: classId,
        section_id: section,
        start_date: daysAgo(60),
      },
    }),
    201,
  );
}

const rows = (tenantId: string | null, templateKey: string) =>
  h.deps.db
    .select()
    .from(emailMessages)
    .where(
      and(
        tenantId ? eq(emailMessages.tenantId, tenantId) : undefined,
        eq(emailMessages.templateKey, templateKey),
      ),
    );

/** The tracking token in the newest email sent to `to`. */
function tokenFor(to: string) {
  const msg = [...h.mailer.sent].reverse().find((m) => m.to === to);
  expect(msg, `no email to ${to}`).toBeTruthy();
  return /\/e\/o\/([\w-]+)\.gif/.exec(msg!.html!)![1]!;
}

beforeAll(async () => {
  h = await createHarness();
  A = await h.provisionSchool({ plan: 'STANDARD' });
  B = await h.provisionSchool({ plan: 'STANDARD' });
  api = A.admin.api;
  root = A.root;
  yearId = ok(
    await api.post('/academic-years', {
      code: 'EY',
      name: '2026-27',
      start_date: daysAgo(120),
      end_date: inDays(200),
    }),
    201,
  ).id;
  ok(await api.post(`/academic-years/${yearId}/activate`, { complete_current: true }));
  classId = ok(await api.post('/academic-classes', { code: 'G8', name: '8', sequence: 8 }), 201).id;
  const sec = async (c: string) =>
    ok(
      await api.post(`/academic-years/${yearId}/sections`, { class_id: classId, code: c, name: c }),
      201,
    ).id as string;
  secA = await sec('A');
  secB = await sec('B');
  await student(secA, { email: mailA, phone: '+91 98765 20001' });
  await student(secA, { email: mailOff, phone: '+91 98765 20002', notify_email: false });
  await student(secA, { phone: '+91 98765 20003' });
  await student(secB, { email: mailB, phone: '+91 98765 20004' });
  await h.drainOutbox();
}, 120_000);
afterAll(() => h.close());

describe('templates', () => {
  it('lists the built-in templates with their audience options', async () => {
    const list = ok<Json[]>(await api.get('/email/templates'));
    const notice = list.find((t) => t.key === 'notice_sent')!;
    expect(notice).toMatchObject({
      enabled: true,
      audience: 'ALL_GUARDIANS',
      source: 'DEFAULT',
      sender: 'INFO',
    });
    expect(notice.audience_options.map((o: Json) => o.value)).toContain('GUARDIANS_AND_TEACHERS');
    expect(list.map((t) => t.key)).toEqual(
      expect.arrayContaining([
        'fee_invoice',
        'payment_receipt',
        'student_absent',
        'exam_results',
        'invitation',
      ]),
    );
  });

  it('refuses a placeholder the template does not offer', async () => {
    const res = await api.put('/email/templates/notice_sent', {
      enabled: true,
      audience: 'ALL_GUARDIANS',
      fields: { subject: 'Hi {{amount}}', headline: 'x', intro: 'x', highlights: [] },
    });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toContain('{{amount}}');
  });

  it('each owner has its own templates and switches; the agency never changes a school’s', async () => {
    const fields = {
      subject: 'News: {{notice_title}}',
      headline: '{{notice_title}}',
      intro: '{{notice_summary}}',
      highlights: ['Read it in the app'],
    };
    ok(
      await api.put('/email/templates/notice_sent', {
        enabled: true,
        audience: 'ALL_GUARDIANS',
        fields,
      }),
    );
    const mine = ok<Json[]>(await api.get('/email/templates'));
    expect(mine.find((t) => t.key === 'notice_sent')).toMatchObject({
      source: 'OWN',
      fields: { subject: 'News: {{notice_title}}' },
    });
    expect(mine.map((t) => t.key)).not.toContain('platform_fee_invoice');
    const other = ok<Json[]>(await B.admin.api.get('/email/templates'));
    expect(other.find((t) => t.key === 'notice_sent')!.source).toBe('DEFAULT');
    // The agency manages its own emails to schools, not the schools' emails.
    const agency = ok<Json[]>(await root.get('/platform/email/templates'));
    expect(agency.map((t) => t.key).sort()).toEqual(
      [
        'invitation',
        'password_reset',
        'platform_fee_invoice',
        'platform_fee_receipt',
        'platform_fee_reminder',
      ].sort(),
    );
    expect(
      (
        await root.put('/platform/email/templates/notice_sent', {
          enabled: false,
          audience: 'OFF',
          fields,
        })
      ).status,
    ).toBe(404);
  });

  it('sends a test of a template with example values', async () => {
    const res = ok(
      await api.post('/email/templates/fee_invoice/test', { to: 'office@school.test' }),
    );
    expect(res.status).toBe('SENT');
    expect(h.mailer.sent.at(-1)!.html).toContain('₹12,500');
  });
});

describe('action emails', () => {
  it('a notice emails the guardians in its audience, with a reason for anyone left out', async () => {
    const n = ok(
      await api.post('/notices', {
        title: 'Annual day',
        summary: 'Friday at 10 AM',
        body: 'Come along.',
        audience: 'SECTIONS',
        section_ids: [secA],
      }),
      201,
    );
    await h.drainOutbox();
    const sent = (await rows(A.tenantId, 'notice_sent')).filter((r) => r.refId === n.id);
    const by = (email: string) => sent.find((r) => r.toEmail === email);
    expect(by(mailA)).toMatchObject({
      status: 'SENT',
      sender: 'INFO',
      recipientType: 'GUARDIAN',
      subject: 'News: Annual day',
    });
    expect(by(mailOff)).toMatchObject({ status: 'SKIPPED', reasonCode: 'EMAIL_OFF' });
    expect(sent.some((r) => r.reasonCode === 'NO_EMAIL')).toBe(true);
    expect(by(mailB)).toBeUndefined(); // section B is not in the audience
    const html = h.mailer.sent.find(
      (m) => m.to === mailA && m.subject === 'News: Annual day',
    )!.html!;
    expect(html).toContain('Was this email helpful?');
    expect(html).toContain('Ask us a question');
    expect(html).not.toContain('Unsubscribe'); // service emails have no unsubscribe
  });

  it('a notice scheduled for later is emailed when it appears, not before', async () => {
    const later = new Date(Date.now() + 3 * DAY).toISOString();
    const n = ok(
      await api.post('/notices', {
        title: 'Sports day',
        summary: 'Next week',
        body: 'x',
        publish_at: later,
      }),
      201,
    );
    await h.drainOutbox();
    expect((await rows(A.tenantId, 'notice_sent')).filter((r) => r.refId === n.id)).toHaveLength(0);
    // Time passes: the notice is now visible and its held event is due.
    const past = new Date(Date.now() - 60_000);
    await h.deps.db
      .update(notices)
      .set({ publishAt: past, createdAt: new Date(past.getTime() - DAY) })
      .where(eq(notices.id, n.id));
    expect((await emailTick(h.deps)).notices).toBeGreaterThanOrEqual(1);
    expect((await emailTick(h.deps)).notices).toBe(0); // done once
    const sent = (await rows(A.tenantId, 'notice_sent')).filter((r) => r.refId === n.id);
    expect(sent.find((r) => r.toEmail === mailA)?.status).toBe('SENT');
  });

  it('turning a template off stops it', async () => {
    const t = ok<Json[]>(await api.get('/email/templates')).find((x) => x.key === 'notice_sent')!;
    ok(
      await api.put('/email/templates/notice_sent', {
        enabled: false,
        audience: t.audience,
        fields: t.fields,
      }),
    );
    const n = ok(await api.post('/notices', { title: 'Quiet', summary: 'x', body: 'x' }), 201);
    await h.drainOutbox();
    expect((await rows(A.tenantId, 'notice_sent')).filter((r) => r.refId === n.id)).toHaveLength(0);
    ok(
      await api.put('/email/templates/notice_sent', {
        enabled: true,
        audience: t.audience,
        fields: t.fields,
      }),
    );
  });
});

describe('subscribers, mailings and unsubscribe', () => {
  let mailingId: string;

  it('picks guardians from the system and adds typed addresses', async () => {
    const cands = ok<Json[]>(await api.get('/email/subscribers/candidates?source=GUARDIAN'));
    const g = cands.find((c) => c.email === mailA)!;
    expect(g).toMatchObject({ subscription: null });
    expect(cands.some((c) => c.email === undefined)).toBe(false);
    const added = ok(
      await api.post('/email/subscribers', {
        items: [
          { email: g.email, name: g.name, source: 'GUARDIAN', source_id: g.id },
          { email: 'friend@family.test', name: 'Friend' },
          { email: 'FRIEND@family.test' },
        ],
      }),
    );
    expect(added).toMatchObject({ added: 2, already_subscribed: 1 });
    expect((await B.admin.api.get('/email/subscribers')).body.meta.subscribed).toBe(0);
  });

  it('sends a mailing now to everyone subscribed, with an unsubscribe link', async () => {
    const m = ok(
      await api.post('/email/mailings', {
        name: 'Monthly newsletter',
        sender: 'SUBSCRIPTION',
        mode: 'MANUAL',
        fields: {
          subject: 'November news',
          headline: 'What happened this month',
          intro: 'Highlights below.',
          highlights: ['Sports day results'],
          button_label: 'Read more',
          button_url: 'https://school.test/news',
        },
      }),
      201,
    );
    mailingId = m.id;
    expect(ok(await api.post(`/email/mailings/${m.id}/send`))).toMatchObject({ recipients: 2 });
    await h.drainOutbox();
    const sent = await h.deps.db
      .select()
      .from(emailMessages)
      .where(eq(emailMessages.mailingId, m.id));
    expect(sent.map((r) => r.status)).toEqual(['SENT', 'SENT']);
    const msg = h.mailer.sent.find((x) => x.to === mailA && x.subject === 'November news')!;
    expect(msg.html).toContain('Unsubscribe from these emails');
    expect(msg.headers?.['List-Unsubscribe']).toMatch(/\/e\/u\//);
    expect(msg.html).not.toContain('https://school.test/news'); // the button goes through the click link
  });

  it('tracks opens, clicks without an open redirect, and helpful votes with a comment', async () => {
    const token = tokenFor(mailA);
    expect((await h.http.get(`/api/v1/e/o/${token}.gif`)).headers['content-type']).toBe(
      'image/gif',
    );
    const click = await h.http.get(`/api/v1/e/c/${token}/0`);
    expect([click.status, click.headers.location]).toEqual([302, 'https://school.test/news']);
    expect((await h.http.get(`/api/v1/e/c/${token}/5`)).status).toBe(404);
    expect((await h.http.get(`/api/v1/e/c/unknown-token-123/0`)).status).toBe(404);
    expect((await h.http.get(`/api/v1/e/h/${token}?v=no`)).text).toContain(
      'What could we do better?',
    );
    await h.http.get(`/api/v1/e/h/${token}?v=no&comment=${encodeURIComponent('Too long')}`);
    const [row] = await h.deps.db
      .select()
      .from(emailMessages)
      .where(and(eq(emailMessages.mailingId, mailingId), eq(emailMessages.toEmail, mailA)));
    expect(row).toMatchObject({
      openCount: 1,
      clickCount: 1,
      helpful: 'NO',
      helpfulComment: 'Too long',
    });
    expect(row!.firstOpenedAt).not.toBeNull();
  });

  it('unsubscribes only after the form is confirmed, records the reason, and skips them next time', async () => {
    const token = tokenFor(mailA);
    const ask = await h.http.get(`/api/v1/e/u/${token}`);
    expect(ask.text).toContain('Unsubscribe?');
    expect(ask.text).toMatch(/\.head\{background:#[0-9a-fA-F]{6};color:#(ffffff|101828);/); // readable on the brand colour
    let subs = (await api.get('/email/subscribers?status=UNSUBSCRIBED')).body;
    expect(subs.data).toHaveLength(0); // a link scanner opening the page does not unsubscribe
    const done = await h.http.get(
      `/api/v1/e/u/${token}?confirm=1&reason=TOO_MANY&text=${encodeURIComponent('Weekly is enough')}`,
    );
    expect(done.text).toContain('You’re unsubscribed');
    subs = (await api.get('/email/subscribers?status=UNSUBSCRIBED')).body;
    expect(subs.data[0]).toMatchObject({
      email: mailA,
      unsubscribe_reason: 'TOO_MANY',
      unsubscribe_text: 'Weekly is enough',
    });
    expect(ok(await api.post(`/email/mailings/${mailingId}/send`))).toMatchObject({
      recipients: 1,
    });
    // Adding them again is refused unless they asked to rejoin.
    expect(ok(await api.post('/email/subscribers', { items: [{ email: mailA }] }))).toMatchObject({
      skipped_unsubscribed: 1,
    });
  });

  it('runs an automatic mailing when due, once', async () => {
    const m = ok(
      await api.post('/email/mailings', {
        name: 'Daily digest',
        sender: 'INFO',
        mode: 'AUTO',
        frequency: 'DAILY',
        send_time: '07:00',
        start_date: daysAgo(1),
        fields: { subject: 'Digest', headline: 'Today', intro: 'x', highlights: [] },
      }),
      201,
    );
    const active = ok(await api.post(`/email/mailings/${m.id}/activate`));
    expect(active.status).toBe('ACTIVE');
    await h.deps.db
      .update(emailMailings)
      .set({ nextRunAt: new Date(Date.now() - 60_000) })
      .where(eq(emailMailings.id, m.id));
    expect((await emailTick(h.deps)).runs).toBe(1);
    expect((await emailTick(h.deps)).runs).toBe(0);
    const after = ok<Json[]>(await api.get('/email/mailings')).find((x) => x.id === m.id)!;
    expect(after.runs).toBe(1);
    expect(new Date(after.next_run_at).getTime()).toBeGreaterThan(Date.now());
    expect(after.sent).toBe(1);
  });
});

describe('questions from emails', () => {
  it('lands in Queries, is answered by email, and is private to the school', async () => {
    const token = tokenFor('friend@family.test');
    const res = await h.http.get(
      `/api/v1/e/q/${token}?question=${encodeURIComponent('When is the PTM?')}&name=Friend`,
    );
    expect(res.text).toContain('we’ve got your question');
    const q = (await api.get('/email/queries?status=OPEN')).body;
    expect(q.data[0]).toMatchObject({
      question: 'When is the PTM?',
      from_email: 'friend@family.test',
      from_name: 'Friend',
    });
    expect((await B.admin.api.get('/email/queries')).body.data).toHaveLength(0);
    expect(
      (await B.admin.api.post(`/email/queries/${q.data[0].id}/answer`, { answer: 'x' })).status,
    ).toBe(404);
    const ans = ok(
      await api.post(`/email/queries/${q.data[0].id}/answer`, { answer: 'On 5 December at 9 AM.' }),
    );
    expect(ans).toMatchObject({ status: 'ANSWERED', email_status: 'SENT' });
    expect(h.mailer.sent.at(-1)).toMatchObject({
      to: 'friend@family.test',
      subject: 'Our reply to your question',
    });
  });
});

describe('agency emails to schools', () => {
  it('a platform fee invoice and its payment are emailed to the school, from the agency', async () => {
    const contact = `${uniq('office')}@school.test`;
    await h.deps.db
      .update(tenants)
      .set({ contactEmail: contact })
      .where(eq(tenants.id, A.tenantId));
    const fee = ok(
      await root.post(`/platform/tenants/${A.tenantId}/school-payments`, {
        session: '2026-27',
        amount_minor: 60_000_00,
        instalments: [
          { amount_minor: 30_000_00, due_on: inDays(2) },
          { amount_minor: 30_000_00, due_on: inDays(120) },
        ],
      }),
      201,
    );
    await h.drainOutbox();
    const inv = (await rows(null, 'platform_fee_invoice')).find((r) => r.toEmail === contact)!;
    expect(inv).toMatchObject({
      status: 'SENT',
      tenantId: null,
      sender: 'REMINDER',
      recipientType: 'SCHOOL',
    });
    expect(h.mailer.sent.find((m) => m.to === contact)!.html).toContain('₹60,000');

    // Due in 2 days → one reminder, not twice.
    expect(await sendFeeReminders(h.deps)).toBeGreaterThanOrEqual(1);
    expect(
      (await rows(null, 'platform_fee_reminder')).filter((r) => r.toEmail === contact),
    ).toHaveLength(1);
    await sendFeeReminders(h.deps);
    expect(
      (await rows(null, 'platform_fee_reminder')).filter((r) => r.toEmail === contact),
    ).toHaveLength(1);

    ok(
      await root.post(`/platform/school-payments/fees/${fee.invoice_id}/payments`, {
        amount_minor: 30_000_00,
        method: 'UPI',
        reference: 'UPI-1',
        received_on: daysAgo(0),
      }),
      201,
    );
    await h.drainOutbox();
    const rc = (await rows(null, 'platform_fee_receipt')).find((r) => r.toEmail === contact)!;
    expect(rc.status).toBe('SENT');
    expect(h.mailer.sent.at(-1)!.html).toContain('Still to pay');
    // The agency log has them; the school's does not.
    const agencyLog = ok<Json[]>(await root.get('/platform/email/messages?page_size=100'));
    expect(agencyLog.some((m) => m.template_key === 'platform_fee_receipt')).toBe(true);
    expect(
      ok<Json[]>(await api.get('/email/messages?page_size=100')).some((m) =>
        m.template_key.startsWith('platform_fee'),
      ),
    ).toBe(false);
  });

  it('the agency picks active schools: contact email and School Admins', async () => {
    const c = ok<Json[]>(await root.get('/platform/email/subscribers/candidates?source=SCHOOL'));
    expect(
      c.some((x) => x.detail === 'School Admin' && x.email === A.adminEmail.toLowerCase()),
    ).toBe(true);
  });
});

describe('status, log detail and the overview for a new school', () => {
  it('a school sees whether sending is set up, its sender addresses and its brand', async () => {
    const s = ok(await B.admin.api.get('/email/status'));
    expect(s).toMatchObject({ ready: true, driver: 'memory' });
    expect(s.senders.map((x: Json) => x.kind)).toEqual([
      'NOREPLY',
      'SUBSCRIPTION',
      'MARKETING',
      'INFO',
      'REMINDER',
    ]);
    expect(s.brand.name).toMatch(/^School /);
  });

  it('a school that never sent anything still gets a full overview with a checklist', async () => {
    const m = ok(await B.admin.api.get('/email/metrics?days=30'));
    expect(m.setup).toMatchObject({
      mail_ready: true,
      templates_on: 6,
      templates_total: 6,
      subscribers: 0,
      mailings: 0,
    });
    expect(m.templates.map((t: Json) => t.template_key)).toEqual(
      expect.arrayContaining([
        'notice_sent',
        'fee_invoice',
        'payment_receipt',
        'student_absent',
        'exam_results',
      ]),
    );
    expect(m.templates.every((t: Json) => t.health === 'NOT_ENOUGH_DATA')).toBe(true);
  });

  it('the log shows whether each email was opened, clicked and rated', async () => {
    const list = ok<Json[]>(await api.get('/email/messages?page_size=100'));
    const opened = list.find((x) => x.to_email === mailA && x.first_opened_at);
    expect(opened).toMatchObject({ open_count: 1, click_count: 1, helpful: 'NO', tracked: true });
  });

  it('a mailing can be test-sent to one address without a run', async () => {
    const m = ok<Json[]>(await api.get('/email/mailings')).find(
      (x) => x.name === 'Monthly newsletter',
    )!;
    const r = ok(await api.post(`/email/mailings/${m.id}/test`, { to: 'me@school.test' }));
    expect(r.status).toBe('SENT');
    expect(h.mailer.sent.at(-1)!.subject).toBe('[Test] November news');
    const after = ok<Json[]>(await api.get('/email/mailings')).find((x) => x.id === m.id)!;
    expect(after.runs).toBe(m.runs);
  });

  it('the platform can look at one school’s numbers', async () => {
    const m = ok(await root.get(`/platform/email/metrics?days=30&tenant_id=${A.tenantId}`));
    expect(m.templates.some((t: Json) => t.template_key === 'notice_sent' && t.sent > 0)).toBe(
      true,
    );
  });
});

describe('bounces', () => {
  it('a bounce report marks that email FAILED with the receiving server’s reason', async () => {
    ok(await api.post('/email/templates/payment_receipt/test', { to: 'gone@nowhere.test' }));
    const [row] = await h.deps.db
      .select()
      .from(emailMessages)
      .where(eq(emailMessages.toEmail, 'gone@nowhere.test'));
    expect(row!.status).toBe('SENT');
    // The memory mailer gives no Message-ID, so the match is by recipient (latest sent email).
    const delayed = await applyBounce(h.deps, {
      recipient: 'gone@nowhere.test',
      originalMessageId: null,
      status: '4.4.1',
      action: 'delayed',
      diagnostic: 'try later',
    });
    expect(delayed).toBe(false);
    const done = await applyBounce(h.deps, {
      recipient: 'gone@nowhere.test',
      originalMessageId: null,
      status: '5.1.1',
      action: 'failed',
      diagnostic: '550 User unknown',
    });
    expect(done).toBe(true);
    const [after] = await h.deps.db
      .select()
      .from(emailMessages)
      .where(eq(emailMessages.id, row!.id));
    expect(after).toMatchObject({
      status: 'FAILED',
      reasonCode: 'RECIPIENT_REJECTED',
      reasonDetail: 'Bounced (5.1.1): 550 User unknown',
    });
  });

  it('the inbox settings round-trip and stay off until turned on', async () => {
    const s = ok(await root.get('/platform/email/settings'));
    expect(s.imap).toMatchObject({ enabled: false, port: 993 });
    const saved = ok(
      await root.put('/platform/email/settings', {
        smtp: {
          host: 'smtp.hostinger.com',
          port: 465,
          secure: 'ssl',
          user: 'noreply@mc.in',
          password: 'x',
        },
        senders: {},
        brand: {
          name: 'Manage Campus',
          primary: '#1F4FD8',
          accent: '#F5A524',
          logo_url: 'https://mc.in/logo.png',
        },
        imap: { enabled: true, host: 'imap.hostinger.com', port: 993 },
      }),
    );
    expect(saved.imap).toEqual({ enabled: true, host: 'imap.hostinger.com', port: 993 });
    expect(saved.brand.logo_url).toBe('https://mc.in/logo.png');
    // Off again, so the minute job in later tests never dials a real inbox.
    ok(
      await root.put('/platform/email/settings', {
        ...saved,
        senders: {},
        smtp: { ...saved.smtp, password: null },
        imap: { ...saved.imap, enabled: false },
      }),
    );
  });
});

describe('retries', () => {
  it('a temporary failure waits and is re-sent by the minute job', async () => {
    h.mailer.failWith = Object.assign(new Error('try later'), {
      responseCode: 451,
      response: '451 try later',
    });
    const before = h.mailer.sent.length;
    let row!: Json;
    try {
      await deliver(h.deps, {
        tenantId: A.tenantId,
        templateKey: 'payment_receipt',
        sender: 'NOREPLY',
        to: 'retry@school.test',
        recipientType: 'OTHER',
        storeBody: true,
        fields: { subject: 'Receipt', headline: 'Thanks', intro: 'x', highlights: [], facts: [] },
      });
      row = (
        await h.deps.db
          .select()
          .from(emailMessages)
          .where(eq(emailMessages.toEmail, 'retry@school.test'))
      )[0]!;
      expect(row).toMatchObject({ status: 'QUEUED', reasonCode: 'TEMPORARY_REJECT', attempts: 1 });
    } finally {
      h.mailer.failWith = null;
    }
    await h.deps.db
      .update(emailMessages)
      .set({ nextAttemptAt: new Date(Date.now() - 1000) })
      .where(eq(emailMessages.id, row.id));
    expect((await emailTick(h.deps)).retried).toBeGreaterThanOrEqual(1);
    const [after] = await h.deps.db
      .select()
      .from(emailMessages)
      .where(eq(emailMessages.id, row.id));
    expect(after).toMatchObject({ status: 'SENT', attempts: 2, reasonCode: null });
    expect(h.mailer.sent.length).toBe(before + 1);
  });
});

describe('metrics', () => {
  it('shows totals, a scored row per email, feedback and unsubscribe reasons', async () => {
    const m = ok(await api.get('/email/metrics?days=30'));
    expect(m.totals.sent).toBeGreaterThan(0);
    expect(m.totals.helpful_rate).toBe(0);
    expect(m.totals.unsubscribes).toBe(1);
    const news = m.templates.find((t: Json) => t.name === 'Mailing: Monthly newsletter');
    expect(news).toMatchObject({
      acted_label: 'Clicked the button',
      unsubscribes: 1,
      health: 'NOT_ENOUGH_DATA',
    });
    expect(news.open_rate).toBeGreaterThan(0);
    expect(m.templates.find((t: Json) => t.template_key === 'notice_sent').acted_label).toBe(
      'Read in the app within 3 days',
    );
    expect(m.feedback[0]).toMatchObject({ comment: 'Too long', vote: 'NO' });
    expect(m.unsubscribe_reasons).toEqual([{ reason: 'TOO_MANY', count: 1 }]);
    expect(m.trend.length).toBeGreaterThan(0);
    const other = ok(await B.admin.api.get('/email/metrics?days=30'));
    expect(other.totals.unsubscribes).toBe(0);
    expect((await api.get('/email/metrics?days=12')).status).toBe(422);
  });

  it('the agency sees its own numbers', async () => {
    const m = ok(await root.get('/platform/email/metrics?days=7'));
    expect(m.templates.every((t: Json) => t.template_key !== 'notice_sent')).toBe(true);
  });
});
