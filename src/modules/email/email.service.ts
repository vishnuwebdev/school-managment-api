import { and, count, desc, eq, gte, isNull, like, lt, or, type SQL } from 'drizzle-orm';
import type { Deps } from '../../container.js';
import { emailMessages, files, tenantSettings } from '../../db/schema/index.js';
import type { SenderKind } from '../../infrastructure/mail/mailer.js';
import type { ReasonCode } from '../../infrastructure/mail/smtp.js';
import type { Actor } from '../../platform/context.js';
import { uuidv7 } from 'uuidv7';
import { NotFoundError, ValidationError } from '../../shared/errors.js';
import { EXTENSION, sniffFile } from '../files/file-validation.js';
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
  SCHOOL_LIMIT: 'School’s daily limit on the shared server reached',
  OTHER: 'Unexpected error',
};

/**
 * What to do about each reason, in plain words ({server} = "the shared server" or "the school’s
 * own server"). Shown next to failed emails so the cause is clear without reading code.
 */
export const REASON_HINTS: Record<ReasonCode, string> = {
  NO_EMAIL: 'Add an email address to this person’s record.',
  EMAIL_OFF: 'The guardian chose not to get emails. Nothing to fix.',
  UNSUBSCRIBED: 'This person unsubscribed. Mark an email Important only if it must reach them.',
  INVALID_ADDRESS: 'Correct the email address on this person’s record.',
  MAIL_NOT_SET_UP:
    'Super admin: enter the mail server in Email › Settings and run Test connection.',
  AUTH_FAILED:
    'The login to {server} was refused. Check the username and password in its settings, then run Test connection.',
  SERVER_UNREACHABLE:
    '{server} did not answer. Check the host and port, then run Test connection. It is retried automatically.',
  RECIPIENT_REJECTED:
    'The receiving mail service refused this address (it may not exist or its mailbox is full).',
  TEMPORARY_REJECT: 'The receiving mail service asked to try later. It is retried automatically.',
  DAILY_LIMIT:
    'The sender address hit its daily limit. It goes out after midnight IST, or raise the limit in Settings.',
  SCHOOL_LIMIT:
    'The school used its daily allowance on the shared server. It goes out after midnight IST, or raise the limit in Email › Schools.',
  OTHER: 'See the server reply below. Run Test connection to check the mail server.',
};

const serverName = (s: string | null) =>
  s === 'OWN' ? 'The school’s own mail server' : 'The shared mail server';
export const reasonHint = (code: ReasonCode | null, server: string | null) =>
  code ? REASON_HINTS[code].replace('{server}', serverName(server)) : null;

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
    reason_hint: reasonHint(r.reasonCode, r.server),
    server: r.server,
    important: r.important,
    mailing_id: r.mailingId,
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

const AGENCY_LOGO_MAX_BYTES = 2 * 1024 * 1024;

export class EmailService {
  readonly settings: MailSettingsStore;
  constructor(readonly deps: Deps) {
    this.settings = new MailSettingsStore(deps);
  }

  saveSettings(input: MailSettingsInput, actor: Actor) {
    return this.settings.save(input, actor);
  }

  /** Agency email logo. PNG or JPEG only: many email apps do not show WebP or SVG. */
  async uploadAgencyLogo(data: unknown, actor: Actor) {
    if (!Buffer.isBuffer(data) || data.length === 0)
      throw new ValidationError(
        'Send the image as the request body with content-type image/png or image/jpeg',
      );
    if (data.length > AGENCY_LOGO_MAX_BYTES)
      throw new ValidationError('The logo must be smaller than 2 MB');
    const mime = sniffFile(data);
    if (mime !== 'image/png' && mime !== 'image/jpeg')
      throw new ValidationError(
        'Use a PNG or JPEG image (email apps do not show WebP or SVG reliably)',
      );
    // The old file is kept in storage for the audit trail, like school branding.
    const key = `platform/agency-logo/${uuidv7()}.${EXTENSION[mime]}`;
    await this.deps.storage.put(key, data);
    return this.settings.setLogo({ key, mime }, actor);
  }

  removeAgencyLogo(actor: Actor) {
    return this.settings.setLogo(null, actor);
  }

  /** The uploaded agency logo (public: email apps load it without signing in). */
  async agencyLogo() {
    const f = await this.settings.logoFile();
    if (!f) return null;
    const data = await this.deps.storage.get(f.key);
    return data ? { data, mime: f.mime } : null;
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
    if (q.server) w.push(eq(emailMessages.server, q.server));
    if (q.mailing_id) w.push(eq(emailMessages.mailingId, q.mailing_id));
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
          reason_hint: reasonHint(r.reason!, null),
          count: r.n,
        }))
        .sort((a, b) => b.count - a.count),
    };
  }
}
