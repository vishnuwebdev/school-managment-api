/**
 * Product capability catalog — the single source of truth for feature codes.
 * Seeded into `features` / `feature_dependencies`. Keep the hierarchy shallow
 * (feature → sub-feature). Dependencies are data, never hard-coded checks.
 * List only features that have code: plans must never sell something unbuilt (library,
 * transport, SMS, integrations, online payments and online results were removed 2026-11-09;
 * the seed archives a removed code and takes it out of plans and school overrides).
 */
export interface FeatureDef {
  code: string;
  name: string;
  description?: string;
  parent?: string;
  isCore?: boolean;
  /**
   * A capability is a finer-grained switch below a feature or sub-feature
   * (feature → sub-feature → capability). Plans include every capability of
   * the features they contain unless a plan lists it explicitly as excluded.
   */
  kind?: 'capability';
  dependsOn?: string[];
}

export const FEATURES = [
  {
    code: 'core',
    name: 'Platform core',
    isCore: true,
    description: 'Sign-in, school profile, settings, users, roles and audit.',
  },

  { code: 'students', name: 'Student management' },
  {
    code: 'students.certificates',
    name: 'Certificates & ID cards',
    description: 'Issue, void and customise certificates and ID cards.',
    parent: 'students',
    kind: 'capability',
    dependsOn: ['students'],
  },
  {
    code: 'students.bulk',
    name: 'Bulk import & export',
    description: 'Import students from files and export student lists.',
    parent: 'students',
    kind: 'capability',
    dependsOn: ['students'],
  },
  { code: 'students.admissions', name: 'Admissions', parent: 'students', dependsOn: ['students'] },
  {
    code: 'students.admissions.approvals',
    name: 'Admission approvals',
    description: 'Approve or reject admission applications.',
    parent: 'students.admissions',
    kind: 'capability',
    dependsOn: ['students.admissions'],
  },
  {
    code: 'students.documents',
    name: 'Student documents',
    parent: 'students',
    dependsOn: ['students'],
  },

  {
    code: 'academics',
    name: 'Academic structure',
    description: 'Academic years, terms, classes, sections and subjects.',
  },
  { code: 'teachers', name: 'Teacher management' },
  {
    code: 'teachers.portal',
    name: 'Teacher portal access',
    description: 'Invite teachers to sign in.',
    parent: 'teachers',
    kind: 'capability',
    dependsOn: ['teachers'],
  },
  {
    // Code kept from the old staff attendance so plans that had it keep it.
    code: 'teachers.staff_attendance',
    name: 'Teacher attendance',
    description: 'Mark and view which days each teacher was present.',
    parent: 'teachers',
    kind: 'capability',
    dependsOn: ['teachers'],
  },
  {
    // Not a capability, so it is listed in each plan explicitly (every plan includes it).
    code: 'teachers.mobile_app',
    name: 'Teacher mobile app',
    description: 'Teachers use the EduSphere Teacher app (iOS and Android).',
    parent: 'teachers',
    dependsOn: ['teachers'],
  },

  { code: 'attendance', name: 'Attendance', dependsOn: ['students', 'academics'] },
  {
    code: 'attendance.corrections',
    name: 'Corrections & approvals',
    description: 'Request, make and approve attendance corrections.',
    parent: 'attendance',
    kind: 'capability',
    dependsOn: ['attendance'],
  },
  {
    code: 'attendance.subject',
    name: 'Subject/period attendance',
    parent: 'attendance',
    dependsOn: ['attendance', 'timetable'],
  },

  { code: 'examinations', name: 'Examinations & results', dependsOn: ['students', 'academics'] },

  { code: 'fees', name: 'Fee management', dependsOn: ['students'] },
  {
    code: 'fees.concessions',
    name: 'Concessions & waivers',
    description: 'Request and approve fee concessions, waivers and discounts.',
    parent: 'fees',
    kind: 'capability',
    dependsOn: ['fees'],
  },
  {
    code: 'fees.refunds',
    name: 'Refunds',
    description: 'Request and approve fee refunds.',
    parent: 'fees',
    kind: 'capability',
    dependsOn: ['fees'],
  },
  {
    code: 'fees.reconciliation',
    name: 'Bank reconciliation',
    description: 'Import bank statements and reconcile payments.',
    parent: 'fees',
    kind: 'capability',
    dependsOn: ['fees'],
  },
  {
    code: 'fees.arrears',
    name: 'Arrears & collections',
    description: 'Reminders, payment plans and collections handover.',
    parent: 'fees',
    kind: 'capability',
    dependsOn: ['fees'],
  },

  { code: 'timetable', name: 'Timetable', dependsOn: ['academics', 'teachers'] },

  { code: 'communication', name: 'Communication & notices' },
  // Not under `communication`: that one is tied to the parent app in simple mode, and schools
  // email staff and parents whether or not the parent app is on.
  {
    code: 'email',
    name: 'Email',
    description: 'Branded emails, the sent-email log, mailings and email metrics.',
  },

  {
    code: 'custom_roles',
    name: 'Custom roles',
    description:
      'Create, edit and archive the school’s own roles. Built-in roles and inviting users are always available.',
  },
  { code: 'parent_portal', name: 'Parent / guardian portal', dependsOn: ['students'] },
  { code: 'reports', name: 'Reports & analytics' },
] as const satisfies readonly FeatureDef[];

export type FeatureCode = (typeof FEATURES)[number]['code'];
