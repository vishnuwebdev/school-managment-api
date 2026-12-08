import { z } from 'zod';
import { EMAIL_SERVER, EMAIL_STATUS } from '../../db/schema/index.js';
import { SENDER_KINDS } from '../../infrastructure/mail/mailer.js';
import { REASON_CODES } from '../../infrastructure/mail/smtp.js';
import { PaginationQuery } from '../../shared/pagination.js';
const Email = z.string().trim().toLowerCase().email().max(254);
const Color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #1F4FD8');
/** Empty or omitted keeps the saved password. */
const Password = z.string().max(200).nullish();
const Sender = z.object({
    email: Email,
    name: z.string().trim().min(1).max(100),
    reply_to: Email.nullish(),
    /** Own mailbox login when Hostinger needs one per address; empty = the default login. */
    user: z.string().trim().max(254).nullish(),
    password: Password,
    daily_limit: z.number().int().min(1).max(1_000_000).nullish(),
});
export const SenderKind = z.enum(SENDER_KINDS);
export const MailSettingsBody = z.object({
    smtp: z.object({
        host: z.string().trim().min(1).max(253),
        port: z.number().int().min(1).max(65535),
        secure: z.enum(['ssl', 'starttls', 'none']),
        user: z.string().trim().min(1).max(254),
        password: Password,
    }),
    senders: z.partialRecord(SenderKind, Sender),
    brand: z
        .object({
        name: z.string().trim().min(1).max(100),
        primary: Color,
        accent: Color,
        phone: z.string().trim().max(40).default(''),
        email: z.union([Email, z.literal('')]).default(''),
        address: z.string().trim().max(300).default(''),
        /** A public https link to the agency logo (PNG or JPG), shown in agency emails. */
        logo_url: z
            .union([
            z
                .string()
                .trim()
                .url()
                .max(500)
                .regex(/^https?:\/\//i),
            z.literal(''),
        ])
            .nullish(),
        /** Which logo emails show: the Manage Campus logo, the uploaded one, or `logo_url`. */
        logo_source: z.enum(['platform', 'upload', 'link']).optional(),
    })
        .refine((b) => b.logo_source !== 'link' || !!b.logo_url, {
        message: 'Enter the logo link',
        path: ['logo_url'],
    }),
    imap: z
        .object({
        enabled: z.boolean(),
        host: z.string().trim().max(253),
        port: z.number().int().min(1).max(65535),
    })
        .refine((i) => !i.enabled || i.host.length > 0, {
        message: 'Enter the IMAP host',
        path: ['host'],
    })
        .optional(),
});
export const TestEmailBody = z.object({ to: Email, sender: SenderKind });
export const TenantIdParams = z.object({ tenantId: z.string().uuid() });
export const LogoUploadQuery = z.object({ filename: z.string().max(255).optional() });
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
/** Filters for the sent-email log. Dates are India dates (whole IST days). */
export const MessagesQuery = PaginationQuery.extend({
    status: z.enum(EMAIL_STATUS).optional(),
    reason_code: z.enum(REASON_CODES).optional(),
    sender: SenderKind.optional(),
    template_key: z.string().max(60).optional(),
    server: z.enum(EMAIL_SERVER).optional(),
    mailing_id: z.string().uuid().optional(),
    from: IsoDate.optional(),
    to: IsoDate.optional(),
});
export const PlatformMessagesQuery = MessagesQuery.extend({
    tenant_id: z.string().uuid().optional(),
});
export const SummaryQuery = z.object({ from: IsoDate.optional(), to: IsoDate.optional() });
export const PlatformSummaryQuery = SummaryQuery.extend({
    tenant_id: z.string().uuid().optional(),
});
export const MessageIdParams = z.object({ id: z.string().uuid() });
/** A school's own mail server (same fields as the shared server, without brand and IMAP). */
export const SchoolServerBody = MailSettingsBody.pick({ smtp: true, senders: true });
/** Test details typed in the form before saving; omitted = test what is saved. */
export const TestConnectionBody = z.object({
    smtp: z
        .object({
        host: z.string().trim().min(1).max(253),
        port: z.number().int().min(1).max(65535),
        secure: z.enum(['ssl', 'starttls', 'none']),
        user: z.string().trim().max(254),
        password: Password,
    })
        .optional(),
});
export const SchoolEmailControlsBody = z
    .object({
    own_server_allowed: z.boolean().optional(),
    daily_limit: z.number().int().min(1).max(1_000_000).nullable().optional(),
})
    .refine((b) => b.own_server_allowed !== undefined || b.daily_limit !== undefined, {
    message: 'Nothing to change',
});
export const DaysQuery = z.object({
    days: z.coerce
        .number()
        .int()
        .refine((d) => [7, 30, 90].includes(d), 'Use 7, 30 or 90')
        .default(30),
});
