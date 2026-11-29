import { z } from 'zod';
import { SENDER_KINDS } from '../../infrastructure/mail/mailer.js';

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
  brand: z.object({
    name: z.string().trim().min(1).max(100),
    primary: Color,
    accent: Color,
    phone: z.string().trim().max(40).default(''),
    email: z.union([Email, z.literal('')]).default(''),
    address: z.string().trim().max(300).default(''),
  }),
});

export const TestEmailBody = z.object({ to: Email, sender: SenderKind });
export const TenantIdParams = z.object({ tenantId: z.string().uuid() });
