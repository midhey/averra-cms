CREATE TABLE "learn_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"unit_id" uuid,
	"lesson_id" uuid,
	"source" text DEFAULT 'manual' NOT NULL,
	"granted_by" uuid,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "learn_access_target_unique" UNIQUE NULLS NOT DISTINCT("student_id","course_id","unit_id","lesson_id","source"),
	CONSTRAINT "learn_access_single_target" CHECK (num_nonnulls("learn_access"."unit_id", "learn_access"."lesson_id") <= 1)
);
--> statement-breakpoint
CREATE TABLE "learn_accounts" (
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
CREATE TABLE "learn_attempts" (
	"student_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"exercise" text NOT NULL,
	"answer" jsonb NOT NULL,
	"correct" boolean NOT NULL,
	"answered_at" timestamp with time zone NOT NULL,
	CONSTRAINT "learn_attempts_student_id_id_pk" PRIMARY KEY("student_id","id")
);
--> statement-breakpoint
CREATE TABLE "learn_progress" (
	"student_id" uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"score" double precision NOT NULL,
	"completed_at" text NOT NULL,
	CONSTRAINT "learn_progress_student_id_lesson_id_pk" PRIMARY KEY("student_id","lesson_id"),
	CONSTRAINT "learn_progress_score_valid" CHECK ("learn_progress"."score" BETWEEN 0 AND 1)
);
--> statement-breakpoint
CREATE TABLE "learn_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	CONSTRAINT "learn_sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "learn_stats" (
	"student_id" uuid PRIMARY KEY NOT NULL,
	"stats" jsonb NOT NULL,
	"courses" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"daily_goal_updated_at" timestamp with time zone,
	"name_updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "learn_students" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"consent_at" timestamp with time zone NOT NULL,
	"consent_text" text NOT NULL,
	"consent_policy_url" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learn_students_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "learn_sync_batches" (
	"student_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	CONSTRAINT "learn_sync_batches_student_id_id_pk" PRIMARY KEY("student_id","id")
);
--> statement-breakpoint
CREATE TABLE "learn_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learn_verifications_identifier_unique" UNIQUE("identifier")
);
--> statement-breakpoint
CREATE TABLE "learn_vocab" (
	"student_id" uuid NOT NULL,
	"key" text NOT NULL,
	"key_hash" text NOT NULL,
	"card" jsonb,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "learn_vocab_student_id_key_hash_pk" PRIMARY KEY("student_id","key_hash")
);
--> statement-breakpoint
ALTER TABLE "learn_access" ADD CONSTRAINT "learn_access_student_id_learn_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."learn_students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_access" ADD CONSTRAINT "learn_access_course_id_learn_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."learn_courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_access" ADD CONSTRAINT "learn_access_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_access" ADD CONSTRAINT "learn_access_course_unit_fk" FOREIGN KEY ("course_id","unit_id") REFERENCES "public"."learn_units"("course_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_access" ADD CONSTRAINT "learn_access_course_lesson_fk" FOREIGN KEY ("course_id","lesson_id") REFERENCES "public"."learn_lessons"("course_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_accounts" ADD CONSTRAINT "learn_accounts_user_id_learn_students_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."learn_students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_attempts" ADD CONSTRAINT "learn_attempts_student_id_learn_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."learn_students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_attempts" ADD CONSTRAINT "learn_attempts_lesson_id_learn_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."learn_lessons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_progress" ADD CONSTRAINT "learn_progress_student_id_learn_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."learn_students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_progress" ADD CONSTRAINT "learn_progress_lesson_id_learn_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."learn_lessons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_sessions" ADD CONSTRAINT "learn_sessions_user_id_learn_students_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."learn_students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_stats" ADD CONSTRAINT "learn_stats_student_id_learn_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."learn_students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_students" ADD CONSTRAINT "learn_students_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_sync_batches" ADD CONSTRAINT "learn_sync_batches_student_id_learn_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."learn_students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_vocab" ADD CONSTRAINT "learn_vocab_student_id_learn_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."learn_students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "learn_accounts_user_id_idx" ON "learn_accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "learn_attempts_lesson_id_idx" ON "learn_attempts" USING btree ("lesson_id");--> statement-breakpoint
CREATE INDEX "learn_attempts_answered_at_idx" ON "learn_attempts" USING btree ("answered_at");--> statement-breakpoint
CREATE INDEX "learn_progress_lesson_id_idx" ON "learn_progress" USING btree ("lesson_id");--> statement-breakpoint
CREATE INDEX "learn_sessions_user_id_idx" ON "learn_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "learn_sessions_expires_at_idx" ON "learn_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "learn_students_site_id_idx" ON "learn_students" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "learn_verifications_expires_at_idx" ON "learn_verifications" USING btree ("expires_at");