import { and, asc, eq, inArray, isNotNull, isNull, like, ne, or, type SQL } from 'drizzle-orm';
import type { Deps } from '../../container.js';
import {
  academicClasses,
  academicSections,
  academicYears,
  emailListMembers,
  emailLists,
  emailSubscribers,
  enrollments,
  guardians,
  memberships,
  roleAssignments,
  roles,
  studentGuardians,
  teachers,
  tenants,
  users,
  type AudienceRule,
} from '../../db/schema/index.js';
import { ValidationError } from '../../shared/errors.js';
import { ownerKey } from './templates.js';

export interface Recipient {
  email: string;
  name: string | null;
  type: 'GUARDIAN' | 'TEACHER' | 'USER' | 'SCHOOL' | 'SUBSCRIBER' | 'OTHER';
  id: string | null;
  /** Set when the person came from a subscriber list (for "leave this list"). */
  listId: string | null;
}

export interface Resolved {
  recipients: Recipient[];
  skipped: { no_email: number; unsubscribed: number; email_off: number; duplicate: number };
}

/** Owners: null = the agency (super admin), else a school. */
type Owner = string | null;

const fullName = (...p: (string | null | undefined)[]) => p.filter(Boolean).join(' ') || null;
const norm = (e: string | null | undefined) => e?.trim().toLowerCase() || null;

/**
 * Turns recipient rules into addresses, worked out now (so "All receptionists" includes whoever
 * is a receptionist today). A school only ever reaches its own people; the agency can reach any
 * school. Order: everyone matched → drop no address → de-duplicate → drop unsubscribed
 * (unless important).
 */
export async function resolveAudience(
  deps: Deps,
  owner: Owner,
  rules: AudienceRule[],
  opts: { important?: boolean } = {},
): Promise<Resolved> {
  const all: (Omit<Recipient, 'email'> & { email: string | null; emailOff?: boolean })[] = [];
  for (const r of rules) all.push(...(await expand(deps, owner, r)));

  const skipped = { no_email: 0, unsubscribed: 0, email_off: 0, duplicate: 0 };
  const seen = new Map<string, Recipient>();
  for (const p of all) {
    const email = norm(p.email);
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      skipped.no_email++;
      continue;
    }
    if (p.emailOff && !opts.important) {
      skipped.email_off++;
      continue;
    }
    const prev = seen.get(email);
    if (prev) {
      skipped.duplicate++;
      if (!prev.listId && p.listId) prev.listId = p.listId;
      continue;
    }
    seen.set(email, { email, name: p.name, type: p.type, id: p.id, listId: p.listId });
  }
  let recipients = [...seen.values()];
  if (!opts.important && recipients.length) {
    const stopped = await stoppedAll(
      deps,
      owner,
      recipients.map((r) => r.email),
    );
    recipients = recipients.filter((r) => {
      if (stopped.has(r.email)) {
        skipped.unsubscribed++;
        return false;
      }
      return true;
    });
  }
  return { recipients, skipped };
}

/** People who chose "stop all emails" from this owner (the old global unsubscribe). */
async function stoppedAll(deps: Deps, owner: Owner, emails: string[]) {
  const out = new Set<string>();
  for (let i = 0; i < emails.length; i += 1000) {
    const rows = await deps.db
      .select({ email: emailSubscribers.email })
      .from(emailSubscribers)
      .where(
        and(
          eq(emailSubscribers.tenantKey, ownerKey(owner)),
          eq(emailSubscribers.status, 'UNSUBSCRIBED'),
          inArray(emailSubscribers.email, emails.slice(i, i + 1000)),
        ),
      );
    rows.forEach((r) => out.add(r.email));
  }
  return out;
}

/** Schools a rule may touch: a school only itself; the agency the listed ones (or all active). */
async function schoolsFor(deps: Deps, owner: Owner, ids?: string[]): Promise<string[]> {
  if (owner) return [owner];
  const w: SQL[] = [eq(tenants.status, 'ACTIVE')];
  if (ids?.length) w.push(inArray(tenants.id, ids));
  return (
    await deps.db
      .select({ id: tenants.id })
      .from(tenants)
      .where(and(...w))
  ).map((t) => t.id);
}

