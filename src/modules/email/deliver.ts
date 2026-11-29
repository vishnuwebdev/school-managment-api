import { and, eq, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { Deps } from '../../container.js';
import { emailMessages, tenantSettings, tenants } from '../../db/schema/index.js';
import type { SenderKind } from '../../infrastructure/mail/mailer.js';
import { classifySmtpError, type ReasonCode } from '../../infrastructure/mail/smtp.js';
import { renderEmail, type EmailFields } from './layout.js';
import { MailSettingsStore, sentTodayCount, type Brand } from './settings.js';

export type EmailMessageRow = typeof emailMessages.$inferSelect;
export type RecipientType = EmailMessageRow['recipientType'];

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
  /** False for emails carrying one-time links: the body is sent but never stored. */
  storeBody: boolean;
  sourceEventId?: string | null;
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

/**
 * Sends one email and writes its row in the log: SENT, FAILED with the reason, SKIPPED (no
 * address) or QUEUED (daily limit). Never throws for a mail failure, only for database errors.
 */
export async function deliver(deps: Deps, input: DeliverInput): Promise<EmailMessageRow> {
  const now = deps.clock.now();
  const base = {
    tenantId: input.tenantId,
    templateKey: input.templateKey,
    sender: input.sender,
    toEmail: input.to?.trim() || null,
    toName: input.toName?.slice(0, 160) ?? null,
    recipientType: input.recipientType,
    recipientId: input.recipientId ?? null,
    subject: input.fields.subject.slice(0, 300),
    sourceEventId: input.sourceEventId ?? null,
  };
  const write = async (row: Partial<EmailMessageRow> & { status: EmailMessageRow['status'] }) => {
    const id = uuidv7();
    const values = { ...base, reasonCode: null, reasonDetail: null, ...row, id };
    // A retried event updates its earlier row (unique on event, address, template) instead of failing.
    const { id: _id, ...update } = values;
    await deps.db
      .insert(emailMessages)
      .values(values)
      .onDuplicateKeyUpdate({ set: { ...update, attempts: sql`${emailMessages.attempts} + 1` } });
    const where =
      base.sourceEventId && base.toEmail
        ? and(
            eq(emailMessages.sourceEventId, base.sourceEventId),
            eq(emailMessages.toEmail, base.toEmail),
            eq(emailMessages.templateKey, base.templateKey),
          )
        : eq(emailMessages.id, id);
    const [saved] = await deps.db.select().from(emailMessages).where(where);
    return saved!;
  };
  const fail = (
    code: ReasonCode,
    detail: string,
    status: 'FAILED' | 'SKIPPED' | 'QUEUED' = 'FAILED',
  ) => write({ status, reasonCode: code, reasonDetail: detail.slice(0, 500) });

  if (!base.toEmail) return fail('NO_EMAIL', 'No email address on file', 'SKIPPED');

  const settings = new MailSettingsStore(deps);
  const sender = await settings.sender(input.sender);
  if (
    sender.dailyLimit !== null &&
    (await sentTodayCount(deps, input.sender, now)) >= sender.dailyLimit
  ) {
    // shortcut: nothing re-sends QUEUED rows yet, so they wait; the phase 2 retry sweep sends them after midnight IST.
    return fail('DAILY_LIMIT', 'Daily limit reached: sends after midnight IST', 'QUEUED');
  }

  const { html, text } = renderEmail(await brandFor(deps, input.tenantId), input.fields);
  try {
    const { messageId } = await deps.mailer.send({
      to: base.toEmail,
      subject: base.subject,
      text,
      html,
      sender: input.sender,
      from: sender.from,
      replyTo: sender.replyTo,
      template: input.templateKey,
      data: input.data ?? {},
    });
    return write({
      status: 'SENT',
      attempts: 1,
      sentAt: deps.clock.now(),
      smtpMessageId: messageId,
      bodyHtml: input.storeBody ? html : null,
    });
  } catch (err) {
    const e = classifySmtpError(err);
    return write({
      status: 'FAILED',
      attempts: 1,
      reasonCode: e.code,
      reasonDetail: e.detail.slice(0, 500),
      bodyHtml: input.storeBody ? html : null,
    });
  }
}
