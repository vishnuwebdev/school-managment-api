import { and, eq } from 'drizzle-orm';
import type { Deps } from '../../container.js';
import { emailTemplates, type TemplateFields } from '../../db/schema/index.js';
import type { SenderKind } from '../../infrastructure/mail/mailer.js';
import type { Actor } from '../../platform/context.js';
import { recordAudit } from '../../platform/audit.js';
import { ValidationError } from '../../shared/errors.js';
import type { EmailFact, EmailFields } from './layout.js';

export const AUDIENCES = {
  ALL_GUARDIANS: 'All guardians of the student',
  PRIMARY_GUARDIAN: 'Primary guardian only',
  GUARDIANS_AND_TEACHERS: 'Guardians and teachers',
  USER: 'The person concerned',
  SCHOOL_CONTACT: 'The school’s contact email',
  OFF: 'Off (no email)',
} as const;
export type Audience = keyof typeof AUDIENCES;

export interface TemplateDef {
  /** Who sends it: the agency (to schools), a school (to parents/staff), or both. */
  owner: 'AGENCY' | 'SCHOOL' | 'BOTH';
  name: string;
  description: string;
  sender: SenderKind;
  audiences: Audience[];
  defaultAudience: Audience;
  placeholders: string[];
  defaults: TemplateFields;
  /** Example values for the preview and test emails. */
  sample: Record<string, string>;
  sampleFacts: EmailFact[];
}

const GUARDIAN_AUDIENCES: Audience[] = ['ALL_GUARDIANS', 'PRIMARY_GUARDIAN', 'OFF'];

