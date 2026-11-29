CREATE TABLE "learn_courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"position" integer NOT NULL,
	"draft" jsonb NOT NULL,
	"published" jsonb,
	"version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "learn_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"key" text NOT NULL,
	"position" integer NOT NULL,
	"access" text DEFAULT 'locked' NOT NULL,
	"draft" jsonb NOT NULL,
	"published" jsonb,
	CONSTRAINT "learn_units_course_id_unique" UNIQUE("course_id","id"),
	CONSTRAINT "learn_units_access_valid" CHECK ("learn_units"."access" IN ('free', 'locked'))
);
--> statement-breakpoint
CREATE TABLE "learn_lessons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"unit_id" uuid NOT NULL,
	"key" text NOT NULL,
	"position" integer NOT NULL,
	"access" text,
	"draft" jsonb NOT NULL,
	"published" jsonb,
	"version" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "learn_lessons_course_id_unique" UNIQUE("course_id","id"),
	CONSTRAINT "learn_lessons_access_valid" CHECK ("learn_lessons"."access" IN ('free', 'locked'))
);
--> statement-breakpoint
CREATE TABLE "learn_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"lesson_id" uuid,
	"version" integer NOT NULL,
	"title" text NOT NULL,
	"content" jsonb NOT NULL,
	"published_by" uuid,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learn_revisions_version_positive" CHECK ("learn_revisions"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "learn_placement" (
	"course_id" uuid PRIMARY KEY NOT NULL,
	"draft" jsonb NOT NULL,
	"published" jsonb
);
--> statement-breakpoint
ALTER TABLE "learn_courses" ADD CONSTRAINT "learn_courses_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_units" ADD CONSTRAINT "learn_units_course_id_learn_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."learn_courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_lessons" ADD CONSTRAINT "learn_lessons_course_unit_fk" FOREIGN KEY ("course_id","unit_id") REFERENCES "public"."learn_units"("course_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_revisions" ADD CONSTRAINT "learn_revisions_course_id_learn_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."learn_courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_revisions" ADD CONSTRAINT "learn_revisions_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_revisions" ADD CONSTRAINT "learn_revisions_course_lesson_fk" FOREIGN KEY ("course_id","lesson_id") REFERENCES "public"."learn_lessons"("course_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_placement" ADD CONSTRAINT "learn_placement_course_id_learn_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."learn_courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "learn_courses_site_slug_unique" ON "learn_courses" USING btree ("site_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "learn_units_course_key_unique" ON "learn_units" USING btree ("course_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "learn_lessons_course_key_unique" ON "learn_lessons" USING btree ("course_id","key");--> statement-breakpoint
CREATE INDEX "learn_lessons_unit_id_idx" ON "learn_lessons" USING btree ("unit_id");--> statement-breakpoint
CREATE UNIQUE INDEX "learn_revisions_course_version_unique" ON "learn_revisions" USING btree ("course_id","version") WHERE "learn_revisions"."lesson_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "learn_revisions_lesson_version_unique" ON "learn_revisions" USING btree ("course_id","lesson_id","version");