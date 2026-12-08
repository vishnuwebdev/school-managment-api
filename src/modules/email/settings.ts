import { and, count, eq, gte, isNull, or } from 'drizzle-orm';
import type { Deps } from '../../container.js';
import { emailMessages, platformSettings, tenantSettings } from '../../db/schema/index.js';
import { SENDER_KINDS, type SenderKind } from '../../infrastructure/mail/mailer.js';
import { checkConnection, type SmtpConfig } from '../../infrastructure/mail/smtp.js';
import { recordAudit } from '../../platform/audit.js';
import type { Actor } from '../../platform/context.js';
import { decryptSecret, encryptSecret } from '../../shared/crypto.js';
import { istDayStart } from '../../shared/time.js';

/** `platform_settings` key: 'mail' for the shared server, 'mail:<school id>' for a school's own. */
const keyOf = (tenantId: string | null) => (tenantId ? `mail:${tenantId}` : 'mail');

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

/** Where the agency email logo comes from: the Manage Campus logo, an uploaded file, or a link. */
export type LogoSource = 'platform' | 'upload' | 'link';
const LOGO_SOURCES: readonly LogoSource[] = ['platform', 'upload', 'link'];

/** The stored brand: `logo_url` is the link (not what emails show); an upload lives in `logo_file`. */
type StoredBrand = Omit<Brand, 'logo_url'> & {
  logo_url?: string | null;
  logo_source?: LogoSource;
  logo_file?: { key: string; mime: string } | null;
};

/** Settings saved before logo_source existed: a link means "link", otherwise the platform logo. */
const sourceOf = (b: StoredBrand | undefined): LogoSource =>
  b?.logo_source && LOGO_SOURCES.includes(b.logo_source)
    ? b.logo_source
    : b?.logo_url
      ? 'link'
      : 'platform';

/** Public addresses of each logo choice and the one emails use (falls back to the platform logo). */
function logoUrls(b: StoredBrand | undefined, apiBase: string) {
  const platform = `${apiBase}/api/v1/e/platform-logo.png`;
  // ?v= changes with each upload so email apps and browsers do not show a cached old logo.
  const upload = b?.logo_file
    ? `${apiBase}/api/v1/e/agency-logo?v=${encodeURIComponent(b.logo_file.key.split('/').pop()!)}`
    : null;
  const link = b?.logo_url ?? null;
  const source = sourceOf(b);
  const effective = (source === 'upload' && upload) || (source === 'link' && link) || platform;
  return { source, platform, upload, link, effective };
}

/** Brand fields without the stored-only logo fields. */
function brandFields(b: StoredBrand | undefined): Omit<Brand, 'logo_url'> {
  const { name, primary, accent, phone, email, address } = { ...DEFAULT_BRAND, ...b };
  return { name, primary, accent, phone, email, address };
}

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
  brand: StoredBrand;
  /** Read bounce reports from the default login's inbox. */
  imap?: ImapSettings;
  /** When the connection test last passed with these server details (school servers). */
  verified_at?: string | null;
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
  brand: Omit<Brand, 'logo_url'> & { logo_url?: string | null; logo_source?: LogoSource };
  imap?: ImapSettings;
}

/** What the API returns: passwords are never included, only whether one is saved. */
export function toPublic(s: Stored | null, apiBase: string) {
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
    brand: (() => {
      const logo = logoUrls(s?.brand, apiBase);
      return {
        ...brandFields(s?.brand),
        /** The link (only used when logo_source is "link"). */
        logo_url: logo.link,
        logo_source: logo.source,
        /** Uploaded logo, or null when none is uploaded. */
        logo_upload_url: logo.upload,
        logo_platform_url: logo.platform,
      };
    })(),
    imap: s?.imap ?? defaultImap(smtp.host),
  };
}
export type MailSettingsPublic = ReturnType<typeof toPublic>;

/**
 * Mail server, sender addresses and the agency brand, kept in `platform_settings` ('mail').
 * With a school id it is that school's own server ('mail:<id>'; brand and IMAP unused there).
 */
export class MailSettingsStore {
  private readonly KEY: string;
  constructor(
    private readonly deps: Pick<Deps, 'db' | 'env'>,
    private readonly tenantId: string | null = null,
  ) {
    this.KEY = keyOf(tenantId);
  }

