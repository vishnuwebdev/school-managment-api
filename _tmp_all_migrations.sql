-- EduSphere: sync migrations after #-001. Run in sms_dev. DDL auto-commits: if a step fails, stop and report it.
CREATE TABLE IF NOT EXISTS `__drizzle_migrations` (id serial primary key, hash text not null, created_at bigint);

-- ===== 0000_platform_core =====
CREATE TABLE `school_requests` (
	`id` char(36) NOT NULL,
	`school_name` varchar(200) NOT NULL,
	`contact_name` varchar(200) NOT NULL,
	`contact_email` varchar(254) NOT NULL,
	`contact_phone` varchar(32),
	`city` varchar(100),
	`country` char(2),
	`message` text,
	`status` enum('PENDING','UNDER_REVIEW','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
	`reviewed_by` char(36),
	`reviewed_at` datetime(3),
	`review_note` varchar(500),
	`tenant_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `school_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `school_requests_tenant_uq` UNIQUE(`tenant_id`)
);
CREATE TABLE `tenant_settings` (
	`tenant_id` char(36) NOT NULL,
	`timezone` varchar(64) NOT NULL DEFAULT 'Asia/Kolkata',
	`locale` varchar(16) NOT NULL DEFAULT 'en-IN',
	`currency` char(3) NOT NULL DEFAULT 'INR',
	`date_format` varchar(20) NOT NULL DEFAULT 'DD/MM/YYYY',
	`week_starts_on` tinyint NOT NULL DEFAULT 1,
	`working_days` json NOT NULL,
	`academic_year_start_month` tinyint NOT NULL DEFAULT 4,
	`brand_primary_color` varchar(9),
	`logo_file_id` char(36),
	`version` int NOT NULL DEFAULT 1,
	`updated_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenant_settings_tenant_id` PRIMARY KEY(`tenant_id`)
);
CREATE TABLE `tenant_status_history` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`from_status` enum('REQUESTED','UNDER_REVIEW','APPROVED','PROVISIONING','ACTIVE','SUSPENDED','ARCHIVED'),
	`to_status` enum('REQUESTED','UNDER_REVIEW','APPROVED','PROVISIONING','ACTIVE','SUSPENDED','ARCHIVED') NOT NULL,
	`reason` varchar(500),
	`actor_user_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenant_status_history_id` PRIMARY KEY(`id`)
);
CREATE TABLE `tenants` (
	`id` char(36) NOT NULL,
	`code` varchar(64) NOT NULL,
	`name` varchar(200) NOT NULL,
	`short_name` varchar(64),
	`school_type` varchar(64),
	`status` enum('REQUESTED','UNDER_REVIEW','APPROVED','PROVISIONING','ACTIVE','SUSPENDED','ARCHIVED') NOT NULL DEFAULT 'APPROVED',
	`contact_email` varchar(254),
	`contact_phone` varchar(32),
	`address_line1` varchar(200),
	`address_line2` varchar(200),
	`city` varchar(100),
	`state` varchar(100),
	`postal_code` varchar(20),
	`country` char(2),
	`version` int NOT NULL DEFAULT 1,
	`activated_at` datetime(3),
	`suspended_at` datetime(3),
	`archived_at` datetime(3),
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenants_id` PRIMARY KEY(`id`),
	CONSTRAINT `tenants_code_uq` UNIQUE(`code`)
);
CREATE TABLE `invitations` (
	`id` char(36) NOT NULL,
	`membership_id` char(36) NOT NULL,
	`tenant_id` char(36),
	`email` varchar(254) NOT NULL,
	`invited_first_name` varchar(100),
	`invited_last_name` varchar(100),
	`token_hash` char(64),
	`status` enum('PENDING','SENT','USED','EXPIRED','REVOKED') NOT NULL DEFAULT 'PENDING',
	`expires_at` datetime(3) NOT NULL,
	`sent_at` datetime(3),
	`accepted_at` datetime(3),
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `invitations_id` PRIMARY KEY(`id`),
	CONSTRAINT `invitations_token_hash_uq` UNIQUE(`token_hash`)
);
CREATE TABLE `memberships` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`tenant_id` char(36),
	`tenant_key` varchar(36) NOT NULL,
	`kind` enum('PLATFORM','TENANT') NOT NULL,
	`status` enum('INVITED','ACTIVE','SUSPENDED','REVOKED') NOT NULL DEFAULT 'INVITED',
	`joined_at` datetime(3),
	`ended_at` datetime(3),
	`invited_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `memberships_id` PRIMARY KEY(`id`),
	CONSTRAINT `memberships_user_tenant_uq` UNIQUE(`user_id`,`tenant_key`)
);
CREATE TABLE `password_reset_tokens` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`token_hash` char(64),
	`status` enum('PENDING','SENT','USED','EXPIRED','REVOKED') NOT NULL DEFAULT 'PENDING',
	`expires_at` datetime(3) NOT NULL,
	`sent_at` datetime(3),
	`used_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `password_reset_tokens_id` PRIMARY KEY(`id`),
	CONSTRAINT `password_reset_tokens_hash_uq` UNIQUE(`token_hash`)
);
CREATE TABLE `user_sessions` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`membership_id` char(36),
	`refresh_token_hash` char(64) NOT NULL,
	`device_name` varchar(100),
	`device_type` varchar(32),
	`ip_address` varchar(45),
	`user_agent` varchar(500),
	`expires_at` datetime(3) NOT NULL,
	`last_used_at` datetime(3),
	`revoked_at` datetime(3),
	`revoked_reason` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `user_sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `user_sessions_refresh_hash_uq` UNIQUE(`refresh_token_hash`)
);
CREATE TABLE `users` (
	`id` char(36) NOT NULL,
	`email` varchar(254) NOT NULL,
	`phone` varchar(32),
	`password_hash` varchar(255),
	`first_name` varchar(100) NOT NULL,
	`last_name` varchar(100) NOT NULL DEFAULT '',
	`status` enum('INVITED','ACTIVE','SUSPENDED','DEACTIVATED') NOT NULL DEFAULT 'INVITED',
	`email_verified_at` datetime(3),
	`last_login_at` datetime(3),
	`password_changed_at` datetime(3),
	`failed_login_count` int NOT NULL DEFAULT 0,
	`locked_until` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_email_uq` UNIQUE(`email`)
);
CREATE TABLE `permissions` (
	`id` char(36) NOT NULL,
	`code` varchar(100) NOT NULL,
	`name` varchar(150) NOT NULL,
	`description` varchar(500),
	`feature_code` varchar(64) NOT NULL,
	`scope` enum('PLATFORM','TENANT') NOT NULL,
	`is_sensitive` boolean NOT NULL DEFAULT false,
	`status` enum('ACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `permissions_id` PRIMARY KEY(`id`),
	CONSTRAINT `permissions_code_uq` UNIQUE(`code`)
);
CREATE TABLE `role_assignments` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36),
	`membership_id` char(36) NOT NULL,
	`role_id` char(36) NOT NULL,
	`scope_type` enum('ALL_TENANTS','ALL_TENANT','ASSIGNED_CLASS','ASSIGNED_SECTION','ASSIGNED_SUBJECT','OWN_RECORD','SELECTED_RESOURCE') NOT NULL DEFAULT 'ALL_TENANT',
	`scope_ref` json,
	`status` enum('ACTIVE','REVOKED') NOT NULL DEFAULT 'ACTIVE',
	`starts_at` datetime(3),
	`ends_at` datetime(3),
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `role_assignments_id` PRIMARY KEY(`id`)
);
CREATE TABLE `role_permissions` (
	`role_id` char(36) NOT NULL,
	`permission_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `role_permissions_pk` PRIMARY KEY(`role_id`,`permission_id`)
);
CREATE TABLE `roles` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36),
	`tenant_key` varchar(36) NOT NULL,
	`code` varchar(64) NOT NULL,
	`name` varchar(100) NOT NULL,
	`description` varchar(500),
	`role_type` enum('SYSTEM','CUSTOM') NOT NULL,
	`scope` enum('PLATFORM','TENANT') NOT NULL,
	`status` enum('ACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `roles_id` PRIMARY KEY(`id`),
	CONSTRAINT `roles_tenant_code_uq` UNIQUE(`tenant_key`,`code`)
);
CREATE TABLE `entitlements` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`feature_id` char(36) NOT NULL,
	`source_type` enum('PLAN','ADD_ON','CUSTOM_CONTRACT','ADMIN_OVERRIDE') NOT NULL,
	`source_reference` varchar(64),
	`effect` enum('GRANT','DENY') NOT NULL DEFAULT 'GRANT',
	`status` enum('ACTIVE','REVOKED') NOT NULL DEFAULT 'ACTIVE',
	`starts_at` datetime(3) NOT NULL,
	`ends_at` datetime(3),
	`granted_by` char(36),
	`reason` varchar(500),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `entitlements_id` PRIMARY KEY(`id`)
);
CREATE TABLE `feature_dependencies` (
	`feature_id` char(36) NOT NULL,
	`depends_on_feature_id` char(36) NOT NULL,
	CONSTRAINT `feature_dependencies_pk` PRIMARY KEY(`feature_id`,`depends_on_feature_id`)
);
CREATE TABLE `features` (
	`id` char(36) NOT NULL,
	`code` varchar(64) NOT NULL,
	`name` varchar(100) NOT NULL,
	`description` varchar(500),
	`parent_code` varchar(64),
	`is_core` boolean NOT NULL DEFAULT false,
	`sort_order` int NOT NULL DEFAULT 0,
	`status` enum('ACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `features_id` PRIMARY KEY(`id`),
	CONSTRAINT `features_code_uq` UNIQUE(`code`)
);
CREATE TABLE `plan_features` (
	`plan_version_id` char(36) NOT NULL,
	`feature_id` char(36) NOT NULL,
	CONSTRAINT `plan_features_pk` PRIMARY KEY(`plan_version_id`,`feature_id`)
);
CREATE TABLE `plan_versions` (
	`id` char(36) NOT NULL,
	`plan_id` char(36) NOT NULL,
	`version` int NOT NULL,
	`status` enum('DRAFT','ACTIVE','RETIRED') NOT NULL DEFAULT 'ACTIVE',
	`currency` char(3) NOT NULL,
	`price_monthly_minor` bigint NOT NULL,
	`price_annual_minor` bigint NOT NULL,
	`effective_from` datetime(3) NOT NULL,
	`effective_to` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `plan_versions_id` PRIMARY KEY(`id`),
	CONSTRAINT `plan_versions_plan_version_uq` UNIQUE(`plan_id`,`version`)
);
CREATE TABLE `plans` (
	`id` char(36) NOT NULL,
	`code` varchar(64) NOT NULL,
	`name` varchar(100) NOT NULL,
	`description` varchar(500),
	`status` enum('ACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `plans_id` PRIMARY KEY(`id`),
	CONSTRAINT `plans_code_uq` UNIQUE(`code`)
);
CREATE TABLE `subscription_items` (
	`id` char(36) NOT NULL,
	`subscription_id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`item_type` enum('PLAN','ADD_ON') NOT NULL,
	`feature_id` char(36),
	`quantity` int NOT NULL DEFAULT 1,
	`standard_price_minor` bigint NOT NULL,
	`custom_price_minor` bigint,
	`discount_minor` bigint NOT NULL DEFAULT 0,
	`final_price_minor` bigint NOT NULL,
	`pricing_source` enum('CATALOG','CUSTOM_CONTRACT') NOT NULL DEFAULT 'CATALOG',
	`approved_by` char(36),
	`reason` varchar(500),
	`starts_at` datetime(3) NOT NULL,
	`ends_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `subscription_items_id` PRIMARY KEY(`id`)
);
CREATE TABLE `subscriptions` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`plan_version_id` char(36) NOT NULL,
	`status` enum('PENDING','TRIAL','ACTIVE','PAST_DUE','EXPIRED','CANCELLED') NOT NULL,
	`billing_interval` enum('MONTHLY','ANNUAL','CUSTOM') NOT NULL,
	`starts_at` datetime(3) NOT NULL,
	`trial_ends_at` datetime(3),
	`current_period_start` datetime(3) NOT NULL,
	`current_period_end` datetime(3) NOT NULL,
	`cancelled_at` datetime(3),
	`ended_at` datetime(3),
	`auto_renew` boolean NOT NULL DEFAULT true,
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `subscriptions_id` PRIMARY KEY(`id`)
);
CREATE TABLE `audit_logs` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36),
	`actor_user_id` char(36),
	`actor_type` enum('USER','PLATFORM_USER','SYSTEM','ANONYMOUS') NOT NULL,
	`action` varchar(64) NOT NULL,
	`entity_type` varchar(64) NOT NULL,
	`entity_id` varchar(64),
	`before` json,
	`after` json,
	`reason` varchar(500),
	`request_id` varchar(64),
	`correlation_id` varchar(64),
	`ip_address` varchar(45),
	`user_agent` varchar(500),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `audit_logs_id` PRIMARY KEY(`id`)
);
CREATE TABLE `event_consumptions` (
	`event_id` char(36) NOT NULL,
	`handler` varchar(100) NOT NULL,
	`processed_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `event_consumptions_pk` PRIMARY KEY(`event_id`,`handler`)
);
CREATE TABLE `outbox_events` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36),
	`event_type` varchar(100) NOT NULL,
	`schema_version` int NOT NULL DEFAULT 1,
	`aggregate_type` varchar(64) NOT NULL,
	`aggregate_id` varchar(64) NOT NULL,
	`payload` json NOT NULL,
	`actor_user_id` char(36),
	`correlation_id` varchar(64),
	`status` enum('PENDING','PUBLISHED','FAILED') NOT NULL DEFAULT 'PENDING',
	`retry_count` int NOT NULL DEFAULT 0,
	`last_error` text,
	`available_at` datetime(3) NOT NULL,
	`occurred_at` datetime(3) NOT NULL,
	`published_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `outbox_events_id` PRIMARY KEY(`id`)
);
ALTER TABLE `school_requests` ADD CONSTRAINT `school_requests_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `tenant_settings` ADD CONSTRAINT `tenant_settings_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `tenant_status_history` ADD CONSTRAINT `tenant_status_history_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_membership_id_memberships_id_fk` FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `password_reset_tokens` ADD CONSTRAINT `password_reset_tokens_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `user_sessions` ADD CONSTRAINT `user_sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `user_sessions` ADD CONSTRAINT `user_sessions_membership_id_memberships_id_fk` FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `role_assignments` ADD CONSTRAINT `role_assignments_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `role_assignments` ADD CONSTRAINT `role_assignments_membership_id_memberships_id_fk` FOREIGN KEY (`membership_id`) REFERENCES `memberships`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `role_assignments` ADD CONSTRAINT `role_assignments_role_id_roles_id_fk` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_role_id_roles_id_fk` FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_permission_id_permissions_id_fk` FOREIGN KEY (`permission_id`) REFERENCES `permissions`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `roles` ADD CONSTRAINT `roles_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `entitlements` ADD CONSTRAINT `entitlements_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `entitlements` ADD CONSTRAINT `entitlements_feature_id_features_id_fk` FOREIGN KEY (`feature_id`) REFERENCES `features`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `feature_dependencies` ADD CONSTRAINT `feature_dependencies_feature_id_features_id_fk` FOREIGN KEY (`feature_id`) REFERENCES `features`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `feature_dependencies` ADD CONSTRAINT `feature_dependencies_depends_on_feature_id_features_id_fk` FOREIGN KEY (`depends_on_feature_id`) REFERENCES `features`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `plan_features` ADD CONSTRAINT `plan_features_plan_version_id_plan_versions_id_fk` FOREIGN KEY (`plan_version_id`) REFERENCES `plan_versions`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `plan_features` ADD CONSTRAINT `plan_features_feature_id_features_id_fk` FOREIGN KEY (`feature_id`) REFERENCES `features`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `plan_versions` ADD CONSTRAINT `plan_versions_plan_id_plans_id_fk` FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subscription_items` ADD CONSTRAINT `subscription_items_subscription_id_subscriptions_id_fk` FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subscription_items` ADD CONSTRAINT `subscription_items_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subscription_items` ADD CONSTRAINT `subscription_items_feature_id_features_id_fk` FOREIGN KEY (`feature_id`) REFERENCES `features`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_plan_version_id_plan_versions_id_fk` FOREIGN KEY (`plan_version_id`) REFERENCES `plan_versions`(`id`) ON DELETE no action ON UPDATE no action;
CREATE INDEX `school_requests_status_idx` ON `school_requests` (`status`,`created_at`);
CREATE INDEX `tenant_status_history_tenant_idx` ON `tenant_status_history` (`tenant_id`,`created_at`);
CREATE INDEX `tenants_status_idx` ON `tenants` (`status`);
CREATE INDEX `tenants_created_at_idx` ON `tenants` (`created_at`);
CREATE INDEX `invitations_membership_idx` ON `invitations` (`membership_id`,`status`);
CREATE INDEX `invitations_tenant_idx` ON `invitations` (`tenant_id`,`status`);
CREATE INDEX `memberships_tenant_status_idx` ON `memberships` (`tenant_id`,`status`);
CREATE INDEX `password_reset_tokens_user_idx` ON `password_reset_tokens` (`user_id`,`status`);
CREATE INDEX `user_sessions_user_idx` ON `user_sessions` (`user_id`,`revoked_at`);
CREATE INDEX `user_sessions_membership_idx` ON `user_sessions` (`membership_id`);
CREATE INDEX `users_status_idx` ON `users` (`status`);
CREATE INDEX `permissions_feature_idx` ON `permissions` (`feature_code`);
CREATE INDEX `role_assignments_membership_idx` ON `role_assignments` (`membership_id`,`status`);
CREATE INDEX `role_assignments_tenant_role_idx` ON `role_assignments` (`tenant_id`,`role_id`);
CREATE INDEX `role_permissions_permission_idx` ON `role_permissions` (`permission_id`);
CREATE INDEX `roles_tenant_status_idx` ON `roles` (`tenant_id`,`status`);
CREATE INDEX `entitlements_tenant_status_idx` ON `entitlements` (`tenant_id`,`status`);
CREATE INDEX `entitlements_source_ref_idx` ON `entitlements` (`source_reference`);
CREATE INDEX `subscription_items_tenant_idx` ON `subscription_items` (`tenant_id`);
CREATE INDEX `subscription_items_subscription_idx` ON `subscription_items` (`subscription_id`);
CREATE INDEX `subscriptions_tenant_status_idx` ON `subscriptions` (`tenant_id`,`status`);
CREATE INDEX `audit_logs_tenant_created_idx` ON `audit_logs` (`tenant_id`,`created_at`);
CREATE INDEX `audit_logs_entity_idx` ON `audit_logs` (`entity_type`,`entity_id`);
CREATE INDEX `audit_logs_actor_idx` ON `audit_logs` (`actor_user_id`,`created_at`);
CREATE INDEX `audit_logs_action_idx` ON `audit_logs` (`action`,`created_at`);
CREATE INDEX `outbox_events_status_available_idx` ON `outbox_events` (`status`,`available_at`);
CREATE INDEX `outbox_events_tenant_type_idx` ON `outbox_events` (`tenant_id`,`event_type`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('9beaf5b9d663821b5628084c9d39bbc53d180fe927694f0a2a585b22cf15417d', 1790616938574);

-- ===== 0001_alignment_fixes =====
ALTER TABLE `role_assignments` MODIFY COLUMN `scope_type` enum('ALL_TENANTS','SELECTED_TENANTS','ALL_TENANT','ASSIGNED_CLASS','ASSIGNED_SECTION','ASSIGNED_SUBJECT','OWN_RECORD','SELECTED_RESOURCE') NOT NULL DEFAULT 'ALL_TENANT';
ALTER TABLE `subscriptions` MODIFY COLUMN `status` enum('PENDING','TRIAL','ACTIVE','PAST_DUE','EXPIRED','CANCELLED','SUPERSEDED') NOT NULL;
ALTER TABLE `subscriptions` ADD `currency` char(3) NOT NULL DEFAULT 'INR';
ALTER TABLE `subscription_items` ADD `currency` char(3) NOT NULL DEFAULT 'INR';
UPDATE `subscriptions` s JOIN `plan_versions` pv ON pv.`id` = s.`plan_version_id` SET s.`currency` = pv.`currency`;
UPDATE `subscription_items` i JOIN `subscriptions` s ON s.`id` = i.`subscription_id` SET i.`currency` = s.`currency`;
ALTER TABLE `subscriptions` ALTER COLUMN `currency` DROP DEFAULT;
ALTER TABLE `subscription_items` ALTER COLUMN `currency` DROP DEFAULT;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('d037109fffe43a8e77b3acdcfd84f45a171672fe4e100c96dddc4d37635eb13c', 1790620656228);

-- ===== 0002_academic_and_students =====
CREATE TABLE `academic_classes` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(100) NOT NULL,
	`display_name` varchar(100),
	`sequence` int NOT NULL DEFAULT 0,
	`status` enum('ACTIVE','INACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `academic_classes_id` PRIMARY KEY(`id`),
	CONSTRAINT `academic_classes_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `academic_classes_tenant_code_uq` UNIQUE(`tenant_id`,`code`)
);
CREATE TABLE `academic_sections` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`academic_year_id` char(36) NOT NULL,
	`class_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(100) NOT NULL,
	`capacity` int,
	`status` enum('DRAFT','ACTIVE','CLOSED','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `academic_sections_id` PRIMARY KEY(`id`),
	CONSTRAINT `academic_sections_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `academic_sections_code_uq` UNIQUE(`tenant_id`,`academic_year_id`,`class_id`,`code`)
);
CREATE TABLE `academic_years` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(120) NOT NULL,
	`start_date` date NOT NULL,
	`end_date` date NOT NULL,
	`status` enum('DRAFT','UPCOMING','ACTIVE','COMPLETED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
	`is_current` boolean NOT NULL DEFAULT false,
	`current_key` varchar(36) GENERATED ALWAYS AS ((IF(`is_current`, `tenant_id`, NULL))) VIRTUAL,
	`activated_at` datetime(3),
	`completed_at` datetime(3),
	`archived_at` datetime(3),
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `academic_years_id` PRIMARY KEY(`id`),
	CONSTRAINT `academic_years_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `academic_years_tenant_code_uq` UNIQUE(`tenant_id`,`code`),
	CONSTRAINT `academic_years_current_uq` UNIQUE(`current_key`)
);
CREATE TABLE `subject_offerings` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`academic_year_id` char(36) NOT NULL,
	`subject_id` char(36) NOT NULL,
	`class_id` char(36) NOT NULL,
	`section_id` char(36),
	`section_key` varchar(36) GENERATED ALWAYS AS ((IFNULL(`section_id`, 'ALL'))) VIRTUAL,
	`status` enum('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `subject_offerings_id` PRIMARY KEY(`id`),
	CONSTRAINT `subject_offerings_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `subject_offerings_uq` UNIQUE(`tenant_id`,`academic_year_id`,`subject_id`,`class_id`,`section_key`)
);
CREATE TABLE `subjects` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(120) NOT NULL,
	`description` varchar(500),
	`subject_type` enum('CORE','ELECTIVE','OPTIONAL','EXTRACURRICULAR','OTHER') NOT NULL DEFAULT 'CORE',
	`status` enum('ACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `subjects_id` PRIMARY KEY(`id`),
	CONSTRAINT `subjects_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `subjects_tenant_code_uq` UNIQUE(`tenant_id`,`code`)
);
CREATE TABLE `admissions` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`admission_number` varchar(32) NOT NULL,
	`application_date` date NOT NULL,
	`status` enum('DRAFT','SUBMITTED','UNDER_REVIEW','APPROVED','REJECTED','CANCELLED') NOT NULL DEFAULT 'DRAFT',
	`admission_date` date,
	`source` varchar(64),
	`notes` text,
	`decision_note` varchar(500),
	`decided_by` char(36),
	`decided_at` datetime(3),
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `admissions_id` PRIMARY KEY(`id`),
	CONSTRAINT `admissions_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `admissions_tenant_number_uq` UNIQUE(`tenant_id`,`admission_number`)
);
CREATE TABLE `enrollments` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`academic_year_id` char(36) NOT NULL,
	`class_id` char(36) NOT NULL,
	`section_id` char(36),
	`status` enum('PENDING','ACTIVE','COMPLETED','CANCELLED','TRANSFERRED','WITHDRAWN') NOT NULL DEFAULT 'ACTIVE',
	`enrollment_type` enum('NEW','PROMOTION','TRANSFER_IN','REJOIN','CHANGE','OTHER') NOT NULL DEFAULT 'NEW',
	`start_date` date NOT NULL,
	`end_date` date,
	`reason` varchar(500),
	`open_key` varchar(80) GENERATED ALWAYS AS ((IF(`status` IN ('PENDING','ACTIVE'), CONCAT(`student_id`, ':', `academic_year_id`), NULL))) VIRTUAL,
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `enrollments_id` PRIMARY KEY(`id`),
	CONSTRAINT `enrollments_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `enrollments_open_uq` UNIQUE(`open_key`)
);
CREATE TABLE `guardians` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`first_name` varchar(100) NOT NULL,
	`middle_name` varchar(100),
	`last_name` varchar(100) NOT NULL,
	`email` varchar(254),
	`phone` varchar(32),
	`address` json,
	`occupation` varchar(100),
	`status` enum('ACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`user_id` char(36),
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `guardians_id` PRIMARY KEY(`id`),
	CONSTRAINT `guardians_tenant_id_uq` UNIQUE(`tenant_id`,`id`)
);
CREATE TABLE `number_sequences` (
	`tenant_id` char(36) NOT NULL,
	`sequence_key` varchar(64) NOT NULL,
	`last_value` bigint NOT NULL DEFAULT 0,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `number_sequences_pk` PRIMARY KEY(`tenant_id`,`sequence_key`)
);
CREATE TABLE `student_guardians` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`guardian_id` char(36) NOT NULL,
	`relationship_type` enum('PARENT','GUARDIAN','GRANDPARENT','SIBLING','OTHER') NOT NULL,
	`relationship_label` varchar(64),
	`is_primary` boolean NOT NULL DEFAULT false,
	`is_emergency_contact` boolean NOT NULL DEFAULT false,
	`can_pick_up` boolean NOT NULL DEFAULT false,
	`portal_access_allowed` boolean NOT NULL DEFAULT false,
	`effective_from` date,
	`effective_until` date,
	`status` enum('ACTIVE','ENDED') NOT NULL DEFAULT 'ACTIVE',
	`primary_key` char(36) GENERATED ALWAYS AS ((IF(`is_primary` AND `status` = 'ACTIVE', `student_id`, NULL))) VIRTUAL,
	`active_key` varchar(80) GENERATED ALWAYS AS ((IF(`status` = 'ACTIVE', CONCAT(`student_id`, ':', `guardian_id`), NULL))) VIRTUAL,
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `student_guardians_id` PRIMARY KEY(`id`),
	CONSTRAINT `student_guardians_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `student_guardians_primary_uq` UNIQUE(`primary_key`),
	CONSTRAINT `student_guardians_active_uq` UNIQUE(`active_key`)
);
CREATE TABLE `student_history` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`event_type` varchar(64) NOT NULL,
	`from_status` varchar(32),
	`to_status` varchar(32),
	`effective_date` date,
	`reason` varchar(500),
	`details` json,
	`actor_user_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `student_history_id` PRIMARY KEY(`id`)
);
CREATE TABLE `students` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`student_number` varchar(32) NOT NULL,
	`admission_number` varchar(32),
	`first_name` varchar(100) NOT NULL,
	`middle_name` varchar(100),
	`last_name` varchar(100) NOT NULL,
	`preferred_name` varchar(100),
	`date_of_birth` date,
	`gender` enum('MALE','FEMALE','OTHER','UNDISCLOSED') NOT NULL DEFAULT 'UNDISCLOSED',
	`status` enum('PROSPECTIVE','ADMISSION_PENDING','ADMITTED','ACTIVE','TRANSFERRED','WITHDRAWN','GRADUATED','ARCHIVED') NOT NULL DEFAULT 'PROSPECTIVE',
	`primary_email` varchar(254),
	`primary_phone` varchar(32),
	`nationality` varchar(64),
	`address` json,
	`photo_file_id` char(36),
	`user_id` char(36),
	`notes` text,
	`status_changed_at` datetime(3),
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `students_id` PRIMARY KEY(`id`),
	CONSTRAINT `students_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `students_tenant_number_uq` UNIQUE(`tenant_id`,`student_number`),
	CONSTRAINT `students_tenant_admission_uq` UNIQUE(`tenant_id`,`admission_number`)
);
ALTER TABLE `academic_classes` ADD CONSTRAINT `academic_classes_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `academic_sections` ADD CONSTRAINT `academic_sections_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `academic_sections` ADD CONSTRAINT `academic_sections_year_fk` FOREIGN KEY (`tenant_id`,`academic_year_id`) REFERENCES `academic_years`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `academic_sections` ADD CONSTRAINT `academic_sections_class_fk` FOREIGN KEY (`tenant_id`,`class_id`) REFERENCES `academic_classes`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `academic_years` ADD CONSTRAINT `academic_years_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subject_offerings` ADD CONSTRAINT `subject_offerings_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subject_offerings` ADD CONSTRAINT `subject_offerings_year_fk` FOREIGN KEY (`tenant_id`,`academic_year_id`) REFERENCES `academic_years`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subject_offerings` ADD CONSTRAINT `subject_offerings_subject_fk` FOREIGN KEY (`tenant_id`,`subject_id`) REFERENCES `subjects`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subject_offerings` ADD CONSTRAINT `subject_offerings_class_fk` FOREIGN KEY (`tenant_id`,`class_id`) REFERENCES `academic_classes`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subject_offerings` ADD CONSTRAINT `subject_offerings_section_fk` FOREIGN KEY (`tenant_id`,`section_id`) REFERENCES `academic_sections`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subjects` ADD CONSTRAINT `subjects_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `admissions` ADD CONSTRAINT `admissions_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `admissions` ADD CONSTRAINT `admissions_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `enrollments` ADD CONSTRAINT `enrollments_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `enrollments` ADD CONSTRAINT `enrollments_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `enrollments` ADD CONSTRAINT `enrollments_year_fk` FOREIGN KEY (`tenant_id`,`academic_year_id`) REFERENCES `academic_years`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `enrollments` ADD CONSTRAINT `enrollments_class_fk` FOREIGN KEY (`tenant_id`,`class_id`) REFERENCES `academic_classes`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `enrollments` ADD CONSTRAINT `enrollments_section_fk` FOREIGN KEY (`tenant_id`,`section_id`) REFERENCES `academic_sections`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `guardians` ADD CONSTRAINT `guardians_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `guardians` ADD CONSTRAINT `guardians_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `number_sequences` ADD CONSTRAINT `number_sequences_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `student_guardians` ADD CONSTRAINT `student_guardians_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `student_guardians` ADD CONSTRAINT `student_guardians_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `student_guardians` ADD CONSTRAINT `student_guardians_guardian_fk` FOREIGN KEY (`tenant_id`,`guardian_id`) REFERENCES `guardians`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `student_history` ADD CONSTRAINT `student_history_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `student_history` ADD CONSTRAINT `student_history_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `students` ADD CONSTRAINT `students_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `students` ADD CONSTRAINT `students_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;
CREATE INDEX `academic_classes_tenant_status_idx` ON `academic_classes` (`tenant_id`,`status`,`sequence`);
CREATE INDEX `academic_sections_year_class_idx` ON `academic_sections` (`tenant_id`,`academic_year_id`,`class_id`);
CREATE INDEX `academic_years_tenant_status_idx` ON `academic_years` (`tenant_id`,`status`);
CREATE INDEX `subject_offerings_year_class_idx` ON `subject_offerings` (`tenant_id`,`academic_year_id`,`class_id`);
CREATE INDEX `subject_offerings_subject_idx` ON `subject_offerings` (`tenant_id`,`subject_id`);
CREATE INDEX `subjects_tenant_status_idx` ON `subjects` (`tenant_id`,`status`);
CREATE INDEX `admissions_tenant_status_idx` ON `admissions` (`tenant_id`,`status`);
CREATE INDEX `admissions_student_idx` ON `admissions` (`tenant_id`,`student_id`);
CREATE INDEX `enrollments_student_idx` ON `enrollments` (`tenant_id`,`student_id`);
CREATE INDEX `enrollments_year_idx` ON `enrollments` (`tenant_id`,`academic_year_id`);
CREATE INDEX `enrollments_roster_idx` ON `enrollments` (`tenant_id`,`class_id`,`section_id`,`status`);
CREATE INDEX `guardians_tenant_name_idx` ON `guardians` (`tenant_id`,`last_name`,`first_name`);
CREATE INDEX `guardians_tenant_phone_idx` ON `guardians` (`tenant_id`,`phone`);
CREATE INDEX `guardians_tenant_email_idx` ON `guardians` (`tenant_id`,`email`);
CREATE INDEX `student_guardians_student_idx` ON `student_guardians` (`tenant_id`,`student_id`);
CREATE INDEX `student_guardians_guardian_idx` ON `student_guardians` (`tenant_id`,`guardian_id`);
CREATE INDEX `student_history_student_idx` ON `student_history` (`tenant_id`,`student_id`,`created_at`);
CREATE INDEX `students_tenant_status_idx` ON `students` (`tenant_id`,`status`);
CREATE INDEX `students_tenant_name_idx` ON `students` (`tenant_id`,`last_name`,`first_name`);
CREATE INDEX `students_tenant_dob_idx` ON `students` (`tenant_id`,`date_of_birth`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('5e2ae6c1d55736831843547468a9cbcff15b155ad7cca649f73add80fb658a76', 1790672651724);

-- ===== 0003_teachers_and_staff =====
CREATE TABLE `teacher_history` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`teacher_id` char(36) NOT NULL,
	`event_type` varchar(64) NOT NULL,
	`from_status` varchar(32),
	`to_status` varchar(32),
	`effective_date` date,
	`reason` varchar(500),
	`details` json,
	`actor_user_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `teacher_history_id` PRIMARY KEY(`id`)
);
CREATE TABLE `teacher_qualifications` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`teacher_id` char(36) NOT NULL,
	`qualification_type` enum('DEGREE','DIPLOMA','CERTIFICATION','LICENSE','OTHER') NOT NULL,
	`title` varchar(200) NOT NULL,
	`institution` varchar(200),
	`field_of_study` varchar(200),
	`completion_year` smallint,
	`status` enum('ACTIVE','REMOVED') NOT NULL DEFAULT 'ACTIVE',
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `teacher_qualifications_id` PRIMARY KEY(`id`),
	CONSTRAINT `teacher_qualifications_tenant_id_uq` UNIQUE(`tenant_id`,`id`)
);
CREATE TABLE `teachers` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`teacher_number` varchar(32) NOT NULL,
	`staff_type` enum('TEACHING','NON_TEACHING') NOT NULL DEFAULT 'TEACHING',
	`status` enum('PROSPECTIVE','ONBOARDING','ACTIVE','ON_LEAVE','INACTIVE','RESIGNED','TERMINATED','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`first_name` varchar(100) NOT NULL,
	`middle_name` varchar(100),
	`last_name` varchar(100) NOT NULL,
	`preferred_name` varchar(100),
	`date_of_birth` date,
	`gender` enum('MALE','FEMALE','OTHER','UNDISCLOSED') NOT NULL DEFAULT 'UNDISCLOSED',
	`email` varchar(254),
	`phone` varchar(32),
	`address` json,
	`joining_date` date,
	`employment_type` enum('FULL_TIME','PART_TIME','CONTRACT','VISITING') NOT NULL DEFAULT 'FULL_TIME',
	`department` varchar(100),
	`designation` varchar(100),
	`exit_date` date,
	`exit_reason` varchar(500),
	`notes` text,
	`membership_id` char(36),
	`status_changed_at` datetime(3),
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `teachers_id` PRIMARY KEY(`id`),
	CONSTRAINT `teachers_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `teachers_tenant_number_uq` UNIQUE(`tenant_id`,`teacher_number`),
	CONSTRAINT `teachers_membership_uq` UNIQUE(`membership_id`)
);
CREATE TABLE `teaching_assignments` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`teacher_id` char(36) NOT NULL,
	`subject_offering_id` char(36) NOT NULL,
	`role` enum('PRIMARY','CO_TEACHER','SUBSTITUTE') NOT NULL DEFAULT 'PRIMARY',
	`status` enum('ACTIVE','ENDED','CANCELLED') NOT NULL DEFAULT 'ACTIVE',
	`start_date` date NOT NULL,
	`end_date` date,
	`reason` varchar(500),
	`open_key` varchar(80) GENERATED ALWAYS AS ((IF(`status` = 'ACTIVE', CONCAT(`teacher_id`, ':', `subject_offering_id`), NULL))) VIRTUAL,
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `teaching_assignments_id` PRIMARY KEY(`id`),
	CONSTRAINT `teaching_assignments_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `teaching_assignments_open_uq` UNIQUE(`open_key`)
);
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_tenant_id_uq` UNIQUE(`tenant_id`,`id`);
ALTER TABLE `teacher_history` ADD CONSTRAINT `teacher_history_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `teacher_history` ADD CONSTRAINT `teacher_history_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `teacher_qualifications` ADD CONSTRAINT `teacher_qualifications_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `teacher_qualifications` ADD CONSTRAINT `teacher_qualifications_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `teachers` ADD CONSTRAINT `teachers_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `teachers` ADD CONSTRAINT `teachers_membership_fk` FOREIGN KEY (`tenant_id`,`membership_id`) REFERENCES `memberships`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `teaching_assignments` ADD CONSTRAINT `teaching_assignments_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `teaching_assignments` ADD CONSTRAINT `teaching_assignments_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `teaching_assignments` ADD CONSTRAINT `teaching_assignments_offering_fk` FOREIGN KEY (`tenant_id`,`subject_offering_id`) REFERENCES `subject_offerings`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
CREATE INDEX `teacher_history_teacher_idx` ON `teacher_history` (`tenant_id`,`teacher_id`,`created_at`);
CREATE INDEX `teacher_qualifications_teacher_idx` ON `teacher_qualifications` (`tenant_id`,`teacher_id`,`status`);
CREATE INDEX `teachers_tenant_status_idx` ON `teachers` (`tenant_id`,`status`);
CREATE INDEX `teachers_tenant_name_idx` ON `teachers` (`tenant_id`,`last_name`,`first_name`);
CREATE INDEX `teachers_tenant_type_idx` ON `teachers` (`tenant_id`,`staff_type`,`status`);
CREATE INDEX `teachers_tenant_department_idx` ON `teachers` (`tenant_id`,`department`);
CREATE INDEX `teaching_assignments_teacher_idx` ON `teaching_assignments` (`tenant_id`,`teacher_id`,`status`);
CREATE INDEX `teaching_assignments_offering_idx` ON `teaching_assignments` (`tenant_id`,`subject_offering_id`,`status`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('c84024accd6f3f340f8c809214e5368291bd8c976a65db0aafa688b66359102c', 1790677128708);

-- ===== 0004_attendance =====
CREATE TABLE `attendance_corrections` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`record_id` char(36) NOT NULL,
	`old_status_id` char(36) NOT NULL,
	`new_status_id` char(36) NOT NULL,
	`reason` varchar(500) NOT NULL,
	`status` enum('PENDING','APPROVED','REJECTED','AUTO_APPLIED') NOT NULL DEFAULT 'PENDING',
	`requested_by` char(36),
	`requested_at` datetime(3) NOT NULL,
	`decided_by` char(36),
	`decided_at` datetime(3),
	`decision_note` varchar(500),
	`pending_key` varchar(36) GENERATED ALWAYS AS ((IF(`status` = 'PENDING', `record_id`, NULL))) VIRTUAL,
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `attendance_corrections_id` PRIMARY KEY(`id`),
	CONSTRAINT `attendance_corrections_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `attendance_corrections_pending_uq` UNIQUE(`pending_key`)
);
CREATE TABLE `attendance_records` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`session_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`enrollment_id` char(36) NOT NULL,
	`status_id` char(36) NOT NULL,
	`present_weight` decimal(3,2) NOT NULL,
	`absent_weight` decimal(3,2) NOT NULL,
	`remarks` varchar(500),
	`marked_at` datetime(3) NOT NULL,
	`marked_by` char(36),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `attendance_records_id` PRIMARY KEY(`id`),
	CONSTRAINT `attendance_records_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `attendance_records_session_student_uq` UNIQUE(`tenant_id`,`session_id`,`student_id`)
);
CREATE TABLE `attendance_sessions` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`attendance_type` enum('DAILY','SUBJECT') NOT NULL DEFAULT 'DAILY',
	`academic_year_id` char(36) NOT NULL,
	`class_id` char(36) NOT NULL,
	`section_id` char(36) NOT NULL,
	`session_date` date NOT NULL,
	`subject_offering_id` char(36),
	`teacher_id` char(36),
	`period_label` varchar(40),
	`status` enum('DRAFT','SUBMITTED','FINAL') NOT NULL DEFAULT 'DRAFT',
	`session_key` varchar(200) GENERATED ALWAYS AS ((IF(`attendance_type` = 'DAILY', CONCAT('D:', `academic_year_id`, ':', `section_id`, ':', `session_date`), CONCAT('S:', IFNULL(`subject_offering_id`, ''), ':', `section_id`, ':', `session_date`, ':', IFNULL(`period_label`, ''))))) VIRTUAL,
	`started_at` datetime(3) NOT NULL,
	`started_by` char(36),
	`submitted_at` datetime(3),
	`submitted_by` char(36),
	`approved_at` datetime(3),
	`approved_by` char(36),
	`finalized_at` datetime(3),
	`rejected_at` datetime(3),
	`rejected_by` char(36),
	`rejection_reason` varchar(500),
	`reopened_at` datetime(3),
	`reopened_by` char(36),
	`reopen_reason` varchar(500),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `attendance_sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `attendance_sessions_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `attendance_sessions_key_uq` UNIQUE(`tenant_id`,`session_key`)
);
CREATE TABLE `attendance_settings` (
	`tenant_id` char(36) NOT NULL,
	`approval_required` boolean NOT NULL DEFAULT false,
	`correction_requires_approval` boolean NOT NULL DEFAULT false,
	`edit_window_days` int NOT NULL DEFAULT 7,
	`defaulter_threshold_percent` decimal(5,2) NOT NULL DEFAULT '75.00',
	`late_counts_as_present` boolean NOT NULL DEFAULT true,
	`version` int NOT NULL DEFAULT 1,
	`updated_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `attendance_settings_tenant_id` PRIMARY KEY(`tenant_id`)
);
CREATE TABLE `attendance_statuses` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(80) NOT NULL,
	`category` enum('PRESENT','ABSENT','LATE','HALF_DAY','EXCUSED','LEAVE','OTHER') NOT NULL,
	`counts_as_present` decimal(3,2) NOT NULL DEFAULT '0.00',
	`counts_as_absent` decimal(3,2) NOT NULL DEFAULT '0.00',
	`requires_reason` boolean NOT NULL DEFAULT false,
	`sort_order` int NOT NULL DEFAULT 0,
	`status` enum('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
	`is_system` boolean NOT NULL DEFAULT false,
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `attendance_statuses_id` PRIMARY KEY(`id`),
	CONSTRAINT `attendance_statuses_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `attendance_statuses_tenant_code_uq` UNIQUE(`tenant_id`,`code`)
);
ALTER TABLE `attendance_corrections` ADD CONSTRAINT `attendance_corrections_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_corrections` ADD CONSTRAINT `attendance_corrections_record_fk` FOREIGN KEY (`tenant_id`,`record_id`) REFERENCES `attendance_records`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_corrections` ADD CONSTRAINT `attendance_corrections_old_status_fk` FOREIGN KEY (`tenant_id`,`old_status_id`) REFERENCES `attendance_statuses`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_corrections` ADD CONSTRAINT `attendance_corrections_new_status_fk` FOREIGN KEY (`tenant_id`,`new_status_id`) REFERENCES `attendance_statuses`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_records` ADD CONSTRAINT `attendance_records_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_records` ADD CONSTRAINT `attendance_records_session_fk` FOREIGN KEY (`tenant_id`,`session_id`) REFERENCES `attendance_sessions`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_records` ADD CONSTRAINT `attendance_records_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_records` ADD CONSTRAINT `attendance_records_enrollment_fk` FOREIGN KEY (`tenant_id`,`enrollment_id`) REFERENCES `enrollments`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_records` ADD CONSTRAINT `attendance_records_status_fk` FOREIGN KEY (`tenant_id`,`status_id`) REFERENCES `attendance_statuses`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_sessions` ADD CONSTRAINT `attendance_sessions_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_sessions` ADD CONSTRAINT `attendance_sessions_year_fk` FOREIGN KEY (`tenant_id`,`academic_year_id`) REFERENCES `academic_years`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_sessions` ADD CONSTRAINT `attendance_sessions_class_fk` FOREIGN KEY (`tenant_id`,`class_id`) REFERENCES `academic_classes`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_sessions` ADD CONSTRAINT `attendance_sessions_section_fk` FOREIGN KEY (`tenant_id`,`section_id`) REFERENCES `academic_sections`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_sessions` ADD CONSTRAINT `attendance_sessions_offering_fk` FOREIGN KEY (`tenant_id`,`subject_offering_id`) REFERENCES `subject_offerings`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_sessions` ADD CONSTRAINT `attendance_sessions_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_settings` ADD CONSTRAINT `attendance_settings_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `attendance_statuses` ADD CONSTRAINT `attendance_statuses_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
CREATE INDEX `attendance_corrections_record_idx` ON `attendance_corrections` (`tenant_id`,`record_id`,`created_at`);
CREATE INDEX `attendance_corrections_state_idx` ON `attendance_corrections` (`tenant_id`,`status`,`created_at`);
CREATE INDEX `attendance_records_student_idx` ON `attendance_records` (`tenant_id`,`student_id`);
CREATE INDEX `attendance_records_status_idx` ON `attendance_records` (`tenant_id`,`status_id`);
CREATE INDEX `attendance_records_enrollment_idx` ON `attendance_records` (`tenant_id`,`enrollment_id`);
CREATE INDEX `attendance_sessions_section_date_idx` ON `attendance_sessions` (`tenant_id`,`section_id`,`session_date`);
CREATE INDEX `attendance_sessions_date_idx` ON `attendance_sessions` (`tenant_id`,`session_date`,`status`);
CREATE INDEX `attendance_sessions_year_date_idx` ON `attendance_sessions` (`tenant_id`,`academic_year_id`,`session_date`);
CREATE INDEX `attendance_statuses_tenant_state_idx` ON `attendance_statuses` (`tenant_id`,`status`,`sort_order`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('6831bc42eb3a65784908e8090d06f9a7c65466c04437c84d259dfe44a9715b9c', 1790680360104);

-- ===== 0005_timetable =====
CREATE TABLE `timetable_entries` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`timetable_id` char(36) NOT NULL,
	`academic_year_id` char(36) NOT NULL,
	`day_of_week` smallint NOT NULL,
	`period_id` char(36) NOT NULL,
	`section_id` char(36) NOT NULL,
	`subject_offering_id` char(36) NOT NULL,
	`teaching_assignment_id` char(36) NOT NULL,
	`teacher_id` char(36) NOT NULL,
	`venue_id` char(36),
	`status` enum('ACTIVE','CANCELLED') NOT NULL DEFAULT 'ACTIVE',
	`section_slot_key` varchar(120) GENERATED ALWAYS AS ((IF(`status` = 'ACTIVE', CONCAT(`timetable_id`, ':', `section_id`, ':', `day_of_week`, ':', `period_id`), NULL))) VIRTUAL,
	`teacher_slot_key` varchar(120) GENERATED ALWAYS AS ((IF(`status` = 'ACTIVE', CONCAT(`timetable_id`, ':', `teacher_id`, ':', `day_of_week`, ':', `period_id`), NULL))) VIRTUAL,
	`venue_slot_key` varchar(120) GENERATED ALWAYS AS ((IF(`status` = 'ACTIVE' AND `venue_id` IS NOT NULL, CONCAT(`timetable_id`, ':', `venue_id`, ':', `day_of_week`, ':', `period_id`), NULL))) VIRTUAL,
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `timetable_entries_id` PRIMARY KEY(`id`),
	CONSTRAINT `timetable_entries_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `timetable_entries_section_slot_uq` UNIQUE(`section_slot_key`),
	CONSTRAINT `timetable_entries_teacher_slot_uq` UNIQUE(`teacher_slot_key`),
	CONSTRAINT `timetable_entries_venue_slot_uq` UNIQUE(`venue_slot_key`)
);
CREATE TABLE `timetable_periods` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(80) NOT NULL,
	`start_time` time NOT NULL,
	`end_time` time NOT NULL,
	`kind` enum('LESSON','BREAK','LUNCH','ASSEMBLY') NOT NULL DEFAULT 'LESSON',
	`display_order` int NOT NULL DEFAULT 0,
	`status` enum('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `timetable_periods_id` PRIMARY KEY(`id`),
	CONSTRAINT `timetable_periods_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `timetable_periods_tenant_code_uq` UNIQUE(`tenant_id`,`code`)
);
CREATE TABLE `timetable_settings` (
	`tenant_id` char(36) NOT NULL,
	`working_days` json NOT NULL,
	`version` int NOT NULL DEFAULT 1,
	`updated_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `timetable_settings_tenant_id` PRIMARY KEY(`tenant_id`)
);
CREATE TABLE `timetable_venues` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(100) NOT NULL,
	`venue_type` enum('CLASSROOM','LAB','HALL','OTHER') NOT NULL DEFAULT 'CLASSROOM',
	`capacity` int,
	`status` enum('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `timetable_venues_id` PRIMARY KEY(`id`),
	CONSTRAINT `timetable_venues_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `timetable_venues_tenant_code_uq` UNIQUE(`tenant_id`,`code`)
);
CREATE TABLE `timetables` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`academic_year_id` char(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`status` enum('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
	`version_no` int NOT NULL,
	`effective_from` date,
	`effective_to` date,
	`notes` varchar(500),
	`copied_from_id` char(36),
	`superseded_by_id` char(36),
	`published_key` varchar(36) GENERATED ALWAYS AS ((IF(`status` = 'PUBLISHED', `academic_year_id`, NULL))) VIRTUAL,
	`published_at` datetime(3),
	`published_by` char(36),
	`archived_at` datetime(3),
	`archived_by` char(36),
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `timetables_id` PRIMARY KEY(`id`),
	CONSTRAINT `timetables_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `timetables_tenant_id_year_uq` UNIQUE(`tenant_id`,`id`,`academic_year_id`),
	CONSTRAINT `timetables_version_no_uq` UNIQUE(`tenant_id`,`academic_year_id`,`version_no`),
	CONSTRAINT `timetables_published_uq` UNIQUE(`published_key`)
);
ALTER TABLE `academic_sections` ADD CONSTRAINT `academic_sections_tenant_id_year_uq` UNIQUE(`tenant_id`,`id`,`academic_year_id`);
ALTER TABLE `subject_offerings` ADD CONSTRAINT `subject_offerings_tenant_id_year_uq` UNIQUE(`tenant_id`,`id`,`academic_year_id`);
ALTER TABLE `timetable_entries` ADD CONSTRAINT `timetable_entries_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_entries` ADD CONSTRAINT `timetable_entries_timetable_fk` FOREIGN KEY (`tenant_id`,`timetable_id`,`academic_year_id`) REFERENCES `timetables`(`tenant_id`,`id`,`academic_year_id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_entries` ADD CONSTRAINT `timetable_entries_period_fk` FOREIGN KEY (`tenant_id`,`period_id`) REFERENCES `timetable_periods`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_entries` ADD CONSTRAINT `timetable_entries_section_fk` FOREIGN KEY (`tenant_id`,`section_id`,`academic_year_id`) REFERENCES `academic_sections`(`tenant_id`,`id`,`academic_year_id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_entries` ADD CONSTRAINT `timetable_entries_offering_fk` FOREIGN KEY (`tenant_id`,`subject_offering_id`,`academic_year_id`) REFERENCES `subject_offerings`(`tenant_id`,`id`,`academic_year_id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_entries` ADD CONSTRAINT `timetable_entries_assignment_fk` FOREIGN KEY (`tenant_id`,`teaching_assignment_id`) REFERENCES `teaching_assignments`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_entries` ADD CONSTRAINT `timetable_entries_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_entries` ADD CONSTRAINT `timetable_entries_venue_fk` FOREIGN KEY (`tenant_id`,`venue_id`) REFERENCES `timetable_venues`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_periods` ADD CONSTRAINT `timetable_periods_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_settings` ADD CONSTRAINT `timetable_settings_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_venues` ADD CONSTRAINT `timetable_venues_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetables` ADD CONSTRAINT `timetables_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetables` ADD CONSTRAINT `timetables_year_fk` FOREIGN KEY (`tenant_id`,`academic_year_id`) REFERENCES `academic_years`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetables` ADD CONSTRAINT `timetables_copied_from_fk` FOREIGN KEY (`tenant_id`,`copied_from_id`) REFERENCES `timetables`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetables` ADD CONSTRAINT `timetables_superseded_by_fk` FOREIGN KEY (`tenant_id`,`superseded_by_id`) REFERENCES `timetables`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
CREATE INDEX `timetable_entries_slot_idx` ON `timetable_entries` (`tenant_id`,`timetable_id`,`day_of_week`,`period_id`);
CREATE INDEX `timetable_entries_section_idx` ON `timetable_entries` (`tenant_id`,`timetable_id`,`section_id`);
CREATE INDEX `timetable_entries_teacher_idx` ON `timetable_entries` (`tenant_id`,`timetable_id`,`teacher_id`);
CREATE INDEX `timetable_entries_venue_idx` ON `timetable_entries` (`tenant_id`,`venue_id`);
CREATE INDEX `timetable_entries_period_idx` ON `timetable_entries` (`tenant_id`,`period_id`);
CREATE INDEX `timetable_entries_assignment_idx` ON `timetable_entries` (`tenant_id`,`teaching_assignment_id`);
CREATE INDEX `timetable_periods_tenant_status_idx` ON `timetable_periods` (`tenant_id`,`status`,`start_time`);
CREATE INDEX `timetable_venues_tenant_status_idx` ON `timetable_venues` (`tenant_id`,`status`,`name`);
CREATE INDEX `timetables_year_status_idx` ON `timetables` (`tenant_id`,`academic_year_id`,`status`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('14786c78086afd8a5d81f6dfd2f4063bb1db19ee38a75e74835bdba0a71e6fd6', 1790696399959);

-- ===== 0006_fees =====
CREATE TABLE `fee_adjustments` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`type` enum('CONCESSION','WAIVER') NOT NULL,
	`student_id` char(36) NOT NULL,
	`fee_demand_id` char(36) NOT NULL,
	`value_type` enum('AMOUNT','PERCENT') NOT NULL,
	`value` decimal(14,2) NOT NULL,
	`applied_amount` decimal(14,2),
	`currency` char(3) NOT NULL,
	`reason` varchar(500) NOT NULL,
	`status` enum('REQUESTED','APPROVED','APPLIED','REJECTED','CANCELLED') NOT NULL DEFAULT 'REQUESTED',
	`requested_on` date NOT NULL,
	`requested_by` char(36),
	`requested_at` datetime(3) NOT NULL,
	`approved_by` char(36),
	`approved_at` datetime(3),
	`decision_note` varchar(500),
	`rejected_by` char(36),
	`rejected_at` datetime(3),
	`applied_by` char(36),
	`applied_at` datetime(3),
	`cancelled_by` char(36),
	`cancelled_at` datetime(3),
	`cancel_reason` varchar(500),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `fee_adjustments_id` PRIMARY KEY(`id`),
	CONSTRAINT `fee_adjustments_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `fee_adjustments_value_chk` CHECK(`fee_adjustments`.`value` > 0)
);
CREATE TABLE `fee_categories` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(100) NOT NULL,
	`description` varchar(500),
	`status` enum('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `fee_categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `fee_categories_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `fee_categories_tenant_code_uq` UNIQUE(`tenant_id`,`code`)
);
CREATE TABLE `fee_components` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`fee_structure_id` char(36) NOT NULL,
	`fee_category_id` char(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`amount` decimal(14,2) NOT NULL,
	`frequency` enum('ONE_TIME','MONTHLY','QUARTERLY','HALF_YEARLY','ANNUAL','CUSTOM') NOT NULL,
	`due_rule` json NOT NULL,
	`display_order` int NOT NULL DEFAULT 0,
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `fee_components_id` PRIMARY KEY(`id`),
	CONSTRAINT `fee_components_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `fee_components_amount_chk` CHECK(`fee_components`.`amount` > 0)
);
CREATE TABLE `fee_demands` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`demand_number` varchar(32) NOT NULL,
	`student_id` char(36) NOT NULL,
	`enrollment_id` char(36) NOT NULL,
	`academic_year_id` char(36) NOT NULL,
	`student_fee_assignment_id` char(36) NOT NULL,
	`fee_component_id` char(36) NOT NULL,
	`fee_category_id` char(36) NOT NULL,
	`period_key` varchar(16) NOT NULL,
	`period_label` varchar(80) NOT NULL,
	`description` varchar(200) NOT NULL,
	`currency` char(3) NOT NULL,
	`original_amount` decimal(14,2) NOT NULL,
	`discount_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
	`concession_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
	`waiver_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
	`late_fee_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
	`final_amount` decimal(14,2) NOT NULL,
	`paid_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
	`written_off_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
	`due_date` date NOT NULL,
	`status` enum('DRAFT','ISSUED','PARTIALLY_PAID','PAID','OVERDUE','CANCELLED','WRITTEN_OFF','WAIVED') NOT NULL DEFAULT 'DRAFT',
	`issued_at` datetime(3),
	`issued_by` char(36),
	`settled_at` datetime(3),
	`late_fee_applied_at` datetime(3),
	`cancelled_at` datetime(3),
	`cancelled_by` char(36),
	`cancel_reason` varchar(500),
	`written_off_at` datetime(3),
	`written_off_by` char(36),
	`write_off_reason` varchar(500),
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `fee_demands_id` PRIMARY KEY(`id`),
	CONSTRAINT `fee_demands_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `fee_demands_tenant_id_student_uq` UNIQUE(`tenant_id`,`id`,`student_id`),
	CONSTRAINT `fee_demands_tenant_number_uq` UNIQUE(`tenant_id`,`demand_number`),
	CONSTRAINT `fee_demands_slot_uq` UNIQUE(`tenant_id`,`student_fee_assignment_id`,`fee_component_id`,`period_key`),
	CONSTRAINT `fee_demands_amounts_chk` CHECK(`fee_demands`.`original_amount` >= 0 AND `fee_demands`.`discount_amount` >= 0 AND `fee_demands`.`concession_amount` >= 0 AND `fee_demands`.`waiver_amount` >= 0 AND `fee_demands`.`late_fee_amount` >= 0 AND `fee_demands`.`paid_amount` >= 0 AND `fee_demands`.`written_off_amount` >= 0),
	CONSTRAINT `fee_demands_final_chk` CHECK(`fee_demands`.`final_amount` = `fee_demands`.`original_amount` - `fee_demands`.`discount_amount` - `fee_demands`.`concession_amount` - `fee_demands`.`waiver_amount` + `fee_demands`.`late_fee_amount`),
	CONSTRAINT `fee_demands_balance_chk` CHECK(`fee_demands`.`final_amount` >= 0 AND `fee_demands`.`paid_amount` + `fee_demands`.`written_off_amount` <= `fee_demands`.`final_amount`)
);
CREATE TABLE `receipts` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`payment_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`receipt_number` varchar(32) NOT NULL,
	`status` enum('ISSUED','VOID') NOT NULL DEFAULT 'ISSUED',
	`amount` decimal(14,2) NOT NULL,
	`currency` char(3) NOT NULL,
	`issued_at` datetime(3) NOT NULL,
	`issued_by` char(36),
	`voided_at` datetime(3),
	`voided_by` char(36),
	`void_reason` varchar(500),
	`active_key` varchar(36) GENERATED ALWAYS AS ((IF(`status` = 'ISSUED', `payment_id`, NULL))) VIRTUAL,
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `receipts_id` PRIMARY KEY(`id`),
	CONSTRAINT `receipts_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `receipts_tenant_number_uq` UNIQUE(`tenant_id`,`receipt_number`),
	CONSTRAINT `receipts_active_uq` UNIQUE(`active_key`)
);
CREATE TABLE `fee_refunds` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`refund_number` varchar(32) NOT NULL,
	`payment_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`amount` decimal(14,2) NOT NULL,
	`currency` char(3) NOT NULL,
	`reason` varchar(500) NOT NULL,
	`status` enum('REQUESTED','APPROVED','PROCESSING','COMPLETED','FAILED','CANCELLED') NOT NULL DEFAULT 'REQUESTED',
	`provider_reference` varchar(128),
	`from_unallocated` decimal(14,2),
	`requested_on` date NOT NULL,
	`requested_by` char(36),
	`requested_at` datetime(3) NOT NULL,
	`approved_by` char(36),
	`approved_at` datetime(3),
	`processing_at` datetime(3),
	`processing_by` char(36),
	`completed_at` datetime(3),
	`completed_by` char(36),
	`failed_at` datetime(3),
	`failed_reason` varchar(500),
	`cancelled_at` datetime(3),
	`cancelled_by` char(36),
	`cancel_reason` varchar(500),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `fee_refunds_id` PRIMARY KEY(`id`),
	CONSTRAINT `fee_refunds_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `fee_refunds_tenant_number_uq` UNIQUE(`tenant_id`,`refund_number`),
	CONSTRAINT `fee_refunds_amount_chk` CHECK(`fee_refunds`.`amount` > 0)
);
CREATE TABLE `fee_settings` (
	`tenant_id` char(36) NOT NULL,
	`currency` char(3) NOT NULL,
	`late_fee_enabled` boolean NOT NULL DEFAULT false,
	`late_fee_type` enum('FIXED','PERCENT','PER_DAY') NOT NULL DEFAULT 'FIXED',
	`late_fee_value` decimal(14,2) NOT NULL DEFAULT '0.00',
	`late_fee_grace_days` int NOT NULL DEFAULT 0,
	`late_fee_cap` decimal(14,2),
	`version` int NOT NULL DEFAULT 1,
	`updated_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `fee_settings_tenant_id` PRIMARY KEY(`tenant_id`),
	CONSTRAINT `fee_settings_late_value_chk` CHECK(`fee_settings`.`late_fee_value` >= 0)
);
CREATE TABLE `fee_structures` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(120) NOT NULL,
	`description` varchar(500),
	`version_no` int NOT NULL,
	`academic_year_id` char(36) NOT NULL,
	`academic_class_id` char(36),
	`currency` char(3) NOT NULL,
	`status` enum('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
	`effective_from` date,
	`effective_to` date,
	`copied_from_id` char(36),
	`superseded_by_id` char(36),
	`published_key` varchar(160) GENERATED ALWAYS AS ((IF(`status` = 'PUBLISHED', CONCAT(`tenant_id`, ':', `academic_year_id`, ':', IFNULL(`academic_class_id`, 'ALL'), ':', `code`), NULL))) VIRTUAL,
	`published_at` datetime(3),
	`published_by` char(36),
	`archived_at` datetime(3),
	`archived_by` char(36),
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `fee_structures_id` PRIMARY KEY(`id`),
	CONSTRAINT `fee_structures_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `fee_structures_tenant_id_year_uq` UNIQUE(`tenant_id`,`id`,`academic_year_id`),
	CONSTRAINT `fee_structures_code_version_uq` UNIQUE(`tenant_id`,`code`,`version_no`),
	CONSTRAINT `fee_structures_published_uq` UNIQUE(`published_key`)
);
CREATE TABLE `payment_allocations` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`payment_id` char(36) NOT NULL,
	`fee_demand_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`currency` char(3) NOT NULL,
	`allocated_amount` decimal(14,2) NOT NULL,
	`reversed_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
	`status` enum('ACTIVE','PARTIALLY_REVERSED','REVERSED') NOT NULL DEFAULT 'ACTIVE',
	`allocated_by` char(36),
	`reversed_at` datetime(3),
	`reversed_by` char(36),
	`reversal_reason` varchar(500),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `payment_allocations_id` PRIMARY KEY(`id`),
	CONSTRAINT `payment_allocations_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `payment_allocations_amount_chk` CHECK(`payment_allocations`.`allocated_amount` > 0),
	CONSTRAINT `payment_allocations_reversed_chk` CHECK(`payment_allocations`.`reversed_amount` >= 0 AND `payment_allocations`.`reversed_amount` <= `payment_allocations`.`allocated_amount`)
);
CREATE TABLE `refund_allocations` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`refund_id` char(36) NOT NULL,
	`payment_allocation_id` char(36) NOT NULL,
	`amount` decimal(14,2) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `refund_allocations_id` PRIMARY KEY(`id`),
	CONSTRAINT `refund_allocations_amount_chk` CHECK(`refund_allocations`.`amount` > 0)
);
CREATE TABLE `school_payments` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`payment_number` varchar(32) NOT NULL,
	`student_id` char(36) NOT NULL,
	`payer_type` enum('STUDENT','GUARDIAN','OTHER') NOT NULL DEFAULT 'GUARDIAN',
	`payer_name` varchar(150),
	`payer_reference` varchar(100),
	`amount` decimal(14,2) NOT NULL,
	`currency` char(3) NOT NULL,
	`method` enum('CASH','BANK_TRANSFER','CHEQUE','CARD','UPI','ONLINE_GATEWAY','OTHER') NOT NULL,
	`status` enum('PENDING','RECEIVED','VERIFIED','FAILED','CANCELLED','REFUNDED','PARTIALLY_REFUNDED') NOT NULL DEFAULT 'PENDING',
	`provider` varchar(64),
	`provider_reference` varchar(128),
	`idempotency_key` varchar(128),
	`notes` varchar(500),
	`received_on` date NOT NULL,
	`received_at` datetime(3),
	`verified_at` datetime(3),
	`verified_by` char(36),
	`failed_reason` varchar(500),
	`cancelled_at` datetime(3),
	`cancelled_by` char(36),
	`cancel_reason` varchar(500),
	`allocated_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
	`refunded_amount` decimal(14,2) NOT NULL DEFAULT '0.00',
	`version` int NOT NULL DEFAULT 1,
	`recorded_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `school_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `school_payments_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `school_payments_tenant_id_student_uq` UNIQUE(`tenant_id`,`id`,`student_id`),
	CONSTRAINT `school_payments_tenant_number_uq` UNIQUE(`tenant_id`,`payment_number`),
	CONSTRAINT `school_payments_idempotency_uq` UNIQUE(`tenant_id`,`idempotency_key`),
	CONSTRAINT `school_payments_provider_ref_uq` UNIQUE(`tenant_id`,`provider_reference`),
	CONSTRAINT `school_payments_amount_chk` CHECK(`school_payments`.`amount` > 0),
	CONSTRAINT `school_payments_balance_chk` CHECK(`school_payments`.`allocated_amount` >= 0 AND `school_payments`.`refunded_amount` >= 0 AND `school_payments`.`allocated_amount` + `school_payments`.`refunded_amount` <= `school_payments`.`amount`)
);
CREATE TABLE `student_fee_assignments` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`enrollment_id` char(36) NOT NULL,
	`academic_year_id` char(36) NOT NULL,
	`fee_structure_id` char(36) NOT NULL,
	`structure_code` varchar(32) NOT NULL,
	`status` enum('ACTIVE','CANCELLED') NOT NULL DEFAULT 'ACTIVE',
	`discount_percent` decimal(5,2) NOT NULL DEFAULT '0.00',
	`discount_reason` varchar(500),
	`notes` varchar(500),
	`assigned_at` datetime(3) NOT NULL,
	`assigned_by` char(36),
	`cancelled_at` datetime(3),
	`cancelled_by` char(36),
	`cancel_reason` varchar(500),
	`active_key` varchar(80) GENERATED ALWAYS AS ((IF(`status` = 'ACTIVE', CONCAT(`enrollment_id`, ':', `structure_code`), NULL))) VIRTUAL,
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `student_fee_assignments_id` PRIMARY KEY(`id`),
	CONSTRAINT `student_fee_assignments_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `student_fee_assignments_tenant_id_student_uq` UNIQUE(`tenant_id`,`id`,`student_id`),
	CONSTRAINT `student_fee_assignments_active_uq` UNIQUE(`active_key`),
	CONSTRAINT `student_fee_assignments_discount_chk` CHECK(`student_fee_assignments`.`discount_percent` >= 0 AND `student_fee_assignments`.`discount_percent` <= 100)
);
ALTER TABLE `enrollments` ADD CONSTRAINT `enrollments_tenant_id_student_year_uq` UNIQUE(`tenant_id`,`id`,`student_id`,`academic_year_id`);
ALTER TABLE `fee_adjustments` ADD CONSTRAINT `fee_adjustments_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_adjustments` ADD CONSTRAINT `fee_adjustments_demand_fk` FOREIGN KEY (`tenant_id`,`fee_demand_id`,`student_id`) REFERENCES `fee_demands`(`tenant_id`,`id`,`student_id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_categories` ADD CONSTRAINT `fee_categories_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_components` ADD CONSTRAINT `fee_components_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_components` ADD CONSTRAINT `fee_components_structure_fk` FOREIGN KEY (`tenant_id`,`fee_structure_id`) REFERENCES `fee_structures`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_components` ADD CONSTRAINT `fee_components_category_fk` FOREIGN KEY (`tenant_id`,`fee_category_id`) REFERENCES `fee_categories`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_demands` ADD CONSTRAINT `fee_demands_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_demands` ADD CONSTRAINT `fee_demands_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_demands` ADD CONSTRAINT `fee_demands_enrollment_fk` FOREIGN KEY (`tenant_id`,`enrollment_id`) REFERENCES `enrollments`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_demands` ADD CONSTRAINT `fee_demands_year_fk` FOREIGN KEY (`tenant_id`,`academic_year_id`) REFERENCES `academic_years`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_demands` ADD CONSTRAINT `fee_demands_assignment_fk` FOREIGN KEY (`tenant_id`,`student_fee_assignment_id`,`student_id`) REFERENCES `student_fee_assignments`(`tenant_id`,`id`,`student_id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_demands` ADD CONSTRAINT `fee_demands_component_fk` FOREIGN KEY (`tenant_id`,`fee_component_id`) REFERENCES `fee_components`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_demands` ADD CONSTRAINT `fee_demands_category_fk` FOREIGN KEY (`tenant_id`,`fee_category_id`) REFERENCES `fee_categories`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `receipts` ADD CONSTRAINT `receipts_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `receipts` ADD CONSTRAINT `receipts_payment_fk` FOREIGN KEY (`tenant_id`,`payment_id`,`student_id`) REFERENCES `school_payments`(`tenant_id`,`id`,`student_id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_refunds` ADD CONSTRAINT `fee_refunds_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_refunds` ADD CONSTRAINT `fee_refunds_payment_fk` FOREIGN KEY (`tenant_id`,`payment_id`,`student_id`) REFERENCES `school_payments`(`tenant_id`,`id`,`student_id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_settings` ADD CONSTRAINT `fee_settings_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_structures` ADD CONSTRAINT `fee_structures_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_structures` ADD CONSTRAINT `fee_structures_year_fk` FOREIGN KEY (`tenant_id`,`academic_year_id`) REFERENCES `academic_years`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_structures` ADD CONSTRAINT `fee_structures_class_fk` FOREIGN KEY (`tenant_id`,`academic_class_id`) REFERENCES `academic_classes`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_structures` ADD CONSTRAINT `fee_structures_copied_from_fk` FOREIGN KEY (`tenant_id`,`copied_from_id`) REFERENCES `fee_structures`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `fee_structures` ADD CONSTRAINT `fee_structures_superseded_by_fk` FOREIGN KEY (`tenant_id`,`superseded_by_id`) REFERENCES `fee_structures`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_payment_fk` FOREIGN KEY (`tenant_id`,`payment_id`,`student_id`) REFERENCES `school_payments`(`tenant_id`,`id`,`student_id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_demand_fk` FOREIGN KEY (`tenant_id`,`fee_demand_id`,`student_id`) REFERENCES `fee_demands`(`tenant_id`,`id`,`student_id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `refund_allocations` ADD CONSTRAINT `refund_allocations_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `refund_allocations` ADD CONSTRAINT `refund_allocations_refund_fk` FOREIGN KEY (`tenant_id`,`refund_id`) REFERENCES `fee_refunds`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `refund_allocations` ADD CONSTRAINT `refund_allocations_allocation_fk` FOREIGN KEY (`tenant_id`,`payment_allocation_id`) REFERENCES `payment_allocations`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `school_payments` ADD CONSTRAINT `school_payments_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `school_payments` ADD CONSTRAINT `school_payments_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `student_fee_assignments` ADD CONSTRAINT `student_fee_assignments_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `student_fee_assignments` ADD CONSTRAINT `student_fee_assignments_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `student_fee_assignments` ADD CONSTRAINT `student_fee_assignments_enrollment_fk` FOREIGN KEY (`tenant_id`,`enrollment_id`,`student_id`,`academic_year_id`) REFERENCES `enrollments`(`tenant_id`,`id`,`student_id`,`academic_year_id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `student_fee_assignments` ADD CONSTRAINT `student_fee_assignments_structure_fk` FOREIGN KEY (`tenant_id`,`fee_structure_id`,`academic_year_id`) REFERENCES `fee_structures`(`tenant_id`,`id`,`academic_year_id`) ON DELETE no action ON UPDATE no action;
CREATE INDEX `fee_adjustments_demand_idx` ON `fee_adjustments` (`tenant_id`,`fee_demand_id`);
CREATE INDEX `fee_adjustments_student_idx` ON `fee_adjustments` (`tenant_id`,`student_id`);
CREATE INDEX `fee_adjustments_status_idx` ON `fee_adjustments` (`tenant_id`,`status`,`type`);
CREATE INDEX `fee_adjustments_requested_idx` ON `fee_adjustments` (`tenant_id`,`requested_on`);
CREATE INDEX `fee_categories_tenant_status_idx` ON `fee_categories` (`tenant_id`,`status`);
CREATE INDEX `fee_components_structure_idx` ON `fee_components` (`tenant_id`,`fee_structure_id`,`display_order`);
CREATE INDEX `fee_components_category_idx` ON `fee_components` (`tenant_id`,`fee_category_id`);
CREATE INDEX `fee_demands_student_status_idx` ON `fee_demands` (`tenant_id`,`student_id`,`status`);
CREATE INDEX `fee_demands_due_idx` ON `fee_demands` (`tenant_id`,`due_date`,`status`);
CREATE INDEX `fee_demands_year_idx` ON `fee_demands` (`tenant_id`,`academic_year_id`,`status`);
CREATE INDEX `fee_demands_assignment_idx` ON `fee_demands` (`tenant_id`,`student_fee_assignment_id`);
CREATE INDEX `fee_demands_category_idx` ON `fee_demands` (`tenant_id`,`fee_category_id`);
CREATE INDEX `receipts_payment_idx` ON `receipts` (`tenant_id`,`payment_id`);
CREATE INDEX `receipts_student_idx` ON `receipts` (`tenant_id`,`student_id`);
CREATE INDEX `fee_refunds_payment_idx` ON `fee_refunds` (`tenant_id`,`payment_id`,`status`);
CREATE INDEX `fee_refunds_student_idx` ON `fee_refunds` (`tenant_id`,`student_id`);
CREATE INDEX `fee_refunds_status_idx` ON `fee_refunds` (`tenant_id`,`status`);
CREATE INDEX `fee_refunds_requested_idx` ON `fee_refunds` (`tenant_id`,`requested_on`);
CREATE INDEX `fee_structures_year_status_idx` ON `fee_structures` (`tenant_id`,`academic_year_id`,`status`);
CREATE INDEX `payment_allocations_payment_idx` ON `payment_allocations` (`tenant_id`,`payment_id`);
CREATE INDEX `payment_allocations_demand_idx` ON `payment_allocations` (`tenant_id`,`fee_demand_id`);
CREATE INDEX `refund_allocations_refund_idx` ON `refund_allocations` (`tenant_id`,`refund_id`);
CREATE INDEX `refund_allocations_allocation_idx` ON `refund_allocations` (`tenant_id`,`payment_allocation_id`);
CREATE INDEX `school_payments_student_idx` ON `school_payments` (`tenant_id`,`student_id`,`status`);
CREATE INDEX `school_payments_status_idx` ON `school_payments` (`tenant_id`,`status`);
CREATE INDEX `school_payments_received_idx` ON `school_payments` (`tenant_id`,`received_on`);
CREATE INDEX `student_fee_assignments_student_idx` ON `student_fee_assignments` (`tenant_id`,`student_id`);
CREATE INDEX `student_fee_assignments_enrollment_idx` ON `student_fee_assignments` (`tenant_id`,`enrollment_id`);
CREATE INDEX `student_fee_assignments_structure_idx` ON `student_fee_assignments` (`tenant_id`,`fee_structure_id`,`status`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('1f77440c0f11b70342f13d8e7cce1cde92546bb7b631334d1cd5a7b40833d16b', 1790741992625);

-- ===== 0007_parents =====
ALTER TABLE `guardians` ADD `preferred_channel` enum('EMAIL','SMS','WHATSAPP','PHONE');
ALTER TABLE `guardians` ADD `notify_email` boolean DEFAULT true NOT NULL;
ALTER TABLE `guardians` ADD `notify_sms` boolean DEFAULT true NOT NULL;
ALTER TABLE `guardians` ADD `notify_whatsapp` boolean DEFAULT false NOT NULL;
ALTER TABLE `guardians` ADD `preferred_language` varchar(16);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('972e0f8c0920e864a2244f845428daafd4306ef63c69424795d5d67703f40bd2', 1790828392625);

-- ===== 0008_school_setup =====
CREATE TABLE `tenant_profiles` (
	`tenant_id` char(36) NOT NULL,
	`affiliation_board` varchar(64),
	`affiliation_number` varchar(64),
	`school_code` varchar(64),
	`established_year` smallint,
	`medium_of_instruction` varchar(100),
	`motto` varchar(200),
	`about` text,
	`secondary_phone` varchar(32),
	`landline` varchar(32),
	`reception_phone` varchar(32),
	`alternate_email` varchar(254),
	`contact_person_name` varchar(200),
	`contact_person_role` varchar(100),
	`document_footer` varchar(500),
	`updated_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenant_profiles_tenant_id` PRIMARY KEY(`tenant_id`),
	CONSTRAINT `tenant_profiles_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`)
);
CREATE TABLE `files` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`purpose` enum('LOGO','BANNER','DOCUMENT_HEADER') NOT NULL,
	`original_name` varchar(255) NOT NULL,
	`mime_type` varchar(100) NOT NULL,
	`size_bytes` int NOT NULL,
	`checksum_sha256` char(64) NOT NULL,
	`storage_driver` varchar(16) NOT NULL,
	`storage_key` varchar(255) NOT NULL,
	`uploaded_by` char(36),
	`superseded_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `files_id` PRIMARY KEY(`id`),
	CONSTRAINT `files_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`)
);
CREATE INDEX `files_tenant_purpose_idx` ON `files` (`tenant_id`,`purpose`,`created_at`);
CREATE TABLE `tenant_bank_accounts` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`label` varchar(100),
	`account_holder` varchar(200) NOT NULL,
	`bank_name` varchar(200) NOT NULL,
	`branch_name` varchar(200),
	`account_number_enc` text NOT NULL,
	`account_last4` char(4) NOT NULL,
	`fingerprint` char(64) NOT NULL,
	`ifsc` varchar(11) NOT NULL,
	`account_type` enum('SAVINGS','CURRENT','OTHER') NOT NULL DEFAULT 'CURRENT',
	`upi_id` varchar(100),
	`is_default` boolean NOT NULL DEFAULT false,
	`archived_at` datetime(3),
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`updated_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenant_bank_accounts_id` PRIMARY KEY(`id`),
	CONSTRAINT `tenant_bank_accounts_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`)
);
CREATE INDEX `tenant_bank_accounts_tenant_idx` ON `tenant_bank_accounts` (`tenant_id`,`archived_at`);
CREATE TABLE `tenant_registrations` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`type_code` varchar(32) NOT NULL,
	`value` varchar(200) NOT NULL,
	`issued_on` date,
	`valid_until` date,
	`authority` varchar(200),
	`updated_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenant_registrations_id` PRIMARY KEY(`id`),
	CONSTRAINT `tenant_registrations_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `tenant_registrations_type_uq` UNIQUE(`tenant_id`,`type_code`)
);
ALTER TABLE `tenant_settings` ADD `brand_secondary_color` varchar(9);
ALTER TABLE `tenant_settings` ADD `brand_accent_color` varchar(9);
ALTER TABLE `tenant_settings` ADD `banner_file_id` char(36);
ALTER TABLE `tenant_settings` ADD `document_header_file_id` char(36);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('9505b14c21f6fd4d42d3b358f71c8ce2fcdbe7757b6beee75e90c13bc46fa024', 1790914792625);

-- ===== 0009_student_documents =====
ALTER TABLE `files` MODIFY COLUMN `purpose` enum('LOGO','BANNER','DOCUMENT_HEADER','STUDENT_PHOTO','STUDENT_DOCUMENT') NOT NULL;
CREATE TABLE `student_document_types` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(100) NOT NULL,
	`is_required` boolean NOT NULL DEFAULT false,
	`has_expiry` boolean NOT NULL DEFAULT false,
	`allow_multiple` boolean NOT NULL DEFAULT false,
	`is_active` boolean NOT NULL DEFAULT true,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `student_document_types_id` PRIMARY KEY(`id`),
	CONSTRAINT `student_document_types_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `student_document_types_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `student_document_types_tenant_code_uq` UNIQUE(`tenant_id`,`code`)
);
CREATE TABLE `student_documents` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`type_id` char(36) NOT NULL,
	`file_id` char(36) NOT NULL,
	`expires_on` date,
	`notes` varchar(500),
	`replaced_at` datetime(3),
	`uploaded_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `student_documents_id` PRIMARY KEY(`id`),
	CONSTRAINT `student_documents_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `student_documents_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`),
	CONSTRAINT `student_documents_type_fk` FOREIGN KEY (`tenant_id`,`type_id`) REFERENCES `student_document_types`(`tenant_id`,`id`)
);
CREATE INDEX `student_documents_student_idx` ON `student_documents` (`tenant_id`,`student_id`,`replaced_at`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('1c3390e1e967b93714a7826748546146a584fc6751967bbfc7113d6bb0e07894', 1791001192625);

-- ===== 0010_class_teachers =====
CREATE TABLE `section_class_teachers` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`section_id` char(36) NOT NULL,
	`teacher_id` char(36) NOT NULL,
	`status` enum('ACTIVE','ENDED') NOT NULL DEFAULT 'ACTIVE',
	`start_date` date NOT NULL,
	`end_date` date,
	`reason` varchar(500),
	`open_key` varchar(36) GENERATED ALWAYS AS ((IF(`status` = 'ACTIVE', `section_id`, NULL))) VIRTUAL,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `section_class_teachers_id` PRIMARY KEY(`id`),
	CONSTRAINT `section_class_teachers_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `section_class_teachers_section_fk` FOREIGN KEY (`tenant_id`,`section_id`) REFERENCES `academic_sections`(`tenant_id`,`id`),
	CONSTRAINT `section_class_teachers_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`),
	CONSTRAINT `section_class_teachers_open_uq` UNIQUE(`tenant_id`,`open_key`)
);
CREATE INDEX `section_class_teachers_teacher_idx` ON `section_class_teachers` (`tenant_id`,`teacher_id`,`status`);
CREATE INDEX `section_class_teachers_section_idx` ON `section_class_teachers` (`tenant_id`,`section_id`,`status`);
-- Teacher logins now see only the sections they are assigned to (derived from teaching
-- assignments and class teacher). Existing Teacher-role assignments that were school-wide
-- are narrowed; give a teacher school-wide access by assigning another role.
UPDATE `role_assignments` ra
JOIN `roles` r ON r.`id` = ra.`role_id`
SET ra.`scope_type` = 'ASSIGNED_SECTION', ra.`scope_ref` = NULL
WHERE r.`code` = 'TEACHER' AND ra.`scope_type` = 'ALL_TENANT';
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('49c28c8ebe6d50d76b827822a23af662a2d3e463192da98e8c0854c07954ca8d', 1791002192625);

-- ===== 0011_staff_documents =====
ALTER TABLE `files` MODIFY COLUMN `purpose` enum('LOGO','BANNER','DOCUMENT_HEADER','STUDENT_PHOTO','STUDENT_DOCUMENT','STAFF_PHOTO','STAFF_DOCUMENT') NOT NULL;
CREATE TABLE `staff_document_types` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(100) NOT NULL,
	`is_required` boolean NOT NULL DEFAULT false,
	`has_expiry` boolean NOT NULL DEFAULT false,
	`allow_multiple` boolean NOT NULL DEFAULT false,
	`is_active` boolean NOT NULL DEFAULT true,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `staff_document_types_id` PRIMARY KEY(`id`),
	CONSTRAINT `staff_document_types_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `staff_document_types_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `staff_document_types_tenant_code_uq` UNIQUE(`tenant_id`,`code`)
);
CREATE TABLE `staff_documents` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`teacher_id` char(36) NOT NULL,
	`type_id` char(36) NOT NULL,
	`file_id` char(36) NOT NULL,
	`expires_on` date,
	`notes` varchar(500),
	`replaced_at` datetime(3),
	`uploaded_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `staff_documents_id` PRIMARY KEY(`id`),
	CONSTRAINT `staff_documents_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `staff_documents_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`),
	CONSTRAINT `staff_documents_type_fk` FOREIGN KEY (`tenant_id`,`type_id`) REFERENCES `staff_document_types`(`tenant_id`,`id`)
);
CREATE INDEX `staff_documents_teacher_idx` ON `staff_documents` (`tenant_id`,`teacher_id`,`replaced_at`);
ALTER TABLE `teachers` ADD COLUMN `photo_file_id` char(36);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('16dcd9e7581c5f7cc25f1a035f0756149324f9d70ae09c0633d4dc0e3407f7d3', 1791003192625);

-- ===== 0012_leave_and_staff_attendance =====
CREATE TABLE `leave_types` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(100) NOT NULL,
	`annual_quota` int,
	`is_paid` boolean NOT NULL DEFAULT true,
	`is_active` boolean NOT NULL DEFAULT true,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `leave_types_id` PRIMARY KEY(`id`),
	CONSTRAINT `leave_types_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `leave_types_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `leave_types_tenant_code_uq` UNIQUE(`tenant_id`,`code`)
);
CREATE TABLE `leave_requests` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`teacher_id` char(36) NOT NULL,
	`leave_type_id` char(36) NOT NULL,
	`start_date` date NOT NULL,
	`end_date` date NOT NULL,
	`days` int NOT NULL,
	`reason` varchar(500),
	`status` enum('PENDING','APPROVED','REJECTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
	`decided_by` char(36),
	`decided_at` datetime(3),
	`decision_note` varchar(500),
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `leave_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `leave_requests_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `leave_requests_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `leave_requests_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`),
	CONSTRAINT `leave_requests_type_fk` FOREIGN KEY (`tenant_id`,`leave_type_id`) REFERENCES `leave_types`(`tenant_id`,`id`)
);
CREATE INDEX `leave_requests_teacher_idx` ON `leave_requests` (`tenant_id`,`teacher_id`,`start_date`);
CREATE INDEX `leave_requests_status_idx` ON `leave_requests` (`tenant_id`,`status`,`start_date`);
CREATE TABLE `staff_attendance` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`teacher_id` char(36) NOT NULL,
	`attendance_date` date NOT NULL,
	`status` enum('PRESENT','ABSENT','LEAVE','LATE') NOT NULL,
	`note` varchar(255),
	`marked_by` char(36),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `staff_attendance_id` PRIMARY KEY(`id`),
	CONSTRAINT `staff_attendance_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `staff_attendance_day_uq` UNIQUE(`tenant_id`,`teacher_id`,`attendance_date`),
	CONSTRAINT `staff_attendance_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`)
);
CREATE INDEX `staff_attendance_date_idx` ON `staff_attendance` (`tenant_id`,`attendance_date`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('b6123eb912330dad6a9a404e31dadd97ff20f8a4e9cad8cc3281cf62d77e1bcc', 1791004192625);

-- ===== 0013_staff_retired =====
ALTER TABLE `teachers` MODIFY COLUMN `status` enum('PROSPECTIVE','ONBOARDING','ACTIVE','ON_LEAVE','INACTIVE','RESIGNED','TERMINATED','RETIRED','ARCHIVED') NOT NULL DEFAULT 'ACTIVE';
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('66db99c4748be723668474f856100af40b48dd2ba9a745a98dbbc76e1fe6ad99', 1791005192625);

-- ===== 0014_staff_lookups_and_fields =====
CREATE TABLE `staff_lookups` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`kind` enum('DEPARTMENT','DESIGNATION') NOT NULL,
	`name` varchar(100) NOT NULL,
	`is_active` boolean NOT NULL DEFAULT true,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `staff_lookups_id` PRIMARY KEY(`id`),
	CONSTRAINT `staff_lookups_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `staff_lookups_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `staff_lookups_tenant_kind_name_uq` UNIQUE(`tenant_id`,`kind`,`name`)
);
ALTER TABLE `teachers` ADD COLUMN `emergency_contact_name` varchar(150);
ALTER TABLE `teachers` ADD COLUMN `emergency_contact_phone` varchar(32);
ALTER TABLE `teachers` ADD COLUMN `emergency_contact_relation` varchar(50);
ALTER TABLE `teachers` ADD COLUMN `id_number_enc` varchar(512);
ALTER TABLE `teachers` ADD COLUMN `id_number_last4` varchar(8);
ALTER TABLE `teachers` ADD COLUMN `reporting_manager_id` char(36);
ALTER TABLE `teachers` ADD CONSTRAINT `teachers_manager_fk` FOREIGN KEY (`tenant_id`,`reporting_manager_id`) REFERENCES `teachers`(`tenant_id`,`id`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('80f34b9b7b36ba098d2ea1449e8c5776e6ec8ae543d452d8b5640104a1a89c3c', 1791006192625);

-- ===== 0015_student_fields =====
CREATE TABLE `student_houses` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`name` varchar(64) NOT NULL,
	`is_active` boolean NOT NULL DEFAULT true,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `student_houses_id` PRIMARY KEY(`id`),
	CONSTRAINT `student_houses_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `student_houses_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `student_houses_tenant_name_uq` UNIQUE(`tenant_id`,`name`)
);
CREATE TABLE `student_settings` (
	`tenant_id` char(36) NOT NULL,
	`admission_number_mode` enum('AUTO','MANUAL') NOT NULL DEFAULT 'AUTO',
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `student_settings_tenant_id` PRIMARY KEY(`tenant_id`),
	CONSTRAINT `student_settings_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`)
);
ALTER TABLE `students` ADD COLUMN `blood_group` enum('A+','A-','B+','B-','AB+','AB-','O+','O-');
ALTER TABLE `students` ADD COLUMN `government_id_enc` varchar(512);
ALTER TABLE `students` ADD COLUMN `government_id_last4` varchar(8);
ALTER TABLE `students` ADD COLUMN `house_id` char(36);
ALTER TABLE `students` ADD COLUMN `previous_school` varchar(200);
ALTER TABLE `students` ADD COLUMN `category` varchar(64);
ALTER TABLE `students` ADD COLUMN `admission_date` date;
ALTER TABLE `students` ADD COLUMN `admission_type` enum('NEW','TRANSFER_IN','RE_ADMISSION') NOT NULL DEFAULT 'NEW';
ALTER TABLE `students` ADD CONSTRAINT `students_house_fk` FOREIGN KEY (`tenant_id`,`house_id`) REFERENCES `student_houses`(`tenant_id`,`id`);
CREATE INDEX `students_tenant_admission_type_idx` ON `students` (`tenant_id`,`admission_type`);
ALTER TABLE `student_guardians` MODIFY COLUMN `relationship_type` enum('PARENT','FATHER','MOTHER','GUARDIAN','GRANDPARENT','SIBLING','OTHER') NOT NULL;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('f3001b7a7dee7f8328d40abb78f1ed4fe765d873f523a542aab16044029b428a', 1791007192625);

-- ===== 0016_student_exits =====
CREATE TABLE `student_exits` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`kind` enum('WITHDRAWN','TRANSFERRED') NOT NULL,
	`exit_date` date NOT NULL,
	`reason` varchar(500) NOT NULL,
	`remarks` varchar(1000),
	`destination_school` varchar(200),
	`document_file_id` char(36),
	`document_name` varchar(255),
	`reinstated_at` datetime(3),
	`recorded_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `student_exits_id` PRIMARY KEY(`id`),
	CONSTRAINT `student_exits_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `student_exits_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`)
);
CREATE INDEX `student_exits_student_idx` ON `student_exits` (`tenant_id`,`student_id`,`created_at`);
CREATE INDEX `student_exits_date_idx` ON `student_exits` (`tenant_id`,`kind`,`exit_date`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('80fbdfc189a033b78f64a5bb35e53c8f29f70d38751bf37683d98737151359e2', 1791008192625);

-- ===== 0017_student_certificates =====
ALTER TABLE `files` MODIFY COLUMN `purpose` enum('LOGO','BANNER','DOCUMENT_HEADER','STUDENT_PHOTO','STUDENT_DOCUMENT','STAFF_PHOTO','STAFF_DOCUMENT','STUDENT_CERTIFICATE') NOT NULL;
CREATE TABLE `student_document_templates` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`kind` enum('BONAFIDE','TRANSFER_CERTIFICATE','CHARACTER_CERTIFICATE','ID_CARD') NOT NULL,
	`version` int NOT NULL,
	`title` varchar(150) NOT NULL,
	`body` text NOT NULL,
	`is_current` boolean NOT NULL DEFAULT true,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `student_document_templates_id` PRIMARY KEY(`id`),
	CONSTRAINT `student_doc_templates_version_uq` UNIQUE(`tenant_id`,`kind`,`version`),
	CONSTRAINT `student_document_templates_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`)
);
CREATE INDEX `student_doc_templates_current_idx` ON `student_document_templates` (`tenant_id`,`kind`,`is_current`);
CREATE TABLE `issued_documents` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`kind` enum('BONAFIDE','TRANSFER_CERTIFICATE','CHARACTER_CERTIFICATE','ID_CARD') NOT NULL,
	`serial_number` varchar(32) NOT NULL,
	`template_id` char(36) NOT NULL,
	`template_version` int NOT NULL,
	`snapshot` json NOT NULL,
	`file_id` char(36) NOT NULL,
	`is_duplicate` boolean NOT NULL DEFAULT false,
	`remarks` varchar(500),
	`issued_by` char(36),
	`issued_at` datetime(3) NOT NULL,
	`voided_at` datetime(3),
	`voided_by` char(36),
	`void_reason` varchar(500),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `issued_documents_id` PRIMARY KEY(`id`),
	CONSTRAINT `issued_documents_serial_uq` UNIQUE(`tenant_id`,`serial_number`),
	CONSTRAINT `issued_documents_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `issued_documents_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`)
);
CREATE INDEX `issued_documents_student_idx` ON `issued_documents` (`tenant_id`,`student_id`,`issued_at`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('be8b241b808bb33f1c7221a695975b225f38f9626342b26ef061e5c343cd43b5', 1791009192625);

-- ===== 0018_class_fields =====
ALTER TABLE `academic_classes` ADD `phase` enum('EARLY_YEARS','PRIMARY','SECONDARY','SENIOR');
ALTER TABLE `academic_classes` ADD `language_of_instruction` varchar(64);
ALTER TABLE `academic_classes` ADD `promotes_to_class_id` char(36);
ALTER TABLE `academic_sections` ADD `room` varchar(50);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('4faab1e9f3decc7d75bef74fecd2772783c780372d4d5b2e1f7a3046dada0429', 1791010192625);

-- ===== 0019_payment_proofs =====
ALTER TABLE `files` MODIFY COLUMN `purpose` enum('LOGO','BANNER','DOCUMENT_HEADER','STUDENT_PHOTO','STUDENT_DOCUMENT','STAFF_PHOTO','STAFF_DOCUMENT','STUDENT_CERTIFICATE','PAYMENT_PROOF') NOT NULL;
CREATE TABLE `payment_proofs` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`payment_id` char(36) NOT NULL,
	`file_id` char(36) NOT NULL,
	`file_name` varchar(255) NOT NULL,
	`uploaded_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `payment_proofs_id` PRIMARY KEY(`id`),
	CONSTRAINT `payment_proofs_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `payment_proofs_payment_fk` FOREIGN KEY (`tenant_id`,`payment_id`) REFERENCES `school_payments`(`tenant_id`,`id`)
);
CREATE INDEX `payment_proofs_payment_idx` ON `payment_proofs` (`tenant_id`,`payment_id`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('ddf826abd5e83a2bf5f48b89fabfcd57277757a76ba128e5069a106010c847c6', 1791011192625);

-- ===== 0020_fee_reconciliation_arrears =====
CREATE TABLE `bank_statements` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`file_name` varchar(255) NOT NULL,
	`statement_from` date,
	`statement_to` date,
	`line_count` int NOT NULL DEFAULT 0,
	`duplicate_count` int NOT NULL DEFAULT 0,
	`imported_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `bank_statements_id` PRIMARY KEY(`id`),
	CONSTRAINT `bank_statements_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `bank_statements_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`)
);
CREATE INDEX `bank_statements_created_idx` ON `bank_statements` (`tenant_id`,`created_at`);
CREATE TABLE `bank_statement_lines` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`statement_id` char(36) NOT NULL,
	`line_date` date NOT NULL,
	`description` varchar(300) NOT NULL DEFAULT '',
	`reference` varchar(150),
	`amount` decimal(14,2) NOT NULL,
	`line_hash` char(64) NOT NULL,
	`status` enum('UNMATCHED','SUGGESTED','MATCHED','IGNORED') NOT NULL DEFAULT 'UNMATCHED',
	`match_type` enum('REFERENCE_AMOUNT','AMOUNT','MANUAL','RECORDED'),
	`suggested_payment_id` char(36),
	`payment_id` char(36),
	`note` varchar(500),
	`resolved_by` char(36),
	`resolved_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	CONSTRAINT `bank_statement_lines_id` PRIMARY KEY(`id`),
	CONSTRAINT `bank_lines_hash_uq` UNIQUE(`tenant_id`,`line_hash`),
	CONSTRAINT `bank_lines_payment_uq` UNIQUE(`tenant_id`,`payment_id`),
	CONSTRAINT `bank_lines_amount_chk` CHECK(`amount` > 0),
	CONSTRAINT `bank_statement_lines_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `bank_lines_statement_fk` FOREIGN KEY (`tenant_id`,`statement_id`) REFERENCES `bank_statements`(`tenant_id`,`id`),
	CONSTRAINT `bank_lines_payment_fk` FOREIGN KEY (`tenant_id`,`payment_id`) REFERENCES `school_payments`(`tenant_id`,`id`)
);
CREATE INDEX `bank_lines_statement_idx` ON `bank_statement_lines` (`tenant_id`,`statement_id`,`status`);
CREATE INDEX `bank_lines_status_idx` ON `bank_statement_lines` (`tenant_id`,`status`,`line_date`);
CREATE TABLE `fee_reminders` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`stage` enum('FIRST_REMINDER','SECOND_REMINDER','LETTER_OF_DEMAND','COLLECTIONS_HANDOVER') NOT NULL,
	`outstanding_amount` decimal(14,2) NOT NULL,
	`oldest_due_date` date,
	`days_overdue` int NOT NULL DEFAULT 0,
	`note` varchar(500),
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `fee_reminders_id` PRIMARY KEY(`id`),
	CONSTRAINT `fee_reminders_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `fee_reminders_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`)
);
CREATE INDEX `fee_reminders_student_idx` ON `fee_reminders` (`tenant_id`,`student_id`,`created_at`);
CREATE INDEX `fee_reminders_stage_idx` ON `fee_reminders` (`tenant_id`,`stage`,`created_at`);
CREATE TABLE `fee_payment_plans` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`status` enum('ACTIVE','COMPLETED','BROKEN','CANCELLED') NOT NULL DEFAULT 'ACTIVE',
	`total_amount` decimal(14,2) NOT NULL,
	`start_date` date NOT NULL,
	`note` varchar(500),
	`broken_on` date,
	`closed_reason` varchar(500),
	`active_key` char(36) GENERATED ALWAYS AS ((IF(`status` = 'ACTIVE', `student_id`, NULL))) VIRTUAL,
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	CONSTRAINT `fee_payment_plans_id` PRIMARY KEY(`id`),
	CONSTRAINT `fee_plans_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `fee_plans_active_uq` UNIQUE(`active_key`),
	CONSTRAINT `fee_plans_total_chk` CHECK(`total_amount` > 0),
	CONSTRAINT `fee_payment_plans_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `fee_plans_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`)
);
CREATE INDEX `fee_plans_student_idx` ON `fee_payment_plans` (`tenant_id`,`student_id`,`status`);
CREATE TABLE `fee_plan_instalments` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`plan_id` char(36) NOT NULL,
	`seq` smallint NOT NULL,
	`due_date` date NOT NULL,
	`amount` decimal(14,2) NOT NULL,
	CONSTRAINT `fee_plan_instalments_id` PRIMARY KEY(`id`),
	CONSTRAINT `fee_plan_instalments_seq_uq` UNIQUE(`plan_id`,`seq`),
	CONSTRAINT `fee_plan_instalments_amount_chk` CHECK(`amount` > 0),
	CONSTRAINT `fee_plan_instalments_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `fee_plan_instalments_plan_fk` FOREIGN KEY (`tenant_id`,`plan_id`) REFERENCES `fee_payment_plans`(`tenant_id`,`id`)
);
CREATE INDEX `fee_plan_instalments_due_idx` ON `fee_plan_instalments` (`tenant_id`,`due_date`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('faecadddb4a9ee8858e3bc9dd8dcf09a6b14aa536f36813dce97e63d806d7e1e', 1791012192625);

-- ===== 0021_plan_limits =====
ALTER TABLE `plan_versions` ADD `max_staff_users` int;
ALTER TABLE `plan_versions` ADD `max_students` int;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('4ace218e2a44bbb495b82af8b17c8a2f570ffebebec0f943543f164ffa2408c2', 1791097703902);

-- ===== 0022_subscription_billing =====
CREATE TABLE `billing_sequences` (
	`sequence_key` varchar(64) NOT NULL,
	`last_value` bigint NOT NULL DEFAULT 0,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `billing_sequences_sequence_key` PRIMARY KEY(`sequence_key`)
);
CREATE TABLE `subscription_invoices` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`subscription_id` char(36),
	`invoice_number` varchar(32) NOT NULL,
	`status` enum('OPEN','PAID','VOID') NOT NULL DEFAULT 'OPEN',
	`currency` char(3) NOT NULL,
	`description` varchar(300) NOT NULL,
	`plan_name` varchar(120),
	`period_start` datetime(3),
	`period_end` datetime(3),
	`issued_at` datetime(3) NOT NULL,
	`due_at` datetime(3) NOT NULL,
	`subtotal_minor` bigint NOT NULL,
	`discount_minor` bigint NOT NULL DEFAULT 0,
	`total_minor` bigint NOT NULL,
	`paid_minor` bigint NOT NULL DEFAULT 0,
	`paid_at` datetime(3),
	`voided_at` datetime(3),
	`void_reason` varchar(500),
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `subscription_invoices_id` PRIMARY KEY(`id`),
	CONSTRAINT `subscription_invoices_number_uq` UNIQUE(`invoice_number`)
);
CREATE TABLE `subscription_payments` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`invoice_id` char(36) NOT NULL,
	`receipt_number` varchar(32) NOT NULL,
	`amount_minor` bigint NOT NULL,
	`currency` char(3) NOT NULL,
	`method` enum('CASH','BANK_TRANSFER','CHEQUE','CARD','MOBILE_MONEY','OTHER') NOT NULL,
	`reference` varchar(100),
	`received_at` datetime(3) NOT NULL,
	`status` enum('RECEIVED','REVERSED') NOT NULL DEFAULT 'RECEIVED',
	`notes` varchar(500),
	`reversed_at` datetime(3),
	`reverse_reason` varchar(500),
	`recorded_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `subscription_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `subscription_payments_receipt_uq` UNIQUE(`receipt_number`)
);
ALTER TABLE `subscription_invoices` ADD CONSTRAINT `subscription_invoices_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subscription_invoices` ADD CONSTRAINT `subscription_invoices_subscription_id_subscriptions_id_fk` FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subscription_payments` ADD CONSTRAINT `subscription_payments_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `subscription_payments` ADD CONSTRAINT `subscription_payments_invoice_id_subscription_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `subscription_invoices`(`id`) ON DELETE no action ON UPDATE no action;
CREATE INDEX `subscription_invoices_tenant_idx` ON `subscription_invoices` (`tenant_id`,`issued_at`);
CREATE INDEX `subscription_invoices_subscription_idx` ON `subscription_invoices` (`subscription_id`);
CREATE INDEX `subscription_payments_invoice_idx` ON `subscription_payments` (`invoice_id`);
CREATE INDEX `subscription_payments_tenant_idx` ON `subscription_payments` (`tenant_id`,`received_at`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('37bbd6fc0b9f4a6d156abf70334dc509539e217a60eefdc4af345e491d7da5cf', 1791184103902);

-- ===== 0023_fee_structure_section =====
ALTER TABLE `fee_structures` ADD `academic_section_id` char(36);
CREATE INDEX `fee_structures_section_idx` ON `fee_structures` (`tenant_id`,`academic_section_id`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('50b719f3bcc20c1a670c2d2919b4855d7cf9d83432f29ececbba5e853ba57531', 1791270503902);

-- ===== 0024_class_default_names =====
-- Base class names are "Class 7", not "Grade 7". Schools keep any wording they
-- like in display_name. Only untouched default names ("Grade <number>") change.
UPDATE `academic_classes`
SET `name` = CONCAT('Class ', SUBSTRING(`name`, 7))
WHERE `name` REGEXP '^Grade [0-9]+$';
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('b16a0f0748c9d45a4a3d802a3be6296eda690827ae0145fdfab34204bad530eb', 1791356903902);

-- ===== 0025_period_kind_custom =====
-- A school can add its own kind of period (sports, club, library ...).
ALTER TABLE `timetable_periods` MODIFY COLUMN `kind` enum('LESSON','BREAK','LUNCH','ASSEMBLY','CUSTOM') NOT NULL DEFAULT 'LESSON';
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('c8356df64033517f8285da8d3462d6e7c444fa04e75198acff19b5f3dbe14dcc', 1791443303902);

-- ===== 0026_timetable_school_day =====
-- The school day window (first bell to last) is saved with the timetable settings.
ALTER TABLE `timetable_settings` ADD COLUMN `day_start` time NULL, ADD COLUMN `day_end` time NULL;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('59598d38fd3df167302f20738bbf04e25b74e7fdeac1d44a291a94d646eaef53', 1791529703902);

-- ===== 0027_period_scope =====
-- A class (or one section) can have its own periods. Both null = the whole school.
ALTER TABLE `timetable_periods` ADD COLUMN `academic_class_id` char(36) NULL, ADD COLUMN `academic_section_id` char(36) NULL;
CREATE INDEX `timetable_periods_scope_idx` ON `timetable_periods` (`tenant_id`, `academic_class_id`, `academic_section_id`);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('679d437f5fd9582c869777e088cdb4f9b519126b2874827279937059728dfdee', 1791616103902);

-- ===== 0028_exams =====
CREATE TABLE `exams` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`academic_year_id` char(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`exam_type` enum('UNIT_TEST','MID_TERM','FINAL','PRACTICAL','OTHER') NOT NULL DEFAULT 'UNIT_TEST',
	`start_date` date,
	`end_date` date,
	`status` enum('DRAFT','PUBLISHED') NOT NULL DEFAULT 'DRAFT',
	`published_at` datetime(3),
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `exams_id` PRIMARY KEY(`id`),
	CONSTRAINT `exams_tenant_id_uq` UNIQUE(`tenant_id`,`id`)
);
CREATE TABLE `exam_papers` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`exam_id` char(36) NOT NULL,
	`class_id` char(36) NOT NULL,
	`subject_id` char(36) NOT NULL,
	`exam_date` date,
	`max_marks` decimal(6,2) NOT NULL DEFAULT '100.00',
	`pass_marks` decimal(6,2) NOT NULL DEFAULT '35.00',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `exam_papers_id` PRIMARY KEY(`id`),
	CONSTRAINT `exam_papers_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `exam_papers_uq` UNIQUE(`tenant_id`,`exam_id`,`class_id`,`subject_id`)
);
CREATE TABLE `exam_marks` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`paper_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`marks` decimal(6,2),
	`absent` boolean NOT NULL DEFAULT false,
	`remark` varchar(200),
	`entered_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `exam_marks_id` PRIMARY KEY(`id`),
	CONSTRAINT `exam_marks_uq` UNIQUE(`tenant_id`,`paper_id`,`student_id`)
);
CREATE INDEX `exams_year_idx` ON `exams` (`tenant_id`,`academic_year_id`,`status`);
CREATE INDEX `exam_papers_class_idx` ON `exam_papers` (`tenant_id`,`exam_id`,`class_id`);
CREATE INDEX `exam_marks_student_idx` ON `exam_marks` (`tenant_id`,`student_id`);
ALTER TABLE `exams` ADD CONSTRAINT `exams_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exams` ADD CONSTRAINT `exams_year_fk` FOREIGN KEY (`tenant_id`,`academic_year_id`) REFERENCES `academic_years`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_papers` ADD CONSTRAINT `exam_papers_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_papers` ADD CONSTRAINT `exam_papers_exam_fk` FOREIGN KEY (`tenant_id`,`exam_id`) REFERENCES `exams`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_papers` ADD CONSTRAINT `exam_papers_class_fk` FOREIGN KEY (`tenant_id`,`class_id`) REFERENCES `academic_classes`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_papers` ADD CONSTRAINT `exam_papers_subject_fk` FOREIGN KEY (`tenant_id`,`subject_id`) REFERENCES `subjects`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_marks` ADD CONSTRAINT `exam_marks_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_marks` ADD CONSTRAINT `exam_marks_paper_fk` FOREIGN KEY (`tenant_id`,`paper_id`) REFERENCES `exam_papers`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_marks` ADD CONSTRAINT `exam_marks_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('bce1055ae880b52c13c1d98e80eb334681b8e374c47ec67280dd9a38e9d5ed13', 1791702503902);

