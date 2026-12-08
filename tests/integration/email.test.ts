import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emailMessages, invitations } from '../../src/db/schema/index.js';
import { MailError } from '../../src/infrastructure/mail/smtp.js';
import { deliver } from '../../src/modules/email/deliver.js';
import { MailSettingsStore } from '../../src/modules/email/settings.js';
import { systemActor } from '../../src/platform/context.js';
import { createHarness, uniq, type Api, type Harness } from '../helpers.js';

/**
 * Email phase 1: every email is logged with its status and reason; one-time sign-in links are
 * never stored; mail settings never leak a password; each school sees only its own log.
 */
let h: Harness;
let root: Api;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
function ok<T = Json>(res: { status: number; body: Json }, status = 200) {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  return res.body.data as T;
}

const SETTINGS = {
  smtp: {
    host: 'smtp.hostinger.com',
    port: 465,
    secure: 'ssl',
    user: 'noreply@managecampus.in',
    password: 'secret1',
  },
  senders: {
    NOREPLY: { email: 'noreply@managecampus.in', name: 'Manage Campus', daily_limit: null },
    INFO: {
      email: 'info@managecampus.in',
      name: 'Manage Campus',
      reply_to: 'info@managecampus.in',
    },
  },
  brand: {
    name: 'Manage Campus',
    primary: '#1F4FD8',
    accent: '#F5A524',
    phone: '+91 98765 43210',
    email: 'info@managecampus.in',
    address: 'Pune',
  },
};

async function provision(name = uniq('mail')) {
  const tenantId = ok(
    await root.post('/platform/tenants', { code: name, name: `School ${name}` }),
    201,
  ).id as string;
  const email = `${name}-admin@school.test`;
  ok(
    await root.post(`/platform/tenants/${tenantId}/provision`, {
      admin: { email, first_name: 'Asha' },
    }),
  );
  await h.drainOutbox();
  return { tenantId, email };
}

const rowsFor = (tenantId: string, templateKey: string) =>
  h.deps.db
    .select()
    .from(emailMessages)
    .where(and(eq(emailMessages.tenantId, tenantId), eq(emailMessages.templateKey, templateKey)));

beforeAll(async () => {
  h = await createHarness({ mode: 'simple' });
  root = await h.superAdmin();
}, 60_000);
afterAll(() => h.close());

describe('logged delivery', () => {
  it('logs an invitation as SENT without storing its body or token', async () => {
    const { tenantId, email } = await provision();
    const [row] = await rowsFor(tenantId, 'invitation');
    expect(row).toMatchObject({
      status: 'SENT',
      sender: 'NOREPLY',
      toEmail: email,
      bodyHtml: null,
    });
    const token = h.lastToken(email, 'invitation');
    expect(row!.subject).not.toContain(token);
    const sent = h.mailer.sent.at(-1)!;
    expect(sent.html).toContain('Accept invitation');
  });

  it('logs FAILED/MAIL_NOT_SET_UP when mail is not set up, and the invitation can be sent later', async () => {
    h.mailer.failWith = new MailError('MAIL_NOT_SET_UP', 'Email is not set up yet', true);
    try {
      const { tenantId } = await provision();
      const [row] = await rowsFor(tenantId, 'invitation');
      expect(row).toMatchObject({ status: 'FAILED', reasonCode: 'MAIL_NOT_SET_UP' });
      const [inv] = await h.deps.db
        .select()
        .from(invitations)
        .where(eq(invitations.tenantId, tenantId));
      expect(inv!.status).toBe('PENDING');
    } finally {
      h.mailer.failWith = null;
    }
  });

  it('holds emails over the daily limit as QUEUED/DAILY_LIMIT', async () => {
    const store = new MailSettingsStore(h.deps);
    await store.save(
      {
        ...SETTINGS,
        senders: {
          ...SETTINGS.senders,
          REMINDER: { email: 'r@managecampus.in', name: 'Reminders', daily_limit: 1 },
        },
      } as never,
      systemActor(),
    );
    const send = () =>
      deliver(h.deps, {
        tenantId: null,
        templateKey: 'limit-test',
        sender: 'REMINDER',
        to: 'someone@example.com',
        recipientType: 'OTHER',
        storeBody: true,
        fields: { subject: 'Hi', headline: 'Hi', intro: 'x', highlights: [], facts: [] },
      });
    // Earlier runs of this test today may already have used the allowance.
    const first = await send();
    const second = await send();
    expect(['SENT', 'QUEUED']).toContain(first.status);
    expect(second).toMatchObject({ status: 'QUEUED', reasonCode: 'DAILY_LIMIT' });
    expect(second.reasonDetail).toBe('Daily limit reached: sends after midnight IST');
  });

  it('skips a recipient with no email address', async () => {
    const row = await deliver(h.deps, {
      tenantId: null,
      templateKey: 'skip-test',
      sender: 'NOREPLY',
      to: null,
      recipientType: 'OTHER',
      storeBody: true,
      fields: { subject: 'Hi', headline: 'Hi', intro: 'x', highlights: [], facts: [] },
    });
    expect(row).toMatchObject({ status: 'SKIPPED', reasonCode: 'NO_EMAIL' });
  });
});

