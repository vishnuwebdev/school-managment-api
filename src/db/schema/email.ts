import {
  boolean,
  char,
  date,
  index,
  int,
  json,
  mediumtext,
  text,
  tinyint,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { SENDER_KINDS } from '../../infrastructure/mail/mailer.js';
import { REASON_CODES } from '../../infrastructure/mail/smtp.js';
import { createdAt, dt, id, ref, updatedAt } from './_columns.js';
import { tenants } from './tenancy.js';

export const EMAIL_STATUS = ['QUEUED', 'SENT', 'FAILED', 'SKIPPED'] as const;
export const EMAIL_SERVER = ['SHARED', 'OWN'] as const;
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
    bodyText: mediumtext('body_text'),
    nextAttemptAt: dt('next_attempt_at'),
    /** The record the email is about (fee demand, notice, exam): used for "acted on". */
    refId: ref('ref_id'),
    mailingId: ref('mailing_id'),
    runId: ref('run_id'),
    tokenHash: char('token_hash', { length: 64 }),
    /** Original URLs behind the tracked links, by position. */
    links: json('links').$type<string[]>(),
    firstOpenedAt: dt('first_opened_at'),
    openCount: int('open_count').notNull().default(0),
    firstClickedAt: dt('first_clicked_at'),
    clickCount: int('click_count').notNull().default(0),
    helpful: mysqlEnum('helpful', ['YES', 'NO']),
    helpfulComment: varchar('helpful_comment', { length: 500 }),
    /** Which mail server took it: the platform's shared one or the school's own (5 Dec 2026). */
    server: mysqlEnum('server', EMAIL_SERVER),
    /** Important emails skip unsubscribes and the school's daily limit. */
    important: boolean('important').notNull().default(false),
    /** The subscriber list the recipient came from (for "leave this list"). */
    listId: ref('list_id'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('email_messages_tenant_created_idx').on(t.tenantId, t.createdAt),
    index('email_messages_sender_status_sent_idx').on(t.sender, t.status, t.sentAt),
    uniqueIndex('email_messages_token_uq').on(t.tokenHash),
    index('email_messages_retry_idx').on(t.status, t.nextAttemptAt),
    index('email_messages_mailing_idx').on(t.mailingId, t.runId),
    index('email_messages_server_status_sent_idx').on(t.tenantId, t.server, t.status, t.sentAt),
    uniqueIndex('email_messages_event_to_template_uq').on(
      t.sourceEventId,
      t.toEmail,
      t.templateKey,
    ),
  ],
);

/** '' = the agency (platform); otherwise the school id. */
const ownerKey = () => varchar('tenant_key', { length: 36 }).notNull().default('');

