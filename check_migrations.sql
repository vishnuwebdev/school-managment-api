-- EduSphere: how far is this database migrated? (covers 0000 to 0060)
-- READ ONLY: every statement is a SELECT; nothing is changed.
-- phpMyAdmin: open the live database, SQL tab, paste all of this, Go. Copy ALL FOUR results.

-- 1. What the tables really look like
SELECT migration,
       CASE WHEN SUM(ok) = COUNT(*) THEN 'DONE' WHEN SUM(ok) = 0 THEN 'MISSING' ELSE 'PARTIAL' END AS state,
       GROUP_CONCAT(CASE WHEN ok THEN NULL ELSE item END SEPARATOR ', ') AS missing_items
FROM (
  SELECT '0028_exams' AS migration, 'exams.id' AS item, (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'exams' AND c.column_name = 'id') AS ok
  UNION ALL
  SELECT '0028_exams', 'exam_papers.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'exam_papers' AND c.column_name = 'id')
  UNION ALL
  SELECT '0030_app_pins', 'app_pins.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'app_pins' AND c.column_name = 'id')
  UNION ALL
  SELECT '0032_calendar_unified', 'calendar_categories.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'calendar_categories' AND c.column_name = 'id')
  UNION ALL
  SELECT '0032_calendar_unified', 'calendar_events.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'calendar_events' AND c.column_name = 'id')
  UNION ALL
  SELECT '0033_live_timetable', 'timetable_periods.academic_year_id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'timetable_periods' AND c.column_name = 'academic_year_id')
  UNION ALL
  SELECT '0033_live_timetable', 'timetable_day_overrides.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'timetable_day_overrides' AND c.column_name = 'id')
  UNION ALL
  SELECT '0034_period_days', 'timetable_periods.days_of_week', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'timetable_periods' AND c.column_name = 'days_of_week')
  UNION ALL
  SELECT '0035_subject_phases', 'subjects.phases', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'subjects' AND c.column_name = 'phases')
  UNION ALL
  SELECT '0036_class_class_teachers', 'class_class_teachers.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'class_class_teachers' AND c.column_name = 'id')
  UNION ALL
  SELECT '0037_exam_classes', 'exam_classes.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'exam_classes' AND c.column_name = 'id')
  UNION ALL
  SELECT '0038_exam_timetable', 'exam_papers.venue_id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'exam_papers' AND c.column_name = 'venue_id')
  UNION ALL
  SELECT '0038_exam_timetable', 'exam_paper_sittings.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'exam_paper_sittings' AND c.column_name = 'id')
  UNION ALL
  SELECT '0038_exam_timetable', 'exam_paper_staff.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'exam_paper_staff' AND c.column_name = 'id')
  UNION ALL
  SELECT '0041_teacher_attendance', 'teacher_attendance.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'teacher_attendance' AND c.column_name = 'id')
  UNION ALL
  SELECT '0042_learner_fee_plans', 'student_fee_assignments.payment_plan', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'student_fee_assignments' AND c.column_name = 'payment_plan')
  UNION ALL
  SELECT '0042_learner_fee_plans', 'fee_settings.default_payment_plan', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'fee_settings' AND c.column_name = 'default_payment_plan')
  UNION ALL
  SELECT '0043_teacher_marks', 'exams.section_id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'exams' AND c.column_name = 'section_id')
  UNION ALL
  SELECT '0043_teacher_marks', 'exams.teacher_id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'exams' AND c.column_name = 'teacher_id')
  UNION ALL
  SELECT '0043_teacher_marks', 'exam_paper_sections.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'exam_paper_sections' AND c.column_name = 'id')
  UNION ALL
  SELECT '0044_teacher_notifications', 'teacher_notifications.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'teacher_notifications' AND c.column_name = 'id')
  UNION ALL
  SELECT '0044_teacher_notifications', 'teacher_notification_reads.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'teacher_notification_reads' AND c.column_name = 'id')
  UNION ALL
  SELECT '0045_parent_app', 'users.login_phone', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'users' AND c.column_name = 'login_phone')
  UNION ALL
  SELECT '0045_parent_app', 'enrollments.roll_number', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'enrollments' AND c.column_name = 'roll_number')
  UNION ALL
  SELECT '0045_parent_app', 'exam_student_remarks.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'exam_student_remarks' AND c.column_name = 'id')
  UNION ALL
  SELECT '0045_parent_app', 'notices.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'notices' AND c.column_name = 'id')
  UNION ALL
  SELECT '0045_parent_app', 'notice_receipts.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'notice_receipts' AND c.column_name = 'id')
  UNION ALL
  SELECT '0046_parent_requests', 'student_change_requests.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'student_change_requests' AND c.column_name = 'id')
  UNION ALL
  SELECT '0046_parent_requests', 'parent_messages.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'parent_messages' AND c.column_name = 'id')
  UNION ALL
  SELECT '0046_parent_requests', 'parent_message_replies.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'parent_message_replies' AND c.column_name = 'id')
  UNION ALL
  SELECT '0050_school_payments', 'subscription_invoices.kind', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'subscription_invoices' AND c.column_name = 'kind')
  UNION ALL
  SELECT '0050_school_payments', 'subscription_invoices.session', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'subscription_invoices' AND c.column_name = 'session')
  UNION ALL
  SELECT '0050_school_payments', 'subscription_invoices.discount_reason', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'subscription_invoices' AND c.column_name = 'discount_reason')
  UNION ALL
  SELECT '0050_school_payments', 'billing_instalments.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'billing_instalments' AND c.column_name = 'id')
  UNION ALL
  SELECT '0050_school_payments', 'platform_settings.setting_key', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'platform_settings' AND c.column_name = 'setting_key')
  UNION ALL
  SELECT '0051_school_usage_limits', 'tenant_settings.storage_limit_mb', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'tenant_settings' AND c.column_name = 'storage_limit_mb')
  UNION ALL
  SELECT '0051_school_usage_limits', 'tenant_settings.database_limit_mb', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'tenant_settings' AND c.column_name = 'database_limit_mb')
  UNION ALL
  SELECT '0052_monitoring', 'activity_hourly.bucket', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'activity_hourly' AND c.column_name = 'bucket')
  UNION ALL
  SELECT '0052_monitoring', 'activity_users_daily.day', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'activity_users_daily' AND c.column_name = 'day')
  UNION ALL
  SELECT '0052_monitoring', 'error_issues.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'error_issues' AND c.column_name = 'id')
  UNION ALL
  SELECT '0052_monitoring', 'error_issue_daily.issue_id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'error_issue_daily' AND c.column_name = 'issue_id')
  UNION ALL
  SELECT '0052_monitoring', 'error_events.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'error_events' AND c.column_name = 'id')
  UNION ALL
  SELECT '0053_request_logs', 'request_logs.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'request_logs' AND c.column_name = 'id')
  UNION ALL
  SELECT '0054_system_health', 'system_heartbeats.at', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'system_heartbeats' AND c.column_name = 'at')
  UNION ALL
  SELECT '0054_system_health', 'system_events.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'system_events' AND c.column_name = 'id')
  UNION ALL
  SELECT '0054_system_health', 'system_outages.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'system_outages' AND c.column_name = 'id')
  UNION ALL
  SELECT '0055_email', 'email_messages.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_messages' AND c.column_name = 'id')
  UNION ALL
  SELECT '0056_email_suite', 'email_messages.token_hash', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_messages' AND c.column_name = 'token_hash')
  UNION ALL
  SELECT '0056_email_suite', 'email_templates.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_templates' AND c.column_name = 'id')
  UNION ALL
  SELECT '0056_email_suite', 'email_subscribers.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_subscribers' AND c.column_name = 'id')
  UNION ALL
  SELECT '0056_email_suite', 'email_mailings.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_mailings' AND c.column_name = 'id')
  UNION ALL
  SELECT '0056_email_suite', 'email_mailing_runs.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_mailing_runs' AND c.column_name = 'id')
  UNION ALL
  SELECT '0056_email_suite', 'email_queries.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_queries' AND c.column_name = 'id')
  UNION ALL
  SELECT '0057_email_revamp', 'tenant_settings.email_own_server_allowed', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'tenant_settings' AND c.column_name = 'email_own_server_allowed')
  UNION ALL
  SELECT '0057_email_revamp', 'tenant_settings.email_daily_limit', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'tenant_settings' AND c.column_name = 'email_daily_limit')
  UNION ALL
  SELECT '0057_email_revamp', 'email_messages.server', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_messages' AND c.column_name = 'server')
  UNION ALL
  SELECT '0057_email_revamp', 'email_messages.important', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_messages' AND c.column_name = 'important')
  UNION ALL
  SELECT '0057_email_revamp', 'email_messages.list_id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_messages' AND c.column_name = 'list_id')
  UNION ALL
  SELECT '0057_email_revamp', 'email_mailings.kind', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_mailings' AND c.column_name = 'kind')
  UNION ALL
  SELECT '0057_email_revamp', 'email_mailings.audience', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_mailings' AND c.column_name = 'audience')
  UNION ALL
  SELECT '0057_email_revamp', 'email_mailings.body', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_mailings' AND c.column_name = 'body')
  UNION ALL
  SELECT '0057_email_revamp', 'email_mailings.attachments', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_mailings' AND c.column_name = 'attachments')
  UNION ALL
  SELECT '0057_email_revamp', 'email_mailings.important', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_mailings' AND c.column_name = 'important')
  UNION ALL
  SELECT '0057_email_revamp', 'email_mailing_runs.skipped', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_mailing_runs' AND c.column_name = 'skipped')
  UNION ALL
  SELECT '0057_email_revamp', 'email_lists.id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_lists' AND c.column_name = 'id')
  UNION ALL
  SELECT '0057_email_revamp', 'email_list_members.list_id', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'email_list_members' AND c.column_name = 'list_id')
  UNION ALL
  SELECT '0059_attendance_class_without_sections', 'attendance_sessions.session_key', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'attendance_sessions' AND c.column_name = 'session_key')
  UNION ALL
  SELECT '0040_teachers_only', 'teachers.staff_type removed', (SELECT COUNT(*) = 0 FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'teachers' AND c.column_name = 'staff_type')
  UNION ALL
  SELECT '0047_optional_login_email', 'users.email optional', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'users' AND c.column_name = 'email' AND c.is_nullable = 'YES')
  UNION ALL
  SELECT '0048_upi_payment_method', 'UPI payment method', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'subscription_payments' AND c.column_name = 'method' AND c.column_type LIKE '%UPI%' AND c.column_type NOT LIKE '%MOBILE_MONEY%')
  UNION ALL
  SELECT '0059_attendance_class_without_sections', 'attendance_sessions.section_id optional', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'attendance_sessions' AND c.column_name = 'section_id' AND c.is_nullable = 'YES')
  UNION ALL
  SELECT '0059_attendance_class_without_sections', 'attendance_sessions_key_uq index', (SELECT COUNT(*) > 0 FROM information_schema.statistics s WHERE s.table_schema = DATABASE() AND s.table_name = 'attendance_sessions' AND s.index_name = 'attendance_sessions_key_uq')
  UNION ALL
  SELECT '0060_country_india', 'tenants.country default IN', (SELECT COUNT(*) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'tenants' AND c.column_name = 'country' AND c.column_default LIKE '%IN%')
) x GROUP BY migration ORDER BY migration;

