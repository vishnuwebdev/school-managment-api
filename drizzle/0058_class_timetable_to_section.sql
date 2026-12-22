-- 22 Dec 2026: a class's own timetable (periods with no section) was hidden once the class got
-- sections, while its lessons still kept teachers and rooms busy. Sections now take it over when
-- the first one is added; this moves what is already stranded where the class has exactly one
-- open section that year. Classes with several sections are left for the school to sort out.
UPDATE `timetable_periods` p
JOIN (
  SELECT `tenant_id`, `academic_year_id`, `class_id`, MIN(`id`) AS `section_id`
  FROM `academic_sections`
  WHERE `status` IN ('ACTIVE', 'DRAFT')
  GROUP BY `tenant_id`, `academic_year_id`, `class_id`
  HAVING COUNT(*) = 1
) s ON s.`tenant_id` = p.`tenant_id`
   AND s.`academic_year_id` = p.`academic_year_id`
   AND s.`class_id` = p.`academic_class_id`
SET p.`academic_section_id` = s.`section_id`
WHERE p.`academic_section_id` IS NULL
  AND p.`academic_class_id` IS NOT NULL;
