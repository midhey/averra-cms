-- Перенос прогресса из файла EnglishBook раньше включался в каждом кабинете и раскладывал уроки в
-- курсы english и english-it. Теперь формат и курсы задаёт настройка кабинета. Сохраняем прежнее
-- поведение там, где эти курсы уже есть: ученики таких сайтов могут переносить файлы и дальше
UPDATE "sites" SET "settings" = "settings" || '{"progressImport":{"format":"englishbook","courses":{"main":"english","it":"english-it"}}}'::jsonb WHERE "settings" -> 'progressImport' IS NULL AND EXISTS (SELECT 1 FROM "learn_courses" WHERE "learn_courses"."site_id" = "sites"."id" AND "learn_courses"."slug" IN ('english', 'english-it'));
