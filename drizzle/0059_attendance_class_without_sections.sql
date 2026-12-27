-- 22 Dec 2026: attendance for a class without sections. A session's section is NULL when the
-- register is the whole class (its students are enrolled in the class only); the unique key
-- then uses the class instead of the section.
-- MariaDB (production): ids are varchar(36) there and the foreign key needs the same type, so the
-- column keeps its own type; RTRIM is required to index a generated column built from char ids.
ALTER TABLE `attendance_sessions` DROP INDEX `attendance_sessions_key_uq`;
--> statement-breakpoint
ALTER TABLE `attendance_sessions` DROP COLUMN `session_key`;
--> statement-breakpoint
SET @sql = (SELECT CONCAT('ALTER TABLE `attendance_sessions` MODIFY `section_id` ', COLUMN_TYPE, ' NULL') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attendance_sessions' AND COLUMN_NAME = 'section_id');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
ALTER TABLE `attendance_sessions`
  ADD `session_key` varchar(200) GENERATED ALWAYS AS ((IF(`attendance_type` = 'DAILY', CONCAT('D:', RTRIM(`academic_year_id`), ':', IFNULL(RTRIM(`section_id`), CONCAT('C', RTRIM(`class_id`))), ':', `session_date`), CONCAT('S:', IFNULL(RTRIM(`subject_offering_id`), ''), ':', IFNULL(RTRIM(`section_id`), CONCAT('C', RTRIM(`class_id`))), ':', `session_date`, ':', IFNULL(`period_label`, ''))))) VIRTUAL;
--> statement-breakpoint
ALTER TABLE `attendance_sessions` ADD CONSTRAINT `attendance_sessions_key_uq` UNIQUE (`tenant_id`, `session_key`);
