import { and, count, desc, eq, gte, isNull, like, lt, or, type SQL } from 'drizzle-orm';
import type { Deps } from '../../container.js';
import { emailMessages, files, tenantSettings } from '../../db/schema/index.js';
import type { SenderKind } from '../../infrastructure/mail/mailer.js';
import type { ReasonCode } from '../../infrastructure/mail/smtp.js';
import type { Actor } from '../../platform/context.js';
import { NotFoundError } from '../../shared/errors.js';
import { offsetOf, pageOf } from '../../shared/pagination.js';
import type { MessagesQuery } from './email.schemas.js';
import { deliver, type EmailMessageRow } from './deliver.js';
import { MailSettingsStore, type MailSettingsInput } from './settings.js';

/** What each reason means to an admin (spec §6). One place, used by every screen. */
export const REASON_LABELS: Record<ReasonCode, string> = {
  NO_EMAIL: 'No email address on file',
  EMAIL_OFF: 'Guardian has email notifications turned off',
  UNSUBSCRIBED: 'Unsubscribed from mailings',
  INVALID_ADDRESS: 'The email address is not valid',
  MAIL_NOT_SET_UP: 'Email sending is not set up yet by the platform administrator',
  AUTH_FAILED: 'Mail server rejected the login: check the password',
  SERVER_UNREACHABLE: 'Couldn’t reach the mail server',
  RECIPIENT_REJECTED: 'Receiving server refused this address',
  TEMPORARY_REJECT: 'Receiving server said try later',
  DAILY_LIMIT: 'Daily sending limit reached',
  OTHER: 'Unexpected error',
};

export function presentMessage(r: EmailMessageRow, withBody = false) {
  return {
    id: r.id,
    tenant_id: r.tenantId,
    created_at: r.createdAt,
    template_key: r.templateKey,
    sender: r.sender,
    to_email: r.toEmail,
    to_name: r.toName,
    recipient_type: r.recipientType,
    subject: r.subject,
    status: r.status,
    reason_code: r.reasonCode,
    reason_label: r.reasonCode ? REASON_LABELS[r.reasonCode] : null,
    reason_detail: r.reasonDetail,
    attempts: r.attempts,
    sent_at: r.sentAt,
    first_opened_at: r.firstOpenedAt,
    open_count: r.openCount,
    first_clicked_at: r.firstClickedAt,
    click_count: r.clickCount,
    helpful: r.helpful,
    helpful_comment: r.helpfulComment,
    tracked: r.tokenHash !== null,
    ...(withBody ? { body_stored: r.bodyHtml !== null, body_html: r.bodyHtml } : {}),
  };
}

/** UTC instant of 00:00 IST on an India date (YYYY-MM-DD). */
const istMidnight = (d: string) => new Date(`${d}T00:00:00+05:30`);

/** Whose log: one school, or the agency's own emails (tenant_id NULL). */
type Owner = { tenantId: string | null };

function ownerWhere(o: Owner): SQL {
  return o.tenantId ? eq(emailMessages.tenantId, o.tenantId) : isNull(emailMessages.tenantId);
}

function dateWhere(q: { from?: string; to?: string }): SQL[] {
  const w: SQL[] = [];
  if (q.from) w.push(gte(emailMessages.createdAt, istMidnight(q.from)));
  if (q.to) w.push(lt(emailMessages.createdAt, new Date(istMidnight(q.to).getTime() + 86_400_000)));
  return w;
}

export class EmailService {
  readonly settings: MailSettingsStore;
  constructor(readonly deps: Deps) {
    this.settings = new MailSettingsStore(deps);
  }

  saveSettings(input: MailSettingsInput, actor: Actor) {
    return this.settings.save(input, actor);
  }

  async sendTest(to: string, sender: SenderKind) {
    const row = await deliver(this.deps, {
      tenantId: null,
      templateKey: 'test',
      sender,
      to,
      recipientType: 'OTHER',
      storeBody: true,
      fields: {
        subject: 'Test email from Manage Campus',
        headline: 'Your email set-up works',
        intro: `This test was sent from the ${sender.toLowerCase()} address.`,
        highlights: ['The mail server accepted the login', 'Branding and layout look like this'],
        facts: [
          { label: 'Sender', value: sender },
          { label: 'Status', value: 'Working', chip: 'good' },
        ],
      },
    });
    return presentMessage(row);
  }

  /** The school's logo for email headers (public: email apps load it without signing in). */
  async logo(tenantId: string) {
    const [row] = await this.deps.db
      .select({ key: files.storageKey, mime: files.mimeType })
      .from(tenantSettings)
      .innerJoin(files, eq(files.id, tenantSettings.logoFileId))
      .where(eq(tenantSettings.tenantId, tenantId));
    if (!row || !row.mime.startsWith('image/')) return null;
    const data = await this.deps.storage.get(row.key);
    return data ? { data, mime: row.mime } : null;
  }

  async messages(o: Owner, q: MessagesQuery) {
    const w: SQL[] = [ownerWhere(o), ...dateWhere(q)];
    if (q.status) w.push(eq(emailMessages.status, q.status));
    if (q.reason_code) w.push(eq(emailMessages.reasonCode, q.reason_code));
    if (q.sender) w.push(eq(emailMessages.sender, q.sender));
    if (q.template_key) w.push(eq(emailMessages.templateKey, q.template_key));
    if (q.search) {
      const s = `%${q.search.replace(/[%_\\]/g, '\\$&')}%`;
      w.push(
        or(
          like(emailMessages.toEmail, s),
          like(emailMessages.toName, s),
          like(emailMessages.subject, s),
        )!,
      );
    }
    const where = and(...w);
    const [rows, [total]] = await Promise.all([
      this.deps.db
        .select()
        .from(emailMessages)
        .where(where)
        .orderBy(desc(emailMessages.createdAt), desc(emailMessages.id))
        .limit(q.page_size)
        .offset(offsetOf(q)),
      this.deps.db.select({ n: count() }).from(emailMessages).where(where),
    ]);
    return pageOf(
      rows.map((r) => presentMessage(r)),
      total?.n ?? 0,
      q,
    );
  }

  async message(o: Owner, id: string) {
    const [row] = await this.deps.db
      .select()
      .from(emailMessages)
      .where(and(ownerWhere(o), eq(emailMessages.id, id)));
    if (!row) throw new NotFoundError('Email');
    return presentMessage(row, true);
  }

  async summary(o: Owner, q: { from?: string; to?: string }) {
    const where = and(ownerWhere(o), ...dateWhere(q));
    const [byStatus, byReason] = await Promise.all([
      this.deps.db
        .select({ status: emailMessages.status, n: count() })
        .from(emailMessages)
        .where(where)
        .groupBy(emailMessages.status),
      this.deps.db
        .select({ reason: emailMessages.reasonCode, n: count() })
        .from(emailMessages)
        .where(where)
        .groupBy(emailMessages.reasonCode),
    ]);
    const n = (s: string) => byStatus.find((r) => r.status === s)?.n ?? 0;
    return {
      sent: n('SENT'),
      failed: n('FAILED'),
      skipped: n('SKIPPED'),
      queued: n('QUEUED'),
      by_reason: byReason
        .filter((r) => r.reason)
        .map((r) => ({
          reason_code: r.reason!,
          reason_label: REASON_LABELS[r.reason!],
          count: r.n,
        }))
        .sort((a, b) => b.count - a.count),
    };
  }
}
