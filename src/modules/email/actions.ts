import { and, asc, eq, gte, inArray, lte, notExists } from 'drizzle-orm';
import type { Deps } from '../../container.js';
import {
  academicClasses,
  academicSections,
  academicYears,
  attendanceRecords,
  attendanceSessions,
  attendanceStatuses,
  billingInstalments,
  emailMessages,
  enrollments,
  examClasses,
  exams,
  feeDemands,
  feeReceipts,
  guardians,
  notices,
  studentGuardians,
  students,
  subscriptionInvoices,
  subscriptionPayments,
  teachers,
  tenants,
} from '../../db/schema/index.js';
import type { EventHandler, OutboxRow } from '../../events/handlers.js';
import type { EmailFact } from './layout.js';
import { deliver } from './deliver.js';
import { TEMPLATE_DEFS, buildFields, resolveTemplate, type TemplateKey } from './templates.js';

const fmtDate = (d: Date | string) =>
  new Date(typeof d === 'string' && d.length === 10 ? `${d}T00:00:00+05:30` : d).toLocaleDateString(
    'en-IN',
    { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' },
  );
const fmtMoney = (amount: string | number, currency = 'INR') =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 })
    .format(Number(amount))
    .replace(/\.00$/, '');
const fullName = (p: { firstName: string; lastName?: string | null }) =>
  [p.firstName, p.lastName].filter(Boolean).join(' ');

interface Recipient {
  email: string | null;
  name: string;
  type: 'GUARDIAN' | 'TEACHER';
  id: string;
  notifyEmail: boolean;
  studentId?: string;
}

/** Active guardians of these students; with `primaryOnly`, just each student's primary one. */
async function guardiansOf(
  deps: Deps,
  tenantId: string,
  studentIds: string[],
  primaryOnly: boolean,
): Promise<Recipient[]> {
  if (!studentIds.length) return [];
  const rows = await deps.db
    .select({
      g: guardians,
      studentId: studentGuardians.studentId,
      isPrimary: studentGuardians.isPrimary,
    })
    .from(studentGuardians)
    .innerJoin(
      guardians,
      and(
        eq(guardians.id, studentGuardians.guardianId),
        eq(guardians.tenantId, studentGuardians.tenantId),
      ),
    )
    .where(
      and(
        eq(studentGuardians.tenantId, tenantId),
        inArray(studentGuardians.studentId, studentIds),
        eq(studentGuardians.status, 'ACTIVE'),
        eq(guardians.status, 'ACTIVE'),
      ),
    );
  return rows
    .filter((r) => !primaryOnly || r.isPrimary)
    .map((r) => ({
      email: r.g.email,
      name: fullName(r.g),
      type: 'GUARDIAN' as const,
      id: r.g.id,
      notifyEmail: r.g.notifyEmail,
      studentId: r.studentId,
    }));
}