-- ===== 0029_school_calendar =====
CREATE TABLE `school_calendar_settings` (
	`tenant_id` char(36) NOT NULL,
	`weekly_off_days` json NOT NULL,
	`off_saturdays` json NOT NULL,
	`version` int NOT NULL DEFAULT 1,
	`updated_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `school_calendar_settings_tenant_id` PRIMARY KEY(`tenant_id`)
);
CREATE TABLE `school_holidays` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`start_date` date NOT NULL,
	`end_date` date NOT NULL,
	`audience` enum('ALL','STUDENTS','CLASSES') NOT NULL DEFAULT 'ALL',
	`class_ids` json,
	`description` varchar(500),
	`status` enum('ACTIVE','CANCELLED') NOT NULL DEFAULT 'ACTIVE',
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `school_holidays_id` PRIMARY KEY(`id`),
	CONSTRAINT `school_holidays_tenant_id_uq` UNIQUE(`tenant_id`,`id`)
);
CREATE INDEX `school_holidays_range_idx` ON `school_holidays` (`tenant_id`,`status`,`start_date`,`end_date`);
ALTER TABLE `school_calendar_settings` ADD CONSTRAINT `school_calendar_settings_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `school_holidays` ADD CONSTRAINT `school_holidays_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('97c3ea8e0ca965fbfb6956a9acd5c1b4eeb9df375741e7c5b3ab1710418e569f', 1791788903902);

-- ===== 0030_app_pins =====
CREATE TABLE `app_pins` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`membership_id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`pin_hash` varchar(255) NOT NULL,
	`device_token_hash` char(64) NOT NULL,
	`device_name` varchar(100),
	`device_type` varchar(32),
	`failed_attempts` int NOT NULL DEFAULT 0,
	`locked_at` datetime(3),
	`last_used_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `app_pins_id` PRIMARY KEY(`id`),
	CONSTRAINT `app_pins_membership_uq` UNIQUE(`membership_id`),
	CONSTRAINT `app_pins_device_token_uq` UNIQUE(`device_token_hash`)
);
CREATE INDEX `app_pins_user_idx` ON `app_pins` (`user_id`);
ALTER TABLE `app_pins` ADD CONSTRAINT `app_pins_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `app_pins` ADD CONSTRAINT `app_pins_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `app_pins` ADD CONSTRAINT `app_pins_membership_fk` FOREIGN KEY (`tenant_id`,`membership_id`) REFERENCES `memberships`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('b51907203d0a0582f207d76952fa5ce39452b344ac0c2dd95407a7bf92f11aaa', 1792139800000);

-- ===== 0031_class_level_lessons =====
-- A lesson can belong to a whole class (a class without sections): section_id may be
-- NULL, and class_id is always set. The section slot key covers both owners.
ALTER TABLE `timetable_entries` ADD `class_id` char(36);
UPDATE `timetable_entries` e JOIN `academic_sections` s ON s.`id` = e.`section_id` SET e.`class_id` = s.`class_id`;
ALTER TABLE `timetable_entries` MODIFY `class_id` char(36) NOT NULL;
ALTER TABLE `timetable_entries` DROP INDEX `timetable_entries_section_slot_uq`;
ALTER TABLE `timetable_entries` DROP COLUMN `section_slot_key`;
ALTER TABLE `timetable_entries` MODIFY `section_id` char(36) NULL;
ALTER TABLE `timetable_entries` ADD `section_slot_key` varchar(120) GENERATED ALWAYS AS ((IF(`status` = 'ACTIVE', CONCAT(`timetable_id`, ':', COALESCE(`section_id`, CONCAT('C', `class_id`)), ':', `day_of_week`, ':', `period_id`), NULL))) VIRTUAL;
ALTER TABLE `timetable_entries` ADD CONSTRAINT `timetable_entries_section_slot_uq` UNIQUE(`section_slot_key`);
CREATE INDEX `timetable_entries_class_idx` ON `timetable_entries` (`tenant_id`,`timetable_id`,`class_id`);
ALTER TABLE `timetable_entries` ADD CONSTRAINT `timetable_entries_class_fk` FOREIGN KEY (`tenant_id`,`class_id`) REFERENCES `academic_classes`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('eb5e073f89dd0bf9afa061731e1a60e518e1db9b2a6691951a5eb99df8dc26e7', 1792220000000);

-- ===== 0032_calendar_unified =====
CREATE TABLE `calendar_categories` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(60) NOT NULL,
	`color` varchar(7) NOT NULL,
	`closes_school` boolean NOT NULL DEFAULT false,
	`is_system` boolean NOT NULL DEFAULT false,
	`is_active` boolean NOT NULL DEFAULT true,
	`sort_order` int NOT NULL DEFAULT 100,
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `calendar_categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `calendar_categories_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `calendar_categories_tenant_code_uq` UNIQUE(`tenant_id`,`code`)
);
CREATE TABLE `calendar_events` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`category_id` char(36) NOT NULL,
	`title` varchar(120) NOT NULL,
	`start_date` date NOT NULL,
	`end_date` date NOT NULL,
	`start_time` time,
	`end_time` time,
	`audience` enum('ALL','STAFF','STUDENTS','CLASSES','SECTIONS') NOT NULL DEFAULT 'ALL',
	`class_ids` json,
	`section_ids` json,
	`description` varchar(500),
	`staff_action` varchar(200),
	`action_link` enum('NONE','ATTENDANCE','MARKS','TIMETABLE','LEAVE') NOT NULL DEFAULT 'NONE',
	`status` enum('ACTIVE','CANCELLED') NOT NULL DEFAULT 'ACTIVE',
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `calendar_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `calendar_events_tenant_id_uq` UNIQUE(`tenant_id`,`id`)
);
CREATE INDEX `calendar_events_range_idx` ON `calendar_events` (`tenant_id`,`status`,`start_date`,`end_date`);
CREATE INDEX `calendar_events_category_idx` ON `calendar_events` (`tenant_id`,`category_id`);
ALTER TABLE `calendar_categories` ADD CONSTRAINT `calendar_categories_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `calendar_events` ADD CONSTRAINT `calendar_events_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `calendar_events` ADD CONSTRAINT `calendar_events_category_fk` FOREIGN KEY (`tenant_id`,`category_id`) REFERENCES `calendar_categories`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('c4d422748f8f497471295af9185676c047cdda3671a1dacce602ce651b680cc0', 1792306400000);

