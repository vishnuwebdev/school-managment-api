-- EduSphere catalog sync (same as `npm run db:seed`, without plans or the super admin login).
-- Safe to run more than once. Run the whole file at once in phpMyAdmin > SQL.
START TRANSACTION;

-- 1. Features
INSERT INTO `features` (`id`,`code`,`name`,`description`,`parent_code`,`is_core`,`sort_order`,`status`) VALUES
  (UUID(), 'core', 'Platform core', 'Sign-in, school profile, settings, users, roles and audit.', NULL, 1, 0, 'ACTIVE'),
  (UUID(), 'students', 'Student management', NULL, NULL, 0, 1, 'ACTIVE'),
  (UUID(), 'students.certificates', 'Certificates & ID cards', 'Issue, void and customise certificates and ID cards.', 'students', 0, 2, 'ACTIVE'),
  (UUID(), 'students.bulk', 'Bulk import & export', 'Import students from files and export student lists.', 'students', 0, 3, 'ACTIVE'),
  (UUID(), 'students.admissions', 'Admissions', NULL, 'students', 0, 4, 'ACTIVE'),
  (UUID(), 'students.admissions.approvals', 'Admission approvals', 'Approve or reject admission applications.', 'students.admissions', 0, 5, 'ACTIVE'),
  (UUID(), 'students.documents', 'Student documents', NULL, 'students', 0, 6, 'ACTIVE'),
  (UUID(), 'academics', 'Academic structure', 'Academic years, terms, classes, sections and subjects.', NULL, 0, 7, 'ACTIVE'),
  (UUID(), 'teachers', 'Teacher management', NULL, NULL, 0, 8, 'ACTIVE'),
  (UUID(), 'teachers.portal', 'Teacher portal access', 'Invite teachers to sign in.', 'teachers', 0, 9, 'ACTIVE'),
  (UUID(), 'teachers.staff_attendance', 'Teacher attendance', 'Mark and view which days each teacher was present.', 'teachers', 0, 10, 'ACTIVE'),
  (UUID(), 'teachers.mobile_app', 'Teacher mobile app', 'Teachers use the EduSphere Teacher app (iOS and Android).', 'teachers', 0, 11, 'ACTIVE'),
  (UUID(), 'attendance', 'Attendance', NULL, NULL, 0, 12, 'ACTIVE'),
  (UUID(), 'attendance.corrections', 'Corrections & approvals', 'Request, make and approve attendance corrections.', 'attendance', 0, 13, 'ACTIVE'),
  (UUID(), 'attendance.subject', 'Subject/period attendance', NULL, 'attendance', 0, 14, 'ACTIVE'),
  (UUID(), 'examinations', 'Examinations & results', NULL, NULL, 0, 15, 'ACTIVE'),
  (UUID(), 'fees', 'Fee management', NULL, NULL, 0, 16, 'ACTIVE'),
  (UUID(), 'fees.concessions', 'Concessions & waivers', 'Request and approve fee concessions, waivers and discounts.', 'fees', 0, 17, 'ACTIVE'),
  (UUID(), 'fees.refunds', 'Refunds', 'Request and approve fee refunds.', 'fees', 0, 18, 'ACTIVE'),
  (UUID(), 'fees.reconciliation', 'Bank reconciliation', 'Import bank statements and reconcile payments.', 'fees', 0, 19, 'ACTIVE'),
  (UUID(), 'fees.arrears', 'Arrears & collections', 'Reminders, payment plans and collections handover.', 'fees', 0, 20, 'ACTIVE'),
  (UUID(), 'timetable', 'Timetable', NULL, NULL, 0, 21, 'ACTIVE'),
  (UUID(), 'communication', 'Communication & notices', NULL, NULL, 0, 22, 'ACTIVE'),
  (UUID(), 'email', 'Email', 'Branded emails, the sent-email log, mailings and email metrics.', NULL, 0, 23, 'ACTIVE'),
  (UUID(), 'custom_roles', 'Custom roles', 'Create, edit and archive the school’s own roles. Built-in roles and inviting users are always available.', NULL, 0, 24, 'ACTIVE'),
  (UUID(), 'parent_portal', 'Parent / guardian portal', NULL, NULL, 0, 25, 'ACTIVE'),
  (UUID(), 'reports', 'Reports & analytics', NULL, NULL, 0, 26, 'ACTIVE')
ON DUPLICATE KEY UPDATE `name`=VALUES(`name`), `description`=VALUES(`description`), `parent_code`=VALUES(`parent_code`), `is_core`=VALUES(`is_core`), `sort_order`=VALUES(`sort_order`), `status`='ACTIVE', `updated_at`=CURRENT_TIMESTAMP(3);
DELETE FROM `feature_dependencies`;
INSERT INTO `feature_dependencies` (`feature_id`,`depends_on_feature_id`)
  SELECT f.`id`, d.`id` FROM `features` f JOIN `features` d WHERE (f.`code`, d.`code`) IN (('students.certificates','students'), ('students.bulk','students'), ('students.admissions','students'), ('students.admissions.approvals','students.admissions'), ('students.documents','students'), ('teachers.portal','teachers'), ('teachers.staff_attendance','teachers'), ('teachers.mobile_app','teachers'), ('attendance','students'), ('attendance','academics'), ('attendance.corrections','attendance'), ('attendance.subject','attendance'), ('attendance.subject','timetable'), ('examinations','students'), ('examinations','academics'), ('fees','students'), ('fees.concessions','fees'), ('fees.refunds','fees'), ('fees.reconciliation','fees'), ('fees.arrears','fees'), ('timetable','academics'), ('timetable','teachers'), ('parent_portal','students'));