describe('mail settings', () => {
  it('never returns a password, before or after saving', async () => {
    const saved = ok(await root.put('/platform/email/settings', SETTINGS));
    const got = ok(await root.get('/platform/email/settings'));
    for (const body of [saved, got]) {
      const json = JSON.stringify(body);
      expect(json).not.toContain('secret1');
      expect(json).not.toContain('"password"');
      expect(body.smtp.password_set).toBe(true);
    }
    expect(got.senders.NOREPLY.email).toBe('noreply@managecampus.in');
    expect(got.senders.MARKETING).toMatchObject({ email: '', password_set: false });
  });

  it('keeps the saved password when none is sent', async () => {
    ok(await root.put('/platform/email/settings', SETTINGS));
    const { password: _pw, ...smtp } = SETTINGS.smtp;
    const got = ok(await root.put('/platform/email/settings', { ...SETTINGS, smtp }));
    expect(got.smtp.password_set).toBe(true);
    const cfg = await new MailSettingsStore(h.deps).loadSmtpConfig();
    expect(cfg!.password).toBe('secret1');
  });

  it('rejects a bad port and a bad colour', async () => {
    const bad1 = await root.put('/platform/email/settings', {
      ...SETTINGS,
      smtp: { ...SETTINGS.smtp, port: 70000 },
    });
    const bad2 = await root.put('/platform/email/settings', {
      ...SETTINGS,
      brand: { ...SETTINGS.brand, primary: 'red' },
    });
    expect([bad1.status, bad2.status]).toEqual([422, 422]); // the API answers validation errors with 422
  });

  it('a school admin cannot read the settings', async () => {
    const { email } = await provision();
    const school = (await h.acceptAndLogin(email)).api;
    expect((await school.get('/platform/email/settings')).status).toBe(403);
  });

  it('sends a logged test email', async () => {
    const res = ok(
      await root.post('/platform/email/test', { to: 'me@example.com', sender: 'INFO' }),
    );
    expect(res).toMatchObject({ status: 'SENT', reason_code: null });
    const last = h.mailer.sent.at(-1)!;
    expect(last).toMatchObject({
      to: 'me@example.com',
      from: 'Manage Campus <info@managecampus.in>',
      replyTo: 'info@managecampus.in',
    });
    const [row] = await h.deps.db.select().from(emailMessages).where(eq(emailMessages.id, res.id));
    expect(row).toMatchObject({ tenantId: null, templateKey: 'test', status: 'SENT' });
  });

  it('a failed test email shows the reason', async () => {
    h.mailer.failWith = Object.assign(new Error('Invalid login'), {
      code: 'EAUTH',
      response: '535 Authentication failed',
    });
    try {
      const res = ok(
        await root.post('/platform/email/test', { to: 'me@example.com', sender: 'NOREPLY' }),
      );
      expect(res).toMatchObject({ status: 'FAILED', reason_code: 'AUTH_FAILED' });
      expect(res.reason_label).toBe('Mail server rejected the login: check the password');
    } finally {
      h.mailer.failWith = null;
    }
  });
});

describe('logo for email headers', () => {
  it('is public and 404s for a school without a logo', async () => {
    const { tenantId } = await provision();
    const res = await h.http.get(`/api/v1/e/logo/${tenantId}`);
    expect(res.status).toBe(404);
  });
});