-- 2. Server version and how the attendance key is built
SELECT VERSION() AS version, DATABASE() AS db, @@sql_mode AS sql_mode,
       (SELECT COUNT(*) FROM information_schema.tables t WHERE t.table_schema = DATABASE()) AS tables_total,
       (SELECT CONCAT(c.extra, ' | ', c.generation_expression) FROM information_schema.columns c WHERE c.table_schema = DATABASE() AND c.table_name = 'attendance_sessions' AND c.column_name = 'session_key') AS session_key;

-- 3. Email catalog rows (added by the seed, not by a migration)
SELECT COUNT(*) AS email_feature_rows FROM features WHERE code = 'email';

-- 4. Which migrations are NOT recorded (error "table doesn't exist" here is also an answer: send it)
SELECT j.tag AS not_recorded, (SELECT COUNT(*) FROM __drizzle_migrations) AS recorded_total,
       (SELECT MAX(created_at) FROM __drizzle_migrations) AS last_recorded
FROM (
  SELECT 1790616938574 AS w, '0000_platform_core' AS tag
  UNION ALL SELECT 1790620656228, '0001_alignment_fixes'
  UNION ALL SELECT 1790672651724, '0002_academic_and_students'
  UNION ALL SELECT 1790677128708, '0003_teachers_and_staff'
  UNION ALL SELECT 1790680360104, '0004_attendance'
  UNION ALL SELECT 1790696399959, '0005_timetable'
  UNION ALL SELECT 1790741992625, '0006_fees'
  UNION ALL SELECT 1790828392625, '0007_parents'
  UNION ALL SELECT 1790914792625, '0008_school_setup'
  UNION ALL SELECT 1791001192625, '0009_student_documents'
  UNION ALL SELECT 1791002192625, '0010_class_teachers'
  UNION ALL SELECT 1791003192625, '0011_staff_documents'
  UNION ALL SELECT 1791004192625, '0012_leave_and_staff_attendance'
  UNION ALL SELECT 1791005192625, '0013_staff_retired'
  UNION ALL SELECT 1791006192625, '0014_staff_lookups_and_fields'
  UNION ALL SELECT 1791007192625, '0015_student_fields'
  UNION ALL SELECT 1791008192625, '0016_student_exits'
  UNION ALL SELECT 1791009192625, '0017_student_certificates'
  UNION ALL SELECT 1791010192625, '0018_class_fields'
  UNION ALL SELECT 1791011192625, '0019_payment_proofs'
  UNION ALL SELECT 1791012192625, '0020_fee_reconciliation_arrears'
  UNION ALL SELECT 1791097703902, '0021_plan_limits'
  UNION ALL SELECT 1791184103902, '0022_subscription_billing'
  UNION ALL SELECT 1791270503902, '0023_fee_structure_section'
  UNION ALL SELECT 1791356903902, '0024_class_default_names'
  UNION ALL SELECT 1791443303902, '0025_period_kind_custom'
  UNION ALL SELECT 1791529703902, '0026_timetable_school_day'
  UNION ALL SELECT 1791616103902, '0027_period_scope'
  UNION ALL SELECT 1791702503902, '0028_exams'
  UNION ALL SELECT 1791788903902, '0029_school_calendar'
  UNION ALL SELECT 1792139800000, '0030_app_pins'
  UNION ALL SELECT 1792220000000, '0031_class_level_lessons'
  UNION ALL SELECT 1792306400000, '0032_calendar_unified'
  UNION ALL SELECT 1792400000000, '0033_live_timetable'
  UNION ALL SELECT 1792500000000, '0034_period_days'
  UNION ALL SELECT 1792600000000, '0035_subject_phases'
  UNION ALL SELECT 1792700000000, '0036_class_class_teachers'
  UNION ALL SELECT 1792800000000, '0037_exam_classes'
  UNION ALL SELECT 1792900000000, '0038_exam_timetable'
  UNION ALL SELECT 1793000000000, '0039_staff_half_day'
  UNION ALL SELECT 1793100000000, '0040_teachers_only'
  UNION ALL SELECT 1793200000000, '0041_teacher_attendance'
  UNION ALL SELECT 1793300000000, '0042_learner_fee_plans'
  UNION ALL SELECT 1793400000000, '0043_teacher_marks'
  UNION ALL SELECT 1793500000000, '0044_teacher_notifications'
  UNION ALL SELECT 1793600000000, '0045_parent_app'
  UNION ALL SELECT 1793700000000, '0046_parent_requests'
  UNION ALL SELECT 1793800000000, '0047_optional_login_email'
  UNION ALL SELECT 1793900000000, '0048_upi_payment_method'
  UNION ALL SELECT 1794000000000, '0049_school_app_switches'
  UNION ALL SELECT 1794100000000, '0050_school_payments'
  UNION ALL SELECT 1794200000000, '0051_school_usage_limits'
  UNION ALL SELECT 1794300000000, '0052_monitoring'
  UNION ALL SELECT 1794400000000, '0053_request_logs'
  UNION ALL SELECT 1794500000000, '0054_system_health'
  UNION ALL SELECT 1794600000000, '0055_email'
  UNION ALL SELECT 1794700000000, '0056_email_suite'
  UNION ALL SELECT 1794800000000, '0057_email_revamp'
  UNION ALL SELECT 1794900000000, '0058_class_timetable_to_section'
  UNION ALL SELECT 1795000000000, '0059_attendance_class_without_sections'
  UNION ALL SELECT 1795100000000, '0060_country_india'
) j LEFT JOIN __drizzle_migrations m ON m.created_at = j.w
WHERE m.created_at IS NULL ORDER BY j.w;
