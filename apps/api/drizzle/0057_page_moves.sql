CREATE TABLE "page_moves" (
	"site_id" uuid NOT NULL,
	"from" text NOT NULL,
	"page_id" uuid NOT NULL,
	"moved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "page_moves_site_id_from_pk" PRIMARY KEY("site_id","from")
);
--> statement-breakpoint
ALTER TABLE "page_moves" ADD CONSTRAINT "page_moves_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_moves" ADD CONSTRAINT "page_moves_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_moves_page_id_idx" ON "page_moves" USING btree ("page_id");