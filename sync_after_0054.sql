-- EduSphere: sync migrations after #0054. Run in sms_dev. DDL auto-commits: if a step fails, stop and report it.
CREATE TABLE IF NOT EXISTS `__drizzle_migrations` (id serial primary key, hash text not null, created_at bigint);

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
