-- 29 Dec 2026: daily activities of the whole school (assembly, lunch, short breaks). A period with
-- school_wide = 1 belongs to no class and is part of every class's day. Existing periods stay as they are.
ALTER TABLE `timetable_periods` ADD `school_wide` boolean NOT NULL DEFAULT false;
