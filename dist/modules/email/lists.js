import { and, asc, count, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { emailListMembers, emailLists, emailMailings, emailSubscribers, } from '../../db/schema/index.js';
import { recordAudit } from '../../platform/audit.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors.js';
import { offsetOf, pageOf } from '../../shared/pagination.js';
import { ownerKey } from './templates.js';
async function loadList(deps, owner, id) {
    const [l] = await deps.db
        .select()
        .from(emailLists)
        .where(and(eq(emailLists.tenantKey, ownerKey(owner)), eq(emailLists.id, id)));
    if (!l)
        throw new NotFoundError('List');
    return l;
}
/** Every list with how many are on it and how many left. */
export async function listLists(deps, owner) {
    const lists = await deps.db
        .select()
        .from(emailLists)
        .where(eq(emailLists.tenantKey, ownerKey(owner)))
        .orderBy(asc(emailLists.name));
    const counts = lists.length
        ? await deps.db
            .select({
            id: emailListMembers.listId,
            subscribed: sql `COALESCE(SUM(${emailListMembers.status} = 'SUBSCRIBED'), 0)`,
            left: sql `COALESCE(SUM(${emailListMembers.status} = 'UNSUBSCRIBED'), 0)`,
        })
            .from(emailListMembers)
            .where(inArray(emailListMembers.listId, lists.map((l) => l.id)))
            .groupBy(emailListMembers.listId)
        : [];
    return lists.map((l) => {
        const c = counts.find((x) => x.id === l.id);
        return {
            id: l.id,
            name: l.name,
            description: l.description,
            subscribed: Number(c?.subscribed ?? 0),
            unsubscribed: Number(c?.left ?? 0),
            created_at: l.createdAt,
        };
    });
}
export async function saveList(deps, owner, id, input, actor) {
    const name = input.name.trim();
    const [dup] = await deps.db
        .select({ id: emailLists.id })
        .from(emailLists)
        .where(and(eq(emailLists.tenantKey, ownerKey(owner)), eq(emailLists.name, name)));
    if (dup && dup.id !== id)
        throw new ConflictError('DUPLICATE_RESOURCE', 'A list with this name already exists');
    if (id) {
        await loadList(deps, owner, id);
        await deps.db
            .update(emailLists)
            .set({ name, description: input.description?.trim() || null })
            .where(eq(emailLists.id, id));
    }
    else {
        id = uuidv7();
        await deps.db.insert(emailLists).values({
            id,
            tenantKey: ownerKey(owner),
            name,
            description: input.description?.trim() || null,
            createdBy: actor.userId,
        });
    }
    await recordAudit(deps.db, actor, {
        tenantId: owner,
        action: 'EMAIL_LIST_SAVED',
        entityType: 'email_list',
        entityId: id,
        after: input,
    });
    return (await listLists(deps, owner)).find((l) => l.id === id);
}
/** A list can go only while no subscription email still sends to it. */
export async function deleteList(deps, owner, id, actor) {
    await loadList(deps, owner, id);
    const using = await deps.db
        .select({
        name: emailMailings.name,
        audience: emailMailings.audience,
        status: emailMailings.status,
    })
        .from(emailMailings)
        .where(eq(emailMailings.tenantKey, ownerKey(owner)));
    const active = using.find((m) => (m.status === 'ACTIVE' || m.status === 'PAUSED') &&
        m.audience?.some((r) => r.type === 'lists' && r.ids.includes(id)));
    if (active)
        throw new BusinessRuleError('OPERATION_NOT_ALLOWED', `“${active.name}” still sends to this list. Change or stop it first.`);
    await deps.db.delete(emailListMembers).where(eq(emailListMembers.listId, id));
    await deps.db.delete(emailLists).where(eq(emailLists.id, id));
    await recordAudit(deps.db, actor, {
        tenantId: owner,
        action: 'EMAIL_LIST_DELETED',
        entityType: 'email_list',
        entityId: id,
    });
}
/** People on a list (or who left it, with their reason). */
export async function listMembers(deps, owner, id, q) {
    await loadList(deps, owner, id);
    const w = [eq(emailListMembers.listId, id)];
    if (q.status)
        w.push(eq(emailListMembers.status, q.status));
    if (q.search) {
        const s = `%${q.search.replace(/[%_\\]/g, '\\$&')}%`;
        w.push(or(like(emailSubscribers.email, s), like(emailSubscribers.name, s)));
    }
    const where = and(...w);
    const base = () => deps.db
        .select({
        id: emailSubscribers.id,
        email: emailSubscribers.email,
        name: emailSubscribers.name,
        source: emailSubscribers.source,
        status: emailListMembers.status,
        stopped_all: emailSubscribers.status,
        added_at: emailListMembers.createdAt,
        unsubscribed_at: emailListMembers.unsubscribedAt,
        unsubscribe_reason: emailListMembers.unsubscribeReason,
        unsubscribe_text: emailListMembers.unsubscribeText,
    })
        .from(emailListMembers)
        .innerJoin(emailSubscribers, eq(emailSubscribers.id, emailListMembers.subscriberId));
    const [rows, [total]] = await Promise.all([
        base()
            .where(where)
            .orderBy(desc(emailListMembers.createdAt))
            .limit(q.page_size)
            .offset(offsetOf(q)),
        deps.db
            .select({ n: count() })
            .from(emailListMembers)
            .innerJoin(emailSubscribers, eq(emailSubscribers.id, emailListMembers.subscriberId))
            .where(where),
    ]);
    return pageOf(rows.map((r) => ({ ...r, stopped_all: r.stopped_all === 'UNSUBSCRIBED' })), total?.n ?? 0, q);
}
/**
 * Adds people to a list. Someone who left this list, or stopped all emails, is not added back
 * unless `resubscribe` (they asked to join again).
 */
export async function addToList(deps, owner, id, items, resubscribe, actor) {
    await loadList(deps, owner, id);
    const tk = ownerKey(owner);
    const r = { added: 0, already: 0, skipped_unsubscribed: 0, resubscribed: 0 };
    const seen = new Set();
    for (const it of items) {
        const email = it.email.trim().toLowerCase();
        if (seen.has(email))
            continue;
        seen.add(email);
        let [sub] = await deps.db
            .select()
            .from(emailSubscribers)
            .where(and(eq(emailSubscribers.tenantKey, tk), eq(emailSubscribers.email, email)));
        if (!sub) {
            const sid = uuidv7();
            await deps.db.insert(emailSubscribers).values({
                id: sid,
                tenantKey: tk,
                email,
                name: it.name?.trim() || null,
                source: it.source ?? 'MANUAL',
                sourceId: it.source_id ?? null,
                createdBy: actor.userId,
            });
            [sub] = await deps.db.select().from(emailSubscribers).where(eq(emailSubscribers.id, sid));
        }
        else if (sub.status === 'UNSUBSCRIBED') {
            if (!resubscribe) {
                r.skipped_unsubscribed++;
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
                .where(eq(emailSubscribers.id, sub.id));
        }
        const [m] = await deps.db
            .select()
            .from(emailListMembers)
            .where(and(eq(emailListMembers.listId, id), eq(emailListMembers.subscriberId, sub.id)));
        if (!m) {
            await deps.db.insert(emailListMembers).values({ listId: id, subscriberId: sub.id });
            r.added++;
        }
        else if (m.status === 'UNSUBSCRIBED') {
            if (!resubscribe) {
                r.skipped_unsubscribed++;
                continue;
            }
            await deps.db
                .update(emailListMembers)
                .set({
                status: 'SUBSCRIBED',
                unsubscribedAt: null,
                unsubscribeReason: null,
                unsubscribeText: null,
            })
                .where(and(eq(emailListMembers.listId, id), eq(emailListMembers.subscriberId, sub.id)));
            r.resubscribed++;
        }
        else
            r.already++;
    }
    await recordAudit(deps.db, actor, {
        tenantId: owner,
        action: 'EMAIL_LIST_MEMBERS_ADDED',
        entityType: 'email_list',
        entityId: id,
        after: r,
    });
    return r;
}
/** Takes someone off a list. People who unsubscribed stay recorded so they are never re-added. */
export async function removeFromList(deps, owner, id, subscriberId, actor) {
    await loadList(deps, owner, id);
    const [m] = await deps.db
        .select()
        .from(emailListMembers)
        .where(and(eq(emailListMembers.listId, id), eq(emailListMembers.subscriberId, subscriberId)));
    if (!m)
        throw new NotFoundError('List member');
    if (m.status === 'UNSUBSCRIBED')
        throw new BusinessRuleError('OPERATION_NOT_ALLOWED', 'This person left the list; the record is kept so they are not added back by mistake');
    await deps.db
        .delete(emailListMembers)
        .where(and(eq(emailListMembers.listId, id), eq(emailListMembers.subscriberId, subscriberId)));
    await recordAudit(deps.db, actor, {
        tenantId: owner,
        action: 'EMAIL_LIST_MEMBER_REMOVED',
        entityType: 'email_list',
        entityId: id,
        before: { subscriber_id: subscriberId },
    });
}
/** Everyone who left a list or stopped all emails, with the list name and reason (newest first). */
export async function unsubscribes(deps, owner, q) {
    const tk = ownerKey(owner);
    const lists = await deps.db
        .select({
        email: emailSubscribers.email,
        name: emailSubscribers.name,
        list: emailLists.name,
        at: emailListMembers.unsubscribedAt,
        reason: emailListMembers.unsubscribeReason,
        text: emailListMembers.unsubscribeText,
    })
        .from(emailListMembers)
        .innerJoin(emailLists, eq(emailLists.id, emailListMembers.listId))
        .innerJoin(emailSubscribers, eq(emailSubscribers.id, emailListMembers.subscriberId))
        .where(and(eq(emailLists.tenantKey, tk), eq(emailListMembers.status, 'UNSUBSCRIBED')));
    const all = await deps.db
        .select({
        email: emailSubscribers.email,
        name: emailSubscribers.name,
        at: emailSubscribers.unsubscribedAt,
        reason: emailSubscribers.unsubscribeReason,
        text: emailSubscribers.unsubscribeText,
    })
        .from(emailSubscribers)
        .where(and(eq(emailSubscribers.tenantKey, tk), eq(emailSubscribers.status, 'UNSUBSCRIBED')));
    const rows = [
        ...all.map((a) => ({ ...a, scope: 'ALL', list: null })),
        ...lists.map((l) => ({ ...l, scope: 'LIST' })),
    ].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
    const start = offsetOf(q);
    return pageOf(rows.slice(start, start + q.page_size).map((r) => ({
        email: r.email,
        name: r.name,
        scope: r.scope,
        list: r.list,
        unsubscribed_at: r.at,
        reason: r.reason,
        text: r.text,
    })), rows.length, q);
}
