import { and, count, eq, gte } from 'drizzle-orm';
import type { Deps } from '../../container.js';
import { emailMessages, platformSettings } from '../../db/schema/index.js';
import { SENDER_KINDS, type SenderKind } from '../../infrastructure/mail/mailer.js';
import type { SmtpConfig } from '../../infrastructure/mail/smtp.js';
import { recordAudit } from '../../platform/audit.js';
import type { Actor } from '../../platform/context.js';
import { decryptSecret, encryptSecret } from '../../shared/crypto.js';
import { istDayStart } from '../../shared/time.js';

const KEY = 'mail';

export interface Brand {
  name: string;
  primary: string;
  accent: string;
  logo_url: string | null;
  phone: string;
  email: string;
  address: string;
}

export const DEFAULT_BRAND: Brand = {
  name: 'Manage Campus',
  primary: '#1F4FD8',
  accent: '#F5A524',
  logo_url: null,
  phone: '',
  email: '',
  address: '',
};

interface StoredSender {
  email: string;
  name: string;
  reply_to: string | null;
  user: string | null;
  password_enc: string | null;
  daily_limit: number | null;
}
interface Stored {
  smtp: {
    host: string;
    port: number;
    secure: SmtpConfig['secure'];
    user: string;
    password_enc: string | null;
  };
  senders: Partial<Record<SenderKind, StoredSender>>;
  brand: Omit<Brand, 'logo_url'> & { logo_url?: string | null };
  /** Read bounce reports from the default login's inbox. */
  imap?: ImapSettings;
}

export interface ImapSettings {
  enabled: boolean;
  host: string;
  port: number;
}

/** Hostinger: smtp.hostinger.com ↔ imap.hostinger.com, port 993. */
const defaultImap = (smtpHost: string): ImapSettings => ({
  enabled: false,
  host: smtpHost ? smtpHost.replace(/^smtp\./, 'imap.') : '',
  port: 993,
});

export interface MailSettingsInput {
  smtp: {
    host: string;
    port: number;
    secure: SmtpConfig['secure'];
    user: string;
    password?: string | null;
  };
  senders: Partial<
    Record<
      SenderKind,
      {
        email: string;
        name: string;
        reply_to?: string | null;
        user?: string | null;
        password?: string | null;
        daily_limit?: number | null;
      }
    >
  >;
  brand: Omit<Brand, 'logo_url'> & { logo_url?: string | null };
  imap?: ImapSettings;
}

/** What the API returns: passwords are never included, only whether one is saved. */
export function toPublic(s: Stored | null) {
  const smtp = s?.smtp ?? {
    host: '',
    port: 465,
    secure: 'ssl' as const,
    user: '',
    password_enc: null,
  };
  return {
    smtp: {
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      user: smtp.user,
      password_set: !!smtp.password_enc,
    },
    senders: Object.fromEntries(
      SENDER_KINDS.map((k) => {
        const x = s?.senders[k];
        return [
          k,
          {
            email: x?.email ?? '',
            name: x?.name ?? '',
            reply_to: x?.reply_to ?? null,
            user: x?.user ?? null,
            password_set: !!x?.password_enc,
            daily_limit: x?.daily_limit ?? null,
          },
        ];
      }),
    ) as Record<
      SenderKind,
      {
        email: string;
        name: string;
        reply_to: string | null;
        user: string | null;
        password_set: boolean;
        daily_limit: number | null;
      }
    >,
    brand: { ...DEFAULT_BRAND, ...s?.brand, logo_url: s?.brand.logo_url ?? null },
    imap: s?.imap ?? defaultImap(smtp.host),
  };
}
export type MailSettingsPublic = ReturnType<typeof toPublic>;

/** Mail server, sender addresses and the agency brand, kept in `platform_settings` ('mail'). */
export class MailSettingsStore {
  constructor(private readonly deps: Pick<Deps, 'db' | 'env'>) {}

  private key() {
    return this.deps.env.DATA_ENCRYPTION_KEY ?? this.deps.env.JWT_SECRET;
  }