/** Edited action-email templates (code defaults apply when there is no row). */
export const emailTemplates = mysqlTable(
  'email_templates',
  {
    id: id(),
    tenantKey: ownerKey(),
    templateKey: varchar('template_key', { length: 60 }).notNull(),
    enabled: boolean('enabled').notNull().default(true),
    audience: varchar('audience', { length: 40 }).notNull(),
    fields: json('fields').$type<TemplateFields>().notNull(),
    updatedBy: ref('updated_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('email_templates_owner_key_uq').on(t.tenantKey, t.templateKey)],
);

/** The words of an email; facts (amounts, dates) are added by the code that sends it. */
export interface TemplateFields {
  subject: string;
  headline: string;
  intro: string;
  highlights: string[];
  button_label?: string | null;
  closing?: string | null;
}

export const SUBSCRIBER_SOURCE = ['MANUAL', 'GUARDIAN', 'TEACHER', 'SCHOOL'] as const;
export const UNSUBSCRIBE_REASON = [
  'TOO_MANY',
  'NOT_RELEVANT',
  'NEVER_SIGNED_UP',
  'NOT_USEFUL',
  'OTHER',
] as const;

export const emailSubscribers = mysqlTable(
  'email_subscribers',
  {
    id: id(),
    tenantKey: ownerKey(),
    email: varchar('email', { length: 254 }).notNull(),
    name: varchar('name', { length: 160 }),
    source: mysqlEnum('source', SUBSCRIBER_SOURCE).notNull().default('MANUAL'),
    sourceId: ref('source_id'),
    status: mysqlEnum('status', ['SUBSCRIBED', 'UNSUBSCRIBED']).notNull().default('SUBSCRIBED'),
    unsubscribedAt: dt('unsubscribed_at'),
    unsubscribeReason: mysqlEnum('unsubscribe_reason', UNSUBSCRIBE_REASON),
    unsubscribeText: varchar('unsubscribe_text', { length: 500 }),
    unsubscribeMessageId: ref('unsubscribe_message_id'),
    createdBy: ref('created_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('email_subscribers_owner_email_uq').on(t.tenantKey, t.email),
    index('email_subscribers_owner_status_idx').on(t.tenantKey, t.status),
  ],
);

export const MAILING_FREQUENCY = ['ONCE', 'DAILY', 'WEEKLY', 'MONTHLY'] as const;
export const MAILING_STATUS = ['DRAFT', 'ACTIVE', 'PAUSED', 'FINISHED'] as const;
/** SEND = a one-off email (now or at a set time); SUBSCRIPTION = repeats on a schedule. */
export const MAILING_KIND = ['SEND', 'SUBSCRIPTION'] as const;

/** Who an email goes to, worked out again at every send (see audience.ts). */
export type AudienceRule =
  | { type: 'role'; codes: string[]; tenant_ids?: string[] }
  | { type: 'section'; ids: string[]; primary_only?: boolean }
  | { type: 'class'; ids: string[]; primary_only?: boolean }
  | { type: 'all_guardians'; tenant_ids?: string[]; primary_only?: boolean }
  | { type: 'all_teachers'; tenant_ids?: string[] }
  | { type: 'all_staff'; tenant_ids?: string[] }
  | { type: 'schools'; tenant_ids?: string[] }
  | { type: 'people'; items: { kind: 'USER' | 'GUARDIAN' | 'TEACHER'; id: string }[] }
  | { type: 'lists'; ids: string[] }
  | { type: 'emails'; items: { email: string; name?: string | null }[] };

export interface MailingAttachment {
  key: string;
  name: string;
  mime: string;
  size: number;
}

export const emailMailings = mysqlTable(
  'email_mailings',
  {
    id: id(),
    tenantKey: ownerKey(),
    name: varchar('name', { length: 150 }).notNull(),
    sender: mysqlEnum('sender', SENDER_KINDS).notNull(),
    fields: json('fields').$type<TemplateFields & { button_url?: string | null }>().notNull(),
    mode: mysqlEnum('mode', ['MANUAL', 'AUTO']).notNull().default('MANUAL'),
    frequency: mysqlEnum('frequency', MAILING_FREQUENCY),
    /** 1 = Monday … 7 = Sunday (weekly). */
    weekday: tinyint('weekday'),
    /** 1–31; a shorter month uses its last day (monthly). */
    monthDay: tinyint('month_day'),
    /** HH:MM in India time. */
    sendTime: char('send_time', { length: 5 }),
    startDate: date('start_date', { mode: 'string' }),
    endDate: date('end_date', { mode: 'string' }),
    nextRunAt: dt('next_run_at'),
    lastRunAt: dt('last_run_at'),
    status: mysqlEnum('status', MAILING_STATUS).notNull().default('DRAFT'),
    kind: mysqlEnum('kind', MAILING_KIND).notNull().default('SUBSCRIPTION'),
    audience: json('audience').$type<AudienceRule[]>(),
    /** The message in a small Markdown subset (bold, italic, lists, links). */
    body: mediumtext('body'),
    attachments: json('attachments').$type<MailingAttachment[]>(),
    important: boolean('important').notNull().default(false),
    createdBy: ref('created_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('email_mailings_owner_idx').on(t.tenantKey, t.createdAt),
    index('email_mailings_due_idx').on(t.status, t.mode, t.nextRunAt),
  ],
);

export const emailMailingRuns = mysqlTable(
  'email_mailing_runs',
  {
    id: id(),
    mailingId: ref('mailing_id').notNull(),
    tenantKey: ownerKey(),
    trigger: mysqlEnum('trigger', ['MANUAL', 'SCHEDULE']).notNull(),
    recipients: int('recipients').notNull().default(0),
    skipped: int('skipped').notNull().default(0),
    startedAt: dt('started_at').notNull(),
  },
  (t) => [index('email_mailing_runs_mailing_idx').on(t.mailingId, t.startedAt)],
);

export const emailQueries = mysqlTable(
  'email_queries',
  {
    id: id(),
    tenantKey: ownerKey(),
    messageId: ref('message_id'),
    fromEmail: varchar('from_email', { length: 254 }).notNull(),
    fromName: varchar('from_name', { length: 160 }),
    question: text('question').notNull(),
    status: mysqlEnum('status', ['OPEN', 'ANSWERED', 'CLOSED']).notNull().default('OPEN'),
    answer: text('answer'),
    answeredBy: ref('answered_by'),
    answeredAt: dt('answered_at'),
    createdAt: createdAt(),
  },
  (t) => [index('email_queries_owner_status_idx').on(t.tenantKey, t.status, t.createdAt)],
);

/** Named subscriber lists ("Newsletter", "Alumni"); a person can be on several (5 Dec 2026). */
export const emailLists = mysqlTable(
  'email_lists',
  {
    id: id(),
    tenantKey: ownerKey(),
    name: varchar('name', { length: 100 }).notNull(),
    description: varchar('description', { length: 300 }),
    createdBy: ref('created_by'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('email_lists_owner_name_uq').on(t.tenantKey, t.name)],
);

/** Who is on a list. Leaving a list keeps the row (so they are not added back by mistake). */
export const emailListMembers = mysqlTable(
  'email_list_members',
  {
    listId: ref('list_id').notNull(),
    subscriberId: ref('subscriber_id').notNull(),
    status: mysqlEnum('status', ['SUBSCRIBED', 'UNSUBSCRIBED']).notNull().default('SUBSCRIBED'),
    unsubscribedAt: dt('unsubscribed_at'),
    unsubscribeReason: mysqlEnum('unsubscribe_reason', UNSUBSCRIBE_REASON),
    unsubscribeText: varchar('unsubscribe_text', { length: 500 }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'email_list_members_pk', columns: [t.listId, t.subscriberId] }),
    index('email_list_members_subscriber_idx').on(t.subscriberId),
  ],
);
