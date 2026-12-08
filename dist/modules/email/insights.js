import { and, count, desc, eq, gte, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { emailMailings, emailMessages, emailQueries, emailSubscribers, } from '../../db/schema/index.js';
import { recordAudit } from '../../platform/audit.js';
import { NotFoundError } from '../../shared/errors.js';
import { addDays } from '../../shared/time.js';
import { deliver, messageByToken } from './deliver.js';
import { mailRoute } from './settings.js';
import { REASON_LABELS, reasonHint } from './email.service.js';
import { TEMPLATE_DEFS, isTemplateKey, keysFor, ownerKey, resolveTemplates } from './templates.js';
const m = emailMessages;
const ownerWhere = (tenantId) => tenantId ? eq(m.tenantId, tenantId) : isNull(m.tenantId);
/** A template needs this many sent emails before it gets a score. */
export const MIN_SENT_FOR_SCORE = 20;
/** The rules behind each improvement hint (spec §9). Tune here. */
export const HINT_RULES = [
    {
        key: 'failed',
        test: (r) => r.failRate > 0.05,
        text: 'Many failures: check the addresses and the mail set-up.',
    },
    {
        key: 'opens',
        test: (r) => r.openRate < 0.2,
        text: 'Few people open it: try a shorter, clearer subject line.',
    },
    {
        key: 'clicks',
        test: (r) => r.hasButton && r.openRate >= 0.2 && r.clickOfOpen < 0.1,
        text: 'Opened but not acted on: make the button and key facts clearer.',
    },
    {
        key: 'helpful',
        test: (r) => r.votes >= 5 && r.noShare > 0.3,
        text: 'Readers say it isn’t helpful: read their comments.',
    },
    {
        key: 'unsub',
        test: (r) => r.unsubRate > 0.01,
        text: 'People are leaving: send less often or make it more relevant.',
    },
];
const ratio = (a, b) => (b > 0 ? a / b : 0);
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
/** What "acted on" means per email (null = not measured for it). */
const ACTED_LABEL = {
    fee_invoice: 'Paid within 7 days',
    notice_sent: 'Read in the app within 3 days',
    mailing: 'Clicked the button',
};
/**
 * Everything the Overview shows for one owner over the last `days` days: totals, the daily
 * trend, failure reasons, a scored row per template or mailing, and readers' feedback.
 */
export async function emailMetrics(deps, tenantId, days) {
    const now = deps.clock.now();
    const from = addDays(now, -days);
    const where = and(ownerWhere(tenantId), gte(m.createdAt, from));
    const [totals] = await deps.db
        .select({
        total: count(),
        sent: sql `COALESCE(SUM(${m.status} = 'SENT'), 0)`,
        failed: sql `COALESCE(SUM(${m.status} = 'FAILED'), 0)`,
        skipped: sql `COALESCE(SUM(${m.status} = 'SKIPPED'), 0)`,
        queued: sql `COALESCE(SUM(${m.status} = 'QUEUED'), 0)`,
        opened: sql `COALESCE(SUM(${m.status} = 'SENT' AND ${m.firstOpenedAt} IS NOT NULL), 0)`,
        clicked: sql `COALESCE(SUM(${m.status} = 'SENT' AND ${m.firstClickedAt} IS NOT NULL), 0)`,
        yes: sql `COALESCE(SUM(${m.helpful} = 'YES'), 0)`,
        no: sql `COALESCE(SUM(${m.helpful} = 'NO'), 0)`,
    })
        .from(m)
        .where(where);
    const t = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, Number(v)]));
    const istDay = sql `DATE(CONVERT_TZ(${m.createdAt}, '+00:00', '+05:30'))`;
    const trendRows = await deps.db
        .select({
        day: istDay,
        sent: sql `SUM(${m.status} = 'SENT')`,
        failed: sql `SUM(${m.status} = 'FAILED')`,
        opened: sql `SUM(${m.firstOpenedAt} IS NOT NULL)`,
        clicked: sql `SUM(${m.firstClickedAt} IS NOT NULL)`,
    })
        .from(m)
        .where(where)
        .groupBy(istDay)
        .orderBy(istDay);
    // Sent per day per action ("Fee invoice", "Notice", … and "Your emails" for anything written
    // by hand) so an admin sees which action sends the most, and when.
    const action = sql `CASE WHEN ${m.mailingId} IS NOT NULL THEN 'own' ELSE ${m.templateKey} END`;
    const byActionRows = await deps.db
        .select({ day: istDay, action, n: count() })
        .from(m)
        .where(and(where, eq(m.status, 'SENT')))
        .groupBy(istDay, action);
    const reasons = await deps.db
        .select({ code: m.reasonCode, n: count() })
        .from(m)
        .where(and(where, isNotNull(m.reasonCode)))
        .groupBy(m.reasonCode);
    const acted = sql `SUM(CASE
      WHEN ${m.status} <> 'SENT' THEN 0
      WHEN ${m.templateKey} = 'fee_invoice' THEN EXISTS(SELECT 1 FROM fee_demands d WHERE d.id = ${m.refId}
        AND d.settled_at IS NOT NULL AND d.settled_at <= DATE_ADD(${m.sentAt}, INTERVAL 7 DAY))
      WHEN ${m.templateKey} = 'notice_sent' THEN EXISTS(SELECT 1 FROM notice_receipts r WHERE r.notice_id = ${m.refId}
        AND r.guardian_id = ${m.recipientId} AND r.read_at <= DATE_ADD(${m.sentAt}, INTERVAL 3 DAY))
      ELSE ${m.firstClickedAt} IS NOT NULL END)`;
    const groups = await deps.db
        .select({
        templateKey: m.templateKey,
        mailingId: m.mailingId,
        mailingName: emailMailings.name,
        hasButton: sql `MAX(JSON_LENGTH(${m.links}) > 0)`,
        sent: sql `SUM(${m.status} = 'SENT')`,
        failed: sql `SUM(${m.status} = 'FAILED')`,
        opened: sql `SUM(${m.status} = 'SENT' AND ${m.firstOpenedAt} IS NOT NULL)`,
        clicked: sql `SUM(${m.status} = 'SENT' AND ${m.firstClickedAt} IS NOT NULL)`,
        yes: sql `SUM(${m.helpful} = 'YES')`,
        no: sql `SUM(${m.helpful} = 'NO')`,
        acted,
        unsub: sql `SUM(EXISTS(SELECT 1 FROM email_subscribers s WHERE s.unsubscribe_message_id = ${m.id}))`,
    })
        .from(m)
        .leftJoin(emailMailings, eq(emailMailings.id, m.mailingId))
        .where(and(where, or(isNull(m.mailingId), isNotNull(emailMailings.id))))
        .groupBy(m.templateKey, m.mailingId, emailMailings.name);
    const templates = groups
        .map((g) => {
        const n = (v) => Number(v ?? 0);
        const sent = n(g.sent);
        const failed = n(g.failed);
        const opened = n(g.opened);
        const clicked = n(g.clicked);
        const yes = n(g.yes);
        const no = n(g.no);
        const unsub = n(g.unsub);
        const rates = {
            failRate: ratio(failed, sent + failed),
            openRate: ratio(opened, sent),
            clickOfOpen: ratio(clicked, opened),
            noShare: ratio(no, yes + no),
            votes: yes + no,
            unsubRate: ratio(unsub, sent),
            hasButton: n(g.hasButton) > 0,
        };
        const enough = sent >= MIN_SENT_FOR_SCORE;
        const hints = enough
            ? HINT_RULES.filter((h) => h.test(rates)).map((h) => h.text)
            : [];
        const key = g.mailingId ? 'mailing' : g.templateKey;
        const actedLabel = key === 'mailing' && !rates.hasButton ? null : (ACTED_LABEL[key] ?? null);
        return {
            key: g.mailingId ? `mailing:${g.mailingId}` : g.templateKey,
            template_key: g.templateKey,
            mailing_id: g.mailingId,
            name: g.mailingId
                ? `Mailing: ${g.mailingName}`
                : isTemplateKey(g.templateKey)
                    ? TEMPLATE_DEFS[g.templateKey].name
                    : g.templateKey === 'test'
                        ? 'Test email'
                        : g.templateKey === 'query_answer'
                            ? 'Answer to a question'
                            : g.templateKey,
            sent,
            failed,
            open_rate: pct(opened, sent),
            click_rate: pct(clicked, sent),
            acted_label: actedLabel,
            acted_rate: actedLabel ? pct(n(g.acted), sent) : null,
            helpful_rate: pct(yes, yes + no),
            votes: yes + no,
            unsubscribes: unsub,
            health: !enough
                ? 'NOT_ENOUGH_DATA'
                : hints.length === 0
                    ? 'GOOD'
                    : hints.length === 1
                        ? 'WATCH'
                        : 'NEEDS_WORK',
            hints,
        };
    })
        .sort((a, b) => b.sent - a.sent);
    const comments = await deps.db
        .select({
        at: m.updatedAt,
        templateKey: m.templateKey,
        mailingName: emailMailings.name,
        email: m.toEmail,
        vote: m.helpful,
        comment: m.helpfulComment,
    })
        .from(m)
        .leftJoin(emailMailings, eq(emailMailings.id, m.mailingId))
        .where(and(where, isNotNull(m.helpfulComment)))
        .orderBy(desc(m.updatedAt))
        .limit(20);
    const subWhere = and(eq(emailSubscribers.tenantKey, ownerKey(tenantId)), eq(emailSubscribers.status, 'UNSUBSCRIBED'), gte(emailSubscribers.unsubscribedAt, from));
    const unsubReasons = await deps.db
        .select({ reason: emailSubscribers.unsubscribeReason, n: count() })
        .from(emailSubscribers)
        .where(subWhere)
        .groupBy(emailSubscribers.unsubscribeReason);
    const [openQueries] = await deps.db
        .select({ n: count() })
        .from(emailQueries)
        .where(and(eq(emailQueries.tenantKey, ownerKey(tenantId)), eq(emailQueries.status, 'OPEN')));
    // Every email type the owner has, even before anything was sent, so the table is never empty.
    const resolved = await resolveTemplates(deps, tenantId);
    for (const k of keysFor(tenantId)) {
        if (templates.some((t) => !t.mailing_id && t.template_key === k))
            continue;
        const on = resolved[k].enabled && resolved[k].audience !== 'OFF';
        templates.push({
            key: k,
            template_key: k,
            mailing_id: null,
            name: TEMPLATE_DEFS[k].name,
            sent: 0,
            failed: 0,
            open_rate: null,
            click_rate: null,
            acted_label: ACTED_LABEL[k] ?? null,
            acted_rate: null,
            helpful_rate: null,
            votes: 0,
            unsubscribes: 0,
            health: on ? 'NOT_ENOUGH_DATA' : 'OFF',
            hints: [
                on
                    ? 'Nothing sent in this period yet.'
                    : 'Turned off: this email is not sent. Turn it on in Templates.',
            ],
        });
    }
    // The "Get started" checklist.
    const tk = ownerKey(tenantId);
    const [[subs], [mails], [nextRun], cfg] = await Promise.all([
        deps.db
            .select({ n: count() })
            .from(emailSubscribers)
            .where(and(eq(emailSubscribers.tenantKey, tk), eq(emailSubscribers.status, 'SUBSCRIBED'))),
        deps.db.select({ n: count() }).from(emailMailings).where(eq(emailMailings.tenantKey, tk)),
        deps.db
            .select({ at: sql `MIN(${emailMailings.nextRunAt})` })
            .from(emailMailings)
            .where(and(eq(emailMailings.tenantKey, tk), eq(emailMailings.status, 'ACTIVE'))),
        mailRoute(deps, tenantId).then((r) => r.store.loadSmtpConfig()),
    ]);
    const ownKeys = keysFor(tenantId);
    const setup = {
        mail_ready: deps.env.MAIL_DRIVER !== 'smtp' || cfg !== null,
        templates_on: ownKeys.filter((k) => resolved[k].enabled && resolved[k].audience !== 'OFF')
            .length,
        templates_total: ownKeys.length,
        subscribers: subs?.n ?? 0,
        mailings: mails?.n ?? 0,
        next_mailing_at: nextRun?.at ?? null,
    };
    return {
        days,
        setup,
        totals: {
            ...t,
            delivery_rate: pct(t.sent, t.sent + t.failed),
            open_rate: pct(t.opened, t.sent),
            click_rate: pct(t.clicked, t.sent),
            helpful_rate: pct(t.yes, t.yes + t.no),
            unsubscribes: unsubReasons.reduce((a, r) => a + r.n, 0),
            open_queries: openQueries?.n ?? 0,
        },
        trend: trendRows.map((r) => ({
            day: String(r.day).slice(0, 10),
            sent: Number(r.sent),
            failed: Number(r.failed),
            opened: Number(r.opened),
            clicked: Number(r.clicked),
        })),
        trend_by_action: byActionRows.map((r) => ({
            day: String(r.day).slice(0, 10),
            action: String(r.action),
            action_label: actionLabel(String(r.action)),
            sent: Number(r.n),
        })),
        failure_reasons: reasons
            .filter((r) => r.code)
            .map((r) => ({
            reason_code: r.code,
            reason_label: REASON_LABELS[r.code],
            reason_hint: reasonHint(r.code, null),
            count: r.n,
        }))
            .sort((a, b) => b.count - a.count),
        templates,
        feedback: comments.map((c) => ({
            at: c.at,
            email: c.email,
            vote: c.vote,
            comment: c.comment,
            template: c.mailingName
                ? `Mailing: ${c.mailingName}`
                : isTemplateKey(c.templateKey)
                    ? TEMPLATE_DEFS[c.templateKey].name
                    : c.templateKey,
        })),
        unsubscribe_reasons: unsubReasons
            .map((r) => ({ reason: r.reason ?? 'OTHER', count: r.n }))
            .sort((a, b) => b.count - a.count),
    };
}
/** Name of an action key from trend_by_action. */
function actionLabel(key) {
    if (key === 'own')
        return 'Your emails';
    if (key === 'test')
        return 'Test emails';
    if (key === 'query_answer')
        return 'Answers to questions';
    return isTemplateKey(key) ? TEMPLATE_DEFS[key].name : key;
}
// ---- Votes and questions from the public pages ------------------------------------------------
export async function recordVote(deps, token, vote, comment) {
    const msg = await messageByToken(deps, token);
    if (!msg)
        return null;
    await deps.db
        .update(m)
        .set({
        helpful: vote,
        ...(comment?.trim() ? { helpfulComment: comment.trim().slice(0, 500) } : {}),
    })
        .where(eq(m.id, msg.id));
    return msg;
}
export async function askQuestion(deps, token, name, question) {
    const msg = await messageByToken(deps, token);
    if (!msg?.toEmail)
        return null;
    await deps.db.insert(emailQueries).values({
        tenantKey: ownerKey(msg.tenantId),
        messageId: msg.id,
        fromEmail: msg.toEmail,
        fromName: name?.trim() || msg.toName,
        question: question.trim().slice(0, 5000),
    });
    return msg;
}
// ---- Queries section ---------------------------------------------------------------------------
export async function listQueries(deps, tenantId, status) {
    const rows = await deps.db
        .select({ q: emailQueries, subject: m.subject, templateKey: m.templateKey })
        .from(emailQueries)
        .leftJoin(m, eq(m.id, emailQueries.messageId))
        .where(and(eq(emailQueries.tenantKey, ownerKey(tenantId)), status ? eq(emailQueries.status, status) : undefined))
        .orderBy(desc(emailQueries.createdAt))
        .limit(200);
    const counts = await deps.db
        .select({ status: emailQueries.status, n: count() })
        .from(emailQueries)
        .where(eq(emailQueries.tenantKey, ownerKey(tenantId)))
        .groupBy(emailQueries.status);
    return {
        data: rows.map(({ q, subject, templateKey }) => ({
            id: q.id,
            from_email: q.fromEmail,
            from_name: q.fromName,
            question: q.question,
            status: q.status,
            answer: q.answer,
            answered_at: q.answeredAt,
            created_at: q.createdAt,
            about_subject: subject,
            about_template: templateKey,
        })),
        meta: Object.fromEntries(['OPEN', 'ANSWERED', 'CLOSED'].map((s) => [
            s.toLowerCase(),
            counts.find((c) => c.status === s)?.n ?? 0,
        ])),
    };
}
async function loadQuery(deps, tenantId, id) {
    const [q] = await deps.db
        .select()
        .from(emailQueries)
        .where(and(eq(emailQueries.tenantKey, ownerKey(tenantId)), eq(emailQueries.id, id)));
    if (!q)
        throw new NotFoundError('Question');
    return q;
}
/** Emails the answer (from the INFO address) and marks the question answered. */
export async function answerQuery(deps, tenantId, id, answer, actor) {
    const q = await loadQuery(deps, tenantId, id);
    const sent = await deliver(deps, {
        tenantId,
        templateKey: 'query_answer',
        sender: 'INFO',
        to: q.fromEmail,
        toName: q.fromName,
        recipientType: 'OTHER',
        refId: q.id,
        storeBody: true,
        fields: {
            subject: 'Our reply to your question',
            headline: 'Here is our reply',
            intro: answer.trim(),
            highlights: [],
            facts: [
                {
                    label: 'You asked',
                    value: q.question.length > 140 ? `${q.question.slice(0, 137)}…` : q.question,
                },
            ],
            closing: 'Reply to this email or use the button below if you need anything else.',
        },
    });
    await deps.db
        .update(emailQueries)
        .set({
        status: 'ANSWERED',
        answer: answer.trim(),
        answeredBy: actor.userId,
        answeredAt: deps.clock.now(),
    })
        .where(eq(emailQueries.id, id));
    await recordAudit(deps.db, actor, {
        tenantId,
        action: 'EMAIL_QUERY_ANSWERED',
        entityType: 'email_query',
        entityId: id,
    });
    return { status: 'ANSWERED', email_status: sent.status, reason_code: sent.reasonCode };
}
export async function closeQuery(deps, tenantId, id, actor) {
    await loadQuery(deps, tenantId, id);
    await deps.db.update(emailQueries).set({ status: 'CLOSED' }).where(eq(emailQueries.id, id));
    await recordAudit(deps.db, actor, {
        tenantId,
        action: 'EMAIL_QUERY_CLOSED',
        entityType: 'email_query',
        entityId: id,
    });
}
