import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  like,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import type { Deps } from '../../container.js';
import {
  emailListMembers,
  emailMailingRuns,
  emailMailings,
  emailMessages,
  emailSubscribers,
  type AudienceRule,
  type MailingAttachment,
  guardians,
  memberships,
  roleAssignments,
  roles,
  teachers,
  tenants,
  users,
} from '../../db/schema/index.js';
import type { EventHandler } from '../../events/handlers.js';
import type { SenderKind } from '../../infrastructure/mail/mailer.js';
import { recordAudit } from '../../platform/audit.js';
import type { Actor } from '../../platform/context.js';
import { publishEvent } from '../../platform/outbox.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors.js';
import { offsetOf, pageOf, type PaginationQuery } from '../../shared/pagination.js';
import { deliver, messageByToken, retryDue } from './deliver.js';
import { sendDueNotices, sendFeeReminders } from './actions.js';
import { checkBounces } from './bounces.js';
import { ownerKey } from './templates.js';
import { resolveAudience } from './audience.js';
import { checkAttachments } from './attachments.js';

export type Mailing = typeof emailMailings.$inferSelect;
export type Subscriber = typeof emailSubscribers.$inferSelect;

// ---- Schedule -------------------------------------------------------------------------------

const IST_MS = 330 * 60_000;
/** UTC instant of `date` (YYYY-MM-DD) at `time` (HH:MM) in India. */
const istAt = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`);
/** India calendar date of an instant. */
const istDate = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
const addDaysIso = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * The next send strictly after `after`, in India time, or null when the schedule is over.
 * Weekly: weekday 1 = Monday … 7 = Sunday. Monthly: a day past the month's end means its last day.
 */
export function nextRunAt(
  m: Pick<Mailing, 'frequency' | 'weekday' | 'monthDay' | 'sendTime' | 'startDate' | 'endDate'>,
  after: Date,
): Date | null {
  if (!m.frequency || !m.sendTime || !m.startDate) return null;
  const time = m.sendTime;
  if (m.frequency === 'ONCE') {
    const at = istAt(m.startDate, time);
    return at > after ? at : null;
  }
  let day = istDate(after) < m.startDate ? m.startDate : istDate(after);
  for (let i = 0; i < 400; i++, day = addDaysIso(day, 1)) {
    if (m.endDate && day > m.endDate) return null;
    const at = istAt(day, time);
    if (at <= after) continue;
    const d = new Date(`${day}T00:00:00Z`);
    if (m.frequency === 'DAILY') return at;
    if (m.frequency === 'WEEKLY' && ((d.getUTCDay() + 6) % 7) + 1 === m.weekday) return at;
    if (m.frequency === 'MONTHLY') {
      const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      if (d.getUTCDate() === Math.min(m.monthDay ?? 1, last)) return at;
    }
  }
  return null;
}

// ---- Subscribers ----------------------------------------------------------------------------

export function presentSubscriber(s: Subscriber) {
  return {
    id: s.id,
    email: s.email,
    name: s.name,
    source: s.source,
    status: s.status,
    subscribed_at: s.createdAt,
    unsubscribed_at: s.unsubscribedAt,
    unsubscribe_reason: s.unsubscribeReason,
    unsubscribe_text: s.unsubscribeText,
  };
}

export async function listSubscribers(
  deps: Deps,
  tenantId: string | null,
  q: PaginationQuery & { status?: 'SUBSCRIBED' | 'UNSUBSCRIBED' },
) {
  const w: SQL[] = [eq(emailSubscribers.tenantKey, ownerKey(tenantId))];
  if (q.status) w.push(eq(emailSubscribers.status, q.status));
  if (q.search) {
    const s = `%${q.search.replace(/[%_\\]/g, '\\$&')}%`;
    w.push(or(like(emailSubscribers.email, s), like(emailSubscribers.name, s))!);
  }
  const where = and(...w);
  const [rows, [total], counts] = await Promise.all([
    deps.db
      .select()
      .from(emailSubscribers)
      .where(where)
      .orderBy(desc(emailSubscribers.updatedAt))
      .limit(q.page_size)
      .offset(offsetOf(q)),
    deps.db.select({ n: count() }).from(emailSubscribers).where(where),
    deps.db
      .select({ status: emailSubscribers.status, n: count() })
      .from(emailSubscribers)
      .where(eq(emailSubscribers.tenantKey, ownerKey(tenantId)))
      .groupBy(emailSubscribers.status),
  ]);
  const page = pageOf(rows.map(presentSubscriber), total?.n ?? 0, q);
  return {
    ...page,
    meta: {
      ...page.meta,
      subscribed: counts.find((c) => c.status === 'SUBSCRIBED')?.n ?? 0,
      unsubscribed: counts.find((c) => c.status === 'UNSUBSCRIBED')?.n ?? 0,
    },
  };
}

/**
 * People in the system who can be added as subscribers: a school picks guardians and
 * teachers; the agency picks schools (contact email). Only people with an email are listed.
 */
export async function subscriberCandidates(
  deps: Deps,
  tenantId: string | null,
  source: 'GUARDIAN' | 'TEACHER' | 'SCHOOL',
  search?: string,
) {
  const s = search ? `%${search.replace(/[%_\\]/g, '\\$&')}%` : null;
  let people: { id: string; name: string; email: string; detail: string }[] = [];
  if (source === 'SCHOOL') {
    // Active schools: their contact email, and each School Admin's sign-in email.
    const schools = await deps.db
      .select()
      .from(tenants)
      .where(
        and(
          eq(tenants.status, 'ACTIVE'),
          s ? or(like(tenants.name, s), like(tenants.contactEmail, s)) : undefined,
        ),
      )
      .limit(500);
    const admins = schools.length
      ? await deps.db
          .select({
            tenantId: memberships.tenantId,
            email: users.email,
            first: users.firstName,
            last: users.lastName,
          })
          .from(roleAssignments)
          .innerJoin(roles, eq(roles.id, roleAssignments.roleId))
          .innerJoin(memberships, eq(memberships.id, roleAssignments.membershipId))
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(
            and(
              eq(roles.code, 'SCHOOL_ADMIN'),
              eq(roleAssignments.status, 'ACTIVE'),
              eq(memberships.status, 'ACTIVE'),
              isNotNull(users.email),
              inArray(
                memberships.tenantId,
                schools.map((t) => t.id),
              ),
            ),
          )
      : [];
    people = schools.flatMap((t) => [
      ...(t.contactEmail
        ? [{ id: t.id, name: t.name, email: t.contactEmail, detail: 'School contact email' }]
        : []),
      ...admins
        .filter((a) => a.tenantId === t.id && a.email !== t.contactEmail)
        .map((a) => ({
          id: t.id,
          name: `${[a.first, a.last].filter(Boolean).join(' ')} (${t.name})`,
          email: a.email!,
          detail: 'School Admin',
        })),
    ]);
  } else if (tenantId && source === 'GUARDIAN') {
    const rows = await deps.db
      .select()
      .from(guardians)
      .where(
        and(
          eq(guardians.tenantId, tenantId),
          eq(guardians.status, 'ACTIVE'),
          isNotNull(guardians.email),
          s
            ? or(
                like(guardians.firstName, s),
                like(guardians.lastName, s),
                like(guardians.email, s),
              )
            : undefined,
        ),
      )
      .limit(500);
    people = rows.map((g) => ({
      id: g.id,
      name: [g.firstName, g.lastName].filter(Boolean).join(' '),
      email: g.email!,
      detail: g.phone ?? '',
    }));
  } else if (tenantId && source === 'TEACHER') {
    const rows = await deps.db
      .select()
      .from(teachers)
      .where(
        and(
          eq(teachers.tenantId, tenantId),
          eq(teachers.status, 'ACTIVE'),
          isNotNull(teachers.email),
          s
            ? or(like(teachers.firstName, s), like(teachers.lastName, s), like(teachers.email, s))
            : undefined,
        ),
      )
      .limit(500);
    people = rows.map((t) => ({
      id: t.id,
      name: [t.firstName, t.lastName].filter(Boolean).join(' '),
      email: t.email!,
      detail: 'Teacher',
    }));
  }
  const existing = people.length
    ? await deps.db
        .select({ email: emailSubscribers.email, status: emailSubscribers.status })
        .from(emailSubscribers)
        .where(
          and(
            eq(emailSubscribers.tenantKey, ownerKey(tenantId)),
            inArray(
              emailSubscribers.email,
              people.map((p) => p.email.toLowerCase()),
            ),
          ),
        )
    : [];
  const status = new Map(existing.map((e) => [e.email, e.status]));
  return people.map((p) => ({ ...p, subscription: status.get(p.email.toLowerCase()) ?? null }));
}

/**
 * Adds addresses to the list. An address that unsubscribed is left alone unless
 * `resubscribe` says the person asked to join again.
 */
export async function addSubscribers(
  deps: Deps,
  tenantId: string | null,
  items: {
    email: string;
    name?: string | null;
    source: Subscriber['source'];
    source_id?: string | null;
  }[],
  resubscribe: boolean,
  actor: Actor,
) {
  const tk = ownerKey(tenantId);
  let added = 0;
  let resubscribed = 0;
  let skippedUnsubscribed = 0;
  let already = 0;
  for (const it of items) {
    const email = it.email.trim().toLowerCase();
    const [cur] = await deps.db
      .select()
      .from(emailSubscribers)
      .where(and(eq(emailSubscribers.tenantKey, tk), eq(emailSubscribers.email, email)));
    if (!cur) {
      await deps.db.insert(emailSubscribers).values({
        tenantKey: tk,
        email,
        name: it.name?.trim() || null,
        source: it.source,
        sourceId: it.source_id ?? null,
        createdBy: actor.userId,
      });
      added++;
    } else if (cur.status === 'UNSUBSCRIBED') {
      if (!resubscribe) {
        skippedUnsubscribed++;
        continue;
      }
      await deps.db
        .update(emailSubscribers)
        .set({
          status: 'SUBSCRIBED',
          unsubscribedAt: null,
          unsubscribeReason: null,
          unsubscribeText: null,
        })
        .where(eq(emailSubscribers.id, cur.id));
      resubscribed++;
    } else already++;
  }
  await recordAudit(deps.db, actor, {
    tenantId,
    action: 'EMAIL_SUBSCRIBERS_ADDED',
    entityType: 'email_subscriber',
    after: { added, resubscribed, skipped_unsubscribed: skippedUnsubscribed },
  });
  return {
    added,
    resubscribed,
    already_subscribed: already,
    skipped_unsubscribed: skippedUnsubscribed,
  };
}

export async function removeSubscriber(
  deps: Deps,
  tenantId: string | null,
  id: string,
  actor: Actor,
) {
  const [row] = await deps.db
    .select()
    .from(emailSubscribers)
    .where(and(eq(emailSubscribers.tenantKey, ownerKey(tenantId)), eq(emailSubscribers.id, id)));
  if (!row) throw new NotFoundError('Subscriber');
  // An unsubscribed address is kept, so it is never added back by mistake.
  if (row.status === 'UNSUBSCRIBED')
    throw new BusinessRuleError(
      'OPERATION_NOT_ALLOWED',
      'This person unsubscribed; the record is kept so they are not emailed again',
    );
  await deps.db.delete(emailSubscribers).where(eq(emailSubscribers.id, id));
  await recordAudit(deps.db, actor, {
    tenantId,
    action: 'EMAIL_SUBSCRIBER_REMOVED',
    entityType: 'email_subscriber',
    entityId: id,
    before: { email: row.email },
  });
}

/** Called from the unsubscribe page; `message` tells which mailing led to it. */
export async function unsubscribeByToken(
  deps: Deps,
  token: string,
  reason: Subscriber['unsubscribeReason'],
  text: string | null,
  scope: 'LIST' | 'ALL' = 'ALL',
) {
  const msg = await messageByToken(deps, token);
  if (!msg?.toEmail) return null;
  const tk = ownerKey(msg.tenantId);
  if (scope === 'LIST' && msg.listId) {
    // "Leave this list": only that list; other lists and one-off emails still arrive.
    const [sub] = await deps.db
      .select({ id: emailSubscribers.id })
      .from(emailSubscribers)
      .where(and(eq(emailSubscribers.tenantKey, tk), eq(emailSubscribers.email, msg.toEmail)));
    if (sub) {
      await deps.db
        .update(emailListMembers)
        .set({
          status: 'UNSUBSCRIBED',
          unsubscribedAt: deps.clock.now(),
          unsubscribeReason: reason,
          unsubscribeText: text?.slice(0, 500) || null,
        })
        .where(
          and(eq(emailListMembers.listId, msg.listId), eq(emailListMembers.subscriberId, sub.id)),
        );
      return msg;
    }
  }
  const values = {
    status: 'UNSUBSCRIBED' as const,
    unsubscribedAt: deps.clock.now(),
    unsubscribeReason: reason,
    unsubscribeText: text?.slice(0, 500) || null,
    unsubscribeMessageId: msg.id,
  };
  // Someone emailed by an action (not on the list) is recorded too, so mailings skip them.
  await deps.db
    .insert(emailSubscribers)
    .values({ tenantKey: tk, email: msg.toEmail, name: msg.toName, source: 'MANUAL', ...values })
    .onDuplicateKeyUpdate({ set: values });
  return msg;
}

// ---- Mailings -------------------------------------------------------------------------------

export interface MailingInput {
  name: string;
  sender?: SenderKind | null;
  fields: Mailing['fields'];
  kind?: 'SEND' | 'SUBSCRIPTION';
  audience?: AudienceRule[] | null;
  body?: string | null;
  attachments?: MailingAttachment[] | null;
  important?: boolean;
  mode: 'MANUAL' | 'AUTO';
  frequency?: Mailing['frequency'];
  weekday?: number | null;
  month_day?: number | null;
  send_time?: string | null;
  start_date?: string | null;
  end_date?: string | null;
}

export async function presentMailings(deps: Deps, rows: Mailing[]) {
  const ids = rows.map((r) => r.id);
  const stats = ids.length
    ? await deps.db
        .select({
          id: emailMessages.mailingId,
          sent: sql<number>`SUM(${emailMessages.status} = 'SENT')`,
          failed: sql<number>`SUM(${emailMessages.status} = 'FAILED')`,
          opened: sql<number>`SUM(${emailMessages.firstOpenedAt} IS NOT NULL)`,
          clicked: sql<number>`SUM(${emailMessages.firstClickedAt} IS NOT NULL)`,
          unsubscribed: sql<number>`SUM(${emailMessages.id} IN (SELECT ${emailSubscribers.unsubscribeMessageId} FROM ${emailSubscribers} WHERE ${emailSubscribers.unsubscribeMessageId} IS NOT NULL))`,
        })
        .from(emailMessages)
        .where(inArray(emailMessages.mailingId, ids))
        .groupBy(emailMessages.mailingId)
    : [];
  const runs = ids.length
    ? await deps.db
        .select({ id: emailMailingRuns.mailingId, n: count() })
        .from(emailMailingRuns)
        .where(inArray(emailMailingRuns.mailingId, ids))
        .groupBy(emailMailingRuns.mailingId)
    : [];
  // The latest run of each: how many it went to and how many were left out.
  const lastRun = ids.length
    ? (
        await deps.db
          .select({
            id: emailMailingRuns.mailingId,
            recipients: emailMailingRuns.recipients,
            skipped: emailMailingRuns.skipped,
            startedAt: emailMailingRuns.startedAt,
          })
          .from(emailMailingRuns)
          .where(inArray(emailMailingRuns.mailingId, ids))
          .orderBy(desc(emailMailingRuns.startedAt))
      ).filter((r, i, a) => a.findIndex((x) => x.id === r.id) === i)
    : [];
  return rows.map((m) => {
    const s = stats.find((x) => x.id === m.id);
    return {
      id: m.id,
      name: m.name,
      kind: m.kind,
      sender: m.sender,
      fields: m.fields,
      body: m.body,
      audience: m.audience ?? [],
      attachments: m.attachments ?? [],
      important: m.important,
      last_recipients: lastRun.find((r) => r.id === m.id)?.recipients ?? null,
      last_skipped: lastRun.find((r) => r.id === m.id)?.skipped ?? null,
      unsubscribed: Number(s?.unsubscribed ?? 0),
      delivered: Number(s?.sent ?? 0),
      mode: m.mode,
      frequency: m.frequency,
      weekday: m.weekday,
      month_day: m.monthDay,
      send_time: m.sendTime,
      start_date: m.startDate,
      end_date: m.endDate,
      status: m.status,
      next_run_at: m.nextRunAt,
      last_run_at: m.lastRunAt,
      created_at: m.createdAt,
      runs: runs.find((r) => r.id === m.id)?.n ?? 0,
      sent: Number(s?.sent ?? 0),
      failed: Number(s?.failed ?? 0),
      opened: Number(s?.opened ?? 0),
      clicked: Number(s?.clicked ?? 0),
    };
  });
}

export async function listMailings(deps: Deps, tenantId: string | null) {
  const rows = await deps.db
    .select()
    .from(emailMailings)
    .where(eq(emailMailings.tenantKey, ownerKey(tenantId)))
    .orderBy(desc(emailMailings.createdAt));
  return presentMailings(deps, rows);
}

async function loadMailing(deps: Deps, tenantId: string | null, id: string) {
  const [m] = await deps.db
    .select()
    .from(emailMailings)
    .where(and(eq(emailMailings.tenantKey, ownerKey(tenantId)), eq(emailMailings.id, id)));
  if (!m) throw new NotFoundError('Mailing');
  return m;
}

/** Which address sends it when the writer does not choose: replies to one-off emails reach the office. */
const defaultSender = (kind: 'SEND' | 'SUBSCRIPTION'): SenderKind =>
  kind === 'SEND' ? 'INFO' : 'SUBSCRIPTION';

function scheduleValues(input: MailingInput) {
  const auto = input.mode === 'AUTO';
  const kind = input.kind ?? 'SUBSCRIPTION';
  return {
    name: input.name.trim(),
    kind,
    sender: input.sender ?? defaultSender(kind),
    fields: input.fields,
    body: input.body?.trim() || null,
    audience: input.audience ?? null,
    attachments: input.attachments ?? null,
    important: input.important ?? false,
    mode: input.mode,
    frequency: auto ? (input.frequency ?? 'ONCE') : null,
    weekday: auto && input.frequency === 'WEEKLY' ? (input.weekday ?? 1) : null,
    monthDay: auto && input.frequency === 'MONTHLY' ? (input.month_day ?? 1) : null,
    sendTime: auto ? (input.send_time ?? '09:00') : null,
    startDate: auto ? (input.start_date ?? null) : null,
    endDate: auto ? (input.end_date ?? null) : null,
  };
}

export async function createMailing(
  deps: Deps,
  tenantId: string | null,
  input: MailingInput,
  actor: Actor,
) {
  checkAttachments(tenantId, input.attachments ?? []);
  const id = uuidv7();
  await deps.db.insert(emailMailings).values({
    id,
    tenantKey: ownerKey(tenantId),
    ...scheduleValues(input),
    status: 'DRAFT',
    createdBy: actor.userId,
  });
  await recordAudit(deps.db, actor, {
    tenantId,
    action: 'EMAIL_MAILING_CREATED',
    entityType: 'email_mailing',
    entityId: id,
    after: input,
  });
  return (await presentMailings(deps, [await loadMailing(deps, tenantId, id)]))[0]!;
}

export async function updateMailing(
  deps: Deps,
  tenantId: string | null,
  id: string,
  input: MailingInput,
  actor: Actor,
) {
  const m = await loadMailing(deps, tenantId, id);
  checkAttachments(tenantId, input.attachments ?? []);
  const v = scheduleValues(input);
  // A running schedule picks up the new timing at once.
  const nextRun =
    m.status === 'ACTIVE' && v.mode === 'AUTO' ? nextRunAt(v, deps.clock.now()) : null;
  await deps.db
    .update(emailMailings)
    .set({
      ...v,
      nextRunAt: nextRun,
      status: m.status === 'ACTIVE' && v.mode === 'MANUAL' ? 'DRAFT' : m.status,
    })
    .where(eq(emailMailings.id, id));
  await recordAudit(deps.db, actor, {
    tenantId,
    action: 'EMAIL_MAILING_UPDATED',
    entityType: 'email_mailing',
    entityId: id,
    after: input,
  });
  return (await presentMailings(deps, [await loadMailing(deps, tenantId, id)]))[0]!;
}

/** Starts an automatic schedule (or resumes a paused one). */
export async function activateMailing(
  deps: Deps,
  tenantId: string | null,
  id: string,
  actor: Actor,
) {
  const m = await loadMailing(deps, tenantId, id);
  if (m.mode !== 'AUTO')
    throw new BusinessRuleError(
      'INVALID_STATE',
      'Only automatic mailings run on a schedule; use Send now',
    );
  const next = nextRunAt(m, deps.clock.now());
  if (!next)
    throw new BusinessRuleError(
      'INVALID_STATE',
      'The schedule has no future send: check the dates and time',
    );
  await deps.db
    .update(emailMailings)
    .set({ status: 'ACTIVE', nextRunAt: next })
    .where(eq(emailMailings.id, id));
  await recordAudit(deps.db, actor, {
    tenantId,
    action: 'EMAIL_MAILING_ACTIVATED',
    entityType: 'email_mailing',
    entityId: id,
  });
  return (await presentMailings(deps, [await loadMailing(deps, tenantId, id)]))[0]!;
}

export async function pauseMailing(deps: Deps, tenantId: string | null, id: string, actor: Actor) {
  await loadMailing(deps, tenantId, id);
  await deps.db
    .update(emailMailings)
    .set({ status: 'PAUSED', nextRunAt: null })
    .where(eq(emailMailings.id, id));
  await recordAudit(deps.db, actor, {
    tenantId,
    action: 'EMAIL_MAILING_PAUSED',
    entityType: 'email_mailing',
    entityId: id,
  });
  return (await presentMailings(deps, [await loadMailing(deps, tenantId, id)]))[0]!;
}

export async function deleteMailing(deps: Deps, tenantId: string | null, id: string, actor: Actor) {
  const m = await loadMailing(deps, tenantId, id);
  if (m.lastRunAt)
    throw new BusinessRuleError(
      'OPERATION_NOT_ALLOWED',
      'A mailing that was sent is kept for its numbers; pause it instead',
    );
  await deps.db.delete(emailMailings).where(eq(emailMailings.id, id));
  await recordAudit(deps.db, actor, {
    tenantId,
    action: 'EMAIL_MAILING_DELETED',
    entityType: 'email_mailing',
    entityId: id,
  });
}

/** "Send now": queued as an event so a big list is sent by the worker, not the request. */
export async function requestSend(deps: Deps, tenantId: string | null, id: string, actor: Actor) {
  const m = await loadMailing(deps, tenantId, id);
  const n = (await recipientsOf(deps, m)).recipients.length;
  if (!n)
    throw new BusinessRuleError(
      'INVALID_STATE',
      m.audience ? 'Nobody to send to: add recipients first' : 'Add subscribers before sending',
    );
  await deps.db.transaction(async (tx) => {
    await publishEvent(tx, actor, {
      tenantId,
      eventType: 'email_mailing.send_requested',
      aggregateType: 'email_mailing',
      aggregateId: id,
      payload: { mailing_id: id },
    });
    await recordAudit(tx, actor, {
      tenantId,
      action: 'EMAIL_MAILING_SENT',
      entityType: 'email_mailing',
      entityId: id,
    });
  });
  return { recipients: n };
}

/** Sends one run of a mailing to everyone subscribed right now (unsubscribed people are left out). */
export async function runMailing(deps: Deps, mailingId: string, trigger: 'MANUAL' | 'SCHEDULE') {
  const [m] = await deps.db.select().from(emailMailings).where(eq(emailMailings.id, mailingId));
  if (!m) return null;
  // Worked out again at every run: new group members are in, people who unsubscribed are out.
  const { recipients: subs, skipped } = await recipientsOf(deps, m);
  const skippedTotal = skipped.no_email + skipped.unsubscribed + skipped.email_off;
  const runId = uuidv7();
  const now = deps.clock.now();
  await deps.db.insert(emailMailingRuns).values({
    id: runId,
    mailingId: m.id,
    tenantKey: m.tenantKey,
    trigger,
    recipients: subs.length,
    skipped: skippedTotal,
    startedAt: now,
  });
  await deps.db.update(emailMailings).set({ lastRunAt: now }).where(eq(emailMailings.id, m.id));
  const tenantId = m.tenantKey || null;
  const f = m.fields;
  // shortcut: sends one by one in this job; a list of tens of thousands would want batching per job.
  for (const s of subs) {
    await deliver(deps, {
      tenantId,
      templateKey: 'mailing',
      sender: m.sender,
      to: s.email,
      toName: s.name,
      recipientType: s.type,
      recipientId: s.id,
      mailingId: m.id,
      runId,
      listId: s.listId,
      important: m.important,
      storeBody: true,
      // Important emails (school closed tomorrow) carry no unsubscribe link.
      unsubscribe: !m.important,
      fields: {
        subject: f.subject,
        headline: f.headline,
        intro: f.intro ?? '',
        body: m.body ?? undefined,
        highlights: f.highlights,
        facts: [],
        button:
          f.button_url && f.button_label ? { label: f.button_label, url: f.button_url } : undefined,
        closing: f.closing ?? undefined,
      },
    });
  }
  return { runId, recipients: subs.length };
}

/** Who a mailing goes to now. Mailings from before recipient rules go to the old subscriber list. */
export async function recipientsOf(deps: Deps, m: Mailing) {
  const owner = m.tenantKey || null;
  if (m.audience) return resolveAudience(deps, owner, m.audience, { important: m.important });
  const subs = await deps.db
    .select()
    .from(emailSubscribers)
    .where(
      and(eq(emailSubscribers.tenantKey, m.tenantKey), eq(emailSubscribers.status, 'SUBSCRIBED')),
    );
  return {
    recipients: subs.map((s) => ({
      email: s.email,
      name: s.name,
      type: 'SUBSCRIBER' as const,
      id: s.id,
      listId: null,
    })),
    skipped: { no_email: 0, unsubscribed: 0, email_off: 0, duplicate: 0 },
  };
}

/** Starts every automatic mailing that is due. Each is claimed first so it runs once. */
export async function runDueMailings(deps: Deps) {
  const now = deps.clock.now();
  const due = await deps.db
    .select()
    .from(emailMailings)
    .where(
      and(
        eq(emailMailings.status, 'ACTIVE'),
        eq(emailMailings.mode, 'AUTO'),
        lte(emailMailings.nextRunAt, now),
      ),
    );
  let runs = 0;
  for (const m of due) {
    const next = nextRunAt(m, now);
    const [claim] = await deps.db
      .update(emailMailings)
      .set({ nextRunAt: next, status: next ? 'ACTIVE' : 'FINISHED' })
      .where(and(eq(emailMailings.id, m.id), eq(emailMailings.nextRunAt, m.nextRunAt!)));
    if (!(claim as unknown as { affectedRows: number }).affectedRows) continue;
    await runMailing(deps, m.id, 'SCHEDULE');
    runs++;
  }
  return runs;
}

let lastBounceCheck = 0;
let lastReminderCheck = 0;

/** The worker's once-a-minute job: retries waiting emails and starts scheduled mailings. */
export async function emailTick(deps: Deps) {
  const retried = await retryDue(deps);
  const runs = await runDueMailings(deps);
  const notices = await sendDueNotices(deps);
  let reminders = 0;
  // Hourly: platform fee reminders (each invoice at most once in 6 days).
  if (Date.now() - lastReminderCheck >= 60 * 60_000) {
    lastReminderCheck = Date.now();
    reminders = await sendFeeReminders(deps);
  }
  let bounced = 0;
  // Every 5 minutes: read bounce reports from the inbox (when turned on in Settings).
  if (Date.now() - lastBounceCheck >= 5 * 60_000) {
    lastBounceCheck = Date.now();
    bounced = (
      await checkBounces(deps).catch((err) => {
        deps.log.warn({ err }, 'bounce check failed');
        return { bounced: 0 };
      })
    ).bounced;
  }
  return { retried, runs, notices, reminders, bounced };
}

const sendMailing: EventHandler = {
  name: 'email.mailing.send',
  async handle(event, deps) {
    await runMailing(deps, String(event.payload.mailing_id), 'MANUAL');
  },
};

export const MAILING_HANDLERS: Record<string, EventHandler[]> = {
  'email_mailing.send_requested': [sendMailing],
};