  private key() {
    return this.deps.env.DATA_ENCRYPTION_KEY ?? this.deps.env.JWT_SECRET;
  }

  private async stored(): Promise<Stored | null> {
    const [row] = await this.deps.db
      .select({ value: platformSettings.value })
      .from(platformSettings)
      .where(eq(platformSettings.settingKey, this.KEY));
    return (row?.value as Stored | undefined) ?? null;
  }

  private get apiBase() {
    return this.deps.env.PUBLIC_API_URL;
  }

  async get(): Promise<MailSettingsPublic> {
    return toPublic(await this.stored(), this.apiBase);
  }

  private async write(next: Stored, old: Stored | null, actor: Actor, action: string) {
    await this.deps.db.transaction(async (tx) => {
      await tx
        .insert(platformSettings)
        .values({ settingKey: this.KEY, value: next, updatedBy: actor.userId })
        .onDuplicateKeyUpdate({ set: { value: next, updatedBy: actor.userId } });
      await recordAudit(tx, actor, {
        tenantId: this.tenantId,
        action,
        entityType: 'platform_setting',
        entityId: this.KEY,
        before: old ? toPublic(old, this.apiBase) : null,
        after: toPublic(next, this.apiBase),
      });
    });
    return toPublic(next, this.apiBase);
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
      brand: (() => {
        const link = input.brand.logo_url?.trim() || null;
        return {
          ...brandFields(input.brand),
          logo_url: link,
          // Clients that do not send a source keep a saved upload, else follow the link.
          logo_source:
            input.brand.logo_source ??
            (link ? 'link' : sourceOf(old?.brand) === 'upload' ? 'upload' : 'platform'),
          // The upload is changed only through setLogo.
          logo_file: old?.brand.logo_file ?? null,
        };
      })(),
      imap: input.imap ?? old?.imap ?? defaultImap(input.smtp.host),
    };
    next.verified_at = sameServer(old, next) ? (old?.verified_at ?? null) : null;
    return this.write(
      next,
      old,
      actor,
      this.tenantId ? 'SCHOOL_MAIL_SERVER_UPDATED' : 'MAIL_SETTINGS_UPDATED',
    );
  }

  /** Saves (or with null removes) the uploaded agency logo. Uploading also switches emails to it. */
  async setLogo(
    file: { key: string; mime: string } | null,
    actor: Actor,
  ): Promise<MailSettingsPublic> {
    const old = await this.stored();
    const base: Stored = old ?? {
      smtp: { host: '', port: 465, secure: 'ssl', user: '', password_enc: null },
      senders: {},
      brand: brandFields(undefined),
    };
    const was = sourceOf(old?.brand);
    const next: Stored = {
      ...base,
      brand: {
        ...base.brand,
        logo_file: file,
        logo_source: file ? 'upload' : was === 'upload' ? 'platform' : was,
      },
    };
    return this.write(next, old, actor, file ? 'MAIL_LOGO_UPLOADED' : 'MAIL_LOGO_REMOVED');
  }

  /**
   * Tests the saved server step by step (or `override` details typed but not saved yet; an empty
   * password there means the saved one). A pass on the saved details marks them verified.
   */
  async testConnection(
    actor: Actor,
    override?: {
      host: string;
      port: number;
      secure: SmtpConfig['secure'];
      user: string;
      password?: string | null;
    },
  ) {
    const old = await this.stored();
    const saved = await this.loadSmtpConfig();
    const cfg = override
      ? { ...override, password: override.password || saved?.password || '' }
      : saved;
    if (!cfg) return null;
    const result = await checkConnection(cfg);
    const onSaved =
      !override ||
      (old &&
        old.smtp.host === override.host.trim() &&
        old.smtp.port === override.port &&
        old.smtp.secure === override.secure &&
        old.smtp.user === override.user.trim() &&
        !override.password);
    if (old && onSaved) {
      const verified_at = result.ok ? new Date().toISOString() : null;
      if ((old.verified_at ?? null) !== verified_at || result.ok)
        await this.write(
          { ...old, verified_at },
          old,
          actor,
          result.ok ? 'MAIL_SERVER_VERIFIED' : 'MAIL_SERVER_TEST_FAILED',
        );
    }
    return result;
  }

  /** A school's own server: details, senders (no passwords) and whether it passed the test. */
  async server() {
    const s = await this.stored();
    const pub = toPublic(s, this.apiBase);
    return {
      configured: !!(s?.smtp.host && s.smtp.user),
      verified_at: s?.verified_at ?? null,
      smtp: pub.smtp,
      senders: pub.senders,
    };
  }

  /** Saves a school's own server; the brand stays the school's own branding. */
  async saveServer(input: Pick<MailSettingsInput, 'smtp' | 'senders'>, actor: Actor) {
    await this.save({ ...input, brand: { ...DEFAULT_BRAND } }, actor);
    return this.server();
  }

  /** Storage key and type of the uploaded agency logo, or null. */
  async logoFile() {
    return (await this.stored())?.brand.logo_file ?? null;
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

  /** The brand emails use: logo_url is the chosen logo's public address. */
  async brand(): Promise<Brand> {
    const b = (await this.stored())?.brand;
    return { ...brandFields(b), logo_url: logoUrls(b, this.apiBase).effective };
  }

  async imap(): Promise<ImapSettings> {
    const s = await this.stored();
    return s?.imap ?? defaultImap(s?.smtp.host ?? '');
  }

  /** From-address, reply-to and daily limit of one sender (empty when not set up). */
  async sender(kind: SenderKind) {
    const st = await this.stored();
    const x = st?.senders[kind];
    return {
      from: x?.email ? `${x.name || x.email} <${x.email}>` : undefined,
      /** The login address, which the server sends from when the sender is not set up. */
      loginAddress: st?.smtp.user?.includes('@') ? st.smtp.user : undefined,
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
        // Only the shared server's addresses have this limit; a school's own server is its own.
        or(isNull(emailMessages.server), eq(emailMessages.server, 'SHARED')),
        gte(emailMessages.sentAt, istDayStart(now)),
      ),
    );
  return row?.n ?? 0;
}

