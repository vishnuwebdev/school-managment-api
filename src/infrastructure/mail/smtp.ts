import nodemailer, { type Transporter } from 'nodemailer';
import type { Logger } from '../../shared/logger.js';
import type { Mailer, MailMessage, SenderKind } from './mailer.js';

export const REASON_CODES = [
  'NO_EMAIL',
  'EMAIL_OFF',
  'UNSUBSCRIBED',
  'INVALID_ADDRESS',
  'MAIL_NOT_SET_UP',
  'AUTH_FAILED',
  'SERVER_UNREACHABLE',
  'RECIPIENT_REJECTED',
  'TEMPORARY_REJECT',
  'DAILY_LIMIT',
  'SCHOOL_LIMIT',
  'OTHER',
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

export class MailError extends Error {
  constructor(
    readonly code: ReasonCode,
    readonly detail: string,
    readonly retryable: boolean,
  ) {
    super(`${code}: ${detail}`);
  }
}

/** Turns whatever nodemailer (or a driver) threw into a reason code an admin can act on. */
export function classifySmtpError(err: unknown): MailError {
  if (err instanceof MailError) return err;
  const e = (err ?? {}) as {
    code?: string;
    responseCode?: number;
    response?: string;
    message?: string;
  };
  const detail = String(e.response ?? e.message ?? e.code ?? 'Unknown error').slice(0, 500);
  if (e.code === 'EAUTH') return new MailError('AUTH_FAILED', detail, false);
  if (e.code === 'EENVELOPE' && !e.responseCode)
    return new MailError('INVALID_ADDRESS', detail, false);
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED'].includes(e.code ?? ''))
    return new MailError('SERVER_UNREACHABLE', detail, true);
  if (e.responseCode && e.responseCode >= 500)
    return new MailError('RECIPIENT_REJECTED', detail, false);
  if (e.responseCode && e.responseCode >= 400)
    return new MailError('TEMPORARY_REJECT', detail, true);
  return new MailError('OTHER', detail, true);
}

export interface SmtpSender {
  email: string;
  name: string;
  reply_to?: string | null;
  /** Own mailbox login; empty means the default login. */
  user?: string | null;
  password?: string | null;
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: 'ssl' | 'starttls' | 'none';
  user: string;
  password: string;
  senders: Partial<Record<SenderKind, SmtpSender>>;
}

/**
 * Sends through the SMTP server saved in Settings → Email (Hostinger), or through a school's own
 * server when `message.owner` names one (deliver() decides which; see settings.ts mailRoute).
 */
export class SmtpMailer implements Mailer {
  private transports = new Map<string, Transporter>();
  constructor(
    private readonly loadConfig: (owner: string | null) => Promise<SmtpConfig | null>,
    private readonly log: Logger,
  ) {}

  async send(m: MailMessage): Promise<{ messageId: string | null }> {
    const cfg = await this.loadConfig(m.owner ?? null);
    if (!cfg)
      throw new MailError(
        'MAIL_NOT_SET_UP',
        'Email sending is not set up yet by the platform administrator',
        true,
      );
    const sender = cfg.senders[m.sender ?? 'NOREPLY'];
    const user = sender?.user || cfg.user;
    const password = sender?.user ? (sender.password ?? '') : cfg.password;
    const key = `${cfg.host}:${cfg.port}:${cfg.secure}:${user}:${password}`;
    let t = this.transports.get(key);
    if (!t) {
      t = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure === 'ssl',
        ignoreTLS: cfg.secure === 'none',
        auth: user ? { user, pass: password } : undefined,
        connectionTimeout: 15_000,
        // A server that stops answering must not hold a worker for nodemailer's default 10 minutes.
        greetingTimeout: 15_000,
        socketTimeout: 30_000,
      });
      this.transports.set(key, t);
    }
    try {
      const info = await t.sendMail({
        from: m.from ?? (sender ? `${sender.name} <${sender.email}>` : user),
        replyTo: m.replyTo ?? sender?.reply_to ?? undefined,
        to: m.to,
        subject: m.subject,
        text: m.text,
        html: m.html,
        headers: m.headers,
        attachments: m.attachments,
      });
      return { messageId: info.messageId ?? null };
    } catch (err) {
      this.log.warn({ err, mail: { to: m.to, template: m.template } }, 'smtp send failed');
      throw classifySmtpError(err);
    }
  }
}

export type ConnectionStep = 'LOOKUP' | 'CONNECT' | 'SECURE' | 'LOGIN';
export interface ConnectionCheck {
  ok: boolean;
  /** Each step in order; steps after a failure are not run (ok: null). */
  steps: { step: ConnectionStep; ok: boolean | null; detail: string | null }[];
  /** The step that failed, in plain words with what to do. */
  advice: string | null;
  duration_ms: number;
}

const STEP_ADVICE: Record<ConnectionStep, string> = {
  LOOKUP: 'The server name could not be found. Check the host (for Hostinger: smtp.hostinger.com).',
  CONNECT:
    'The server did not answer on this port. Check the port (465 for SSL, 587 for STARTTLS) and that the server allows connections.',
  SECURE: 'The secure connection failed. Use SSL with port 465, or STARTTLS with port 587.',
  LOGIN:
    'The server rejected the login. Check the username (usually the full email address) and the password.',
};

/** Which step an error from nodemailer belongs to. */
function stepOf(err: { code?: string; command?: string; message?: string }): ConnectionStep {
  if (err.code === 'EDNS' || /ENOTFOUND|EAI_AGAIN/.test(err.message ?? '')) return 'LOOKUP';
  if (err.code === 'EAUTH' || err.command === 'AUTH PLAIN' || err.command === 'AUTH LOGIN')
    return 'LOGIN';
  if (err.code === 'ETLS' || /ssl|tls|certificate|wrong version/i.test(err.message ?? ''))
    return 'SECURE';
  return 'CONNECT';
}

/**
 * Tries the server step by step (find it, connect, secure the connection, log in) without
 * sending anything, so an admin sees exactly where it breaks.
 */
export async function checkConnection(
  cfg: Pick<SmtpConfig, 'host' | 'port' | 'secure' | 'user' | 'password'>,
): Promise<ConnectionCheck> {
  const started = Date.now();
  const order: ConnectionStep[] = ['LOOKUP', 'CONNECT', 'SECURE', 'LOGIN'];
  const done = (failed: ConnectionStep | null, detail: string | null): ConnectionCheck => {
    const at = failed ? order.indexOf(failed) : order.length;
    return {
      ok: !failed,
      steps: order.map((step, i) => ({
        step,
        ok: i < at ? true : i === at ? false : null,
        detail: i === at ? detail : null,
      })),
      advice: failed ? STEP_ADVICE[failed] : null,
      duration_ms: Date.now() - started,
    };
  };
  const t = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure === 'ssl',
    ignoreTLS: cfg.secure === 'none',
    requireTLS: cfg.secure === 'starttls',
    auth: cfg.user ? { user: cfg.user, pass: cfg.password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    await t.verify();
    return done(null, null);
  } catch (err) {
    const e = (err ?? {}) as {
      code?: string;
      command?: string;
      message?: string;
      response?: string;
    };
    return done(
      stepOf(e),
      String(e.response ?? e.message ?? e.code ?? 'Unknown error').slice(0, 500),
    );
  } finally {
    t.close();
  }
}