-- Features no longer in the catalog: archived, taken out of plans, school grants ended.
DELETE pf FROM `plan_features` pf JOIN `features` f ON f.`id` = pf.`feature_id` WHERE f.`code` NOT IN ('core', 'students', 'students.certificates', 'students.bulk', 'students.admissions', 'students.admissions.approvals', 'students.documents', 'academics', 'teachers', 'teachers.portal', 'teachers.staff_attendance', 'teachers.mobile_app', 'attendance', 'attendance.corrections', 'attendance.subject', 'examinations', 'fees', 'fees.concessions', 'fees.refunds', 'fees.reconciliation', 'fees.arrears', 'timetable', 'communication', 'email', 'custom_roles', 'parent_portal', 'reports');
UPDATE `entitlements` e JOIN `features` f ON f.`id` = e.`feature_id` SET e.`status`='REVOKED', e.`ends_at`=CURRENT_TIMESTAMP(3) WHERE e.`status`='ACTIVE' AND f.`code` NOT IN ('core', 'students', 'students.certificates', 'students.bulk', 'students.admissions', 'students.admissions.approvals', 'students.documents', 'academics', 'teachers', 'teachers.portal', 'teachers.staff_attendance', 'teachers.mobile_app', 'attendance', 'attendance.corrections', 'attendance.subject', 'examinations', 'fees', 'fees.concessions', 'fees.refunds', 'fees.reconciliation', 'fees.arrears', 'timetable', 'communication', 'email', 'custom_roles', 'parent_portal', 'reports');
UPDATE `features` SET `status`='ARCHIVED', `updated_at`=CURRENT_TIMESTAMP(3) WHERE `code` NOT IN ('core', 'students', 'students.certificates', 'students.bulk', 'students.admissions', 'students.admissions.approvals', 'students.documents', 'academics', 'teachers', 'teachers.portal', 'teachers.staff_attendance', 'teachers.mobile_app', 'attendance', 'attendance.corrections', 'attendance.subject', 'examinations', 'fees', 'fees.concessions', 'fees.refunds', 'fees.reconciliation', 'fees.arrears', 'timetable', 'communication', 'email', 'custom_roles', 'parent_portal', 'reports') AND `status` <> 'ARCHIVED';

