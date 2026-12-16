ALTER TABLE "leads" ADD COLUMN "submission_key" text;--> statement-breakpoint
CREATE INDEX "leads_submission_key_idx" ON "leads" USING btree ("submission_key");