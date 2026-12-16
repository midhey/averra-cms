-- IP в сессиях не храним (152-ФЗ): новые сессии его уже не пишут (auth.ts, student-auth.ts),
-- а здесь стираем то, что Better Auth записал раньше. Колонки остаются: их знает прежний код
-- и сама Better Auth, а пустое значение им не мешает
UPDATE "sessions" SET "ip_address" = NULL WHERE "ip_address" IS NOT NULL;--> statement-breakpoint
UPDATE "learn_sessions" SET "ip_address" = NULL WHERE "ip_address" IS NOT NULL;