-- 2. Permissions
INSERT INTO `permissions` (`id`,`code`,`name`,`feature_code`,`scope`,`is_sensitive`,`sort_order`,`status`) VALUES
  (UUID(), 'platform.tenants.read', 'View schools', 'platform', 'PLATFORM', 0, 0, 'ACTIVE'),
  (UUID(), 'platform.tenants.create', 'Create schools', 'platform', 'PLATFORM', 0, 1, 'ACTIVE'),
  (UUID(), 'platform.tenants.update', 'Edit school profiles', 'platform', 'PLATFORM', 0, 2, 'ACTIVE'),
  (UUID(), 'platform.tenants.review', 'Review school requests', 'platform', 'PLATFORM', 0, 3, 'ACTIVE'),
  (UUID(), 'platform.tenants.provision', 'Provision schools', 'platform', 'PLATFORM', 0, 4, 'ACTIVE'),
  (UUID(), 'platform.tenants.suspend', 'Suspend / reactivate schools', 'platform', 'PLATFORM', 1, 5, 'ACTIVE'),
  (UUID(), 'platform.tenants.archive', 'Archive schools', 'platform', 'PLATFORM', 1, 6, 'ACTIVE'),
  (UUID(), 'platform.tenants.access', 'Act inside a school (support access)', 'platform', 'PLATFORM', 1, 7, 'ACTIVE'),
  (UUID(), 'platform.subscriptions.read', 'View subscriptions', 'platform', 'PLATFORM', 0, 8, 'ACTIVE'),
  (UUID(), 'platform.subscriptions.manage', 'Change subscriptions', 'platform', 'PLATFORM', 1, 9, 'ACTIVE'),
  (UUID(), 'platform.email.settings.manage', 'Configure email (mail server and senders)', 'platform', 'PLATFORM', 1, 10, 'ACTIVE'),
  (UUID(), 'platform.email.read', 'View the agency email log', 'platform', 'PLATFORM', 0, 11, 'ACTIVE'),
  (UUID(), 'platform.email.manage', 'Manage agency email templates, subscribers, mailings and questions', 'platform', 'PLATFORM', 0, 12, 'ACTIVE'),
  (UUID(), 'platform.entitlements.read', 'View school entitlements', 'platform', 'PLATFORM', 0, 13, 'ACTIVE'),
  (UUID(), 'platform.entitlements.override', 'Override school entitlements', 'platform', 'PLATFORM', 1, 14, 'ACTIVE'),
  (UUID(), 'platform.catalog.read', 'View plans and features', 'platform', 'PLATFORM', 0, 15, 'ACTIVE'),
  (UUID(), 'platform.plans.manage', 'Create and edit plans and what they include', 'platform', 'PLATFORM', 1, 16, 'ACTIVE'),
  (UUID(), 'platform.users.read', 'View platform users', 'platform', 'PLATFORM', 0, 17, 'ACTIVE'),
  (UUID(), 'platform.users.manage', 'Manage platform users and roles', 'platform', 'PLATFORM', 1, 18, 'ACTIVE'),
  (UUID(), 'platform.audit.read', 'View platform audit log', 'platform', 'PLATFORM', 0, 19, 'ACTIVE'),
  (UUID(), 'tenant.profile.read', 'View school profile', 'core', 'TENANT', 0, 20, 'ACTIVE'),
  (UUID(), 'tenant.profile.update', 'Edit school profile', 'core', 'TENANT', 0, 21, 'ACTIVE'),
  (UUID(), 'tenant.settings.read', 'View school settings', 'core', 'TENANT', 0, 22, 'ACTIVE'),
  (UUID(), 'tenant.settings.update', 'Edit school settings', 'core', 'TENANT', 0, 23, 'ACTIVE'),
  (UUID(), 'tenant.finance.read', 'View school bank accounts (masked) and registration numbers', 'core', 'TENANT', 0, 24, 'ACTIVE'),
  (UUID(), 'tenant.finance.manage', 'Manage school bank accounts and registration numbers', 'core', 'TENANT', 1, 25, 'ACTIVE'),
  (UUID(), 'tenant.finance.reveal', 'Reveal full bank account numbers', 'core', 'TENANT', 1, 26, 'ACTIVE'),
  (UUID(), 'tenant.subscription.read', 'View plan and subscription', 'core', 'TENANT', 0, 27, 'ACTIVE'),
  (UUID(), 'tenant.billing.read', 'View invoices, payments and receipts for the school’s subscription', 'core', 'TENANT', 0, 28, 'ACTIVE'),
  (UUID(), 'members.read', 'View users', 'core', 'TENANT', 0, 29, 'ACTIVE'),
  (UUID(), 'members.invite', 'Invite users', 'core', 'TENANT', 0, 30, 'ACTIVE'),
  (UUID(), 'members.update', 'Suspend / reactivate users', 'core', 'TENANT', 0, 31, 'ACTIVE'),
  (UUID(), 'members.revoke', 'Remove users from the school', 'core', 'TENANT', 1, 32, 'ACTIVE'),
  (UUID(), 'roles.read', 'View roles', 'core', 'TENANT', 0, 33, 'ACTIVE'),
  (UUID(), 'roles.create', 'Create roles', 'custom_roles', 'TENANT', 0, 34, 'ACTIVE'),
  (UUID(), 'roles.update', 'Edit roles', 'custom_roles', 'TENANT', 1, 35, 'ACTIVE'),
  (UUID(), 'roles.archive', 'Archive roles', 'custom_roles', 'TENANT', 1, 36, 'ACTIVE'),
  (UUID(), 'roles.assign', 'Assign roles to users', 'core', 'TENANT', 1, 37, 'ACTIVE'),
  (UUID(), 'audit.read', 'View audit log', 'core', 'TENANT', 0, 38, 'ACTIVE'),
  (UUID(), 'students.read', 'View students', 'students', 'TENANT', 0, 39, 'ACTIVE'),
  (UUID(), 'students.create', 'Create students', 'students', 'TENANT', 0, 40, 'ACTIVE'),
  (UUID(), 'students.update', 'Edit students', 'students', 'TENANT', 0, 41, 'ACTIVE'),
  (UUID(), 'students.archive', 'Archive / withdraw students', 'students', 'TENANT', 1, 42, 'ACTIVE'),
  (UUID(), 'students.enroll', 'Enroll students and change classes', 'students', 'TENANT', 0, 43, 'ACTIVE'),
  (UUID(), 'students.guardians.manage', 'Manage student guardians', 'students', 'TENANT', 0, 44, 'ACTIVE'),
  (UUID(), 'students.settings.manage', 'Manage houses and admission numbering', 'students', 'TENANT', 0, 45, 'ACTIVE'),
  (UUID(), 'students.government_id.read', 'View full student government ID', 'students', 'TENANT', 1, 46, 'ACTIVE'),
  (UUID(), 'students.import', 'Import students', 'students.bulk', 'TENANT', 0, 47, 'ACTIVE'),
  (UUID(), 'students.export', 'Export students', 'students.bulk', 'TENANT', 0, 48, 'ACTIVE'),
  (UUID(), 'students.certificates.read', 'View issued certificates and ID cards', 'students.certificates', 'TENANT', 0, 49, 'ACTIVE'),
  (UUID(), 'students.certificates.issue', 'Issue certificates and ID cards', 'students.certificates', 'TENANT', 1, 50, 'ACTIVE'),
  (UUID(), 'students.certificates.void', 'Void issued certificates', 'students.certificates', 'TENANT', 1, 51, 'ACTIVE'),
  (UUID(), 'students.certificates.manage', 'Edit certificate wording', 'students.certificates', 'TENANT', 0, 52, 'ACTIVE'),
  (UUID(), 'students.admissions.read', 'View admissions', 'students.admissions', 'TENANT', 0, 53, 'ACTIVE'),
  (UUID(), 'students.admissions.manage', 'Manage admissions', 'students.admissions', 'TENANT', 0, 54, 'ACTIVE'),
  (UUID(), 'students.admissions.approve', 'Approve admissions', 'students.admissions.approvals', 'TENANT', 0, 55, 'ACTIVE'),
  (UUID(), 'students.documents.read', 'View student documents', 'students.documents', 'TENANT', 0, 56, 'ACTIVE'),
  (UUID(), 'students.documents.manage', 'Upload / remove student documents', 'students.documents', 'TENANT', 0, 57, 'ACTIVE'),
  (UUID(), 'academics.read', 'View academic structure', 'academics', 'TENANT', 0, 58, 'ACTIVE'),
  (UUID(), 'academics.manage', 'Manage years, terms, classes, sections and subjects', 'academics', 'TENANT', 0, 59, 'ACTIVE'),
  (UUID(), 'teachers.read', 'View teachers', 'teachers', 'TENANT', 0, 60, 'ACTIVE'),
  (UUID(), 'teachers.create', 'Create teachers', 'teachers', 'TENANT', 0, 61, 'ACTIVE'),
  (UUID(), 'teachers.update', 'Edit teachers', 'teachers', 'TENANT', 0, 62, 'ACTIVE'),
  (UUID(), 'teachers.archive', 'Archive teachers', 'teachers', 'TENANT', 1, 63, 'ACTIVE'),
  (UUID(), 'teachers.assignments.manage', 'Manage teaching assignments', 'teachers', 'TENANT', 0, 64, 'ACTIVE'),
  (UUID(), 'teachers.reports.read', 'View teacher reports', 'teachers', 'TENANT', 0, 65, 'ACTIVE'),
  (UUID(), 'teachers.export', 'Export teachers', 'teachers', 'TENANT', 0, 66, 'ACTIVE'),
  (UUID(), 'teachers.documents.read', 'View teacher documents', 'teachers', 'TENANT', 0, 67, 'ACTIVE'),
  (UUID(), 'teachers.documents.manage', 'Upload / remove teacher documents', 'teachers', 'TENANT', 0, 68, 'ACTIVE'),
  (UUID(), 'teachers.attendance.read', 'View teacher attendance', 'teachers.staff_attendance', 'TENANT', 0, 69, 'ACTIVE'),
  (UUID(), 'teachers.attendance.mark', 'Mark teacher attendance', 'teachers.staff_attendance', 'TENANT', 0, 70, 'ACTIVE'),
  (UUID(), 'teachers.portal.manage', 'Invite / remove teacher portal access', 'teachers.portal', 'TENANT', 1, 71, 'ACTIVE'),
  (UUID(), 'teacher_app.use', 'Use the teacher mobile app', 'teachers.mobile_app', 'TENANT', 0, 72, 'ACTIVE'),
  (UUID(), 'teachers.notifications.manage', 'Send notifications to teachers (teacher app)', 'teachers.mobile_app', 'TENANT', 0, 73, 'ACTIVE'),
  (UUID(), 'attendance.read', 'View attendance', 'attendance', 'TENANT', 0, 74, 'ACTIVE'),
  (UUID(), 'attendance.mark', 'Mark attendance', 'attendance', 'TENANT', 0, 75, 'ACTIVE'),
  (UUID(), 'attendance.correct', 'Request / make attendance corrections', 'attendance.corrections', 'TENANT', 0, 76, 'ACTIVE'),
  (UUID(), 'attendance.approve', 'Approve, reject and reopen attendance and corrections', 'attendance.corrections', 'TENANT', 0, 77, 'ACTIVE'),
  (UUID(), 'attendance.export', 'Export attendance registers and reports', 'attendance', 'TENANT', 0, 78, 'ACTIVE'),
  (UUID(), 'attendance.statuses.manage', 'Manage attendance statuses', 'attendance', 'TENANT', 0, 79, 'ACTIVE'),
  (UUID(), 'attendance.settings.manage', 'Manage attendance settings', 'attendance', 'TENANT', 0, 80, 'ACTIVE'),
  (UUID(), 'exams.read', 'View examinations', 'examinations', 'TENANT', 0, 81, 'ACTIVE'),
  (UUID(), 'exams.manage', 'Manage examinations', 'examinations', 'TENANT', 0, 82, 'ACTIVE'),
  (UUID(), 'exams.marks.enter', 'Enter marks', 'examinations', 'TENANT', 0, 83, 'ACTIVE'),
  (UUID(), 'exams.results.approve', 'Approve results', 'examinations', 'TENANT', 0, 84, 'ACTIVE'),
  (UUID(), 'exams.results.publish', 'Publish results', 'examinations', 'TENANT', 1, 85, 'ACTIVE'),
  (UUID(), 'exams.remarks.write', 'Write report-card remarks for parents', 'examinations', 'TENANT', 0, 86, 'ACTIVE'),
  (UUID(), 'fees.read', 'View fees', 'fees', 'TENANT', 0, 87, 'ACTIVE'),
  (UUID(), 'fees.manage', 'Manage fee structures and assignments', 'fees', 'TENANT', 0, 88, 'ACTIVE'),
  (UUID(), 'fees.settings.manage', 'Manage fee settings and categories', 'fees', 'TENANT', 0, 89, 'ACTIVE'),
  (UUID(), 'fees.structures.publish', 'Publish and archive fee structures', 'fees', 'TENANT', 1, 90, 'ACTIVE'),
  (UUID(), 'fees.payments.create', 'Record payments', 'fees', 'TENANT', 0, 91, 'ACTIVE'),
  (UUID(), 'fees.payments.verify', 'Verify payments', 'fees', 'TENANT', 1, 92, 'ACTIVE'),
  (UUID(), 'fees.payments.cancel', 'Cancel payments recorded in error', 'fees', 'TENANT', 1, 93, 'ACTIVE'),
  (UUID(), 'fees.concessions.request', 'Request fee concessions and waivers', 'fees.concessions', 'TENANT', 0, 94, 'ACTIVE'),
  (UUID(), 'fees.refunds.request', 'Request refunds', 'fees.refunds', 'TENANT', 0, 95, 'ACTIVE'),
  (UUID(), 'fees.refunds.approve', 'Approve refunds', 'fees.refunds', 'TENANT', 1, 96, 'ACTIVE'),
  (UUID(), 'fees.waivers.approve', 'Approve waivers and discounts', 'fees.concessions', 'TENANT', 1, 97, 'ACTIVE'),
  (UUID(), 'fees.export', 'Export fee data', 'fees', 'TENANT', 0, 98, 'ACTIVE'),
  (UUID(), 'fees.reconcile', 'Import bank statements and reconcile payments', 'fees.reconciliation', 'TENANT', 0, 99, 'ACTIVE'),
  (UUID(), 'fees.arrears.manage', 'Record reminders and manage payment plans', 'fees.arrears', 'TENANT', 0, 100, 'ACTIVE'),
  (UUID(), 'fees.arrears.escalate', 'Escalate arrears: letters of demand and collections handover', 'fees.arrears', 'TENANT', 1, 101, 'ACTIVE'),
  (UUID(), 'timetable.read', 'View timetable', 'timetable', 'TENANT', 0, 102, 'ACTIVE'),
  (UUID(), 'timetable.manage', 'Edit timetable', 'timetable', 'TENANT', 0, 103, 'ACTIVE'),
  (UUID(), 'timetable.publish', 'Publish and archive timetable versions', 'timetable', 'TENANT', 0, 104, 'ACTIVE'),
  (UUID(), 'timetable.export', 'Export timetables', 'timetable', 'TENANT', 0, 105, 'ACTIVE'),
  (UUID(), 'communication.read', 'View notices', 'communication', 'TENANT', 0, 106, 'ACTIVE'),
  (UUID(), 'communication.announcements.manage', 'Create and publish notices', 'communication', 'TENANT', 0, 107, 'ACTIVE'),
  (UUID(), 'communication.notices.post', 'Post notices to own classes (teacher app)', 'communication', 'TENANT', 0, 108, 'ACTIVE'),
  (UUID(), 'email.log.read', 'View sent emails', 'email', 'TENANT', 0, 109, 'ACTIVE'),
  (UUID(), 'email.manage', 'Manage email templates, subscribers, mailings and questions', 'email', 'TENANT', 0, 110, 'ACTIVE'),
  (UUID(), 'email.server.manage', 'Set up the school’s own mail server (when the platform allows it)', 'email', 'TENANT', 0, 111, 'ACTIVE'),
  (UUID(), 'communication.messages.send', 'Send bulk messages', 'communication', 'TENANT', 0, 112, 'ACTIVE'),
  (UUID(), 'portal.access', 'Use the parent / guardian portal', 'parent_portal', 'TENANT', 0, 113, 'ACTIVE'),
  (UUID(), 'feedback.read', 'View parent feedback and suggestions', 'parent_portal', 'TENANT', 0, 114, 'ACTIVE'),
  (UUID(), 'feedback.respond', 'Reply to parent feedback and change its status', 'parent_portal', 'TENANT', 0, 115, 'ACTIVE'),
  (UUID(), 'feedback.complaints', 'See and handle parent complaints (principal)', 'parent_portal', 'TENANT', 0, 116, 'ACTIVE'),
  (UUID(), 'reports.read', 'View reports', 'reports', 'TENANT', 0, 117, 'ACTIVE'),
  (UUID(), 'reports.export', 'Export reports', 'reports', 'TENANT', 0, 118, 'ACTIVE')
