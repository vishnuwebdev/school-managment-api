import { and, eq, isNotNull, lte, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { Deps } from '../../container.js';
import { emailMessages, tenantSettings, tenants } from '../../db/schema/index.js';
import type { SenderKind } from '../../infrastructure/mail/mailer.js';
import { classifySmtpError } from '../../infrastructure/mail/smtp.js';
import { randomToken, sha256 } from '../../shared/crypto.js';
import { addMinutes, nextIstMidnight } from '../../shared/time.js';
import { renderEmail, type EmailExtras, type EmailFields } from './layout.js';
import { MailSettingsStore, sentTodayCount, type Brand } from './settings.js';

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
}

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
    if (fields.button) {
      links = [fields.button.url];
      fields = { ...fields, button: { ...fields.button, url: u.click(0) } };
    }
    Object.assign(extras, {
      pixelUrl: u.pixel,
      helpfulYesUrl: u.yes,
      helpfulNoUrl: u.no,
      askUrl: u.ask,
      unsubscribeUrl: input.unsubscribe ? u.unsubscribe : undefined,
    });
  }
  const { html, text } = renderEmail(await brandFor(deps, input.tenantId), fields, extras);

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
  body: { html: string; text: string; data: Record<string, unknown>; unsubscribeUrl?: string },
): Promise<EmailMessageRow> {
  const now = deps.clock.now();
  const attempts = row.attempts + 1;
  // A test send reports its result at once instead of waiting for a retry.
  const canRetry = row.bodyHtml !== null && attempts < MAX_ATTEMPTS && row.templateKey !== 'test';
  const settings = new MailSettingsStore(deps);
  const sender = await settings.sender(row.sender);

  if (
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
      from: sender.from,
      replyTo: sender.replyTo,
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