-- ===== 0033_live_timetable =====
-- One live timetable, no versions (Plan — Live timetable). Existing timetable data is
-- removed by decision: lessons, versions and periods. Working days and venues stay.
DROP TABLE IF EXISTS `timetable_entries`;
DROP TABLE IF EXISTS `timetables`;
DELETE FROM `timetable_periods`;
ALTER TABLE `timetable_periods` ADD `academic_year_id` char(36);
ALTER TABLE `timetable_periods` ADD `subject_offering_id` char(36);
ALTER TABLE `timetable_periods` ADD `teaching_assignment_id` char(36);
ALTER TABLE `timetable_periods` ADD `teacher_id` char(36);
ALTER TABLE `timetable_periods` ADD `venue_id` char(36);
CREATE INDEX `timetable_periods_year_idx` ON `timetable_periods` (`tenant_id`,`academic_year_id`);
CREATE INDEX `timetable_periods_teacher_idx` ON `timetable_periods` (`tenant_id`,`teacher_id`);
ALTER TABLE `timetable_periods` ADD CONSTRAINT `timetable_periods_class_fk` FOREIGN KEY (`tenant_id`,`academic_class_id`) REFERENCES `academic_classes`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_periods` ADD CONSTRAINT `timetable_periods_section_fk` FOREIGN KEY (`tenant_id`,`academic_section_id`) REFERENCES `academic_sections`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_periods` ADD CONSTRAINT `timetable_periods_year_fk` FOREIGN KEY (`tenant_id`,`academic_year_id`) REFERENCES `academic_years`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_periods` ADD CONSTRAINT `timetable_periods_offering_fk` FOREIGN KEY (`tenant_id`,`subject_offering_id`) REFERENCES `subject_offerings`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_periods` ADD CONSTRAINT `timetable_periods_assignment_fk` FOREIGN KEY (`tenant_id`,`teaching_assignment_id`) REFERENCES `teaching_assignments`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_periods` ADD CONSTRAINT `timetable_periods_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_periods` ADD CONSTRAINT `timetable_periods_venue_fk` FOREIGN KEY (`tenant_id`,`venue_id`) REFERENCES `timetable_venues`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
CREATE TABLE `timetable_day_overrides` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`period_id` char(36) NOT NULL,
	`day_of_week` smallint NOT NULL,
	`kind` enum('LESSON','FREE') NOT NULL DEFAULT 'LESSON',
	`subject_offering_id` char(36),
	`teaching_assignment_id` char(36),
	`teacher_id` char(36),
	`venue_id` char(36),
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `timetable_day_overrides_id` PRIMARY KEY(`id`),
	CONSTRAINT `timetable_day_overrides_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `timetable_day_overrides_slot_uq` UNIQUE(`period_id`,`day_of_week`)
);
CREATE INDEX `timetable_day_overrides_teacher_idx` ON `timetable_day_overrides` (`tenant_id`,`teacher_id`);
ALTER TABLE `timetable_day_overrides` ADD CONSTRAINT `timetable_day_overrides_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_day_overrides` ADD CONSTRAINT `timetable_day_overrides_period_fk` FOREIGN KEY (`tenant_id`,`period_id`) REFERENCES `timetable_periods`(`tenant_id`,`id`) ON DELETE cascade ON UPDATE no action;
ALTER TABLE `timetable_day_overrides` ADD CONSTRAINT `timetable_day_overrides_offering_fk` FOREIGN KEY (`tenant_id`,`subject_offering_id`) REFERENCES `subject_offerings`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_day_overrides` ADD CONSTRAINT `timetable_day_overrides_assignment_fk` FOREIGN KEY (`tenant_id`,`teaching_assignment_id`) REFERENCES `teaching_assignments`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_day_overrides` ADD CONSTRAINT `timetable_day_overrides_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `timetable_day_overrides` ADD CONSTRAINT `timetable_day_overrides_venue_fk` FOREIGN KEY (`tenant_id`,`venue_id`) REFERENCES `timetable_venues`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('85fdd17915bc55bc6f99aa30e52030411131ac2b993c6b3cb18b5c528d6e7507', 1792400000000);

-- ===== 0034_period_days =====
-- A period can run on some weekdays only (NULL = every working day), so one day can have its own times.
ALTER TABLE `timetable_periods` ADD `days_of_week` json;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('890e336c3e7bb200601eec81188613a49367ab6d911c839e12a07791df04b350', 1792500000000);

-- ===== 0035_subject_phases =====
-- A subject can be limited to some class phases (e.g. Early Years only); NULL = every phase.
ALTER TABLE `subjects` ADD `phases` json;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('499cda5d55691c7d91f8355f520d265bdbe03747dcb166a3ee1d5ceb1ae3da95', 1792600000000);

-- ===== 0036_class_class_teachers =====
-- The class teacher of a whole class without sections (per academic year).
CREATE TABLE `class_class_teachers` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`class_id` char(36) NOT NULL,
	`academic_year_id` char(36) NOT NULL,
	`teacher_id` char(36) NOT NULL,
	`status` enum('ACTIVE','ENDED') NOT NULL DEFAULT 'ACTIVE',
	`start_date` date NOT NULL,
	`end_date` date,
	`reason` varchar(500),
	`open_key` varchar(80) GENERATED ALWAYS AS ((IF(`status` = 'ACTIVE', CONCAT(`class_id`, ':', `academic_year_id`), NULL))) VIRTUAL,
	`created_by` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_by` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `class_class_teachers_id` PRIMARY KEY(`id`),
	CONSTRAINT `class_class_teachers_open_uq` UNIQUE(`tenant_id`,`open_key`)
);
CREATE INDEX `class_class_teachers_teacher_idx` ON `class_class_teachers` (`tenant_id`,`teacher_id`,`status`);
CREATE INDEX `class_class_teachers_class_idx` ON `class_class_teachers` (`tenant_id`,`class_id`,`academic_year_id`,`status`);
ALTER TABLE `class_class_teachers` ADD CONSTRAINT `class_class_teachers_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `class_class_teachers` ADD CONSTRAINT `class_class_teachers_class_fk` FOREIGN KEY (`tenant_id`,`class_id`) REFERENCES `academic_classes`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `class_class_teachers` ADD CONSTRAINT `class_class_teachers_year_fk` FOREIGN KEY (`tenant_id`,`academic_year_id`) REFERENCES `academic_years`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `class_class_teachers` ADD CONSTRAINT `class_class_teachers_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('f428eac20a02503a082c95537a81a5c09cb5c95ab4ca1ea850e5ceeb01588771', 1792700000000);

