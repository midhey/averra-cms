CREATE TABLE "learn_reference_articles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"key" text NOT NULL,
	"draft" jsonb NOT NULL,
	"published" jsonb,
	"version" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "learn_reference_articles" ADD CONSTRAINT "learn_reference_articles_site_course_fk" FOREIGN KEY ("site_id","course_id") REFERENCES "public"."learn_courses"("site_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "learn_reference_articles_site_key_unique" ON "learn_reference_articles" USING btree ("site_id","key");--> statement-breakpoint
CREATE INDEX "learn_reference_articles_course_id_idx" ON "learn_reference_articles" USING btree ("course_id");