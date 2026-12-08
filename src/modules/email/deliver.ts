import { and, eq, isNotNull, lte, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { Deps } from '../../container.js';
import {
  emailMailings,
  emailMessages,
  tenantSettings,
  tenants,
  type MailingAttachment,
} from '../../db/schema/index.js';
import type { SenderKind } from '../../infrastructure/mail/mailer.js';
import { classifySmtpError } from '../../infrastructure/mail/smtp.js';
import { randomToken, sha256 } from '../../shared/crypto.js';
import { addMinutes, nextIstMidnight } from '../../shared/time.js';
import { renderEmail, type EmailExtras, type EmailFields } from './layout.js';
import {
  MailSettingsStore,
  mailRoute,
  schoolSentTodayOnShared,
  sentTodayCount,
  type Brand,
} from './settings.js';

export type EmailMessageRow = typeof emailMessages.$inferSelect;
export type RecipientType = EmailMessageRow['recipientType'];

/** Tries per email before it is marked FAILED (first send + retries). */
export const MAX_ATTEMPTS = 4;

export interface DeliverInput {
  /** NULL = the agency is the sender. */
  tenantId: string | null;
  templateKey: string;
  sender: SenderKind;
  to: string | null;
  toName?: string | null;
  recipientType: RecipientType;
  recipientId?: string | null;
  fields: EmailFields;
  /**
   * False for emails carrying one-time links: the body is sent but never stored, links are not
   * tracked, and a failure is not retried (a retry would need the body).
   */
  storeBody: boolean;
  sourceEventId?: string | null;
  /** The record the email is about (fee demand, notice, exam). */
  refId?: string | null;
  mailingId?: string | null;
  runId?: string | null;
  /** Mailings: adds the unsubscribe link and header. */
  unsubscribe?: boolean;
  /** Reason to skip without sending (guardian turned email off, unsubscribed). */
  skip?: { code: 'EMAIL_OFF' | 'UNSUBSCRIBED'; detail: string };
  /** Kept for drivers/tests that look at it (invitation token, …); never stored. */
  data?: Record<string, unknown>;
  /** Skips unsubscribes and the school's daily limit (urgent notices). */
  important?: boolean;
  /** The subscriber list the recipient came from. */
  listId?: string | null;
  /** Files to send (stored with FileStorage). Mailings load theirs again on a retry. */
  attachments?: MailingAttachment[];
}

/** Account emails are never held by a school's daily limit. */
const NEVER_HELD = new Set(['invitation', 'password_reset', 'test', 'query_answer']);

/** The school's logo, colours and contact details; the agency brand when `tenantId` is null. */
export async function brandFor(
  deps: Pick<Deps, 'db' | 'env'>,
  tenantId: string | null,
): Promise<Brand> {
  const agency = await new MailSettingsStore(deps).brand();
  if (!tenantId) return agency;
  const [row] = await deps.db
    .select({ t: tenants, s: tenantSettings })
    .from(tenants)
    .leftJoin(tenantSettings, eq(tenantSettings.tenantId, tenants.id))
    .where(eq(tenants.id, tenantId));
  if (!row) return agency;
  const { t, s } = row;
  return {
    name: t.name,
    primary: s?.brandPrimaryColor ?? agency.primary,
    accent: s?.brandAccentColor ?? agency.accent,
    logo_url: s?.logoFileId ? `${deps.env.PUBLIC_API_URL}/api/v1/e/logo/${t.id}` : null,
    phone: t.contactPhone ?? '',
    email: t.contactEmail ?? '',
    address: [t.addressLine1, t.addressLine2, t.city, t.state, t.postalCode]
      .filter(Boolean)
      .join(', '),
  };
}

/** Public links of one email (open pixel, clicks, votes, questions, unsubscribe). */
export function trackingUrls(deps: Pick<Deps, 'env'>, token: string) {
  const base = `${deps.env.PUBLIC_API_URL}/api/v1/e`;
  return {
    pixel: `${base}/o/${token}.gif`,
    click: (n: number) => `${base}/c/${token}/${n}`,
    yes: `${base}/h/${token}?v=yes`,
    no: `${base}/h/${token}?v=no`,
    ask: `${base}/q/${token}`,
    unsubscribe: `${base}/u/${token}`,
  };
}

const byId = async (deps: Deps, id: string) =>
  (await deps.db.select().from(emailMessages).where(eq(emailMessages.id, id)))[0]!;

/**
 * Sends one email and writes its row in the log: SENT, FAILED with the reason, SKIPPED (no
 * address, turned off), or QUEUED (daily limit, or a failure that will be retried). Never throws
 * for a mail failure, only for database errors.
 */
export async function deliver(deps: Deps, input: DeliverInput): Promise<EmailMessageRow> {
  const id = uuidv7();
  const to = input.to?.trim().toLowerCase() || null;
  const track = input.storeBody;
  const token = track ? randomToken(24) : null;
  const base = {
    id,
    tenantId: input.tenantId,
    templateKey: input.templateKey,
    sender: input.sender,
    toEmail: to,
    toName: input.toName?.slice(0, 160) ?? null,
    recipientType: input.recipientType,
    recipientId: input.recipientId ?? null,
    subject: input.fields.subject.slice(0, 300),
    sourceEventId: input.sourceEventId ?? null,
    refId: input.refId ?? null,
    mailingId: input.mailingId ?? null,
    runId: input.runId ?? null,
    tokenHash: token ? sha256(token) : null,
    important: input.important ?? false,
    listId: input.listId ?? null,
  };

  if (!to || input.skip) {
    const [code, detail] = input.skip
      ? [input.skip.code, input.skip.detail]
      : (['NO_EMAIL', 'No email address on file'] as const);
    await deps.db
      .insert(emailMessages)
      .values({ ...base, status: 'SKIPPED', reasonCode: code, reasonDetail: detail })
      .onDuplicateKeyUpdate({ set: { status: 'SKIPPED' } });
    return byId(deps, id).then((r) => r ?? findEventRow(deps, base));
  }

  let fields = input.fields;
  let links: string[] | null = null;
  const extras: EmailExtras = {};
  if (token) {
    const u = trackingUrls(deps, token);
    const tracked: string[] = [];
    // Each link gets a tracked address by position; past 20 the original is kept (route limit).
    const track = (url: string) => (tracked.length > 20 ? url : u.click(tracked.push(url) - 1));
    if (fields.button)
      fields = { ...fields, button: { ...fields.button, url: track(fields.button.url) } };
    extras.mapLink = track;
    // `links` is read after rendering (the body's links are added while it renders).
    links = tracked;
    Object.assign(extras, {
      pixelUrl: u.pixel,
      helpfulYesUrl: u.yes,
      helpfulNoUrl: u.no,
      askUrl: u.ask,
      unsubscribeUrl: input.unsubscribe ? u.unsubscribe : undefined,
    });
  }
  const { html, text } = renderEmail(await brandFor(deps, input.tenantId), fields, extras);
  if (links && !links.length) links = null;

  // A retried event finds its earlier row (unique on event, address, template).
  await deps.db
    .insert(emailMessages)
    .values({
      ...base,
      status: 'QUEUED',
      links,
      bodyHtml: input.storeBody ? html : null,
      bodyText: input.storeBody ? text : null,
    })
    .onDuplicateKeyUpdate({ set: { tokenHash: base.tokenHash, links } });
  const row = (await byId(deps, id)) ?? (await findEventRow(deps, base));
  if (row.status === 'SENT' || row.status === 'SKIPPED') return row; // already done earlier

  return sendRow(deps, row, {
    html,
    text,
    data: input.data ?? {},
    unsubscribeUrl: extras.unsubscribeUrl,
    attachments: input.attachments,
  });
}

async function findEventRow(
  deps: Deps,
  b: { sourceEventId: string | null; toEmail: string | null; templateKey: string },
) {
  const [row] = await deps.db
    .select()
    .from(emailMessages)
    .where(
      and(
        eq(emailMessages.sourceEventId, b.sourceEventId ?? ''),
        eq(emailMessages.toEmail, b.toEmail ?? ''),
        eq(emailMessages.templateKey, b.templateKey),
      ),
    );
  return row!;
}

/** One attempt at handing a logged email to the mail server; updates its row. */
async function sendRow(
  deps: Deps,
  row: EmailMessageRow,
  body: {
    html: string;
    text: string;
    data: Record<string, unknown>;
    unsubscribeUrl?: string;
    attachments?: MailingAttachment[];
  },
): Promise<EmailMessageRow> {
  const now = deps.clock.now();
  const attempts = row.attempts + 1;
  // A test send reports its result at once instead of waiting for a retry.
  const canRetry = row.bodyHtml !== null && attempts < MAX_ATTEMPTS && row.templateKey !== 'test';
  const route = await mailRoute(deps, row.tenantId);
  const sender = await route.store.sender(row.sender);
  const server = route.server;
  if (row.server !== server)
    await deps.db.update(emailMessages).set({ server }).where(eq(emailMessages.id, row.id));

  // The school's own allowance on the shared server (set by the super admin).
  if (
    server === 'SHARED' &&
    row.tenantId &&
    route.dailyLimit !== null &&
    !row.important &&
    !NEVER_HELD.has(row.templateKey) &&
    (await schoolSentTodayOnShared(deps, row.tenantId, now)) >= route.dailyLimit
  ) {
    await deps.db
      .update(emailMessages)
      .set({
        status: row.bodyHtml !== null ? 'QUEUED' : 'FAILED',
        reasonCode: 'SCHOOL_LIMIT',
        reasonDetail: `School daily limit of ${route.dailyLimit} reached: sends after midnight IST`,
        nextAttemptAt: row.bodyHtml !== null ? nextIstMidnight(now) : null,
      })
      .where(eq(emailMessages.id, row.id));
    return byId(deps, row.id);
  }

  if (
    server === 'SHARED' &&
    sender.dailyLimit !== null &&
    (await sentTodayCount(deps, row.sender, now)) >= sender.dailyLimit
  ) {
    await deps.db
      .update(emailMessages)
      .set({
        status: row.bodyHtml !== null ? 'QUEUED' : 'FAILED',
        reasonCode: 'DAILY_LIMIT',
        reasonDetail: 'Daily limit reached: sends after midnight IST',
        nextAttemptAt: row.bodyHtml !== null ? nextIstMidnight(now) : null,
      })
      .where(eq(emailMessages.id, row.id));
    return byId(deps, row.id);
  }

  try {
    const { messageId } = await deps.mailer.send({
      to: row.toEmail!,
      subject: row.subject,
      text: body.text,
      html: body.html,
      sender: row.sender,
      from: await fromFor(deps, row.tenantId, server, sender.from ?? sender.loginAddress),
      replyTo: sender.replyTo ?? (await schoolReplyTo(deps, row.tenantId, server)),
      owner: server === 'OWN' ? row.tenantId : null,
      attachments: await loadAttachments(
        deps,
        body.attachments ?? (await mailingAttachments(deps, row.mailingId)),
      ),
      template: row.templateKey,
      data: body.data,
      headers: body.unsubscribeUrl ? { 'List-Unsubscribe': `<${body.unsubscribeUrl}>` } : undefined,
    });
    await deps.db
      .update(emailMessages)
      .set({
        status: 'SENT',
        attempts,
        sentAt: deps.clock.now(),
        smtpMessageId: messageId,
        reasonCode: null,
        reasonDetail: null,
        nextAttemptAt: null,
      })
      .where(eq(emailMessages.id, row.id));
  } catch (err) {
    const e = classifySmtpError(err);
    const retry = e.retryable && canRetry;
    await deps.db
      .update(emailMessages)
      .set({
        status: retry ? 'QUEUED' : 'FAILED',
        attempts,
        reasonCode: e.code,
        reasonDetail: e.detail.slice(0, 500),
        nextAttemptAt: retry ? addMinutes(now, 10 * attempts) : null,
      })
      .where(eq(emailMessages.id, row.id));
  }
  return byId(deps, row.id);
}

/**
 * Re-sends QUEUED emails whose time has come (after the daily limit resets, or after a
 * temporary failure). Each row is claimed first so two workers never send it twice.
 */
export async function retryDue(deps: Deps, limit = 50): Promise<number> {
  const now = deps.clock.now();
  const due = await deps.db
    .select()
    .from(emailMessages)
    .where(
      and(
        eq(emailMessages.status, 'QUEUED'),
        lte(emailMessages.nextAttemptAt, now),
        isNotNull(emailMessages.bodyHtml),
      ),
    )
    .limit(limit);
  let sent = 0;
  for (const row of due) {
    const [claim] = await deps.db
      .update(emailMessages)
      .set({ nextAttemptAt: addMinutes(now, 5) })
      .where(
        and(eq(emailMessages.id, row.id), eq(emailMessages.nextAttemptAt, row.nextAttemptAt!)),
      );
    if (!(claim as unknown as { affectedRows: number }).affectedRows) continue;
    const after = await sendRow(deps, row, {
      html: row.bodyHtml!,
      text: row.bodyText ?? '',
      data: {},
      unsubscribeUrl: row.mailingId ? extractUnsubscribe(row.bodyText) : undefined,
    });
    if (after.status === 'SENT') sent++;
  }
  return sent;
}

const extractUnsubscribe = (text: string | null) =>
  text?.match(/Unsubscribe: (\S+)/)?.[1] ?? undefined;

/** Marks one email opened (pixel) — counts every load, keeps the first time. */
export async function recordOpen(deps: Deps, token: string) {
  await deps.db
    .update(emailMessages)
    .set({
      openCount: sql`${emailMessages.openCount} + 1`,
      firstOpenedAt: sql`COALESCE(${emailMessages.firstOpenedAt}, ${deps.clock.now()})`,
    })
    .where(eq(emailMessages.tokenHash, sha256(token)));
}

/** The URL behind tracked link `n`; null when the token or link is unknown (no open redirect). */
export async function recordClick(deps: Deps, token: string, n: number): Promise<string | null> {
  const [row] = await deps.db
    .select({ id: emailMessages.id, links: emailMessages.links })
    .from(emailMessages)
    .where(eq(emailMessages.tokenHash, sha256(token)));
  const url = row?.links?.[n];
  if (!row || !url) return null;
  const now = deps.clock.now();
  await deps.db
    .update(emailMessages)
    .set({
      clickCount: sql`${emailMessages.clickCount} + 1`,
      firstClickedAt: sql`COALESCE(${emailMessages.firstClickedAt}, ${now})`,
      // A click proves the email was opened even when images were blocked.
      firstOpenedAt: sql`COALESCE(${emailMessages.firstOpenedAt}, ${now})`,
    })
    .where(eq(emailMessages.id, row.id));
  return url;
}

export async function messageByToken(deps: Deps, token: string) {
  const [row] = await deps.db
    .select()
    .from(emailMessages)
    .where(eq(emailMessages.tokenHash, sha256(token)));
  return row ?? null;
}

/**
 * On the shared server a school's email carries the school's name ("St. Mary's <noreply@…>") so
 * parents see who it is from; the address stays the platform's (it is the one allowed to send).
 */
async function fromFor(
  deps: Deps,
  tenantId: string | null,
  server: 'SHARED' | 'OWN',
  from: string | undefined,
) {
  if (!tenantId || server === 'OWN' || !from) return from;
  const address = from.match(/<([^>]+)>/)?.[1] ?? from;
  const [t] = await deps.db
    .select({ name: tenants.name })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  return t ? `"${t.name.replace(/["\\\r\n]/g, '')}" <${address}>` : from;
}

/** Replies to a school's email on the shared server go to the school, not the platform. */
async function schoolReplyTo(deps: Deps, tenantId: string | null, server: 'SHARED' | 'OWN') {
  if (!tenantId || server === 'OWN') return undefined;
  const [t] = await deps.db
    .select({ email: tenants.contactEmail })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  return t?.email ?? undefined;
}

async function mailingAttachments(deps: Deps, mailingId: string | null) {
  if (!mailingId) return undefined;
  const [m] = await deps.db
    .select({ a: emailMailings.attachments })
    .from(emailMailings)
    .where(eq(emailMailings.id, mailingId));
  return m?.a ?? undefined;
}

/** Reads attachment files; a file missing from storage is left out rather than failing the email. */
async function loadAttachments(deps: Deps, list: MailingAttachment[] | undefined) {
  if (!list?.length) return undefined;
  const out: { filename: string; content: Buffer; contentType: string }[] = [];
  for (const a of list) {
    const content = await deps.storage.get(a.key);
    if (content) out.push({ filename: a.name, content, contentType: a.mime });
    else deps.log.warn({ key: a.key }, 'email attachment missing from storage');
  }
  return out;
}