-- ===== 0037_exam_classes =====
-- The classes that sit an exam, so a class with no papers (no subjects offered yet) still shows.
CREATE TABLE `exam_classes` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`exam_id` char(36) NOT NULL,
	`class_id` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `exam_classes_id` PRIMARY KEY(`id`),
	CONSTRAINT `exam_classes_uq` UNIQUE(`tenant_id`,`exam_id`,`class_id`)
);
ALTER TABLE `exam_classes` ADD CONSTRAINT `exam_classes_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_classes` ADD CONSTRAINT `exam_classes_exam_fk` FOREIGN KEY (`tenant_id`,`exam_id`) REFERENCES `exams`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_classes` ADD CONSTRAINT `exam_classes_class_fk` FOREIGN KEY (`tenant_id`,`class_id`) REFERENCES `academic_classes`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
-- Existing exams: every class that already has a paper sits the exam.
INSERT INTO `exam_classes` (`id`, `tenant_id`, `exam_id`, `class_id`)
SELECT UUID(), `tenant_id`, `exam_id`, `class_id` FROM `exam_papers` GROUP BY `tenant_id`, `exam_id`, `class_id`;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('f75e6edc496280030510ed1393af6141b8cc3204d884f2fc63a44fcafc7e4bfc', 1792800000000);

-- ===== 0038_exam_timetable =====
-- Exam timetable: when and where each paper is sat, section overrides, invigilators and markers.
ALTER TABLE `exam_papers` ADD `start_time` time;
ALTER TABLE `exam_papers` ADD `end_time` time;
ALTER TABLE `exam_papers` ADD `venue_id` char(36);
ALTER TABLE `exam_papers` ADD CONSTRAINT `exam_papers_venue_fk` FOREIGN KEY (`tenant_id`,`venue_id`) REFERENCES `timetable_venues`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
CREATE INDEX `exam_papers_date_idx` ON `exam_papers` (`tenant_id`,`exam_date`);
CREATE TABLE `exam_paper_sittings` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`paper_id` char(36) NOT NULL,
	`section_id` char(36) NOT NULL,
	`exam_date` date,
	`start_time` time,
	`end_time` time,
	`venue_id` char(36),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `exam_paper_sittings_id` PRIMARY KEY(`id`),
	CONSTRAINT `exam_paper_sittings_uq` UNIQUE(`tenant_id`,`paper_id`,`section_id`)
);
CREATE INDEX `exam_paper_sittings_date_idx` ON `exam_paper_sittings` (`tenant_id`,`exam_date`);
ALTER TABLE `exam_paper_sittings` ADD CONSTRAINT `exam_paper_sittings_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_paper_sittings` ADD CONSTRAINT `exam_paper_sittings_paper_fk` FOREIGN KEY (`tenant_id`,`paper_id`) REFERENCES `exam_papers`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_paper_sittings` ADD CONSTRAINT `exam_paper_sittings_section_fk` FOREIGN KEY (`tenant_id`,`section_id`) REFERENCES `academic_sections`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_paper_sittings` ADD CONSTRAINT `exam_paper_sittings_venue_fk` FOREIGN KEY (`tenant_id`,`venue_id`) REFERENCES `timetable_venues`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
CREATE TABLE `exam_paper_staff` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`paper_id` char(36) NOT NULL,
	`section_id` char(36),
	`section_key` varchar(36) GENERATED ALWAYS AS ((IFNULL(`section_id`, ''))) VIRTUAL,
	`teacher_id` char(36) NOT NULL,
	`role` enum('INVIGILATOR','MARKER') NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `exam_paper_staff_id` PRIMARY KEY(`id`),
	CONSTRAINT `exam_paper_staff_uq` UNIQUE(`tenant_id`,`paper_id`,`section_key`,`teacher_id`,`role`)
);
CREATE INDEX `exam_paper_staff_teacher_idx` ON `exam_paper_staff` (`tenant_id`,`teacher_id`,`role`);
ALTER TABLE `exam_paper_staff` ADD CONSTRAINT `exam_paper_staff_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_paper_staff` ADD CONSTRAINT `exam_paper_staff_paper_fk` FOREIGN KEY (`tenant_id`,`paper_id`) REFERENCES `exam_papers`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_paper_staff` ADD CONSTRAINT `exam_paper_staff_section_fk` FOREIGN KEY (`tenant_id`,`section_id`) REFERENCES `academic_sections`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
ALTER TABLE `exam_paper_staff` ADD CONSTRAINT `exam_paper_staff_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`) ON DELETE no action ON UPDATE no action;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('4c3e05a9a3bb49e840353fe61d000e9e21537864c3ece2835dd8e90216710fd8', 1792900000000);

