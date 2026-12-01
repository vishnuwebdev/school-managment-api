import { and, desc, eq, gte } from 'drizzle-orm';
import { ImapFlow } from 'imapflow';
import type { Deps } from '../../container.js';
import { emailMessages } from '../../db/schema/index.js';
import { addDays } from '../../shared/time.js';
import { MailSettingsStore } from './settings.js';

/** What a bounce report (a "Mail Delivery Failure" from the receiving server) says. */
export interface Bounce {
  recipient: string | null;
  /** Message-ID of the email that bounced, from the copy inside the report. */
  originalMessageId: string | null;
  /** RFC 3463 status, e.g. 5.1.1 (permanent) or 4.4.1 (temporary). */
  status: string | null;
  action: string | null;
  diagnostic: string | null;
}

/**
 * Reads a raw bounce email (RFC 3464 delivery status notification). Returns null when the email
 * is not a bounce report.
 */
export function parseBounce(raw: string): Bounce | null {
  const text = raw.replace(/\r\n/g, '\n');
  const dsnAt = text.search(/^Content-Type:\s*message\/delivery-status/im);
  const recipient =
    /^(?:Final|Original)-Recipient:\s*rfc822;\s*<?([^\s<>]+@[^\s<>]+)>?/im.exec(text)?.[1] ?? null;
  const status = /^Status:\s*([245]\.\d{1,3}\.\d{1,3})/im.exec(text)?.[1] ?? null;
  if (dsnAt < 0 && !(recipient && status)) return null;
  const action = /^Action:\s*(\S+)/im.exec(text)?.[1]?.toLowerCase() ?? null;
  const diag = /^Diagnostic-Code:\s*[^;\n]*;\s*([^\n]+(?:\n[ \t]+[^\n]+)*)/im.exec(text)?.[1];
  // The report's own Message-ID comes first; the bounced email's copy follows the status part.
  const after = dsnAt >= 0 ? text.slice(dsnAt) : text;
  const ids = [...after.matchAll(/^Message-ID:\s*(<[^>\s]+>)/gim)].map((m) => m[1]!);
  return {
    recipient: recipient?.toLowerCase() ?? null,
    originalMessageId: ids.at(-1) ?? null,
    status,
    action,
    diagnostic: diag ? diag.replace(/\s+/g, ' ').trim() : null,
  };
}

/** Marks the bounced email FAILED with the receiving server's reason. Temporary delays are ignored. */
export async function applyBounce(deps: Deps, b: Bounce): Promise<boolean> {
  if (b.action === 'delayed' || b.status?.startsWith('4')) return false;
  let [row] = b.originalMessageId
    ? await deps.db
        .select()
        .from(emailMessages)
        .where(eq(emailMessages.smtpMessageId, b.originalMessageId))
    : [];
  if (!row && b.recipient) {
    // No copy of the original inside the report: the latest email sent to that address.
    [row] = await deps.db
      .select()
      .from(emailMessages)
      .where(
        and(
          eq(emailMessages.toEmail, b.recipient),
          eq(emailMessages.status, 'SENT'),
          gte(emailMessages.sentAt, addDays(deps.clock.now(), -3)),
        ),
      )
      .orderBy(desc(emailMessages.sentAt))
      .limit(1);
  }
  if (!row) return false;
  await deps.db
    .update(emailMessages)
    .set({
      status: 'FAILED',
      reasonCode: 'RECIPIENT_REJECTED',
      reasonDetail:
        `Bounced${b.status ? ` (${b.status})` : ''}: ${b.diagnostic ?? 'the receiving server returned the email'}`.slice(
          0,
          500,
        ),
      nextAttemptAt: null,
    })
    .where(eq(emailMessages.id, row.id));
  return true;
}

/**
 * Reads new bounce reports from the sending mailbox (IMAP), marks those emails FAILED, and marks
 * only the bounce reports as read (other mail in the inbox is left alone).
 * shortcut: checks the default login's inbox only; senders with their own login bounce to their own mailbox.
 */
export async function checkBounces(deps: Deps): Promise<{ checked: number; bounced: number }> {
  const store = new MailSettingsStore(deps);
  const imap = await store.imap();
  const cfg = await store.loadSmtpConfig();
  if (!imap.enabled || !cfg) return { checked: 0, bounced: 0 };
  const client = new ImapFlow({
    host: imap.host,
    port: imap.port,
    secure: imap.port === 993,
    auth: { user: cfg.user, pass: cfg.password },
    logger: false,
  });
  let checked = 0;
  let bounced = 0;
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids =
        (await client.search(
          {
            seen: false,
            since: addDays(deps.clock.now(), -7),
            or: [{ from: 'mailer-daemon' }, { from: 'postmaster' }],
          },
          { uid: true },
        )) || [];
      for (const uid of uids) {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        const raw = msg && msg.source ? msg.source.toString('utf8') : '';
        checked++;
        const b = parseBounce(raw);
        if (!b) continue;
        if (await applyBounce(deps, b)) bounced++;
        await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => undefined);
  }
  return { checked, bounced };
}
