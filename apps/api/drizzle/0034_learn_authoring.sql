CREATE TABLE "learn_unit_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"unit_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"title" text NOT NULL,
	"content" jsonb NOT NULL,
	"published_by" uuid,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learn_unit_revisions_version_positive" CHECK ("learn_unit_revisions"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "learn_lessons" ADD COLUMN "draft_position" integer;--> statement-breakpoint
ALTER TABLE "learn_lessons" ADD COLUMN "draft_access" text;--> statement-breakpoint
ALTER TABLE "learn_lessons" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "learn_units" ADD COLUMN "draft_position" integer;--> statement-breakpoint
ALTER TABLE "learn_units" ADD COLUMN "draft_access" text;--> statement-breakpoint
ALTER TABLE "learn_units" ADD COLUMN "version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "learn_units" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "learn_unit_revisions" ADD CONSTRAINT "learn_unit_revisions_unit_id_learn_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."learn_units"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_unit_revisions" ADD CONSTRAINT "learn_unit_revisions_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "learn_unit_revisions_unit_version_unique" ON "learn_unit_revisions" USING btree ("unit_id","version");