async function membersWithRoles(deps: Deps, tenantIds: string[], codes: string[] | 'STAFF') {
  if (!tenantIds.length) return [];
  return deps.db
    .selectDistinct({
      id: users.id,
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
        inArray(memberships.tenantId, tenantIds),
        eq(memberships.status, 'ACTIVE'),
        eq(roleAssignments.status, 'ACTIVE'),
        eq(roles.status, 'ACTIVE'),
        codes === 'STAFF' ? ne(roles.code, 'PARENT') : inArray(roles.code, codes),
      ),
    );
}

async function guardiansOf(
  deps: Deps,
  tenantIds: string[],
  filter: { sectionIds?: string[]; classIds?: string[] },
  primaryOnly: boolean,
) {
  if (!tenantIds.length) return [];
  const w: SQL[] = [
    inArray(guardians.tenantId, tenantIds),
    eq(guardians.status, 'ACTIVE'),
    eq(studentGuardians.status, 'ACTIVE'),
  ];
  if (primaryOnly) w.push(eq(studentGuardians.isPrimary, true));
  const q = deps.db
    .selectDistinct({
      id: guardians.id,
      email: guardians.email,
      first: guardians.firstName,
      last: guardians.lastName,
      notify: guardians.notifyEmail,
    })
    .from(guardians)
    .innerJoin(studentGuardians, eq(studentGuardians.guardianId, guardians.id));
  if (filter.sectionIds || filter.classIds) {
    w.push(eq(enrollments.status, 'ACTIVE'));
    if (filter.sectionIds) w.push(inArray(enrollments.sectionId, filter.sectionIds));
    if (filter.classIds) w.push(inArray(enrollments.classId, filter.classIds));
    return q
      .innerJoin(enrollments, eq(enrollments.studentId, studentGuardians.studentId))
      .where(and(...w));
  }
  return q.where(and(...w));
}

