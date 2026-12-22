ALTER TABLE "leads" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "site_users" ADD COLUMN "consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "site_users" ADD COLUMN "consent_text" text;--> statement-breakpoint
ALTER TABLE "site_users" ADD COLUMN "consent_policy_url" text;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_account_id_site_users_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."site_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "leads_account_id_idx" ON "leads" USING btree ("account_id");