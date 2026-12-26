CREATE TABLE "record_moves" (
	"site_id" uuid NOT NULL,
	"from" text NOT NULL,
	"record_id" uuid NOT NULL,
	"moved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "record_moves_site_id_from_pk" PRIMARY KEY("site_id","from")
);
--> statement-breakpoint
CREATE TABLE "record_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"key" text NOT NULL,
	"title" text NOT NULL,
	"accusative" text NOT NULL,
	"section_page_id" uuid,
	"own_pages" boolean DEFAULT true NOT NULL,
	"fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "record_types_fields_array" CHECK (jsonb_typeof("record_types"."fields") = 'array')
);
--> statement-breakpoint
CREATE TABLE "records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"type_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"draft" jsonb NOT NULL,
	"published" jsonb,
	"published_title" text,
	"published_at" timestamp with time zone,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "records_published_with_title" CHECK (("records"."published" IS NULL) = ("records"."published_title" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "record_id" uuid;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "record_type_id" uuid;--> statement-breakpoint
ALTER TABLE "record_moves" ADD CONSTRAINT "record_moves_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_moves" ADD CONSTRAINT "record_moves_record_id_records_id_fk" FOREIGN KEY ("record_id") REFERENCES "public"."records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_types" ADD CONSTRAINT "record_types_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_types" ADD CONSTRAINT "record_types_section_page_id_pages_id_fk" FOREIGN KEY ("section_page_id") REFERENCES "public"."pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "records" ADD CONSTRAINT "records_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "records" ADD CONSTRAINT "records_type_id_record_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."record_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "record_moves_record_id_idx" ON "record_moves" USING btree ("record_id");--> statement-breakpoint
CREATE UNIQUE INDEX "record_types_site_key_unique" ON "record_types" USING btree ("site_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "record_types_section_page_unique" ON "record_types" USING btree ("section_page_id");--> statement-breakpoint
CREATE UNIQUE INDEX "records_type_slug_unique" ON "records" USING btree ("type_id","slug");--> statement-breakpoint
CREATE INDEX "records_site_id_idx" ON "records" USING btree ("site_id");--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_record_id_records_id_fk" FOREIGN KEY ("record_id") REFERENCES "public"."records"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_record_type_id_record_types_id_fk" FOREIGN KEY ("record_type_id") REFERENCES "public"."record_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "leads_record_id_idx" ON "leads" USING btree ("record_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pages_record_type_unique" ON "pages" USING btree ("record_type_id");