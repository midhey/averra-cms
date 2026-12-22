-- Люди сайта и их сессии — в ядре, а не в Learn (modules/accounts). Ученики переезжают сюда с тем же id
CREATE TABLE "site_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	CONSTRAINT "site_sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "site_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "site_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_verifications_identifier_unique" UNIQUE("identifier")
);
--> statement-breakpoint
ALTER TABLE "learn_students" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "learn_students" ALTER COLUMN "name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "learn_students" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "site_accounts" ADD CONSTRAINT "site_accounts_user_id_site_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."site_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_sessions" ADD CONSTRAINT "site_sessions_user_id_site_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."site_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_users" ADD CONSTRAINT "site_users_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_accounts_user_id_idx" ON "site_accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "site_sessions_user_id_idx" ON "site_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "site_sessions_expires_at_idx" ON "site_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "site_users_site_id_idx" ON "site_users" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "site_verifications_expires_at_idx" ON "site_verifications" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "learn_students" ADD CONSTRAINT "learn_students_user_id_site_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."site_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_students" ADD CONSTRAINT "learn_students_user_id_unique" UNIQUE("user_id");--> statement-breakpoint
INSERT INTO "site_users" ("id", "site_id", "email", "name", "email_verified", "image", "created_at", "updated_at")
SELECT "id", "site_id", "email", "name", "email_verified", "image", "created_at", "updated_at" FROM "learn_students" WHERE "email" IS NOT NULL;--> statement-breakpoint
UPDATE "learn_students" SET "user_id" = "id" WHERE "email" IS NOT NULL;--> statement-breakpoint
-- Токены прежние, поэтому никого не разлогинивает
INSERT INTO "site_sessions" ("id", "user_id", "token", "expires_at", "created_at", "updated_at", "user_agent")
SELECT "id", "user_id", "token", "expires_at", "created_at", "updated_at", "user_agent" FROM "learn_sessions";--> statement-breakpoint
INSERT INTO "site_verifications" ("id", "identifier", "value", "expires_at", "created_at", "updated_at")
SELECT "id", "identifier", "value", "expires_at", "created_at", "updated_at" FROM "learn_verifications";--> statement-breakpoint
-- Копии токенов и кодов в прежних таблицах не нужны: при откате на прежнюю версию ученик войдёт заново
DELETE FROM "learn_sessions";--> statement-breakpoint
DELETE FROM "learn_verifications";
