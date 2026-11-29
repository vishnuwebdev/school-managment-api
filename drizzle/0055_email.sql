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
