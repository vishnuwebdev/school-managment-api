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
--> statement-breakpoint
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
--> statement-breakpoint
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
