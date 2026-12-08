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
--> statement-breakpoint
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
--> statement-breakpoint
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
--> statement-breakpoint
CREATE TABLE `error_issue_daily` (
  `issue_id` char(40) NOT NULL,
  `day` date NOT NULL,
  `tenant_id` varchar(36) NOT NULL DEFAULT '',
  `count` int NOT NULL DEFAULT 0,
  PRIMARY KEY (`issue_id`, `day`, `tenant_id`),
  KEY `error_issue_daily_day_idx` (`day`)
);
--> statement-breakpoint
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