/** Same host, port, security, login and password: a passed test still holds. */
function sameServer(a: Stored | null, b: Stored) {
  return (
    !!a &&
    a.smtp.host === b.smtp.host &&
    a.smtp.port === b.smtp.port &&
    a.smtp.secure === b.smtp.secure &&
    a.smtp.user === b.smtp.user &&
    a.smtp.password_enc === b.smtp.password_enc
  );
}

export type MailServer = 'SHARED' | 'OWN';

/**
 * Which server sends a school's email: its own when the super admin allowed it AND it passed the
 * connection test; otherwise the shared one (so a half-done set-up never stops email).
 */
export async function mailRoute(
  deps: Pick<Deps, 'db' | 'env'>,
  tenantId: string | null,
): Promise<{ server: MailServer; store: MailSettingsStore; dailyLimit: number | null }> {
  const shared = new MailSettingsStore(deps);
  if (!tenantId) return { server: 'SHARED', store: shared, dailyLimit: null };
  const [t] = await deps.db
    .select({
      allowed: tenantSettings.emailOwnServerAllowed,
      limit: tenantSettings.emailDailyLimit,
    })
    .from(tenantSettings)
    .where(eq(tenantSettings.tenantId, tenantId));
  if (t?.allowed) {
    const own = new MailSettingsStore(deps, tenantId);
    if ((await own.server()).verified_at) return { server: 'OWN', store: own, dailyLimit: null };
  }
  return { server: 'SHARED', store: shared, dailyLimit: t?.limit ?? null };
}

/** Emails a school handed to the shared server since midnight IST (its daily limit). */
export async function schoolSentTodayOnShared(deps: Pick<Deps, 'db'>, tenantId: string, now: Date) {
  const [row] = await deps.db
    .select({ n: count() })
    .from(emailMessages)
    .where(
      and(
        eq(emailMessages.tenantId, tenantId),
        eq(emailMessages.server, 'SHARED'),
        eq(emailMessages.status, 'SENT'),
        gte(emailMessages.sentAt, istDayStart(now)),
      ),
    );
  return row?.n ?? 0;
}
