CREATE TABLE "learn_paid_module_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"module_id" text NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "learn_paid_module_access_target_unique" UNIQUE("student_id","course_id","module_id")
);
--> statement-breakpoint
CREATE TABLE "learn_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"student_id" uuid,
	"product_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"module_id" text,
	"unit_id" uuid,
	"title" text NOT NULL,
	"price_kopecks" integer NOT NULL,
	"duration_days" integer,
	"currency" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"provider" text NOT NULL,
	"provider_payment_id" text,
	"return_url" text NOT NULL,
	"confirmation_url" text,
	"test" boolean,
	"method" text,
	"cancellation_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_checked_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"refunded_at" timestamp with time zone,
	"refund_id" uuid,
	"provider_refund_id" text,
	"refund_requested_at" timestamp with time zone,
	"refund_status" text,
	"access_id" uuid,
	"access_expires_before" timestamp with time zone,
	"receipt_registered_at" timestamp with time zone,
	"receipt_url" text,
	"receipt_marked_by" uuid,
	CONSTRAINT "learn_payments_provider_id_unique" UNIQUE("provider","provider_payment_id")
);
--> statement-breakpoint
CREATE TABLE "learn_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"module_id" text,
	"unit_id" uuid,
	"title" text NOT NULL,
	"price_kopecks" integer NOT NULL,
	"duration_days" integer,
	"visible" boolean DEFAULT true NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "learn_products_single_target" CHECK (num_nonnulls("learn_products"."module_id", "learn_products"."unit_id") <= 1),
	CONSTRAINT "learn_products_price_positive" CHECK ("learn_products"."price_kopecks" > 0),
	CONSTRAINT "learn_products_duration_positive" CHECK ("learn_products"."duration_days" > 0)
);
--> statement-breakpoint
CREATE TABLE "learn_sales_settings" (
	"site_id" uuid PRIMARY KEY NOT NULL,
	"offer_path" text,
	"receipt_mode" text DEFAULT 'manual' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "learn_paid_module_access" ADD CONSTRAINT "learn_paid_module_access_student_id_learn_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."learn_students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_paid_module_access" ADD CONSTRAINT "learn_paid_module_access_course_id_learn_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."learn_courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_payments" ADD CONSTRAINT "learn_payments_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_payments" ADD CONSTRAINT "learn_payments_student_id_learn_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."learn_students"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_payments" ADD CONSTRAINT "learn_payments_product_id_learn_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."learn_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_payments" ADD CONSTRAINT "learn_payments_receipt_marked_by_users_id_fk" FOREIGN KEY ("receipt_marked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_products" ADD CONSTRAINT "learn_products_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_sales_settings" ADD CONSTRAINT "learn_sales_settings_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "learn_paid_module_access_course_idx" ON "learn_paid_module_access" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "learn_payments_site_created_idx" ON "learn_payments" USING btree ("site_id","created_at");--> statement-breakpoint
CREATE INDEX "learn_payments_student_product_idx" ON "learn_payments" USING btree ("student_id","product_id");--> statement-breakpoint
CREATE INDEX "learn_payments_access_idx" ON "learn_payments" USING btree ("access_id");--> statement-breakpoint
CREATE INDEX "learn_products_site_course_idx" ON "learn_products" USING btree ("site_id","course_id");