  private async stored(): Promise<Stored | null> {
    const [row] = await this.deps.db
      .select({ value: platformSettings.value })
      .from(platformSettings)
      .where(eq(platformSettings.settingKey, KEY));
    return (row?.value as Stored | undefined) ?? null;
  }

  async get(): Promise<MailSettingsPublic> {
    return toPublic(await this.stored());
  }

  async save(input: MailSettingsInput, actor: Actor): Promise<MailSettingsPublic> {
    const old = await this.stored();
    // An omitted or empty password keeps the saved one.
    const keep = (pw: string | null | undefined, prev: string | null | undefined) =>
      pw ? encryptSecret(pw, this.key()) : (prev ?? null);
    const next: Stored = {
      smtp: {
        host: input.smtp.host.trim(),
        port: input.smtp.port,
        secure: input.smtp.secure,
        user: input.smtp.user.trim(),
        password_enc: keep(input.smtp.password, old?.smtp.password_enc),
      },
      senders: Object.fromEntries(
        Object.entries(input.senders).map(([k, v]) => {
          const prev = old?.senders[k as SenderKind];
          const ownLogin = v.user?.trim() || null;
          return [
            k,
            {
              email: v.email.trim(),
              name: v.name.trim(),
              reply_to: v.reply_to?.trim() || null,
              user: ownLogin,
              password_enc: ownLogin ? keep(v.password, prev?.password_enc) : null,
              daily_limit: v.daily_limit ?? null,
            },
          ];
        }),
      ),
      brand: { ...input.brand, logo_url: input.brand.logo_url?.trim() || null },
      imap: input.imap ?? old?.imap ?? defaultImap(input.smtp.host),
    };
    await this.deps.db.transaction(async (tx) => {
      await tx
        .insert(platformSettings)
        .values({ settingKey: KEY, value: next, updatedBy: actor.userId })
        .onDuplicateKeyUpdate({ set: { value: next, updatedBy: actor.userId } });
      await recordAudit(tx, actor, {
        tenantId: null,
        action: 'MAIL_SETTINGS_UPDATED',
        entityType: 'platform_setting',
        entityId: KEY,
        before: old ? toPublic(old) : null,
        after: toPublic(next),
      });
    });
    return toPublic(next);
  }

  /** Decrypted config for the SMTP driver; null until a server and login are saved. */
  async loadSmtpConfig(): Promise<SmtpConfig | null> {
    const s = await this.stored();
    if (!s?.smtp.host || !s.smtp.user) return null;
    const dec = (v: string | null) => (v ? decryptSecret(v, this.key()) : '');
    return {
      host: s.smtp.host,
      port: s.smtp.port,
      secure: s.smtp.secure,
      user: s.smtp.user,
      password: dec(s.smtp.password_enc),
      senders: Object.fromEntries(
        Object.entries(s.senders).map(([k, v]) => [
          k,
          {
            email: v.email,
            name: v.name,
            reply_to: v.reply_to,
            user: v.user,
            password: dec(v.password_enc),
          },
        ]),
      ),
    };
  }

  async brand(): Promise<Brand> {
    const b = (await this.stored())?.brand;
    return { ...DEFAULT_BRAND, ...b, logo_url: b?.logo_url ?? null };
  }

  async imap(): Promise<ImapSettings> {
    const s = await this.stored();
    return s?.imap ?? defaultImap(s?.smtp.host ?? '');
  }

  /** From-address, reply-to and daily limit of one sender (empty when not set up). */
  async sender(kind: SenderKind) {
    const x = (await this.stored())?.senders[kind];
    return {
      from: x?.email ? `${x.name || x.email} <${x.email}>` : undefined,
      replyTo: x?.reply_to ?? undefined,
      dailyLimit: x?.daily_limit ?? null,
    };
  }
}

/** Emails a sender has handed to the mail server since midnight IST. */
export async function sentTodayCount(deps: Pick<Deps, 'db'>, sender: SenderKind, now: Date) {
  const [row] = await deps.db
    .select({ n: count() })
    .from(emailMessages)
    .where(
      and(
        eq(emailMessages.sender, sender),
        eq(emailMessages.status, 'SENT'),
        gte(emailMessages.sentAt, istDayStart(now)),
      ),
    );
  return row?.n ?? 0;
}
