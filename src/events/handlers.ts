import { and, eq } from 'drizzle-orm';
import type { Deps } from '../container.js';
import {
  invitations,
  memberships,
  passwordResetTokens,
  tenants,
  users,
  type outboxEvents,
} from '../db/schema/index.js';
import { randomToken, sha256 } from '../shared/crypto.js';
import { deliver } from '../modules/email/deliver.js';

const istDateTime = (d: Date) =>
  d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

export type OutboxRow = typeof outboxEvents.$inferSelect;

export interface EventHandler {
  /** Stable name — part of the idempotency key (event_id, handler). */
  name: string;
  handle(event: OutboxRow, deps: Deps): Promise<void>;
}

/**
 * Invitation email. The raw token exists only in this function and the email:
 * we send first, then store the hash with a conditional update. A crash in
 * between means a retry sends a fresh link — never a leaked or reusable one.
 */
const sendInvitation: EventHandler = {
  name: 'email.invitation',
  async handle(event, deps) {
    const invitationId = String(event.payload.invitation_id);
    const [row] = await deps.db
      .select({
        inv: invitations,
        firstName: users.firstName,
        tenantName: tenants.name,
        kind: memberships.kind,
      })
      .from(invitations)
      .innerJoin(memberships, eq(memberships.id, invitations.membershipId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .leftJoin(tenants, eq(tenants.id, invitations.tenantId))
      .where(eq(invitations.id, invitationId));
    if (!row || row.inv.status !== 'PENDING') return; // superseded, revoked or already sent

    const token = randomToken();
    const link = `${deps.env.APP_BASE_URL}/accept-invitation?token=${encodeURIComponent(token)}`;
    const where = row.tenantName ? row.tenantName : 'the school management platform';
    const sent = await deliver(deps, {
      tenantId: row.inv.tenantId,
      templateKey: 'invitation',
      sender: 'NOREPLY',
      to: row.inv.email,
      toName: row.firstName,
      recipientType: 'USER',
      storeBody: false, // the body holds a one-time sign-in link
      sourceEventId: event.id,
      data: { token, link, first_name: row.firstName, tenant_name: row.tenantName, kind: row.kind },
      fields: {
        subject: `You're invited to ${where}`,
        headline: `You're invited to ${where}`,
        intro: `Hello ${row.firstName}, your account is ready. Accept the invitation to choose your password.`,
        highlights: [
          'Sign in with your email or mobile number',
          `Link expires ${istDateTime(row.inv.expiresAt)} IST`,
        ],
        facts: [],
        button: { label: 'Accept invitation', url: link },
        closing: 'If you were not expecting this, you can ignore this email.',
      },
    });
    if (sent.status !== 'SENT') return; // stays PENDING so it can be sent again
    await deps.db
      .update(invitations)
      .set({ tokenHash: sha256(token), status: 'SENT', sentAt: deps.clock.now() })
      .where(and(eq(invitations.id, invitationId), eq(invitations.status, 'PENDING')));
  },
};

const sendPasswordReset: EventHandler = {
  name: 'email.password_reset',
  async handle(event, deps) {
    const resetId = String(event.payload.reset_id);
    const [row] = await deps.db
      .select({ reset: passwordResetTokens, email: users.email, firstName: users.firstName })
      .from(passwordResetTokens)
      .innerJoin(users, eq(users.id, passwordResetTokens.userId))
      .where(eq(passwordResetTokens.id, resetId));
    // A login without an email (mobile only) cannot get a reset link; the school resets it.
    if (
      !row ||
      !row.email ||
      row.reset.status !== 'PENDING' ||
      row.reset.expiresAt <= deps.clock.now()
    )
      return;

    const token = randomToken();
    const link = `${deps.env.APP_BASE_URL}/reset-password?token=${encodeURIComponent(token)}`;
    const sent = await deliver(deps, {
      tenantId: null,
      templateKey: 'password_reset',
      sender: 'NOREPLY',
      to: row.email,
      toName: row.firstName,
      recipientType: 'USER',
      storeBody: false, // the body holds a one-time reset link
      sourceEventId: event.id,
      data: { token, link, first_name: row.firstName },
      fields: {
        subject: 'Reset your password',
        headline: 'Reset your password',
        intro: `Hello ${row.firstName}, we received a request to reset your password.`,
        highlights: [
          `Link expires ${istDateTime(row.reset.expiresAt)} IST`,
          'If you did not ask for this, ignore this email: your password stays the same',
        ],
        facts: [],
        button: { label: 'Reset password', url: link },
      },
    });
    if (sent.status !== 'SENT') return;
    await deps.db
      .update(passwordResetTokens)
      .set({ tokenHash: sha256(token), status: 'SENT', sentAt: deps.clock.now() })
      .where(and(eq(passwordResetTokens.id, resetId), eq(passwordResetTokens.status, 'PENDING')));
  },
};

/** event_type → handlers. Events without handlers are simply marked processed. */
export const HANDLERS: Record<string, EventHandler[]> = {
  'invitation.created': [sendInvitation],
  'password_reset.requested': [sendPasswordReset],
};