/** The emails the system sends when something happens. Words are editable; facts come from data. */
export const TEMPLATE_DEFS = {
  notice_sent: {
    owner: 'SCHOOL',
    name: 'Notice sent',
    description: 'When the school sends a notice',
    sender: 'INFO',
    audiences: ['ALL_GUARDIANS', 'PRIMARY_GUARDIAN', 'GUARDIANS_AND_TEACHERS', 'OFF'],
    defaultAudience: 'ALL_GUARDIANS',
    placeholders: ['recipient_name', 'school_name', 'notice_title', 'notice_summary'],
    defaults: {
      subject: '{{notice_title}} · {{school_name}}',
      headline: '{{notice_title}}',
      intro: '{{notice_summary}}',
      highlights: ['Read the full notice in the parent app', 'Ask us below if anything is unclear'],
    },
    sample: {
      recipient_name: 'Priya Sharma',
      school_name: 'Green Valley School',
      notice_title: 'Annual Day on 20 December',
      notice_summary: 'Students perform at 10 AM in the main hall. Parents are welcome.',
    },
    sampleFacts: [
      { label: 'Category', value: 'Event' },
      { label: 'Date', value: '20 Dec 2026' },
    ],
  },
  fee_invoice: {
    owner: 'SCHOOL',
    name: 'Fee invoice raised',
    description: 'When a fee invoice is issued for a student',
    sender: 'REMINDER',
    audiences: GUARDIAN_AUDIENCES,
    defaultAudience: 'ALL_GUARDIANS',
    placeholders: [
      'recipient_name',
      'student_name',
      'class_name',
      'amount',
      'due_date',
      'invoice_number',
      'description',
      'school_name',
    ],
    defaults: {
      subject: 'Fee invoice {{invoice_number}} for {{student_name}}',
      headline: 'Fee invoice for {{student_name}}',
      intro: '{{description}} is due on {{due_date}}.',
      highlights: [
        'Amount due: {{amount}}',
        'Pay at the school office before {{due_date}}',
        'Keep your receipt for your records',
      ],
    },
    sample: {
      recipient_name: 'Priya Sharma',
      student_name: 'Aarav Sharma',
      class_name: 'Class 8A',
      amount: '₹12,500',
      due_date: '15 Dec 2026',
      invoice_number: 'FD-2026-00042',
      description: 'Term 2 tuition fee',
      school_name: 'Green Valley School',
    },
    sampleFacts: [
      { label: 'Fee invoice', value: 'FD-2026-00042' },
      { label: 'Amount', value: '₹12,500', chip: 'warn' },
      { label: 'Due date', value: '15 Dec 2026' },
    ],
  },
  payment_receipt: {
    owner: 'SCHOOL',
    name: 'Payment receipt',
    description: 'When a fee payment is recorded and a receipt issued',
    sender: 'NOREPLY',
    audiences: GUARDIAN_AUDIENCES,
    defaultAudience: 'PRIMARY_GUARDIAN',
    placeholders: [
      'recipient_name',
      'student_name',
      'amount',
      'receipt_number',
      'paid_on',
      'school_name',
    ],
    defaults: {
      subject: 'Payment received · receipt {{receipt_number}}',
      headline: 'Thank you, we received {{amount}}',
      intro: 'The payment for {{student_name}} is recorded.',
      highlights: ['Receipt number {{receipt_number}}', 'The receipt is also in the parent app'],
    },
    sample: {
      recipient_name: 'Priya Sharma',
      student_name: 'Aarav Sharma',
      amount: '₹12,500',
      receipt_number: 'RC-2026-00017',
      paid_on: '29 Nov 2026',
      school_name: 'Green Valley School',
    },
    sampleFacts: [
      { label: 'Receipt', value: 'RC-2026-00017' },
      { label: 'Amount paid', value: '₹12,500', chip: 'good' },
      { label: 'Paid on', value: '29 Nov 2026' },
    ],
  },
  student_absent: {
    owner: 'SCHOOL',
    name: 'Student absent',
    description: 'When a student is marked absent in the daily register',
    sender: 'REMINDER',
    audiences: GUARDIAN_AUDIENCES,
    defaultAudience: 'ALL_GUARDIANS',
    placeholders: ['recipient_name', 'student_name', 'class_name', 'date', 'school_name'],
    defaults: {
      subject: '{{student_name}} was absent on {{date}}',
      headline: '{{student_name}} was marked absent',
      intro: 'Daily attendance for {{class_name}} on {{date}}.',
      highlights: [
        'If this is a mistake, tell the class teacher',
        'For planned leave, let the school know in advance',
      ],
    },
    sample: {
      recipient_name: 'Priya Sharma',
      student_name: 'Aarav Sharma',
      class_name: 'Class 8A',
      date: '29 Nov 2026',
      school_name: 'Green Valley School',
    },
    sampleFacts: [
      { label: 'Date', value: '29 Nov 2026' },
      { label: 'Status', value: 'Absent', chip: 'bad' },
    ],
  },
  exam_results: {
    owner: 'SCHOOL',
    name: 'Exam results published',
    description: 'When an exam’s results are published',
    sender: 'INFO',
    audiences: GUARDIAN_AUDIENCES,
    defaultAudience: 'ALL_GUARDIANS',
    placeholders: ['recipient_name', 'student_name', 'exam_name', 'school_name'],
    defaults: {
      subject: 'Results published: {{exam_name}}',
      headline: '{{exam_name}} results are out',
      intro: 'Results for {{student_name}} are now available.',
      highlights: [
        'See marks and grades in the parent app',
        'Talk to the class teacher about anything you’d like to discuss',
      ],
    },
    sample: {
      recipient_name: 'Priya Sharma',
      student_name: 'Aarav Sharma',
      exam_name: 'Half-yearly examination',
      school_name: 'Green Valley School',
    },
    sampleFacts: [
      { label: 'Exam', value: 'Half-yearly examination' },
      { label: 'Status', value: 'Published', chip: 'good' },
    ],
  },
  invitation: {
    owner: 'BOTH',
    name: 'Invitation',
    description: 'When someone is invited to sign in',
    sender: 'NOREPLY',
    audiences: ['USER'],
    defaultAudience: 'USER',
    placeholders: ['first_name', 'school_name', 'expires'],
    defaults: {
      subject: 'You’re invited to {{school_name}}',
      headline: 'You’re invited to {{school_name}}',
      intro:
        'Hello {{first_name}}, your account is ready. Accept the invitation to choose your password.',
      highlights: ['Sign in with your email or mobile number', 'Link expires {{expires}}'],
      button_label: 'Accept invitation',
      closing: 'If you were not expecting this, you can ignore this email.',
    },
    sample: {
      first_name: 'Asha',
      school_name: 'Green Valley School',
      expires: '2 Dec 2026, 10:00 AM IST',
    },
    sampleFacts: [],
  },
  password_reset: {
    owner: 'AGENCY',
    name: 'Password reset',
    description: 'When someone asks to reset their password',
    sender: 'NOREPLY',
    audiences: ['USER'],
    defaultAudience: 'USER',
    placeholders: ['first_name', 'expires'],
    defaults: {
      subject: 'Reset your password',
      headline: 'Reset your password',
      intro: 'Hello {{first_name}}, we received a request to reset your password.',
      highlights: [
        'Link expires {{expires}}',
        'If you did not ask for this, ignore this email: your password stays the same',
      ],
      button_label: 'Reset password',
    },
    sample: { first_name: 'Asha', expires: '29 Nov 2026, 10:30 PM IST' },
    sampleFacts: [],
  },
  platform_fee_invoice: {
    owner: 'AGENCY',
    name: 'Platform fee invoice',
    description: 'When the agency raises a school’s platform fee invoice',
    sender: 'REMINDER',
    audiences: ['SCHOOL_CONTACT', 'OFF'],
    defaultAudience: 'SCHOOL_CONTACT',
    placeholders: ['school_name', 'invoice_number', 'amount', 'due_date', 'description'],
    defaults: {
      subject: 'Platform fee invoice {{invoice_number}} · {{school_name}}',
      headline: 'Your platform fee invoice is ready',
      intro: '{{description}} for {{school_name}} is due on {{due_date}}.',
      highlights: [
        'Amount due: {{amount}}',
        'Pay by bank transfer or cheque before {{due_date}}',
        'The invoice PDF is in Platform payments in your admin panel',
      ],
    },
    sample: {
      school_name: 'Green Valley School',
      invoice_number: 'INV-2026-00012',
      amount: '₹60,000',
      due_date: '15 Dec 2026',
      description: 'Platform fee 2026-27',
    },
    sampleFacts: [
      { label: 'Invoice', value: 'INV-2026-00012' },
      { label: 'Amount due', value: '₹60,000', chip: 'warn' },
      { label: 'Due date', value: '15 Dec 2026' },
    ],
  },
  platform_fee_receipt: {
    owner: 'AGENCY',
    name: 'Platform fee payment received',
    description: 'When the agency records a school’s platform fee payment',
    sender: 'NOREPLY',
    audiences: ['SCHOOL_CONTACT', 'OFF'],
    defaultAudience: 'SCHOOL_CONTACT',
    placeholders: ['school_name', 'receipt_number', 'amount', 'paid_on', 'balance'],
    defaults: {
      subject: 'Payment received · receipt {{receipt_number}}',
      headline: 'Thank you, we received {{amount}}',
      intro: 'Your platform fee payment for {{school_name}} is recorded.',
      highlights: [
        'Receipt number {{receipt_number}}',
        'Still to pay: {{balance}}',
        'Receipts are in Platform payments in your admin panel',
      ],
    },
    sample: {
      school_name: 'Green Valley School',
      receipt_number: 'RCPT-2026-00007',
      amount: '₹30,000',
      paid_on: '30 Nov 2026',
      balance: '₹30,000',
    },
    sampleFacts: [
      { label: 'Receipt', value: 'RCPT-2026-00007' },
      { label: 'Amount paid', value: '₹30,000', chip: 'good' },
      { label: 'Paid on', value: '30 Nov 2026' },
    ],
  },
  platform_fee_reminder: {
    owner: 'AGENCY',
    name: 'Platform fee reminder',
    description:
      'Three days before a platform fee instalment is due, and weekly while it is overdue',
    sender: 'REMINDER',
    audiences: ['SCHOOL_CONTACT', 'OFF'],
    defaultAudience: 'SCHOOL_CONTACT',
    placeholders: ['school_name', 'invoice_number', 'amount', 'due_date', 'status'],
    defaults: {
      subject: 'Reminder: platform fee {{status}} · {{school_name}}',
      headline: 'Your platform fee is {{status}}',
      intro: '{{amount}} on invoice {{invoice_number}} is {{status}} (due {{due_date}}).',
      highlights: [
        'Pay by bank transfer or cheque',
        'Already paid? Reply with the reference and we will update it',
      ],
    },
    sample: {
      school_name: 'Green Valley School',
      invoice_number: 'INV-2026-00012',
      amount: '₹30,000',
      due_date: '15 Dec 2026',
      status: 'due soon',
    },
    sampleFacts: [
      { label: 'Invoice', value: 'INV-2026-00012' },
      { label: 'Amount', value: '₹30,000', chip: 'warn' },
      { label: 'Due date', value: '15 Dec 2026' },
    ],
  },
} satisfies Record<string, TemplateDef>;

