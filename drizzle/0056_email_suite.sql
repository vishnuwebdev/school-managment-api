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
--> statement-breakpoint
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
--> statement-breakpoint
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
--> statement-breakpoint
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
--> statement-breakpoint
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
--> statement-breakpoint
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
