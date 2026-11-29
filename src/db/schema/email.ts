import {
  index,
  int,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { SENDER_KINDS } from '../../infrastructure/mail/mailer.js';
import { REASON_CODES } from '../../infrastructure/mail/smtp.js';
import { createdAt, dt, id, ref, updatedAt } from './_columns.js';
import { tenants } from './tenancy.js';

export const EMAIL_STATUS = ['QUEUED', 'SENT', 'FAILED', 'SKIPPED'] as const;
export const EMAIL_RECIPIENT_TYPE = [
  'GUARDIAN',
  'TEACHER',
  'USER',
  'SCHOOL',
  'SUBSCRIBER',
  'OTHER',
] as const;

/**
 * Every email the platform tries to send (29 Nov 2026). `tenant_id` NULL = sent by the agency.
 * `body_html` stays NULL for emails that carry one-time sign-in links (invitations, resets).
 */
export const emailMessages = mysqlTable(
  'email_messages',
  {
    id: id(),
    tenantId: ref('tenant_id').references(() => tenants.id),
    templateKey: varchar('template_key', { length: 60 }).notNull(),
    sender: mysqlEnum('sender', SENDER_KINDS).notNull(),
    toEmail: varchar('to_email', { length: 254 }),
    toName: varchar('to_name', { length: 160 }),
    recipientType: mysqlEnum('recipient_type', EMAIL_RECIPIENT_TYPE).notNull(),
    recipientId: ref('recipient_id'),
    subject: varchar('subject', { length: 300 }).notNull(),
    bodyHtml: mediumtext('body_html'),
    status: mysqlEnum('status', EMAIL_STATUS).notNull(),
    reasonCode: mysqlEnum('reason_code', REASON_CODES),
    reasonDetail: varchar('reason_detail', { length: 500 }),
    attempts: int('attempts').notNull().default(0),
    smtpMessageId: varchar('smtp_message_id', { length: 255 }),
    sourceEventId: ref('source_event_id'),
    sentAt: dt('sent_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('email_messages_tenant_created_idx').on(t.tenantId, t.createdAt),
    index('email_messages_sender_status_sent_idx').on(t.sender, t.status, t.sentAt),
    uniqueIndex('email_messages_event_to_template_uq').on(
      t.sourceEventId,
      t.toEmail,
      t.templateKey,
    ),
  ],
);