-- ===== 0039_staff_half_day =====
-- Staff attendance: a half-day mark (counts as ½ a day of loss of pay).
ALTER TABLE `staff_attendance` MODIFY COLUMN `status` enum('PRESENT','ABSENT','LEAVE','LATE','HALF_DAY') NOT NULL;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('0a807d373f0f38b3e6a6607255114acf11664043f6e7c3dbd8cb98d0245d8f21', 1793000000000);

-- ===== 0040_teachers_only =====
-- Teachers only (20 Oct 2026). The Teachers section keeps teaching staff only; a separate
-- Staff section (non-teaching staff, staff attendance, leave) will be designed later.
--   1. Staff attendance and leave are removed completely.
--   2. NON_TEACHING records are deleted with everything that hangs off them. Their school
--      logins are revoked (memberships, roles, invitations, sessions, app PINs), except
--      logins that hold the School Admin role. Global user accounts and the audit log stay.
--   3. teachers.staff_type is dropped: every remaining record is a teacher.
DROP TABLE IF EXISTS `staff_attendance`;
DROP TABLE IF EXISTS `leave_requests`;
DROP TABLE IF EXISTS `leave_types`;
UPDATE `teachers` t JOIN `teachers` m ON m.`tenant_id` = t.`tenant_id` AND m.`id` = t.`reporting_manager_id`
  SET t.`reporting_manager_id` = NULL WHERE m.`staff_type` = 'NON_TEACHING';
