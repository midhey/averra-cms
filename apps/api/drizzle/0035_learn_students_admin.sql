CREATE TABLE "learn_module_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"module_id" text NOT NULL,
	"granted_by" uuid,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "learn_module_access_target_unique" UNIQUE("student_id","course_id","module_id")
);
--> statement-breakpoint
CREATE TABLE "learn_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"grant" jsonb,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learn_invitations_site_email_unique" UNIQUE("site_id","email")
);
--> statement-breakpoint
ALTER TABLE "learn_students" ADD COLUMN "last_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "learn_module_access" ADD CONSTRAINT "learn_module_access_student_id_learn_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."learn_students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_module_access" ADD CONSTRAINT "learn_module_access_course_id_learn_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."learn_courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_module_access" ADD CONSTRAINT "learn_module_access_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_invitations" ADD CONSTRAINT "learn_invitations_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_invitations" ADD CONSTRAINT "learn_invitations_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "learn_module_access_course_idx" ON "learn_module_access" USING btree ("course_id");