-- 22 Dec 2026: attendance for a class without sections. A session's section is NULL when the
-- register is the whole class (its students are enrolled in the class only); the unique key
-- then uses the class instead of the section.
ALTER TABLE `attendance_sessions` DROP INDEX `attendance_sessions_key_uq`;
--> statement-breakpoint
ALTER TABLE `attendance_sessions` DROP COLUMN `session_key`;
--> statement-breakpoint
ALTER TABLE `attendance_sessions` MODIFY `section_id` char(36) NULL;
--> statement-breakpoint
ALTER TABLE `attendance_sessions`
  ADD `session_key` varchar(200) GENERATED ALWAYS AS ((IF(`attendance_type` = 'DAILY', CONCAT('D:', `academic_year_id`, ':', IFNULL(`section_id`, CONCAT('C', `class_id`)), ':', `session_date`), CONCAT('S:', IFNULL(`subject_offering_id`, ''), ':', IFNULL(`section_id`, CONCAT('C', `class_id`)), ':', `session_date`, ':', IFNULL(`period_label`, ''))))) VIRTUAL;
--> statement-breakpoint
ALTER TABLE `attendance_sessions` ADD CONSTRAINT `attendance_sessions_key_uq` UNIQUE (`tenant_id`, `session_key`);