UPDATE `attendance_sessions` x JOIN `teachers` t ON t.`tenant_id` = x.`tenant_id` AND t.`id` = x.`teacher_id`
  SET x.`teacher_id` = NULL WHERE t.`staff_type` = 'NON_TEACHING';
UPDATE `timetable_periods` x JOIN `teachers` t ON t.`tenant_id` = x.`tenant_id` AND t.`id` = x.`teacher_id`
  SET x.`teacher_id` = NULL, x.`teaching_assignment_id` = NULL WHERE t.`staff_type` = 'NON_TEACHING';
UPDATE `timetable_day_overrides` x JOIN `teachers` t ON t.`tenant_id` = x.`tenant_id` AND t.`id` = x.`teacher_id`
  SET x.`teacher_id` = NULL, x.`teaching_assignment_id` = NULL WHERE t.`staff_type` = 'NON_TEACHING';
UPDATE `timetable_periods` x JOIN `teaching_assignments` a ON a.`tenant_id` = x.`tenant_id` AND a.`id` = x.`teaching_assignment_id`
  JOIN `teachers` t ON t.`tenant_id` = a.`tenant_id` AND t.`id` = a.`teacher_id`
  SET x.`teaching_assignment_id` = NULL WHERE t.`staff_type` = 'NON_TEACHING';