/** One email per address: a guardian of two students in the audience gets one notice. */
const uniqueByEmail = (rs: Recipient[]) => {
  const seen = new Set<string>();
  return rs.filter((r) => {
    const k = r.email?.trim().toLowerCase() || `id:${r.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

async function schoolName(deps: Deps, tenantId: string) {
  const [t] = await deps.db
    .select({ name: tenants.name })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  return t?.name ?? '';
}

async function classLabel(
  deps: Deps,
  tenantId: string,
  classId: string,
  sectionId?: string | null,
) {
  const [c] = await deps.db
    .select({ name: academicClasses.name, display: academicClasses.displayName })
    .from(academicClasses)
    .where(and(eq(academicClasses.tenantId, tenantId), eq(academicClasses.id, classId)));
  const [s] = sectionId
    ? await deps.db
        .select({ name: academicSections.name })
        .from(academicSections)
        .where(and(eq(academicSections.tenantId, tenantId), eq(academicSections.id, sectionId)))
    : [];
  const cls = c?.display || c?.name || '';
  return [cls.toLowerCase().startsWith('class') ? cls : `Class ${cls}`, s?.name]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ');
}

/**
 * Sends one action email to each recipient, honouring the template's on/off switch and
 * audience, the guardian's "notify by email" choice, and a missing address.
 */
async function sendAction(
  deps: Deps,
  event: OutboxRow,
  key: TemplateKey,
  recipients: Recipient[],
  vars: (r: Recipient) => Record<string, string>,
  facts: (r: Recipient) => EmailFact[],
  refId: string,
) {
  const tenantId = event.tenantId!;
  const tpl = await resolveTemplate(deps, tenantId, key);
  for (const r of uniqueByEmail(recipients)) {
    await deliver(deps, {
      tenantId,
      templateKey: key,
      sender: TEMPLATE_DEFS[key].sender,
      to: r.email,
      toName: r.name,
      recipientType: r.type,
      recipientId: r.id,
      refId,
      sourceEventId: event.id,
      storeBody: true,
      skip: r.notifyEmail
        ? undefined
        : { code: 'EMAIL_OFF', detail: 'This guardian turned off email notifications' },
      fields: buildFields(tpl.fields, { recipient_name: r.name, ...vars(r) }, facts(r)),
    });
  }
}

async function audienceOf(deps: Deps, tenantId: string, key: TemplateKey) {
  const tpl = await resolveTemplate(deps, tenantId, key);
  return tpl.enabled && tpl.audience !== 'OFF' ? tpl.audience : null;
}

/** Emails one notice to its audience; `event` keys the log rows (one email per address). */
async function sendNotice(deps: Deps, event: OutboxRow, noticeId: string) {
  const tenantId = event.tenantId!;
  const audience = await audienceOf(deps, tenantId, 'notice_sent');
  if (!audience) return;
  const [n] = await deps.db
    .select()
    .from(notices)
    .where(and(eq(notices.tenantId, tenantId), eq(notices.id, noticeId)));
  if (!n || n.status !== 'ACTIVE') return;
  // A notice scheduled for later is emailed by the minute job once it appears (sendDueNotices).
  if (n.publishAt > deps.clock.now()) return;
  const [year] = await deps.db
    .select({ id: academicYears.id })
    .from(academicYears)
    .where(and(eq(academicYears.tenantId, tenantId), eq(academicYears.isCurrent, true)));
  const where = [eq(enrollments.tenantId, tenantId), eq(enrollments.status, 'ACTIVE')];
  if (year) where.push(eq(enrollments.academicYearId, year.id));
  if (n.audience === 'CLASSES')
    where.push(inArray(enrollments.classId, n.classIds?.length ? n.classIds : ['-']));
  if (n.audience === 'SECTIONS')
    where.push(inArray(enrollments.sectionId, n.sectionIds?.length ? n.sectionIds : ['-']));
  const studentIds = (
    await deps.db
      .select({ s: enrollments.studentId })
      .from(enrollments)
      .where(and(...where))
  ).map((r) => r.s);
  const recipients = await guardiansOf(deps, tenantId, studentIds, audience === 'PRIMARY_GUARDIAN');
  if (audience === 'GUARDIANS_AND_TEACHERS') {
    const ts = await deps.db
      .select()
      .from(teachers)
      .where(and(eq(teachers.tenantId, tenantId), eq(teachers.status, 'ACTIVE')));
    recipients.push(
      ...ts.map((t) => ({
        email: t.email,
        name: fullName(t),
        type: 'TEACHER' as const,
        id: t.id,
        notifyEmail: true,
      })),
    );
  }
  const school = await schoolName(deps, tenantId);
  await sendAction(
    deps,
    event,
    'notice_sent',
    recipients,
    () => ({ school_name: school, notice_title: n.title, notice_summary: n.summary }),
    () => [
      { label: 'Category', value: n.category.charAt(0) + n.category.slice(1).toLowerCase() },
      ...(n.eventDate ? [{ label: 'Date', value: fmtDate(n.eventDate) }] : []),
      { label: 'From', value: n.postedByName },
    ],
    n.id,
  );
}

const noticeSent: EventHandler = {
  name: 'email.action.notice_sent',
  async handle(event, deps) {
    await sendNotice(deps, event, String(event.payload.notice_id));
  },
};

/**
 * Notices scheduled for later: emailed once they appear (checked every minute, for a day after
 * their time). A notice that already has email rows is done.
 */
export async function sendDueNotices(deps: Deps) {
  const now = deps.clock.now();
  const due = await deps.db
    .select({ id: notices.id, tenantId: notices.tenantId })
    .from(notices)
    .where(
      and(
        eq(notices.status, 'ACTIVE'),
        lte(notices.publishAt, now),
        gte(notices.publishAt, new Date(now.getTime() - 86_400_000)),
        // created before its publish time = it was scheduled
        lte(notices.createdAt, notices.publishAt),
        notExists(
          deps.db
            .select({ x: emailMessages.id })
            .from(emailMessages)
            .where(
              and(
                eq(emailMessages.refId, notices.id),
                eq(emailMessages.templateKey, 'notice_sent'),
              ),
            ),
        ),
      ),
    );
  for (const n of due) {
    // The notice id stands in for the event id, so a second run updates rather than duplicates.
    await sendNotice(deps, { id: n.id, tenantId: n.tenantId } as OutboxRow, n.id);
  }
  return due.length;
}

const feeInvoice: EventHandler = {
  name: 'email.action.fee_invoice',
  async handle(event, deps) {
    const tenantId = event.tenantId!;
    const audience = await audienceOf(deps, tenantId, 'fee_invoice');
    if (!audience) return;
    const [row] = await deps.db
      .select({ d: feeDemands, s: students, e: enrollments })
      .from(feeDemands)
      .innerJoin(
        students,
        and(eq(students.id, feeDemands.studentId), eq(students.tenantId, feeDemands.tenantId)),
      )
      .leftJoin(
        enrollments,
        and(
          eq(enrollments.id, feeDemands.enrollmentId),
          eq(enrollments.tenantId, feeDemands.tenantId),
        ),
      )
      .where(
        and(
          eq(feeDemands.tenantId, tenantId),
          eq(feeDemands.id, String(event.payload.fee_demand_id)),
        ),
      );
    if (!row) return;
    const { d, s, e } = row;
    const amount = fmtMoney(Number(d.finalAmount) - Number(d.paidAmount), d.currency);
    const cls = e ? await classLabel(deps, tenantId, e.classId, e.sectionId) : '';
    const school = await schoolName(deps, tenantId);
    await sendAction(
      deps,
      event,
      'fee_invoice',
      await guardiansOf(deps, tenantId, [s.id], audience === 'PRIMARY_GUARDIAN'),
      () => ({
        student_name: fullName(s),
        class_name: cls,
        amount,
        due_date: fmtDate(d.dueDate),
        invoice_number: d.demandNumber,
        description: d.description,
        school_name: school,
      }),
      () => [
        { label: 'Fee invoice', value: d.demandNumber },
        { label: 'For', value: d.periodLabel },
        { label: 'Amount due', value: amount, chip: 'warn' },
        { label: 'Due date', value: fmtDate(d.dueDate) },
      ],
      d.id,
    );
  },
};

const paymentReceipt: EventHandler = {
  name: 'email.action.payment_receipt',
  async handle(event, deps) {
    const tenantId = event.tenantId!;
    const audience = await audienceOf(deps, tenantId, 'payment_receipt');
    if (!audience) return;
    const [row] = await deps.db
      .select({ r: feeReceipts, s: students })
      .from(feeReceipts)
      .innerJoin(
        students,
        and(eq(students.id, feeReceipts.studentId), eq(students.tenantId, feeReceipts.tenantId)),
      )
      .where(
        and(
          eq(feeReceipts.tenantId, tenantId),
          eq(feeReceipts.id, String(event.payload.receipt_id)),
        ),
      );
    if (!row) return;
    const { r, s } = row;
    const amount = fmtMoney(r.amount, r.currency);
    const school = await schoolName(deps, tenantId);
    await sendAction(
      deps,
      event,
      'payment_receipt',
      await guardiansOf(deps, tenantId, [s.id], audience === 'PRIMARY_GUARDIAN'),
      () => ({
        student_name: fullName(s),
        amount,
        receipt_number: r.receiptNumber,
        paid_on: fmtDate(r.issuedAt),
        school_name: school,
      }),
      () => [
        { label: 'Receipt', value: r.receiptNumber },
        { label: 'Student', value: fullName(s) },
        { label: 'Amount paid', value: amount, chip: 'good' },
        { label: 'Paid on', value: fmtDate(r.issuedAt) },
      ],
      r.id,
    );
  },
};

const studentAbsent: EventHandler = {
  name: 'email.action.student_absent',
  async handle(event, deps) {
    const tenantId = event.tenantId!;
    const audience = await audienceOf(deps, tenantId, 'student_absent');
    if (!audience) return;
    const [session] = await deps.db
      .select()
      .from(attendanceSessions)
      .where(
        and(
          eq(attendanceSessions.tenantId, tenantId),
          eq(attendanceSessions.id, String(event.payload.attendance_session_id)),
        ),
      );
    // Subject periods would mean one email per period; only the daily register sends.
    if (!session || session.attendanceType !== 'DAILY') return;
    const absent = await deps.db
      .select({ studentId: attendanceRecords.studentId })
      .from(attendanceRecords)
      .innerJoin(
        attendanceStatuses,
        and(
          eq(attendanceStatuses.id, attendanceRecords.statusId),
          eq(attendanceStatuses.tenantId, attendanceRecords.tenantId),
        ),
      )
      .where(
        and(
          eq(attendanceRecords.tenantId, tenantId),
          eq(attendanceRecords.sessionId, session.id),
          eq(attendanceStatuses.category, 'ABSENT'),
        ),
      );
    if (!absent.length) return;
    const studentRows = await deps.db
      .select()
      .from(students)
      .where(
        and(
          eq(students.tenantId, tenantId),
          inArray(
            students.id,
            absent.map((a) => a.studentId),
          ),
        ),
      );
    const names = new Map(studentRows.map((s) => [s.id, fullName(s)]));
    const cls = await classLabel(deps, tenantId, session.classId, session.sectionId);
    const school = await schoolName(deps, tenantId);
    const date = fmtDate(session.sessionDate);
    // Guardians of two absent siblings get one email each per child: key the unique row by student.
    for (const a of absent) {
      await sendAction(
        deps,
        { ...event, id: `${event.id.slice(0, 18)}${a.studentId.slice(-18)}` },
        'student_absent',
        await guardiansOf(deps, tenantId, [a.studentId], audience === 'PRIMARY_GUARDIAN'),
        () => ({
          student_name: names.get(a.studentId) ?? '',
          class_name: cls,
          date,
          school_name: school,
        }),
        () => [
          { label: 'Student', value: names.get(a.studentId) ?? '' },
          { label: 'Class', value: cls },
          { label: 'Date', value: date },
          { label: 'Status', value: 'Absent', chip: 'bad' },
        ],
        session.id,
      );
    }
  },
};

const examResults: EventHandler = {
  name: 'email.action.exam_results',
  async handle(event, deps) {
    const tenantId = event.tenantId!;
    const audience = await audienceOf(deps, tenantId, 'exam_results');
    if (!audience) return;
    const [exam] = await deps.db
      .select()
      .from(exams)
      .where(and(eq(exams.tenantId, tenantId), eq(exams.id, String(event.payload.exam_id))));
    if (!exam) return;
    const classIds = (
      await deps.db
        .select({ c: examClasses.classId })
        .from(examClasses)
        .where(and(eq(examClasses.tenantId, tenantId), eq(examClasses.examId, exam.id)))
    ).map((r) => r.c);
    const where = [
      eq(enrollments.tenantId, tenantId),
      eq(enrollments.academicYearId, exam.academicYearId),
      eq(enrollments.status, 'ACTIVE'),
    ];
    if (exam.sectionId) where.push(eq(enrollments.sectionId, exam.sectionId));
    else where.push(inArray(enrollments.classId, classIds.length ? classIds : ['-']));
    const studentRows = await deps.db
      .select({ s: students })
      .from(enrollments)
      .innerJoin(
        students,
        and(eq(students.id, enrollments.studentId), eq(students.tenantId, enrollments.tenantId)),
      )
      .where(and(...where));
    const names = new Map(studentRows.map((r) => [r.s.id, fullName(r.s)]));
    const school = await schoolName(deps, tenantId);
    for (const studentId of names.keys()) {
      await sendAction(
        deps,
        { ...event, id: `${event.id.slice(0, 18)}${studentId.slice(-18)}` },
        'exam_results',
        await guardiansOf(deps, tenantId, [studentId], audience === 'PRIMARY_GUARDIAN'),
        () => ({
          student_name: names.get(studentId) ?? '',
          exam_name: exam.name,
          school_name: school,
        }),
        () => [
          { label: 'Exam', value: exam.name },
          { label: 'Student', value: names.get(studentId) ?? '' },
          { label: 'Status', value: 'Published', chip: 'good' },
        ],
        exam.id,
      );
    }
  },
};

// ---- Agency → school: platform fee ---------------------------------------------------------

const minor = (n: number, currency = 'INR') => fmtMoney(n / 100, currency);

/** Sends an agency email to a school's contact address (agency brand, agency log). */
async function sendToSchool(
  deps: Deps,
  key: 'platform_fee_invoice' | 'platform_fee_receipt' | 'platform_fee_reminder',
  tenantId: string,
  sourceKey: string,
  refId: string,
  vars: Record<string, string>,
  facts: EmailFact[],
) {
  const tpl = await resolveTemplate(deps, null, key);
  if (!tpl.enabled || tpl.audience === 'OFF') return null;
  const [t] = await deps.db
    .select({ name: tenants.name, email: tenants.contactEmail })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!t) return null;
  return deliver(deps, {
    tenantId: null,
    templateKey: key,
    sender: TEMPLATE_DEFS[key].sender,
    to: t.email,
    toName: t.name,
    recipientType: 'SCHOOL',
    recipientId: tenantId,
    refId,
    sourceEventId: sourceKey,
    storeBody: true,
    fields: buildFields(tpl.fields, { school_name: t.name, ...vars }, facts),
  });
}

/** The next unpaid instalment of an invoice (or the whole invoice when it has none). */
async function nextDue(deps: Deps, inv: typeof subscriptionInvoices.$inferSelect) {
  const parts = await deps.db
    .select()
    .from(billingInstalments)
    .where(eq(billingInstalments.invoiceId, inv.id))
    .orderBy(asc(billingInstalments.seq));
  let running = 0;
  for (const p of parts) {
    running += p.amountMinor;
    if (running > inv.paidMinor) return { amount: running - inv.paidMinor, due: p.dueDate };
  }
  return { amount: inv.totalMinor - inv.paidMinor, due: inv.dueAt.toISOString().slice(0, 10) };
}

const platformFeeInvoice: EventHandler = {
  name: 'email.action.platform_fee_invoice',
  async handle(event, deps) {
    const [inv] = await deps.db
      .select()
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.id, String(event.payload.invoice_id)));
    if (!inv || inv.status !== 'OPEN') return;
    const due = await nextDue(deps, inv);
    await sendToSchool(
      deps,
      'platform_fee_invoice',
      inv.tenantId,
      event.id,
      inv.id,
      {
        invoice_number: inv.invoiceNumber,
        amount: minor(inv.totalMinor - inv.paidMinor, inv.currency),
        due_date: fmtDate(due.due),
        description: inv.description,
      },
      [
        { label: 'Invoice', value: inv.invoiceNumber },
        { label: 'For', value: inv.description },
        {
          label: 'Amount due',
          value: minor(inv.totalMinor - inv.paidMinor, inv.currency),
          chip: 'warn',
        },
        { label: 'First due date', value: fmtDate(due.due) },
      ],
    );
  },
};

const platformFeeReceipt: EventHandler = {
  name: 'email.action.platform_fee_receipt',
  async handle(event, deps) {
    const [row] = await deps.db
      .select({ p: subscriptionPayments, inv: subscriptionInvoices })
      .from(subscriptionPayments)
      .innerJoin(subscriptionInvoices, eq(subscriptionInvoices.id, subscriptionPayments.invoiceId))
      .where(eq(subscriptionPayments.id, String(event.payload.payment_id)));
    if (!row || row.p.status !== 'RECEIVED') return;
    const { p, inv } = row;
    const balance = minor(Math.max(0, inv.totalMinor - inv.paidMinor), inv.currency);
    await sendToSchool(
      deps,
      'platform_fee_receipt',
      inv.tenantId,
      event.id,
      p.id,
      {
        receipt_number: p.receiptNumber,
        amount: minor(p.amountMinor, p.currency),
        paid_on: fmtDate(p.receivedAt),
        balance,
      },
      [
        { label: 'Receipt', value: p.receiptNumber },
        { label: 'Amount paid', value: minor(p.amountMinor, p.currency), chip: 'good' },
        { label: 'Paid on', value: fmtDate(p.receivedAt) },
        {
          label: 'Still to pay',
          value: balance,
          chip: inv.totalMinor - inv.paidMinor > 0 ? 'warn' : 'good',
        },
      ],
    );
  },
};

/**
 * Platform fee reminders: once when an instalment is due within 3 days, then weekly while it is
 * overdue. Runs from the minute job; a reminder sent in the last 6 days means "not yet".
 */
export async function sendFeeReminders(deps: Deps) {
  const now = deps.clock.now();
  const today = new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  const soon = new Date(now.getTime() + 330 * 60_000 + 3 * 86_400_000).toISOString().slice(0, 10);
  const open = await deps.db
    .select()
    .from(subscriptionInvoices)
    .where(eq(subscriptionInvoices.status, 'OPEN'));
  let sent = 0;
  for (const inv of open) {
    const due = await nextDue(deps, inv);
    if (due.amount <= 0 || due.due > soon) continue;
    const [recent] = await deps.db
      .select({ id: emailMessages.id })
      .from(emailMessages)
      .where(
        and(
          eq(emailMessages.refId, inv.id),
          eq(emailMessages.templateKey, 'platform_fee_reminder'),
          gte(emailMessages.createdAt, new Date(now.getTime() - 6 * 86_400_000)),
        ),
      )
      .limit(1);
    if (recent) continue;
    const status = due.due < today ? 'overdue' : 'due soon';
    const r = await sendToSchool(
      deps,
      'platform_fee_reminder',
      inv.tenantId,
      `${inv.id.slice(0, 26)}${today.replace(/-/g, '')}`,
      inv.id,
      {
        invoice_number: inv.invoiceNumber,
        amount: minor(due.amount, inv.currency),
        due_date: fmtDate(due.due),
        status,
      },
      [
        { label: 'Invoice', value: inv.invoiceNumber },
        {
          label: 'Amount',
          value: minor(due.amount, inv.currency),
          chip: status === 'overdue' ? 'bad' : 'warn',
        },
        { label: 'Due date', value: fmtDate(due.due) },
      ],
    );
    if (r) sent++;
  }
  return sent;
}

/** event_type → action-email handler (merged into events/handlers.ts HANDLERS). */
export const ACTION_EMAIL_HANDLERS: Record<string, EventHandler[]> = {
  'notice.created': [noticeSent],
  'fee_demand.issued': [feeInvoice],
  'receipt.issued': [paymentReceipt],
  'attendance.session_finalized': [studentAbsent],
  'exam.published': [examResults],
  'billing.invoice_issued': [platformFeeInvoice],
  'billing.payment_recorded': [platformFeeReceipt],
};
