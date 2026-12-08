-- School usage limits (27 Nov 2026): the Super Admin can cap a school's file storage and set a
-- database size threshold. NULL = no limit. Storage is enforced on upload; the database figure
-- is an estimate, so its limit only flags the school on the Usage page.
ALTER TABLE `tenant_settings`
  ADD COLUMN `storage_limit_mb` int NULL,
  ADD COLUMN `database_limit_mb` int NULL;
