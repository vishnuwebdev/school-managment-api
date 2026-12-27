-- EduSphere: add ONLY the missing email catalog rows. Inserts only; nothing is updated or deleted.
-- Every INSERT skips rows that already exist, so running it again adds nothing.
START TRANSACTION;

-- 1. The 'email' feature
INSERT INTO `features` (`id`,`code`,`name`,`description`,`parent_code`,`is_core`,`sort_order`,`status`)
SELECT UUID(), 'email', 'Email', 'Branded emails, the sent-email log, mailings and email metrics.', NULL, 0, 23, 'ACTIVE' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `features` WHERE `code` = 'email');

-- 2. The 6 email permissions
INSERT INTO `permissions` (`id`,`code`,`name`,`feature_code`,`scope`,`is_sensitive`,`sort_order`,`status`)
SELECT UUID(), 'platform.email.settings.manage', 'Configure email (mail server and senders)', 'platform', 'PLATFORM', 1, 10, 'ACTIVE' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'platform.email.settings.manage');
INSERT INTO `permissions` (`id`,`code`,`name`,`feature_code`,`scope`,`is_sensitive`,`sort_order`,`status`)
SELECT UUID(), 'platform.email.read', 'View the agency email log', 'platform', 'PLATFORM', 0, 11, 'ACTIVE' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'platform.email.read');
INSERT INTO `permissions` (`id`,`code`,`name`,`feature_code`,`scope`,`is_sensitive`,`sort_order`,`status`)
SELECT UUID(), 'platform.email.manage', 'Manage agency email templates, subscribers, mailings and questions', 'platform', 'PLATFORM', 0, 12, 'ACTIVE' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'platform.email.manage');
INSERT INTO `permissions` (`id`,`code`,`name`,`feature_code`,`scope`,`is_sensitive`,`sort_order`,`status`)
SELECT UUID(), 'email.log.read', 'View sent emails', 'email', 'TENANT', 0, 109, 'ACTIVE' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'email.log.read');
INSERT INTO `permissions` (`id`,`code`,`name`,`feature_code`,`scope`,`is_sensitive`,`sort_order`,`status`)
SELECT UUID(), 'email.manage', 'Manage email templates, subscribers, mailings and questions', 'email', 'TENANT', 0, 110, 'ACTIVE' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'email.manage');
INSERT INTO `permissions` (`id`,`code`,`name`,`feature_code`,`scope`,`is_sensitive`,`sort_order`,`status`)
SELECT UUID(), 'email.server.manage', 'Set up the school''s own mail server (when the platform allows it)', 'email', 'TENANT', 0, 111, 'ACTIVE' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permissions` WHERE `code` = 'email.server.manage');

-- 3. Give those permissions to the system roles that should have them (SUPER_ADMIN, SCHOOL_ADMIN)
INSERT INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p ON p.`code` = 'email.log.read'
WHERE r.`tenant_key` = 'SYSTEM' AND r.`code` = 'SUPER_ADMIN'
  AND NOT EXISTS (SELECT 1 FROM `role_permissions` x WHERE x.`role_id` = r.`id` AND x.`permission_id` = p.`id`);
INSERT INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p ON p.`code` = 'email.manage'
WHERE r.`tenant_key` = 'SYSTEM' AND r.`code` = 'SUPER_ADMIN'
  AND NOT EXISTS (SELECT 1 FROM `role_permissions` x WHERE x.`role_id` = r.`id` AND x.`permission_id` = p.`id`);
INSERT INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p ON p.`code` = 'email.server.manage'
WHERE r.`tenant_key` = 'SYSTEM' AND r.`code` = 'SUPER_ADMIN'
  AND NOT EXISTS (SELECT 1 FROM `role_permissions` x WHERE x.`role_id` = r.`id` AND x.`permission_id` = p.`id`);
INSERT INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p ON p.`code` = 'platform.email.manage'
WHERE r.`tenant_key` = 'SYSTEM' AND r.`code` = 'SUPER_ADMIN'
  AND NOT EXISTS (SELECT 1 FROM `role_permissions` x WHERE x.`role_id` = r.`id` AND x.`permission_id` = p.`id`);
INSERT INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p ON p.`code` = 'platform.email.read'
WHERE r.`tenant_key` = 'SYSTEM' AND r.`code` = 'SUPER_ADMIN'
  AND NOT EXISTS (SELECT 1 FROM `role_permissions` x WHERE x.`role_id` = r.`id` AND x.`permission_id` = p.`id`);
INSERT INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p ON p.`code` = 'platform.email.settings.manage'
WHERE r.`tenant_key` = 'SYSTEM' AND r.`code` = 'SUPER_ADMIN'
  AND NOT EXISTS (SELECT 1 FROM `role_permissions` x WHERE x.`role_id` = r.`id` AND x.`permission_id` = p.`id`);
INSERT INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p ON p.`code` = 'email.log.read'
WHERE r.`tenant_key` = 'SYSTEM' AND r.`code` = 'SCHOOL_ADMIN'
  AND NOT EXISTS (SELECT 1 FROM `role_permissions` x WHERE x.`role_id` = r.`id` AND x.`permission_id` = p.`id`);
INSERT INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p ON p.`code` = 'email.manage'
WHERE r.`tenant_key` = 'SYSTEM' AND r.`code` = 'SCHOOL_ADMIN'
  AND NOT EXISTS (SELECT 1 FROM `role_permissions` x WHERE x.`role_id` = r.`id` AND x.`permission_id` = p.`id`);
INSERT INTO `role_permissions` (`role_id`,`permission_id`)
SELECT r.`id`, p.`id` FROM `roles` r JOIN `permissions` p ON p.`code` = 'email.server.manage'
WHERE r.`tenant_key` = 'SYSTEM' AND r.`code` = 'SCHOOL_ADMIN'
  AND NOT EXISTS (SELECT 1 FROM `role_permissions` x WHERE x.`role_id` = r.`id` AND x.`permission_id` = p.`id`);

COMMIT;

-- Check
SELECT `code`, `status` FROM `features` WHERE `code` = 'email';
SELECT `code`, `status` FROM `permissions` WHERE `feature_code` = 'email' OR `code` LIKE 'platform.email.%';
SELECT r.`code` AS role, p.`code` AS permission FROM `role_permissions` rp
  JOIN `roles` r ON r.`id` = rp.`role_id` JOIN `permissions` p ON p.`id` = rp.`permission_id`
WHERE r.`tenant_key` = 'SYSTEM' AND (p.`feature_code` = 'email' OR p.`code` LIKE 'platform.email.%') ORDER BY 1, 2;