ON DUPLICATE KEY UPDATE `name`=VALUES(`name`), `feature_code`=VALUES(`feature_code`), `scope`=VALUES(`scope`), `is_sensitive`=VALUES(`is_sensitive`), `sort_order`=VALUES(`sort_order`), `status`='ACTIVE', `updated_at`=CURRENT_TIMESTAMP(3);
UPDATE `permissions` SET `status`='ARCHIVED', `updated_at`=CURRENT_TIMESTAMP(3) WHERE `code` NOT IN ('platform.tenants.read', 'platform.tenants.create', 'platform.tenants.update', 'platform.tenants.review', 'platform.tenants.provision', 'platform.tenants.suspend', 'platform.tenants.archive', 'platform.tenants.access', 'platform.subscriptions.read', 'platform.subscriptions.manage', 'platform.email.settings.manage', 'platform.email.read', 'platform.email.manage', 'platform.entitlements.read', 'platform.entitlements.override', 'platform.catalog.read', 'platform.plans.manage', 'platform.users.read', 'platform.users.manage', 'platform.audit.read', 'tenant.profile.read', 'tenant.profile.update', 'tenant.settings.read', 'tenant.settings.update', 'tenant.finance.read', 'tenant.finance.manage', 'tenant.finance.reveal', 'tenant.subscription.read', 'tenant.billing.read', 'members.read', 'members.invite', 'members.update', 'members.revoke', 'roles.read', 'roles.create', 'roles.update', 'roles.archive', 'roles.assign', 'audit.read', 'students.read', 'students.create', 'students.update', 'students.archive', 'students.enroll', 'students.guardians.manage', 'students.settings.manage', 'students.government_id.read', 'students.import', 'students.export', 'students.certificates.read', 'students.certificates.issue', 'students.certificates.void', 'students.certificates.manage', 'students.admissions.read', 'students.admissions.manage', 'students.admissions.approve', 'students.documents.read', 'students.documents.manage', 'academics.read', 'academics.manage', 'teachers.read', 'teachers.create', 'teachers.update', 'teachers.archive', 'teachers.assignments.manage', 'teachers.reports.read', 'teachers.export', 'teachers.documents.read', 'teachers.documents.manage', 'teachers.attendance.read', 'teachers.attendance.mark', 'teachers.portal.manage', 'teacher_app.use', 'teachers.notifications.manage', 'attendance.read', 'attendance.mark', 'attendance.correct', 'attendance.approve', 'attendance.export', 'attendance.statuses.manage', 'attendance.settings.manage', 'exams.read', 'exams.manage', 'exams.marks.enter', 'exams.results.approve', 'exams.results.publish', 'exams.remarks.write', 'fees.read', 'fees.manage', 'fees.settings.manage', 'fees.structures.publish', 'fees.payments.create', 'fees.payments.verify', 'fees.payments.cancel', 'fees.concessions.request', 'fees.refunds.request', 'fees.refunds.approve', 'fees.waivers.approve', 'fees.export', 'fees.reconcile', 'fees.arrears.manage', 'fees.arrears.escalate', 'timetable.read', 'timetable.manage', 'timetable.publish', 'timetable.export', 'communication.read', 'communication.announcements.manage', 'communication.notices.post', 'email.log.read', 'email.manage', 'email.server.manage', 'communication.messages.send', 'portal.access', 'feedback.read', 'feedback.respond', 'feedback.complaints', 'reports.read', 'reports.export') AND `status` <> 'ARCHIVED';

