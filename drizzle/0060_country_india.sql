-- 22 Dec 2026: India market. A school's country is always IN, and every student, guardian and
-- teacher address that has any part filled in is in India. The API sets IN from now on; this
-- puts the stored rows right (empty addresses are left alone).
ALTER TABLE `tenants` ALTER `country` SET DEFAULT 'IN';
--> statement-breakpoint
UPDATE `tenants` SET `country` = 'IN' WHERE `country` IS NULL OR `country` <> 'IN';
--> statement-breakpoint
UPDATE `students` SET `address` = JSON_SET(`address`, '$.country', 'IN')
WHERE JSON_TYPE(`address`) = 'OBJECT' AND (
  COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.line1')), 'null'), '') <> ''
  OR COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.line2')), 'null'), '') <> ''
  OR COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.city')), 'null'), '') <> ''
  OR COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.state')), 'null'), '') <> ''
  OR COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.postal_code')), 'null'), '') <> '');
--> statement-breakpoint
UPDATE `guardians` SET `address` = JSON_SET(`address`, '$.country', 'IN')
WHERE JSON_TYPE(`address`) = 'OBJECT' AND (
  COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.line1')), 'null'), '') <> ''
  OR COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.line2')), 'null'), '') <> ''
  OR COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.city')), 'null'), '') <> ''
  OR COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.state')), 'null'), '') <> ''
  OR COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.postal_code')), 'null'), '') <> '');
--> statement-breakpoint
UPDATE `teachers` SET `address` = JSON_SET(`address`, '$.country', 'IN')
WHERE JSON_TYPE(`address`) = 'OBJECT' AND (
  COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.line1')), 'null'), '') <> ''
  OR COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.line2')), 'null'), '') <> ''
  OR COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.city')), 'null'), '') <> ''
  OR COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.state')), 'null'), '') <> ''
  OR COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(`address`, '$.postal_code')), 'null'), '') <> '');
