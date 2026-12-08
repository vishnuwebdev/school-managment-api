-- Email revamp (5 Dec 2026): per-school mail server and daily limit, one-off and subscription
-- sends with recipients worked out from rules, attachments, important emails, named lists.
ALTER TABLE `tenant_settings`
  ADD `email_own_server_allowed` boolean NOT NULL DEFAULT false,
  ADD `email_daily_limit` int NULL;
--> statement-breakpoint
ALTER TABLE `email_messages`
  MODIFY `reason_code` enum('NO_EMAIL','EMAIL_OFF','UNSUBSCRIBED','INVALID_ADDRESS','MAIL_NOT_SET_UP','AUTH_FAILED','SERVER_UNREACHABLE','RECIPIENT_REJECTED','TEMPORARY_REJECT','DAILY_LIMIT','SCHOOL_LIMIT','OTHER') NULL,
  ADD `server` enum('SHARED','OWN') NULL,
  ADD `important` boolean NOT NULL DEFAULT false,
  ADD `list_id` char(36) NULL,
  ADD KEY `email_messages_server_status_sent_idx` (`tenant_id`, `server`, `status`, `sent_at`);
--> statement-breakpoint
ALTER TABLE `email_mailings`
  ADD `kind` enum('SEND','SUBSCRIPTION') NOT NULL DEFAULT 'SUBSCRIPTION',
  ADD `audience` json NULL,
  ADD `body` mediumtext NULL,
  ADD `attachments` json NULL,
  ADD `important` boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE `email_mailing_runs`
  ADD `skipped` int NOT NULL DEFAULT 0;
--> statement-breakpoint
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
--> statement-breakpoint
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
--> statement-breakpoint
-- Each owner's existing subscribers become the list "Subscribers"; existing mailings send to it.
INSERT INTO `email_lists` (`id`, `tenant_key`, `name`, `description`)
  SELECT UUID(), o.`tenant_key`, 'Subscribers', 'Everyone who was on the subscriber list before lists existed'
  FROM (SELECT DISTINCT `tenant_key` FROM `email_subscribers`
        UNION SELECT DISTINCT `tenant_key` FROM `email_mailings`) o;
--> statement-breakpoint
INSERT INTO `email_list_members` (`list_id`, `subscriber_id`, `status`, `unsubscribed_at`, `unsubscribe_reason`, `unsubscribe_text`)
  SELECT l.`id`, s.`id`, s.`status`, s.`unsubscribed_at`, s.`unsubscribe_reason`, s.`unsubscribe_text`
  FROM `email_subscribers` s JOIN `email_lists` l ON l.`tenant_key` = s.`tenant_key` AND l.`name` = 'Subscribers';
--> statement-breakpoint
UPDATE `email_mailings` m JOIN `email_lists` l ON l.`tenant_key` = m.`tenant_key` AND l.`name` = 'Subscribers'
  SET m.`audience` = JSON_ARRAY(JSON_OBJECT('type', 'lists', 'ids', JSON_ARRAY(l.`id`)));