UPDATE `timetable_day_overrides` x JOIN `teaching_assignments` a ON a.`tenant_id` = x.`tenant_id` AND a.`id` = x.`teaching_assignment_id`
  JOIN `teachers` t ON t.`tenant_id` = a.`tenant_id` AND t.`id` = a.`teacher_id`
  SET x.`teaching_assignment_id` = NULL WHERE t.`staff_type` = 'NON_TEACHING';
DELETE x FROM `exam_paper_staff` x JOIN `teachers` t ON t.`tenant_id` = x.`tenant_id` AND t.`id` = x.`teacher_id`
  WHERE t.`staff_type` = 'NON_TEACHING';
DELETE x FROM `class_class_teachers` x JOIN `teachers` t ON t.`tenant_id` = x.`tenant_id` AND t.`id` = x.`teacher_id`
  WHERE t.`staff_type` = 'NON_TEACHING';
DELETE x FROM `section_class_teachers` x JOIN `teachers` t ON t.`tenant_id` = x.`tenant_id` AND t.`id` = x.`teacher_id`
  WHERE t.`staff_type` = 'NON_TEACHING';
DELETE x FROM `teaching_assignments` x JOIN `teachers` t ON t.`tenant_id` = x.`tenant_id` AND t.`id` = x.`teacher_id`
  WHERE t.`staff_type` = 'NON_TEACHING';
DELETE x FROM `staff_documents` x JOIN `teachers` t ON t.`tenant_id` = x.`tenant_id` AND t.`id` = x.`teacher_id`
  WHERE t.`staff_type` = 'NON_TEACHING';
DELETE x FROM `teacher_qualifications` x JOIN `teachers` t ON t.`tenant_id` = x.`tenant_id` AND t.`id` = x.`teacher_id`
  WHERE t.`staff_type` = 'NON_TEACHING';
DELETE x FROM `teacher_history` x JOIN `teachers` t ON t.`tenant_id` = x.`tenant_id` AND t.`id` = x.`teacher_id`
  WHERE t.`staff_type` = 'NON_TEACHING';
UPDATE `memberships` m JOIN `teachers` t ON t.`tenant_id` = m.`tenant_id` AND t.`membership_id` = m.`id`
  SET m.`status` = 'REVOKED', m.`ended_at` = CURRENT_TIMESTAMP(3)
  WHERE t.`staff_type` = 'NON_TEACHING' AND m.`status` <> 'REVOKED'
    AND NOT EXISTS (
      SELECT 1 FROM `role_assignments` ra JOIN `roles` r ON r.`id` = ra.`role_id`
      WHERE ra.`membership_id` = m.`id` AND ra.`status` = 'ACTIVE' AND r.`code` = 'SCHOOL_ADMIN'
    );
UPDATE `role_assignments` ra JOIN `memberships` m ON m.`id` = ra.`membership_id`
  JOIN `teachers` t ON t.`tenant_id` = m.`tenant_id` AND t.`membership_id` = m.`id`
  SET ra.`status` = 'REVOKED', ra.`ends_at` = CURRENT_TIMESTAMP(3)
  WHERE t.`staff_type` = 'NON_TEACHING' AND m.`status` = 'REVOKED' AND ra.`status` = 'ACTIVE';
UPDATE `invitations` i JOIN `memberships` m ON m.`id` = i.`membership_id`
  JOIN `teachers` t ON t.`tenant_id` = m.`tenant_id` AND t.`membership_id` = m.`id`
  SET i.`status` = 'REVOKED'
  WHERE t.`staff_type` = 'NON_TEACHING' AND m.`status` = 'REVOKED' AND i.`status` IN ('PENDING', 'SENT');
UPDATE `user_sessions` s JOIN `memberships` m ON m.`id` = s.`membership_id`
  JOIN `teachers` t ON t.`tenant_id` = m.`tenant_id` AND t.`membership_id` = m.`id`
  SET s.`revoked_at` = CURRENT_TIMESTAMP(3), s.`revoked_reason` = 'MEMBERSHIP_REVOKED'
  WHERE t.`staff_type` = 'NON_TEACHING' AND m.`status` = 'REVOKED' AND s.`revoked_at` IS NULL;
DELETE p FROM `app_pins` p JOIN `memberships` m ON m.`id` = p.`membership_id`
  JOIN `teachers` t ON t.`tenant_id` = m.`tenant_id` AND t.`membership_id` = m.`id`
  WHERE t.`staff_type` = 'NON_TEACHING' AND m.`status` = 'REVOKED';
DELETE FROM `teachers` WHERE `staff_type` = 'NON_TEACHING';
DROP INDEX `teachers_tenant_type_idx` ON `teachers`;
ALTER TABLE `teachers` DROP COLUMN `staff_type`;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('ee231b4cfd41b831aafcaca526c02229e3f42e3a5069d97e25de5429910c64e8', 1793100000000);

-- ===== 0041_teacher_attendance =====
-- Teacher attendance (20 Oct 2026): the office marks each teacher per day again, in the
-- Teachers section. staff_attendance was dropped with leave in 0040; this starts empty.
CREATE TABLE IF NOT EXISTS `teacher_attendance` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`teacher_id` char(36) NOT NULL,
	`attendance_date` date NOT NULL,
	`status` enum('PRESENT','ABSENT','LEAVE','LATE','HALF_DAY') NOT NULL,
	`note` varchar(255),
	`marked_by` char(36),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `teacher_attendance_id` PRIMARY KEY(`id`),
	CONSTRAINT `teacher_attendance_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `teacher_attendance_day_uq` UNIQUE(`tenant_id`,`teacher_id`,`attendance_date`),
	CONSTRAINT `teacher_attendance_teacher_fk` FOREIGN KEY (`tenant_id`,`teacher_id`) REFERENCES `teachers`(`tenant_id`,`id`),
	INDEX `teacher_attendance_date_idx` (`tenant_id`,`attendance_date`)
);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('e856cd9d2082f6f84733baf8f7ff56a52d8179b7c046287459be911862dedd84', 1793200000000);

-- ===== 0042_learner_fee_plans =====
-- Grade fees with a payment plan per learner (Monthly / Termly / Annually with an early-payment discount).
ALTER TABLE `student_fee_assignments`
  ADD COLUMN `payment_plan` enum('MONTHLY','TERMLY','ANNUAL') NULL AFTER `status`;
ALTER TABLE `fee_settings`
  ADD COLUMN `monthly_instalments` int NOT NULL DEFAULT 11,
  ADD COLUMN `monthly_due_day` int NOT NULL DEFAULT 1,
  ADD COLUMN `term_due_dates` json NULL,
  ADD COLUMN `annual_discount_percent` decimal(5,2) NOT NULL DEFAULT '5.00',
  ADD COLUMN `annual_pay_by` varchar(5) NULL,
  ADD COLUMN `default_payment_plan` enum('MONTHLY','TERMLY','ANNUAL') NOT NULL DEFAULT 'MONTHLY',
  ADD CONSTRAINT `fee_settings_plans_chk` CHECK (`monthly_instalments` BETWEEN 1 AND 12 AND `monthly_due_day` BETWEEN 1 AND 28 AND `annual_discount_percent` BETWEEN 0 AND 100);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('408c316a9637711e9a25ff5249ad8bdb917db95378c4d417d522f24ecf637a95', 1793300000000);

-- ===== 0043_teacher_marks =====
-- Teacher marks (26 Oct 2026). A teacher enters marks only for the sections and subjects
-- they teach and hands each section to the office when it is complete.
--   exams.section_id / exams.teacher_id: a teacher's own test, for one section of a class.
--   exam_paper_sections: per paper and section, DRAFT while the teacher works and
--   SUBMITTED once handed in (locked for the teacher; the office can return it).
ALTER TABLE `exams` ADD `section_id` char(36);
ALTER TABLE `exams` ADD `teacher_id` char(36);
CREATE INDEX `exams_teacher_idx` ON `exams` (`tenant_id`,`teacher_id`);
CREATE TABLE IF NOT EXISTS `exam_paper_sections` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`paper_id` char(36) NOT NULL,
	`section_id` char(36) NOT NULL,
	`status` enum('DRAFT','SUBMITTED') NOT NULL DEFAULT 'DRAFT',
	`submitted_by` char(36),
	`submitted_at` datetime(3),
	`returned_by` char(36),
	`returned_at` datetime(3),
	`return_note` varchar(500),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `exam_paper_sections_id` PRIMARY KEY(`id`),
	CONSTRAINT `exam_paper_sections_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `exam_paper_sections_uq` UNIQUE(`tenant_id`,`paper_id`,`section_id`)
);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('42d2dac6260e95e969000db5a5a97634d30b4e346443f665ce37b7888826d32f', 1793400000000);

