import { eq } from 'drizzle-orm';
import type { Deps } from '../../container.js';
import { files, tenantSettings } from '../../db/schema/index.js';
import type { SenderKind } from '../../infrastructure/mail/mailer.js';
import type { ReasonCode } from '../../infrastructure/mail/smtp.js';
import type { Actor } from '../../platform/context.js';
import { deliver, type EmailMessageRow } from './deliver.js';
import { MailSettingsStore, type MailSettingsInput } from './settings.js';

/** What each reason means to an admin (spec §6). One place, used by every screen. */
export const REASON_LABELS: Record<ReasonCode, string> = {
  NO_EMAIL: 'No email address on file',
  EMAIL_OFF: 'Guardian has email notifications turned off',
  UNSUBSCRIBED: 'Unsubscribed from mailings',
  INVALID_ADDRESS: 'The email address is not valid',
  MAIL_NOT_SET_UP: 'Email isn’t set up yet (Settings → Email)',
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
    ...(withBody ? { body_stored: r.bodyHtml !== null, body_html: r.bodyHtml } : {}),
  };
}

export class EmailService {
  readonly settings: MailSettingsStore;
  constructor(private readonly deps: Deps) {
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
}