export type TemplateKey = keyof typeof TEMPLATE_DEFS;
export const TEMPLATE_KEYS = Object.keys(TEMPLATE_DEFS) as TemplateKey[];
export const isTemplateKey = (k: string): k is TemplateKey => k in TEMPLATE_DEFS;

/** The templates an owner manages: the agency's to schools, or a school's to parents and staff. */
export const keysFor = (tenantId: string | null): TemplateKey[] =>
  TEMPLATE_KEYS.filter((k) => {
    const o = (TEMPLATE_DEFS[k] as TemplateDef).owner;
    return o === 'BOTH' || o === (tenantId ? 'SCHOOL' : 'AGENCY');
  });

/** '' = the agency; otherwise the school id. */
export const ownerKey = (tenantId: string | null) => tenantId ?? '';

export interface ResolvedTemplate {
  key: TemplateKey;
  enabled: boolean;
  audience: Audience;
  fields: TemplateFields;
  /** Where the words come from: this owner's edit or the built-in default. */
  source: 'OWN' | 'DEFAULT';
}

/** The owner's own edit, else the built-in words. */
export async function resolveTemplates(
  deps: Pick<Deps, 'db'>,
  tenantId: string | null,
): Promise<Record<TemplateKey, ResolvedTemplate>> {
  const rows = await deps.db
    .select()
    .from(emailTemplates)
    .where(eq(emailTemplates.tenantKey, ownerKey(tenantId)));
  const out = {} as Record<TemplateKey, ResolvedTemplate>;
  for (const key of TEMPLATE_KEYS) {
    const def: TemplateDef = TEMPLATE_DEFS[key];
    // Each owner's switch, audience and words are its own: the agency never changes a school's.
    const own = rows.find((r) => r.templateKey === key);
    out[key] = {
      key,
      enabled: own?.enabled ?? true,
      audience: (own && def.audiences.includes(own.audience as Audience)
        ? own.audience
        : def.defaultAudience) as Audience,
      fields: own?.fields ?? def.defaults,
      source: own ? 'OWN' : 'DEFAULT',
    };
  }
  return out;
}