-- ===== 0044_teacher_notifications =====
-- Teacher notifications (26 Oct 2026). The office writes a notification in the admin panel
-- for all teachers or chosen teachers, now or at a set time; teachers read it in the app.
-- No push yet: the app lists notifications whose send time has passed.
CREATE TABLE IF NOT EXISTS `teacher_notifications` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`title` varchar(150) NOT NULL,
	`body` varchar(2000) NOT NULL,
	`audience` enum('ALL','SELECTED') NOT NULL DEFAULT 'ALL',
	`teacher_ids` json,
	`send_at` datetime(3) NOT NULL,
	`status` enum('ACTIVE','CANCELLED') NOT NULL DEFAULT 'ACTIVE',
	`created_by` char(36),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `teacher_notifications_id` PRIMARY KEY(`id`),
	CONSTRAINT `teacher_notifications_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	INDEX `teacher_notifications_send_idx` (`tenant_id`,`status`,`send_at`)
);
CREATE TABLE IF NOT EXISTS `teacher_notification_reads` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`notification_id` char(36) NOT NULL,
	`teacher_id` char(36) NOT NULL,
	`read_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `teacher_notification_reads_id` PRIMARY KEY(`id`),
	CONSTRAINT `teacher_notification_reads_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `teacher_notification_reads_uq` UNIQUE(`notification_id`,`teacher_id`)
);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('6715da91811c04f4dcbb18bd9a72780ea51dbe44408410565281f05a43cb7250', 1793500000000);

-- ===== 0045_parent_app =====
-- Parent app (1 Nov 2026). Parents sign in with their mobile number (or email) and see their
-- children's attendance, results, fees and school notices.
--   users.login_phone: the mobile number a parent signs in with (unique, digits only).
--   enrollments.roll_number: a student's roll number in the class / section for the year.
--   exam_student_remarks: the class teacher's report-card remark, shared with parents or not.
--   notices / notice_receipts: notices for parents (office or teacher) and who read / acknowledged.
ALTER TABLE `users` ADD `login_phone` varchar(20);
CREATE UNIQUE INDEX `users_login_phone_uq` ON `users` (`login_phone`);
ALTER TABLE `enrollments` ADD `roll_number` varchar(16);
ALTER TABLE `files` MODIFY COLUMN `purpose` enum('LOGO','BANNER','DOCUMENT_HEADER','STUDENT_PHOTO','STUDENT_DOCUMENT','STAFF_PHOTO','STAFF_DOCUMENT','STUDENT_CERTIFICATE','PAYMENT_PROOF','NOTICE_ATTACHMENT') NOT NULL;
CREATE TABLE IF NOT EXISTS `exam_student_remarks` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`exam_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`remark` varchar(1000) NOT NULL,
	`share_with_parent` boolean NOT NULL DEFAULT false,
	`teacher_id` char(36),
	`created_by` char(36),
	`updated_by` char(36),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `exam_student_remarks_id` PRIMARY KEY(`id`),
	CONSTRAINT `exam_student_remarks_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `exam_student_remarks_exam_fk` FOREIGN KEY (`tenant_id`,`exam_id`) REFERENCES `exams`(`tenant_id`,`id`),
	CONSTRAINT `exam_student_remarks_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`),
	CONSTRAINT `exam_student_remarks_uq` UNIQUE(`tenant_id`,`exam_id`,`student_id`),
	INDEX `exam_student_remarks_student_idx` (`tenant_id`,`student_id`)
);
CREATE TABLE IF NOT EXISTS `notices` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`category` enum('NOTICE','CIRCULAR','ANNOUNCEMENT','EVENT') NOT NULL DEFAULT 'NOTICE',
	`title` varchar(150) NOT NULL,
	`summary` varchar(300) NOT NULL,
	`body` text NOT NULL,
	`audience` enum('SCHOOL','CLASSES','SECTIONS') NOT NULL DEFAULT 'SCHOOL',
	`class_ids` json,
	`section_ids` json,
	`attachment_file_id` char(36),
	`requires_acknowledgement` boolean NOT NULL DEFAULT false,
	`event_date` date,
	`event_title` varchar(120),
	`event_subtitle` varchar(160),
	`publish_at` datetime(3) NOT NULL,
	`status` enum('ACTIVE','CANCELLED') NOT NULL DEFAULT 'ACTIVE',
	`teacher_id` char(36),
	`posted_by_name` varchar(150) NOT NULL,
	`cancelled_at` datetime(3),
	`cancel_reason` varchar(500),
	`created_by` char(36),
	`updated_by` char(36),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `notices_id` PRIMARY KEY(`id`),
	CONSTRAINT `notices_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `notices_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	INDEX `notices_publish_idx` (`tenant_id`,`status`,`publish_at`),
	INDEX `notices_teacher_idx` (`tenant_id`,`teacher_id`)
);
CREATE TABLE IF NOT EXISTS `notice_receipts` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`notice_id` char(36) NOT NULL,
	`guardian_id` char(36) NOT NULL,
	`read_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`acknowledged_at` datetime(3),
	`acknowledged_by` char(36),
	CONSTRAINT `notice_receipts_id` PRIMARY KEY(`id`),
	CONSTRAINT `notice_receipts_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `notice_receipts_notice_fk` FOREIGN KEY (`tenant_id`,`notice_id`) REFERENCES `notices`(`tenant_id`,`id`),
	CONSTRAINT `notice_receipts_uq` UNIQUE(`tenant_id`,`notice_id`,`guardian_id`),
	INDEX `notice_receipts_guardian_idx` (`tenant_id`,`guardian_id`)
);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('91599109fe9dcaa23101b1dcd56bb8248635259f1c1aaee88ee8d6a533bfd22a', 1793600000000);

-- ===== 0046_parent_requests =====
-- Parent requests (2 Nov 2026). From the parent app:
--   student_change_requests: a parent asks to change their child's details; the office approves.
--   parent_messages / parent_message_replies: complaints (to the principal), feedback and
--   suggestions, with a conversation between the school and the parent.
CREATE TABLE IF NOT EXISTS `student_change_requests` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`student_id` char(36) NOT NULL,
	`guardian_id` char(36) NOT NULL,
	`changes` json NOT NULL,
	`note` varchar(1000),
	`status` enum('PENDING','APPROVED','REJECTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
	`requested_by` char(36),
	`decided_by` char(36),
	`decided_at` datetime(3),
	`decision_note` varchar(1000),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `student_change_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `student_change_requests_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `student_change_requests_student_fk` FOREIGN KEY (`tenant_id`,`student_id`) REFERENCES `students`(`tenant_id`,`id`),
	CONSTRAINT `student_change_requests_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	INDEX `student_change_requests_status_idx` (`tenant_id`,`status`,`created_at`),
	INDEX `student_change_requests_student_idx` (`tenant_id`,`student_id`)
);
CREATE TABLE IF NOT EXISTS `parent_messages` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`reference_number` varchar(24) NOT NULL,
	`guardian_id` char(36) NOT NULL,
	`student_id` char(36),
	`kind` enum('COMPLAINT','FEEDBACK','SUGGESTION') NOT NULL,
	`topic` enum('SCHOOL','STUDENT_PROGRESS','TEACHING','FACILITIES','FEES','TRANSPORT','OTHER') NOT NULL DEFAULT 'SCHOOL',
	`subject` varchar(150) NOT NULL,
	`body` text NOT NULL,
	`status` enum('OPEN','IN_PROGRESS','RESOLVED','CLOSED') NOT NULL DEFAULT 'OPEN',
	`assigned_to` char(36),
	`unread_by_school` boolean NOT NULL DEFAULT true,
	`unread_by_parent` boolean NOT NULL DEFAULT false,
	`last_activity_at` datetime(3) NOT NULL,
	`resolved_at` datetime(3),
	`created_by` char(36),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `parent_messages_id` PRIMARY KEY(`id`),
	CONSTRAINT `parent_messages_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `parent_messages_tenant_id_uq` UNIQUE(`tenant_id`,`id`),
	CONSTRAINT `parent_messages_reference_uq` UNIQUE(`tenant_id`,`reference_number`),
	INDEX `parent_messages_status_idx` (`tenant_id`,`kind`,`status`,`last_activity_at`),
	INDEX `parent_messages_guardian_idx` (`tenant_id`,`guardian_id`)
);
CREATE TABLE IF NOT EXISTS `parent_message_replies` (
	`id` char(36) NOT NULL,
	`tenant_id` char(36) NOT NULL,
	`message_id` char(36) NOT NULL,
	`author` enum('PARENT','SCHOOL') NOT NULL,
	`author_user_id` char(36),
	`author_name` varchar(150) NOT NULL,
	`body` text NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `parent_message_replies_id` PRIMARY KEY(`id`),
	CONSTRAINT `parent_message_replies_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`),
	CONSTRAINT `parent_message_replies_message_fk` FOREIGN KEY (`tenant_id`,`message_id`) REFERENCES `parent_messages`(`tenant_id`,`id`),
	INDEX `parent_message_replies_message_idx` (`tenant_id`,`message_id`,`created_at`)
);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('e912059964ea5a1247a263305de5003c954aee2eb11d4dcee008f61ba39c0cda', 1793700000000);

-- ===== 0047_optional_login_email =====
-- Optional login email (6 Nov 2026). Every login signs in with email + password OR mobile number
-- + password, so a login needs at least one of them and email may be empty. Parent logins that
-- had a placeholder address (guardian-…@parents.invalid) get no email instead.
ALTER TABLE `users` MODIFY `email` varchar(254) NULL;
UPDATE `users` SET `email` = NULL WHERE `email` LIKE '%@parents.invalid';
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('ac9d588f22e175cff29877d48aa398e477a9adc3996d00c1eecca815eb8ce669', 1793800000000);

-- ===== 0048_upi_payment_method =====
-- UPI for subscription payments (9 Nov 2026, U11). India has no "mobile money": the old
-- MOBILE_MONEY code (shown as "UPI" by the admin panel) becomes UPI, and MOBILE_MONEY is dropped.
-- School fee payments already have UPI in their enum; only the API's allowed list changed.
ALTER TABLE `subscription_payments` MODIFY COLUMN `method` enum('CASH','BANK_TRANSFER','CHEQUE','CARD','MOBILE_MONEY','UPI','OTHER') NOT NULL;
UPDATE `subscription_payments` SET `method` = 'UPI' WHERE `method` = 'MOBILE_MONEY';
ALTER TABLE `subscription_payments` MODIFY COLUMN `method` enum('CASH','BANK_TRANSFER','CHEQUE','CARD','UPI','OTHER') NOT NULL;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('80c019fa11b701f458732836899c60da9abdf3be4dfc7dbbfd84c428c749acfa', 1793900000000);

-- ===== 0049_school_app_switches =====
-- Simple product mode (15 Nov 2026): no plans or subscriptions. The Super Admin switches the
-- Teacher app and the Parent app on or off per school, stored as an ADMIN_OVERRIDE GRANT on
-- `teachers.mobile_app` / `parent_portal`. Existing schools keep the apps their plan gave them:
-- a school with an active plan grant for an app (and no override for it) gets the switch on.
-- No schema change; plan and subscription rows are kept as they are.
INSERT INTO `entitlements` (`id`, `tenant_id`, `feature_id`, `source_type`, `effect`, `status`, `starts_at`, `reason`)
SELECT UUID(), g.`tenant_id`, g.`feature_id`, 'ADMIN_OVERRIDE', 'GRANT', 'ACTIVE', NOW(3),
       'App kept on when plans were switched off'
FROM (
  SELECT DISTINCT e.`tenant_id`, e.`feature_id`
  FROM `entitlements` e
  JOIN `features` f ON f.`id` = e.`feature_id`
  JOIN `tenants` t ON t.`id` = e.`tenant_id`
  WHERE f.`code` IN ('teachers.mobile_app', 'parent_portal')
    AND e.`source_type` IN ('PLAN', 'ADD_ON', 'CUSTOM_CONTRACT')
    AND e.`effect` = 'GRANT'
    AND e.`status` = 'ACTIVE'
    AND (e.`ends_at` IS NULL OR e.`ends_at` > NOW(3))
    AND t.`status` <> 'ARCHIVED'
) g
WHERE NOT EXISTS (
  SELECT 1 FROM `entitlements` o
  WHERE o.`tenant_id` = g.`tenant_id` AND o.`feature_id` = g.`feature_id`
    AND o.`source_type` = 'ADMIN_OVERRIDE' AND o.`status` = 'ACTIVE'
);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('917c0cfb73259a3cd58ecb723032f975fc3ee3338358fb7b002721065ca9af14', 1794000000000);

-- ===== 0050_school_payments =====
-- School payments (20 Nov 2026): the yearly platform fee each school pays us, offline, in
-- agreed instalments. Reuses the subscription invoice / payment tables: an invoice of kind
-- SESSION_FEE is one school's fee for one session (Indian financial year, e.g. 2026-27).
ALTER TABLE `subscription_invoices`
  ADD COLUMN `kind` enum('SUBSCRIPTION','SESSION_FEE') NOT NULL DEFAULT 'SUBSCRIPTION' AFTER `invoice_number`,
  ADD COLUMN `session` varchar(7) NULL AFTER `kind`,
  ADD COLUMN `discount_reason` varchar(300) NULL AFTER `discount_minor`;
CREATE INDEX `subscription_invoices_session_idx` ON `subscription_invoices` (`kind`, `session`);
CREATE TABLE `billing_instalments` (
  `id` char(36) NOT NULL,
  `invoice_id` char(36) NOT NULL,
  `seq` int NOT NULL,
  `amount_minor` bigint NOT NULL,
  `due_date` date NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `billing_instalments_invoice_seq_uq` (`invoice_id`, `seq`),
  CONSTRAINT `billing_instalments_invoice_fk` FOREIGN KEY (`invoice_id`) REFERENCES `subscription_invoices` (`id`)
);
CREATE TABLE `platform_settings` (
  `setting_key` varchar(100) NOT NULL,
  `value` json NOT NULL,
  `updated_by` char(36) NULL,
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`setting_key`)
);
INSERT INTO `platform_settings` (`setting_key`, `value`) VALUES ('school_payments.default_fee_minor', '1000000');
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('048001464b67f606dadf964317a83ee73faa78e675c55df6b902d4555b766abe', 1794100000000);

-- ===== 0051_school_usage_limits =====
-- School usage limits (27 Nov 2026): the Super Admin can cap a school's file storage and set a
-- database size threshold. NULL = no limit. Storage is enforced on upload; the database figure
-- is an estimate, so its limit only flags the school on the Usage page.
ALTER TABLE `tenant_settings`
  ADD COLUMN `storage_limit_mb` int NULL,
  ADD COLUMN `database_limit_mb` int NULL;
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('f0b450f627e3752820100caca11a32493561280e42630469d96b34eced5fc83d', 1794200000000);

-- ===== 0052_monitoring =====
-- Monitoring (27 Nov 2026): traffic per school / app / section, daily active users, and
-- errors (API failures and admin panel crashes) for the Super Admin's Monitoring page.
-- tenant_id '' = platform staff or signed-out calls. Plain types only (MariaDB-safe).
CREATE TABLE `activity_hourly` (
  `bucket` datetime(3) NOT NULL,
  `tenant_id` varchar(36) NOT NULL DEFAULT '',
  `app` varchar(16) NOT NULL,
  `section` varchar(32) NOT NULL,
  `requests` int NOT NULL DEFAULT 0,
  `failed` int NOT NULL DEFAULT 0,
  `errors` int NOT NULL DEFAULT 0,
  `crashes` int NOT NULL DEFAULT 0,
  `total_ms` bigint NOT NULL DEFAULT 0,
  `slow` int NOT NULL DEFAULT 0,
  PRIMARY KEY (`bucket`, `tenant_id`, `app`, `section`),
  KEY `activity_hourly_tenant_idx` (`tenant_id`, `bucket`)
);
CREATE TABLE `activity_users_daily` (
  `day` date NOT NULL,
  `tenant_id` varchar(36) NOT NULL DEFAULT '',
  `user_id` char(36) NOT NULL,
  `app` varchar(16) NOT NULL,
  `requests` int NOT NULL DEFAULT 0,
  `last_seen_at` datetime(3) NOT NULL,
  PRIMARY KEY (`day`, `tenant_id`, `user_id`, `app`),
  KEY `activity_users_daily_tenant_idx` (`tenant_id`, `day`)
);
CREATE TABLE `error_issues` (
  `id` char(40) NOT NULL,
  `kind` enum('SERVER_ERROR','REJECTED','CRASH','NETWORK') NOT NULL,
  `source` varchar(16) NOT NULL,
  `title` varchar(300) NOT NULL,
  `code` varchar(64) NULL,
  `place` varchar(200) NULL,
  `section` varchar(32) NULL,
  `occurrences` int NOT NULL DEFAULT 0,
  `first_seen_at` datetime(3) NOT NULL,
  `last_seen_at` datetime(3) NOT NULL,
  `status` enum('OPEN','RESOLVED') NOT NULL DEFAULT 'OPEN',
  `resolved_at` datetime(3) NULL,
  `resolved_by` char(36) NULL,
  PRIMARY KEY (`id`),
  KEY `error_issues_last_seen_idx` (`status`, `last_seen_at`)
);
CREATE TABLE `error_issue_daily` (
  `issue_id` char(40) NOT NULL,
  `day` date NOT NULL,
  `tenant_id` varchar(36) NOT NULL DEFAULT '',
  `count` int NOT NULL DEFAULT 0,
  PRIMARY KEY (`issue_id`, `day`, `tenant_id`),
  KEY `error_issue_daily_day_idx` (`day`)
);
CREATE TABLE `error_events` (
  `id` char(36) NOT NULL,
  `issue_id` char(40) NOT NULL,
  `occurred_at` datetime(3) NOT NULL,
  `tenant_id` char(36) NULL,
  `user_id` char(36) NULL,
  `app` varchar(16) NOT NULL,
  `request_id` varchar(64) NULL,
  `method` varchar(8) NULL,
  `path` varchar(300) NULL,
  `status` int NULL,
  `message` varchar(1000) NOT NULL,
  `stack` text NULL,
  `context` json NULL,
  PRIMARY KEY (`id`),
  KEY `error_events_issue_idx` (`issue_id`, `occurred_at`),
  KEY `error_events_tenant_idx` (`tenant_id`, `occurred_at`),
  KEY `error_events_occurred_idx` (`occurred_at`)
);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('43bab54d8806136d8e41ae9df9d6f4b5560ebdf0bb9b098c5ecd551f987728b3', 1794300000000);

-- ===== 0053_request_logs =====
-- Request log (29 Nov 2026): one row per API call and per app crash report, so the Super Admin
-- can see who did what, when, and why it failed (Monitoring › Logs). Successful calls are kept
-- 14 days, failures 30 days. Plain types only (MariaDB-safe).
CREATE TABLE `request_logs` (
  `id` char(36) NOT NULL,
  `at` datetime(3) NOT NULL,
  `kind` enum('REQUEST','CRASH','NETWORK') NOT NULL DEFAULT 'REQUEST',
  `tenant_id` char(36) NULL,
  `user_id` char(36) NULL,
  `actor` varchar(12) NOT NULL,
  `app` varchar(16) NOT NULL,
  `section` varchar(32) NULL,
  `method` varchar(8) NOT NULL,
  `route` varchar(200) NULL,
  `path` varchar(500) NOT NULL,
  `query` varchar(1000) NULL,
  `status` int NULL,
  `duration_ms` int NULL,
  `request_id` varchar(64) NULL,
  `ip` varchar(45) NULL,
  `user_agent` varchar(300) NULL,
  `app_version` varchar(40) NULL,
  `error_code` varchar(64) NULL,
  `error_message` varchar(1000) NULL,
  `error_detail` text NULL,
  `issue_id` char(40) NULL,
  `body` json NULL,
  PRIMARY KEY (`id`),
  KEY `request_logs_at_idx` (`at`),
  KEY `request_logs_tenant_idx` (`tenant_id`, `at`),
  KEY `request_logs_user_idx` (`user_id`, `at`),
  KEY `request_logs_status_idx` (`status`, `at`),
  KEY `request_logs_request_idx` (`request_id`),
  KEY `request_logs_issue_idx` (`issue_id`, `at`)
);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('ad16b4f169e5bae8ba88e8891ee0b51658d30aa6ae7ed2926319885b74bc96cc', 1794400000000);

-- ===== 0054_system_health =====
-- Server health (29 Nov 2026): a heartbeat from the API every 30 s, start / stop / crash events,
-- and each period the API or its database was down, with the reason (Monitoring › Uptime).
CREATE TABLE `system_heartbeats` (
  `at` datetime(3) NOT NULL,
  `instance_id` char(36) NOT NULL,
  `rss_mb` int NOT NULL,
  `heap_mb` int NOT NULL,
  `cpu_pct` int NOT NULL,
  `lag_ms` int NOT NULL,
  `requests` int NOT NULL DEFAULT 0,
  `errors` int NOT NULL DEFAULT 0,
  `version` varchar(64) NULL,
  PRIMARY KEY (`at`, `instance_id`),
  KEY `system_heartbeats_instance_idx` (`instance_id`, `at`)
);
CREATE TABLE `system_events` (
  `id` char(36) NOT NULL,
  `at` datetime(3) NOT NULL,
  `instance_id` char(36) NOT NULL,
  `kind` enum('STARTED','STOPPED','CRASHED','DB_DOWN','DB_UP') NOT NULL,
  `detail` text NULL,
  `version` varchar(64) NULL,
  `host` varchar(120) NULL,
  PRIMARY KEY (`id`),
  KEY `system_events_at_idx` (`at`),
  KEY `system_events_instance_idx` (`instance_id`, `at`)
);
CREATE TABLE `system_outages` (
  `id` char(36) NOT NULL,
  `kind` enum('SERVER','DATABASE') NOT NULL,
  `started_at` datetime(3) NOT NULL,
  `ended_at` datetime(3) NOT NULL,
  `duration_ms` int NOT NULL,
  `reason_kind` enum('DEPLOY','SHUTDOWN','CRASH','UNKNOWN','DATABASE') NOT NULL,
  `reason` varchar(500) NOT NULL,
  `detail` text NULL,
  `version_before` varchar(64) NULL,
  `version_after` varchar(64) NULL,
  `last_rss_mb` int NULL,
  `last_lag_ms` int NULL,
  PRIMARY KEY (`id`),
  KEY `system_outages_started_idx` (`started_at`)
);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('4a3cf2453035fbb3bb11512e9efd4682f97268bb7af4b295d5cfe00e9758bb65', 1794500000000);

-- ===== 0055_email =====
-- Email (29 Nov 2026): every email the platform tries to send, with its status and the reason
-- when it was not sent. tenant_id NULL = sent by the agency. body_html stays NULL for emails
-- that carry one-time sign-in links. SMTP settings live in platform_settings ('mail').
CREATE TABLE `email_messages` (
  `id` char(36) NOT NULL,
  `tenant_id` char(36) NULL,
  `template_key` varchar(60) NOT NULL,
  `sender` enum('NOREPLY','SUBSCRIPTION','MARKETING','INFO','REMINDER') NOT NULL,
  `to_email` varchar(254) NULL,
  `to_name` varchar(160) NULL,
  `recipient_type` enum('GUARDIAN','TEACHER','USER','SCHOOL','SUBSCRIBER','OTHER') NOT NULL,
  `recipient_id` char(36) NULL,
  `subject` varchar(300) NOT NULL,
  `body_html` mediumtext NULL,
  `status` enum('QUEUED','SENT','FAILED','SKIPPED') NOT NULL,
  `reason_code` enum('NO_EMAIL','EMAIL_OFF','UNSUBSCRIBED','INVALID_ADDRESS','MAIL_NOT_SET_UP','AUTH_FAILED','SERVER_UNREACHABLE','RECIPIENT_REJECTED','TEMPORARY_REJECT','DAILY_LIMIT','OTHER') NULL,
  `reason_detail` varchar(500) NULL,
  `attempts` int NOT NULL DEFAULT 0,
  `smtp_message_id` varchar(255) NULL,
  `source_event_id` char(36) NULL,
  `sent_at` datetime(3) NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `email_messages_event_to_template_uq` (`source_event_id`, `to_email`, `template_key`),
  KEY `email_messages_tenant_created_idx` (`tenant_id`, `created_at`),
  KEY `email_messages_sender_status_sent_idx` (`sender`, `status`, `sent_at`),
  CONSTRAINT `email_messages_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants` (`id`)
);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('3d750a50c59dfdacbd7894888aa69d558bc8ddc2c6092554b0dd35ac4e783c87', 1794600000000);

-- ===== 0056_email_suite =====
-- Email suite (29 Nov 2026): action-email templates, subscribers, mailings, tracking
-- (opens, clicks, helpful votes), questions from emails, retries.
-- tenant_key '' = the agency (platform); otherwise the school id.
ALTER TABLE `email_messages`
  ADD `body_text` mediumtext NULL,
  ADD `next_attempt_at` datetime(3) NULL,
  ADD `ref_id` char(36) NULL,
  ADD `mailing_id` char(36) NULL,
  ADD `run_id` char(36) NULL,
  ADD `token_hash` char(64) NULL,
  ADD `links` json NULL,
  ADD `first_opened_at` datetime(3) NULL,
  ADD `open_count` int NOT NULL DEFAULT 0,
  ADD `first_clicked_at` datetime(3) NULL,
  ADD `click_count` int NOT NULL DEFAULT 0,
  ADD `helpful` enum('YES','NO') NULL,
  ADD `helpful_comment` varchar(500) NULL,
  ADD UNIQUE KEY `email_messages_token_uq` (`token_hash`),
  ADD KEY `email_messages_retry_idx` (`status`, `next_attempt_at`),
  ADD KEY `email_messages_mailing_idx` (`mailing_id`, `run_id`);
CREATE TABLE `email_templates` (
  `id` char(36) NOT NULL,
  `tenant_key` varchar(36) NOT NULL DEFAULT '',
  `template_key` varchar(60) NOT NULL,
  `enabled` boolean NOT NULL DEFAULT true,
  `audience` varchar(40) NOT NULL,
  `fields` json NOT NULL,
  `updated_by` char(36) NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `email_templates_owner_key_uq` (`tenant_key`, `template_key`)
);
CREATE TABLE `email_subscribers` (
  `id` char(36) NOT NULL,
  `tenant_key` varchar(36) NOT NULL DEFAULT '',
  `email` varchar(254) NOT NULL,
  `name` varchar(160) NULL,
  `source` enum('MANUAL','GUARDIAN','TEACHER','SCHOOL') NOT NULL DEFAULT 'MANUAL',
  `source_id` char(36) NULL,
  `status` enum('SUBSCRIBED','UNSUBSCRIBED') NOT NULL DEFAULT 'SUBSCRIBED',
  `unsubscribed_at` datetime(3) NULL,
  `unsubscribe_reason` enum('TOO_MANY','NOT_RELEVANT','NEVER_SIGNED_UP','NOT_USEFUL','OTHER') NULL,
  `unsubscribe_text` varchar(500) NULL,
  `unsubscribe_message_id` char(36) NULL,
  `created_by` char(36) NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `email_subscribers_owner_email_uq` (`tenant_key`, `email`),
  KEY `email_subscribers_owner_status_idx` (`tenant_key`, `status`)
);
CREATE TABLE `email_mailings` (
  `id` char(36) NOT NULL,
  `tenant_key` varchar(36) NOT NULL DEFAULT '',
  `name` varchar(150) NOT NULL,
  `sender` enum('NOREPLY','SUBSCRIPTION','MARKETING','INFO','REMINDER') NOT NULL,
  `fields` json NOT NULL,
  `mode` enum('MANUAL','AUTO') NOT NULL DEFAULT 'MANUAL',
  `frequency` enum('ONCE','DAILY','WEEKLY','MONTHLY') NULL,
  `weekday` tinyint NULL,
  `month_day` tinyint NULL,
  `send_time` char(5) NULL,
  `start_date` date NULL,
  `end_date` date NULL,
  `next_run_at` datetime(3) NULL,
  `last_run_at` datetime(3) NULL,
  `status` enum('DRAFT','ACTIVE','PAUSED','FINISHED') NOT NULL DEFAULT 'DRAFT',
  `created_by` char(36) NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `email_mailings_owner_idx` (`tenant_key`, `created_at`),
  KEY `email_mailings_due_idx` (`status`, `mode`, `next_run_at`)
);
CREATE TABLE `email_mailing_runs` (
  `id` char(36) NOT NULL,
  `mailing_id` char(36) NOT NULL,
  `tenant_key` varchar(36) NOT NULL DEFAULT '',
  `trigger` enum('MANUAL','SCHEDULE') NOT NULL,
  `recipients` int NOT NULL DEFAULT 0,
  `started_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `email_mailing_runs_mailing_idx` (`mailing_id`, `started_at`)
);
CREATE TABLE `email_queries` (
  `id` char(36) NOT NULL,
  `tenant_key` varchar(36) NOT NULL DEFAULT '',
  `message_id` char(36) NULL,
  `from_email` varchar(254) NOT NULL,
  `from_name` varchar(160) NULL,
  `question` text NOT NULL,
  `status` enum('OPEN','ANSWERED','CLOSED') NOT NULL DEFAULT 'OPEN',
  `answer` text NULL,
  `answered_by` char(36) NULL,
  `answered_at` datetime(3) NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `email_queries_owner_status_idx` (`tenant_key`, `status`, `created_at`)
);
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('c81207b5ee49ec8b7de2ea430415be25f407960e957af157cdfea505abb262bc', 1794700000000);

-- ===== 0057_email_revamp =====
-- Email revamp (5 Dec 2026): per-school mail server and daily limit, one-off and subscription
-- sends with recipients worked out from rules, attachments, important emails, named lists.
ALTER TABLE `tenant_settings`
  ADD `email_own_server_allowed` boolean NOT NULL DEFAULT false,
  ADD `email_daily_limit` int NULL;
ALTER TABLE `email_messages`
  MODIFY `reason_code` enum('NO_EMAIL','EMAIL_OFF','UNSUBSCRIBED','INVALID_ADDRESS','MAIL_NOT_SET_UP','AUTH_FAILED','SERVER_UNREACHABLE','RECIPIENT_REJECTED','TEMPORARY_REJECT','DAILY_LIMIT','SCHOOL_LIMIT','OTHER') NULL,
  ADD `server` enum('SHARED','OWN') NULL,
  ADD `important` boolean NOT NULL DEFAULT false,
  ADD `list_id` char(36) NULL,
  ADD KEY `email_messages_server_status_sent_idx` (`tenant_id`, `server`, `status`, `sent_at`);
ALTER TABLE `email_mailings`
  ADD `kind` enum('SEND','SUBSCRIPTION') NOT NULL DEFAULT 'SUBSCRIPTION',
  ADD `audience` json NULL,
  ADD `body` mediumtext NULL,
  ADD `attachments` json NULL,
  ADD `important` boolean NOT NULL DEFAULT false;
ALTER TABLE `email_mailing_runs`
  ADD `skipped` int NOT NULL DEFAULT 0;
CREATE TABLE `email_lists` (
  `id` char(36) NOT NULL,
  `tenant_key` varchar(36) NOT NULL DEFAULT '',
  `name` varchar(100) NOT NULL,
  `description` varchar(300) NULL,
  `created_by` char(36) NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `email_lists_owner_name_uq` (`tenant_key`, `name`)
);
CREATE TABLE `email_list_members` (
  `list_id` char(36) NOT NULL,
  `subscriber_id` char(36) NOT NULL,
  `status` enum('SUBSCRIBED','UNSUBSCRIBED') NOT NULL DEFAULT 'SUBSCRIBED',
  `unsubscribed_at` datetime(3) NULL,
  `unsubscribe_reason` enum('TOO_MANY','NOT_RELEVANT','NEVER_SIGNED_UP','NOT_USEFUL','OTHER') NULL,
  `unsubscribe_text` varchar(500) NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`list_id`, `subscriber_id`),
  KEY `email_list_members_subscriber_idx` (`subscriber_id`)
);
-- Each owner's existing subscribers become the list "Subscribers"; existing mailings send to it.
INSERT INTO `email_lists` (`id`, `tenant_key`, `name`, `description`)
  SELECT UUID(), o.`tenant_key`, 'Subscribers', 'Everyone who was on the subscriber list before lists existed'
  FROM (SELECT DISTINCT `tenant_key` FROM `email_subscribers`
        UNION SELECT DISTINCT `tenant_key` FROM `email_mailings`) o;
INSERT INTO `email_list_members` (`list_id`, `subscriber_id`, `status`, `unsubscribed_at`, `unsubscribe_reason`, `unsubscribe_text`)
  SELECT l.`id`, s.`id`, s.`status`, s.`unsubscribed_at`, s.`unsubscribe_reason`, s.`unsubscribe_text`
  FROM `email_subscribers` s JOIN `email_lists` l ON l.`tenant_key` = s.`tenant_key` AND l.`name` = 'Subscribers';
UPDATE `email_mailings` m JOIN `email_lists` l ON l.`tenant_key` = m.`tenant_key` AND l.`name` = 'Subscribers'
  SET m.`audience` = JSON_ARRAY(JSON_OBJECT('type', 'lists', 'ids', JSON_ARRAY(l.`id`)));
INSERT INTO `__drizzle_migrations` (`hash`,`created_at`) VALUES ('0cc3a04baf9b8aadfdc9e8f35ee6888c0f12150afc256b44971890ae4e1231e5', 1794800000000);
