import type { Logger } from '../../shared/logger.js';

export const SENDER_KINDS = ['NOREPLY', 'SUBSCRIPTION', 'MARKETING', 'INFO', 'REMINDER'] as const;
export type SenderKind = (typeof SENDER_KINDS)[number];

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Which sender address to use (default NOREPLY). */
  sender?: SenderKind;
  /** `Name <email>`; drivers fall back to their default from-address. */
  from?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  /** Files sent with the email. */
  attachments?: { filename: string; content: Buffer; contentType: string }[];
  /** Whose mail server sends it: a school id (its own server) or null (the shared server). */
  owner?: string | null;
  /** Template id for providers that support templates, and for tests. */
  template: string;
  data: Record<string, unknown>;
}

/** Provider abstraction: business code depends on this, never on a vendor SDK. */
export interface Mailer {
  /** Resolves with the provider's message id; rejects with an error `classifySmtpError` understands. */
  send(message: MailMessage): Promise<{ messageId: string | null }>;
}

/**
 * Development driver: prints the email to the worker log. Message bodies
 * (which contain one-time links) are printed ONLY in development; elsewhere
 * just the metadata is logged, so tokens never end up in log storage.
 */
export class ConsoleMailer implements Mailer {
  constructor(
    private readonly log: Logger,
    private readonly from: string,
    private readonly printBodies: boolean,
  ) {}
  async send(message: MailMessage): Promise<{ messageId: string | null }> {
    const meta = {
      mail: {
        from: message.from ?? this.from,
        to: message.to,
        subject: message.subject,
        template: message.template,
      },
    };
    if (this.printBodies) {
      this.log.info(
        meta,
        `\n--- EMAIL ---\nTo: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n-------------`,
      );
    } else {
      this.log.warn(meta, 'MAIL_DRIVER=console: email not delivered (configure a mail provider)');
    }
    return { messageId: null };
  }
}

/** Test driver: keeps sent messages in memory. */
export class MemoryMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  /** Set to make the next sends fail (tests). */
  failWith: unknown = null;
  async send(message: MailMessage): Promise<{ messageId: string | null }> {
    if (this.failWith) throw this.failWith;
    this.sent.push(message);
    return { messageId: null };
  }
  clear() {
    this.sent.length = 0;
  }
}