async function expand(deps: Deps, owner: Owner, r: AudienceRule) {
  type Row = Omit<Recipient, 'email'> & { email: string | null; emailOff?: boolean };
  const user = (u: { id: string; email: string | null; first: string; last: string }): Row => ({
    email: u.email,
    name: fullName(u.first, u.last),
    type: 'USER',
    id: u.id,
    listId: null,
  });
  const guardian = (g: {
    id: string;
    email: string | null;
    first: string;
    last: string;
    notify: boolean;
  }): Row => ({
    email: g.email,
    name: fullName(g.first, g.last),
    type: 'GUARDIAN',
    id: g.id,
    listId: null,
    emailOff: !g.notify,
  });

  switch (r.type) {
    case 'role':
      return (
        await membersWithRoles(deps, await schoolsFor(deps, owner, r.tenant_ids), r.codes)
      ).map(user);
    case 'all_staff':
      return (
        await membersWithRoles(deps, await schoolsFor(deps, owner, r.tenant_ids), 'STAFF')
      ).map(user);
    case 'all_guardians':
      return (
        await guardiansOf(deps, await schoolsFor(deps, owner, r.tenant_ids), {}, !!r.primary_only)
      ).map(guardian);
    case 'section':
    case 'class': {
      // Classes and sections belong to one school: only that school may pick them.
      if (!owner) throw new ValidationError('Pick classes from a school’s own Email page');
      const f = r.type === 'section' ? { sectionIds: r.ids } : { classIds: r.ids };
      return (await guardiansOf(deps, [owner], f, !!r.primary_only)).map(guardian);
    }
    case 'all_teachers': {
      const ids = await schoolsFor(deps, owner, r.tenant_ids);
      if (!ids.length) return [];
      const rows = await deps.db
        .select()
        .from(teachers)
        .where(and(inArray(teachers.tenantId, ids), eq(teachers.status, 'ACTIVE')));
      return rows.map<Row>((t) => ({
        email: t.email,
        name: fullName(t.firstName, t.lastName),
        type: 'TEACHER',
        id: t.id,
        listId: null,
      }));
    }
    case 'schools': {
      if (owner) return [];
      const ids = await schoolsFor(deps, null, r.tenant_ids);
      if (!ids.length) return [];
      const rows = await deps.db.select().from(tenants).where(inArray(tenants.id, ids));
      return rows.map<Row>((t) => ({
        email: t.contactEmail,
        name: t.name,
        type: 'SCHOOL',
        id: t.id,
        listId: null,
      }));
    }
    case 'people': {
      const out: Row[] = [];
      const of = (k: string) => r.items.filter((i) => i.kind === k).map((i) => i.id);
      const userIds = of('USER');
      if (userIds.length) {
        // A school reaches only its own members; the agency anyone.
        const rows = await deps.db
          .selectDistinct({
            id: users.id,
            email: users.email,
            first: users.firstName,
            last: users.lastName,
          })
          .from(users)
          .innerJoin(memberships, eq(memberships.userId, users.id))
          .where(
            and(
              inArray(users.id, userIds),
              eq(memberships.status, 'ACTIVE'),
              owner ? eq(memberships.tenantId, owner) : undefined,
            ),
          );
        out.push(...rows.map(user));
      }
      const gIds = of('GUARDIAN');
      if (gIds.length) {
        const rows = await deps.db
          .select()
          .from(guardians)
          .where(
            and(inArray(guardians.id, gIds), owner ? eq(guardians.tenantId, owner) : undefined),
          );
        out.push(
          ...rows.map((g) =>
            guardian({
              id: g.id,
              email: g.email,
              first: g.firstName,
              last: g.lastName,
              notify: g.notifyEmail,
            }),
          ),
        );
      }
      const tIds = of('TEACHER');
      if (tIds.length) {
        const rows = await deps.db
          .select()
          .from(teachers)
          .where(and(inArray(teachers.id, tIds), owner ? eq(teachers.tenantId, owner) : undefined));
        out.push(
          ...rows.map<Row>((t) => ({
            email: t.email,
            name: fullName(t.firstName, t.lastName),
            type: 'TEACHER',
            id: t.id,
            listId: null,
          })),
        );
      }
      return out;
    }
    case 'lists': {
      if (!r.ids.length) return [];
      const rows = await deps.db
        .select({
          listId: emailListMembers.listId,
          id: emailSubscribers.id,
          email: emailSubscribers.email,
          name: emailSubscribers.name,
        })
        .from(emailListMembers)
        .innerJoin(emailLists, eq(emailLists.id, emailListMembers.listId))
        .innerJoin(emailSubscribers, eq(emailSubscribers.id, emailListMembers.subscriberId))
        .where(
          and(
            inArray(emailListMembers.listId, r.ids),
            eq(emailLists.tenantKey, ownerKey(owner)),
            eq(emailListMembers.status, 'SUBSCRIBED'),
          ),
        );
      return rows.map<Row>((s) => ({
        email: s.email,
        name: s.name,
        type: 'SUBSCRIBER',
        id: s.id,
        listId: s.listId,
      }));
    }
    case 'emails':
      return r.items.map<Row>((e) => ({
        email: e.email,
        name: e.name?.trim() || null,
        type: 'OTHER',
        id: null,
        listId: null,
      }));
  }
}

/** School roles every school has (no tenant); parents are reached through guardians instead. */
const systemRoles = (deps: Deps) =>
  deps.db
    .select({ code: roles.code, name: roles.name })
    .from(roles)
    .where(
      and(
        isNull(roles.tenantId),
        eq(roles.scope, 'TENANT'),
        eq(roles.status, 'ACTIVE'),
        ne(roles.code, 'PARENT'),
      ),
    )
    .orderBy(asc(roles.name));