export async function resolveTemplate(
  deps: Pick<Deps, 'db'>,
  tenantId: string | null,
  key: TemplateKey,
) {
  return (await resolveTemplates(deps, tenantId))[key];
}

const fill = (s: string, vars: Record<string, string>) =>
  s.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? '');

/** The template's words with values filled in, plus the facts card and button. */
export function buildFields(
  fields: TemplateFields,
  vars: Record<string, string>,
  facts: EmailFact[] = [],
  buttonUrl?: string | null,
): EmailFields {
  return {
    subject: fill(fields.subject, vars),
    headline: fill(fields.headline, vars),
    intro: fill(fields.intro, vars),
    highlights: fields.highlights.map((h) => fill(h, vars)).filter((h) => h.trim()),
    facts,
    button:
      buttonUrl && fields.button_label
        ? { label: fill(fields.button_label, vars), url: buttonUrl }
        : undefined,
    closing: fields.closing ? fill(fields.closing, vars) : undefined,
  };
}

/** Placeholders used in the words that this template does not offer. */
export function unknownPlaceholders(fields: TemplateFields, allowed: string[]): string[] {
  const all = [
    fields.subject,
    fields.headline,
    fields.intro,
    ...fields.highlights,
    fields.button_label ?? '',
    fields.closing ?? '',
  ];
  const used = all.flatMap((s) => [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!));
  return [...new Set(used.filter((u) => !allowed.includes(u)))];
}

export async function saveTemplate(
  deps: Pick<Deps, 'db'>,
  tenantId: string | null,
  key: TemplateKey,
  input: { enabled: boolean; audience: string; fields: TemplateFields },
  actor: Actor,
) {
  const def: TemplateDef = TEMPLATE_DEFS[key];
  const issues: { path: string; message: string }[] = [];
  if (!def.audiences.includes(input.audience as Audience))
    issues.push({ path: 'audience', message: `Choose one of: ${def.audiences.join(', ')}` });
  const unknown = unknownPlaceholders(input.fields, def.placeholders);
  if (unknown.length)
    issues.push({
      path: 'fields',
      message: `Unknown placeholder ${unknown.map((u) => `{{${u}}}`).join(', ')}. Use: ${def.placeholders.map((p) => `{{${p}}}`).join(', ')}`,
    });
  if (issues.length)
    throw new ValidationError('The template is invalid', { location: 'body', issues });
  const tk = ownerKey(tenantId);
  await deps.db.transaction(async (tx) => {
    await tx
      .insert(emailTemplates)
      .values({ tenantKey: tk, templateKey: key, ...input, updatedBy: actor.userId })
      .onDuplicateKeyUpdate({ set: { ...input, updatedBy: actor.userId } });
    await recordAudit(tx, actor, {
      tenantId,
      action: 'EMAIL_TEMPLATE_UPDATED',
      entityType: 'email_template',
      entityId: key,
      after: input,
    });
  });
}

export async function resetTemplate(
  deps: Pick<Deps, 'db'>,
  tenantId: string | null,
  key: TemplateKey,
  actor: Actor,
) {
  await deps.db.transaction(async (tx) => {
    await tx
      .delete(emailTemplates)
      .where(
        and(eq(emailTemplates.tenantKey, ownerKey(tenantId)), eq(emailTemplates.templateKey, key)),
      );
    await recordAudit(tx, actor, {
      tenantId,
      action: 'EMAIL_TEMPLATE_RESET',
      entityType: 'email_template',
      entityId: key,
    });
  });
}
