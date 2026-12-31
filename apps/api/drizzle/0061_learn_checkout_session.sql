ALTER TABLE "learn_payments" ADD COLUMN "checkout_unit" text;--> statement-breakpoint
ALTER TABLE "learn_payments" ADD COLUMN "checkout_lesson" text;--> statement-breakpoint
ALTER TABLE "site_sessions" ADD COLUMN "registration_id" uuid;