-- 3. System roles and their permissions
INSERT INTO `roles` (`id`,`tenant_id`,`tenant_key`,`code`,`name`,`description`,`role_type`,`scope`,`status`) VALUES
  (UUID(), NULL, 'SYSTEM', 'SUPER_ADMIN', 'Super Admin', 'Full platform access, including acting inside any school.', 'SYSTEM', 'PLATFORM', 'ACTIVE'),
  (UUID(), NULL, 'SYSTEM', 'PLATFORM_ADMIN', 'Platform Admin', 'Manages schools, provisioning and entitlements.', 'SYSTEM', 'PLATFORM', 'ACTIVE'),
  (UUID(), NULL, 'SYSTEM', 'BILLING_ADMIN', 'Billing Admin', 'Manages subscriptions and plans.', 'SYSTEM', 'PLATFORM', 'ACTIVE'),
  (UUID(), NULL, 'SYSTEM', 'SALES_ADMIN', 'Sales Admin', 'Onboards schools: reviews requests, views plans and subscriptions.', 'SYSTEM', 'PLATFORM', 'ACTIVE'),
  (UUID(), NULL, 'SYSTEM', 'OPERATIONS_ADMIN', 'Operations Admin', 'Runs schools day to day: provisioning, suspension, entitlements (read).', 'SYSTEM', 'PLATFORM', 'ACTIVE'),
  (UUID(), NULL, 'SYSTEM', 'SUPPORT_ADMIN', 'Support Admin', 'Read-only support access to schools.', 'SYSTEM', 'PLATFORM', 'ACTIVE'),
  (UUID(), NULL, 'SYSTEM', 'SCHOOL_ADMIN', 'School Admin', 'Full access within the school, limited by the school’s plan.', 'SYSTEM', 'TENANT', 'ACTIVE'),
  (UUID(), NULL, 'SYSTEM', 'PRINCIPAL', 'Principal', 'Academic and administrative oversight.', 'SYSTEM', 'TENANT', 'ACTIVE'),
  (UUID(), NULL, 'SYSTEM', 'ACCOUNTANT', 'Accountant', 'Fees, receipts and financial reports.', 'SYSTEM', 'TENANT', 'ACTIVE'),
  (UUID(), NULL, 'SYSTEM', 'TEACHER', 'Teacher', 'Assigned classes: attendance, marks and timetable.', 'SYSTEM', 'TENANT', 'ACTIVE'),
  (UUID(), NULL, 'SYSTEM', 'RECEPTIONIST', 'Receptionist / Office Staff', 'Student records, admissions, documents and notices.', 'SYSTEM', 'TENANT', 'ACTIVE'),
  (UUID(), NULL, 'SYSTEM', 'PARENT', 'Parent / Guardian', 'Portal access to linked students only.', 'SYSTEM', 'TENANT', 'ACTIVE')