describe('agency email logo', () => {
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const upload = (body: Buffer, type = 'image/png') =>
    h.http
      .put('/api/v1/platform/email/logo?filename=logo.png')
      .set('Authorization', `Bearer ${root.token}`)
      .set('Content-Type', type)
      .send(body);

  it('defaults to the platform logo, switches to an upload, and falls back when it is removed', async () => {
    const saved = ok(
      await root.put('/platform/email/settings', {
        ...SETTINGS,
        brand: { ...SETTINGS.brand, logo_source: 'platform' },
      }),
    );
    expect(saved.brand).toMatchObject({ logo_source: 'platform', logo_upload_url: null });
    expect((await new MailSettingsStore(h.deps).brand()).logo_url).toBe(
      saved.brand.logo_platform_url,
    );
    const platformPng = await h.http.get('/api/v1/e/platform-logo.png');
    expect(platformPng.status).toBe(200);
    expect(platformPng.headers['content-type']).toContain('image/png');

    expect(
      (await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml'))
        .status,
    ).toBe(422);
    const up = await upload(PNG);
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(up.body.data.brand.logo_source).toBe('upload');
    expect((await new MailSettingsStore(h.deps).brand()).logo_url).toBe(
      up.body.data.brand.logo_upload_url,
    );
    const served = await h.http.get('/api/v1/e/agency-logo');
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toContain('image/png');

    // Saving the form keeps the upload.
    const again = ok(
      await root.put('/platform/email/settings', {
        ...SETTINGS,
        brand: { ...SETTINGS.brand, logo_source: 'upload' },
      }),
    );
    expect(again.brand.logo_upload_url).toBe(up.body.data.brand.logo_upload_url);

    const removed = ok(await root.delete('/platform/email/logo'));
    expect(removed.brand).toMatchObject({ logo_source: 'platform', logo_upload_url: null });
    expect((await h.http.get('/api/v1/e/agency-logo')).status).toBe(404);
  });

  it('needs a link when the link option is chosen', async () => {
    const res = await root.put('/platform/email/settings', {
      ...SETTINGS,
      brand: { ...SETTINGS.brand, logo_source: 'link' },
    });
    expect(res.status).toBe(422);
  });
});

describe('sent-email log', () => {
  let a: { tenantId: string; email: string; api: Api };
  let b: { tenantId: string; email: string; api: Api };
  beforeAll(async () => {
    const pa = await provision();
    const pb = await provision();
    // Email is a per-school switch, off until the Super Admin turns it on.
    for (const t of [pa, pb])
      ok(await root.put(`/platform/tenants/${t.tenantId}/apps`, { email: true }));
    a = { ...pa, api: (await h.acceptAndLogin(pa.email)).api };
    b = { ...pb, api: (await h.acceptAndLogin(pb.email)).api };
  });

  it('a school sees only its own emails', async () => {
    const listA = ok<Json[]>(await a.api.get('/email/messages'));
    const inviteA = listA.find((m) => m.template_key === 'invitation');
    expect(inviteA).toMatchObject({ to_email: a.email, status: 'SENT', tenant_id: a.tenantId });
    expect(listA.every((m) => m.tenant_id === a.tenantId)).toBe(true);
    const listB = ok<Json[]>(await b.api.get('/email/messages'));
    expect(listB.some((m) => m.id === inviteA!.id)).toBe(false);
    expect((await b.api.get(`/email/messages/${inviteA!.id}`)).status).toBe(404);
    const one = ok(await a.api.get(`/email/messages/${inviteA!.id}`));
    expect(one).toMatchObject({ body_stored: false, body_html: null });
  });

  it('the agency log shows agency emails, and one school on request', async () => {
    const agency = ok<Json[]>(await root.get('/platform/email/messages?page_size=100'));
    expect(agency.length).toBeGreaterThan(0);
    expect(agency.every((m) => m.tenant_id === null)).toBe(true);
    const forA = ok<Json[]>(await root.get(`/platform/email/messages?tenant_id=${a.tenantId}`));
    expect(forA.some((m) => m.template_key === 'invitation' && m.to_email === a.email)).toBe(true);
  });

  it('filters by reason and status', async () => {
    const limited = ok<Json[]>(await root.get('/platform/email/messages?reason_code=DAILY_LIMIT'));
    expect(limited.length).toBeGreaterThan(0);
    expect(limited.every((m) => m.reason_code === 'DAILY_LIMIT')).toBe(true);
    const failed = ok<Json[]>(await root.get('/platform/email/messages?status=FAILED'));
    expect(failed.every((m) => m.status === 'FAILED')).toBe(true);
  });

  it('summary counts by status and reason', async () => {
    const s = ok(await root.get('/platform/email/messages/summary'));
    expect(s.queued).toBeGreaterThan(0);
    expect(s.by_reason.find((r: Json) => r.reason_code === 'DAILY_LIMIT').count).toBeGreaterThan(0);
    const sa = ok(await a.api.get('/email/messages/summary'));
    expect(sa).toMatchObject({ sent: 1, failed: 0, queued: 0, skipped: 0 });
  });
});