/** What the "To" picker offers: roles, classes and sections (school), schools (agency), lists. */
export async function audienceOptions(deps: Deps, owner: Owner) {
  const lists = await deps.db
    .select({ id: emailLists.id, name: emailLists.name })
    .from(emailLists)
    .where(eq(emailLists.tenantKey, ownerKey(owner)))
    .orderBy(asc(emailLists.name));
  if (owner) {
    const [roleRows, year] = await Promise.all([
      deps.db
        .select({ code: roles.code, name: roles.name })
        .from(roles)
        .where(and(eq(roles.tenantId, owner), eq(roles.status, 'ACTIVE'), ne(roles.code, 'PARENT')))
        .orderBy(asc(roles.name)),
      deps.db
        .select({ id: academicYears.id })
        .from(academicYears)
        .where(and(eq(academicYears.tenantId, owner), eq(academicYears.isCurrent, true))),
    ]);
    const system = await systemRoles(deps);
    const yearId = year[0]?.id;
    const [classes, sections] = yearId
      ? await Promise.all([
          deps.db
            .select({ id: academicClasses.id, name: academicClasses.name })
            .from(academicClasses)
            .where(eq(academicClasses.tenantId, owner))
            .orderBy(asc(academicClasses.name)),
          deps.db
            .select({
              id: academicSections.id,
              name: academicSections.name,
              classId: academicSections.classId,
            })
            .from(academicSections)
            .where(
              and(
                eq(academicSections.tenantId, owner),
                eq(academicSections.academicYearId, yearId),
              ),
            ),
        ])
      : [[], []];
    const byCode = new Map([...system, ...roleRows].map((r) => [r.code, r.name]));
    return {
      roles: [...byCode].map(([code, name]) => ({ code, name })),
      classes: classes.map((c) => ({
        id: c.id,
        name: c.name,
        sections: sections
          .filter((s) => s.classId === c.id)
          .map((s) => ({ id: s.id, name: s.name })),
      })),
      schools: [],
      lists,
    };
  }
  const [system, schools] = await Promise.all([
    systemRoles(deps),
    deps.db
      .select({ id: tenants.id, name: tenants.name })
      .from(tenants)
      .where(eq(tenants.status, 'ACTIVE'))
      .orderBy(asc(tenants.name)),
  ]);
  return { roles: system, classes: [], schools, lists };
}

/** Search people to add one by one: a school's staff, teachers and guardians; for the agency any member. */
export async function searchPeople(deps: Deps, owner: Owner, search: string) {
  const s = `%${search.replace(/[%_\\]/g, '\\$&')}%`;
  const out: {
    kind: 'USER' | 'GUARDIAN' | 'TEACHER';
    id: string;
    name: string;
    email: string;
    detail: string;
  }[] = [];
  const staff = await deps.db
    .selectDistinct({
      id: users.id,
      email: users.email,
      first: users.firstName,
      last: users.lastName,
      school: tenants.name,
    })
    .from(users)
    .innerJoin(memberships, eq(memberships.userId, users.id))
    .leftJoin(tenants, eq(tenants.id, memberships.tenantId))
    .where(
      and(
        eq(memberships.status, 'ACTIVE'),
        isNotNull(users.email),
        owner ? eq(memberships.tenantId, owner) : isNotNull(memberships.tenantId),
        or(like(users.firstName, s), like(users.lastName, s), like(users.email, s)),
      ),
    )
    .limit(20);
  out.push(
    ...staff.map((u) => ({
      kind: 'USER' as const,
      id: u.id,
      name: fullName(u.first, u.last) ?? u.email!,
      email: u.email!,
      detail: owner ? 'Staff' : (u.school ?? ''),
    })),
  );
  if (owner) {
    const [g, t] = await Promise.all([
      deps.db
        .select()
        .from(guardians)
        .where(
          and(
            eq(guardians.tenantId, owner),
            eq(guardians.status, 'ACTIVE'),
            isNotNull(guardians.email),
            or(like(guardians.firstName, s), like(guardians.lastName, s), like(guardians.email, s)),
          ),
        )
        .limit(20),
      deps.db
        .select()
        .from(teachers)
        .where(
          and(
            eq(teachers.tenantId, owner),
            eq(teachers.status, 'ACTIVE'),
            isNotNull(teachers.email),
            or(like(teachers.firstName, s), like(teachers.lastName, s), like(teachers.email, s)),
          ),
        )
        .limit(20),
    ]);
    out.push(
      ...g.map((x) => ({
        kind: 'GUARDIAN' as const,
        id: x.id,
        name: fullName(x.firstName, x.lastName)!,
        email: x.email!,
        detail: 'Guardian',
      })),
      ...t.map((x) => ({
        kind: 'TEACHER' as const,
        id: x.id,
        name: fullName(x.firstName, x.lastName)!,
        email: x.email!,
        detail: 'Teacher',
      })),
    );
  }
  // One row per address (a teacher is often also a user).
  const seen = new Set<string>();
  return out.filter((p) => {
    const k = p.email.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