ON DUPLICATE KEY UPDATE `name`=VALUES(`name`), `description`=VALUES(`description`), `scope`=VALUES(`scope`), `status`='ACTIVE', `updated_at`=CURRENT_TIMESTAMP(3);
DELETE rp FROM `role_permissions` rp JOIN `roles` r ON r.`id` = rp.`role_id` WHERE r.`tenant_key`='SYSTEM';
INSERT INTO `role_permissions` (`role_id`,`permission_id`) SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p WHERE r.`tenant_key`='SYSTEM' AND r.`code`='SUPER_ADMIN' AND p.`code` IN ('academics.manage', 'academics.read', 'attendance.approve', 'attendance.correct', 'attendance.export', 'attendance.mark', 'attendance.read', 'attendance.settings.manage', 'attendance.statuses.manage', 'audit.read', 'communication.announcements.manage', 'communication.messages.send', 'communication.notices.post', 'communication.read', 'email.log.read', 'email.manage', 'email.server.manage', 'exams.manage', 'exams.marks.enter', 'exams.read', 'exams.remarks.write', 'exams.results.approve', 'exams.results.publish', 'feedback.complaints', 'feedback.read', 'feedback.respond', 'fees.arrears.escalate', 'fees.arrears.manage', 'fees.concessions.request', 'fees.export', 'fees.manage', 'fees.payments.cancel', 'fees.payments.create', 'fees.payments.verify', 'fees.read', 'fees.reconcile', 'fees.refunds.approve', 'fees.refunds.request', 'fees.settings.manage', 'fees.structures.publish', 'fees.waivers.approve', 'members.invite', 'members.read', 'members.revoke', 'members.update', 'platform.audit.read', 'platform.catalog.read', 'platform.email.manage', 'platform.email.read', 'platform.email.settings.manage', 'platform.entitlements.override', 'platform.entitlements.read', 'platform.plans.manage', 'platform.subscriptions.manage', 'platform.subscriptions.read', 'platform.tenants.access', 'platform.tenants.archive', 'platform.tenants.create', 'platform.tenants.provision', 'platform.tenants.read', 'platform.tenants.review', 'platform.tenants.suspend', 'platform.tenants.update', 'platform.users.manage', 'platform.users.read', 'portal.access', 'reports.export', 'reports.read', 'roles.archive', 'roles.assign', 'roles.create', 'roles.read', 'roles.update', 'students.admissions.approve', 'students.admissions.manage', 'students.admissions.read', 'students.archive', 'students.certificates.issue', 'students.certificates.manage', 'students.certificates.read', 'students.certificates.void', 'students.create', 'students.documents.manage', 'students.documents.read', 'students.enroll', 'students.export', 'students.government_id.read', 'students.guardians.manage', 'students.import', 'students.read', 'students.settings.manage', 'students.update', 'teacher_app.use', 'teachers.archive', 'teachers.assignments.manage', 'teachers.attendance.mark', 'teachers.attendance.read', 'teachers.create', 'teachers.documents.manage', 'teachers.documents.read', 'teachers.export', 'teachers.notifications.manage', 'teachers.portal.manage', 'teachers.read', 'teachers.reports.read', 'teachers.update', 'tenant.billing.read', 'tenant.finance.manage', 'tenant.finance.read', 'tenant.finance.reveal', 'tenant.profile.read', 'tenant.profile.update', 'tenant.settings.read', 'tenant.settings.update', 'tenant.subscription.read', 'timetable.export', 'timetable.manage', 'timetable.publish', 'timetable.read');
INSERT INTO `role_permissions` (`role_id`,`permission_id`) SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p WHERE r.`tenant_key`='SYSTEM' AND r.`code`='PLATFORM_ADMIN' AND p.`code` IN ('academics.read', 'attendance.read', 'audit.read', 'communication.read', 'exams.read', 'fees.read', 'members.read', 'platform.audit.read', 'platform.catalog.read', 'platform.entitlements.override', 'platform.entitlements.read', 'platform.subscriptions.read', 'platform.tenants.access', 'platform.tenants.archive', 'platform.tenants.create', 'platform.tenants.provision', 'platform.tenants.read', 'platform.tenants.review', 'platform.tenants.suspend', 'platform.tenants.update', 'platform.users.read', 'reports.read', 'roles.read', 'students.admissions.read', 'students.documents.read', 'students.read', 'teachers.read', 'tenant.profile.read', 'tenant.settings.read', 'tenant.subscription.read', 'timetable.read');
INSERT INTO `role_permissions` (`role_id`,`permission_id`) SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p WHERE r.`tenant_key`='SYSTEM' AND r.`code`='BILLING_ADMIN' AND p.`code` IN ('platform.catalog.read', 'platform.entitlements.read', 'platform.subscriptions.manage', 'platform.subscriptions.read', 'platform.tenants.read');
INSERT INTO `role_permissions` (`role_id`,`permission_id`) SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p WHERE r.`tenant_key`='SYSTEM' AND r.`code`='SALES_ADMIN' AND p.`code` IN ('platform.catalog.read', 'platform.subscriptions.read', 'platform.tenants.create', 'platform.tenants.read', 'platform.tenants.review');
INSERT INTO `role_permissions` (`role_id`,`permission_id`) SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p WHERE r.`tenant_key`='SYSTEM' AND r.`code`='OPERATIONS_ADMIN' AND p.`code` IN ('platform.audit.read', 'platform.catalog.read', 'platform.entitlements.read', 'platform.tenants.provision', 'platform.tenants.read', 'platform.tenants.suspend', 'platform.tenants.update');
INSERT INTO `role_permissions` (`role_id`,`permission_id`) SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p WHERE r.`tenant_key`='SYSTEM' AND r.`code`='SUPPORT_ADMIN' AND p.`code` IN ('academics.read', 'attendance.read', 'audit.read', 'communication.read', 'exams.read', 'fees.read', 'members.read', 'platform.audit.read', 'platform.entitlements.read', 'platform.tenants.access', 'platform.tenants.read', 'reports.read', 'roles.read', 'students.admissions.read', 'students.documents.read', 'students.read', 'teachers.read', 'tenant.profile.read', 'tenant.settings.read', 'tenant.subscription.read', 'timetable.read');
INSERT INTO `role_permissions` (`role_id`,`permission_id`) SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p WHERE r.`tenant_key`='SYSTEM' AND r.`code`='SCHOOL_ADMIN' AND p.`code` IN ('academics.manage', 'academics.read', 'attendance.approve', 'attendance.correct', 'attendance.export', 'attendance.mark', 'attendance.read', 'attendance.settings.manage', 'attendance.statuses.manage', 'audit.read', 'communication.announcements.manage', 'communication.messages.send', 'communication.notices.post', 'communication.read', 'email.log.read', 'email.manage', 'email.server.manage', 'exams.manage', 'exams.marks.enter', 'exams.read', 'exams.remarks.write', 'exams.results.approve', 'exams.results.publish', 'feedback.complaints', 'feedback.read', 'feedback.respond', 'fees.arrears.escalate', 'fees.arrears.manage', 'fees.concessions.request', 'fees.export', 'fees.manage', 'fees.payments.cancel', 'fees.payments.create', 'fees.payments.verify', 'fees.read', 'fees.reconcile', 'fees.refunds.approve', 'fees.refunds.request', 'fees.settings.manage', 'fees.structures.publish', 'fees.waivers.approve', 'members.invite', 'members.read', 'members.revoke', 'members.update', 'reports.export', 'reports.read', 'roles.archive', 'roles.assign', 'roles.create', 'roles.read', 'roles.update', 'students.admissions.approve', 'students.admissions.manage', 'students.admissions.read', 'students.archive', 'students.certificates.issue', 'students.certificates.manage', 'students.certificates.read', 'students.certificates.void', 'students.create', 'students.documents.manage', 'students.documents.read', 'students.enroll', 'students.export', 'students.government_id.read', 'students.guardians.manage', 'students.import', 'students.read', 'students.settings.manage', 'students.update', 'teacher_app.use', 'teachers.archive', 'teachers.assignments.manage', 'teachers.attendance.mark', 'teachers.attendance.read', 'teachers.create', 'teachers.documents.manage', 'teachers.documents.read', 'teachers.export', 'teachers.notifications.manage', 'teachers.portal.manage', 'teachers.read', 'teachers.reports.read', 'teachers.update', 'tenant.billing.read', 'tenant.finance.manage', 'tenant.finance.read', 'tenant.finance.reveal', 'tenant.profile.read', 'tenant.profile.update', 'tenant.settings.read', 'tenant.settings.update', 'tenant.subscription.read', 'timetable.export', 'timetable.manage', 'timetable.publish', 'timetable.read');
INSERT INTO `role_permissions` (`role_id`,`permission_id`) SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p WHERE r.`tenant_key`='SYSTEM' AND r.`code`='PRINCIPAL' AND p.`code` IN ('academics.manage', 'academics.read', 'attendance.approve', 'attendance.export', 'attendance.read', 'attendance.settings.manage', 'attendance.statuses.manage', 'audit.read', 'communication.announcements.manage', 'communication.read', 'exams.manage', 'exams.read', 'exams.results.approve', 'exams.results.publish', 'feedback.complaints', 'feedback.read', 'feedback.respond', 'fees.arrears.escalate', 'fees.arrears.manage', 'fees.export', 'fees.read', 'fees.reconcile', 'fees.refunds.approve', 'fees.structures.publish', 'fees.waivers.approve', 'members.read', 'reports.export', 'reports.read', 'roles.read', 'students.admissions.approve', 'students.admissions.read', 'students.certificates.issue', 'students.certificates.manage', 'students.certificates.read', 'students.certificates.void', 'students.documents.read', 'students.enroll', 'students.export', 'students.government_id.read', 'students.import', 'students.read', 'students.settings.manage', 'teachers.assignments.manage', 'teachers.attendance.mark', 'teachers.attendance.read', 'teachers.documents.read', 'teachers.export', 'teachers.read', 'teachers.reports.read', 'tenant.finance.manage', 'tenant.finance.read', 'tenant.finance.reveal', 'tenant.profile.read', 'tenant.profile.update', 'tenant.settings.read', 'tenant.settings.update', 'tenant.subscription.read', 'timetable.export', 'timetable.manage', 'timetable.publish', 'timetable.read');
INSERT INTO `role_permissions` (`role_id`,`permission_id`) SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p WHERE r.`tenant_key`='SYSTEM' AND r.`code`='ACCOUNTANT' AND p.`code` IN ('academics.read', 'communication.read', 'fees.arrears.manage', 'fees.concessions.request', 'fees.export', 'fees.manage', 'fees.payments.create', 'fees.payments.verify', 'fees.read', 'fees.reconcile', 'fees.refunds.request', 'fees.settings.manage', 'reports.export', 'reports.read', 'students.read', 'tenant.finance.read', 'tenant.profile.read');
INSERT INTO `role_permissions` (`role_id`,`permission_id`) SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p WHERE r.`tenant_key`='SYSTEM' AND r.`code`='TEACHER' AND p.`code` IN ('academics.read', 'attendance.correct', 'attendance.mark', 'attendance.read', 'communication.notices.post', 'communication.read', 'exams.marks.enter', 'exams.read', 'exams.remarks.write', 'students.read', 'teacher_app.use', 'teachers.read', 'timetable.read');
INSERT INTO `role_permissions` (`role_id`,`permission_id`) SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p WHERE r.`tenant_key`='SYSTEM' AND r.`code`='RECEPTIONIST' AND p.`code` IN ('academics.read', 'attendance.mark', 'attendance.read', 'communication.announcements.manage', 'communication.read', 'feedback.read', 'feedback.respond', 'students.admissions.manage', 'students.admissions.read', 'students.create', 'students.documents.manage', 'students.documents.read', 'students.enroll', 'students.guardians.manage', 'students.read', 'students.update');
INSERT INTO `role_permissions` (`role_id`,`permission_id`) SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p WHERE r.`tenant_key`='SYSTEM' AND r.`code`='PARENT' AND p.`code` IN ('portal.access');
-- System roles no longer in the catalog: archived, assignments ended.
UPDATE `role_assignments` ra JOIN `roles` r ON r.`id` = ra.`role_id` SET ra.`status`='REVOKED', ra.`ends_at`=CURRENT_TIMESTAMP(3) WHERE r.`tenant_key`='SYSTEM' AND r.`code` NOT IN ('SUPER_ADMIN', 'PLATFORM_ADMIN', 'BILLING_ADMIN', 'SALES_ADMIN', 'OPERATIONS_ADMIN', 'SUPPORT_ADMIN', 'SCHOOL_ADMIN', 'PRINCIPAL', 'ACCOUNTANT', 'TEACHER', 'RECEPTIONIST', 'PARENT') AND ra.`status`='ACTIVE';
UPDATE `roles` SET `status`='ARCHIVED', `updated_at`=CURRENT_TIMESTAMP(3) WHERE `tenant_key`='SYSTEM' AND `code` NOT IN ('SUPER_ADMIN', 'PLATFORM_ADMIN', 'BILLING_ADMIN', 'SALES_ADMIN', 'OPERATIONS_ADMIN', 'SUPPORT_ADMIN', 'SCHOOL_ADMIN', 'PRINCIPAL', 'ACCOUNTANT', 'TEACHER', 'RECEPTIONIST', 'PARENT') AND `status` <> 'ARCHIVED';

COMMIT;

-- Check: should list the email feature and 3 platform.email permissions held by your role(s).
SELECT `code`, `status` FROM `features` WHERE `code`='email';
SELECT r.`code` AS role, p.`code` AS permission FROM `role_permissions` rp JOIN `roles` r ON r.`id`=rp.`role_id` JOIN `permissions` p ON p.`id`=rp.`permission_id` WHERE p.`code` LIKE 'platform.email.%';
