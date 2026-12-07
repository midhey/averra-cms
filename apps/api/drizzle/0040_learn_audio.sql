CREATE TABLE "learn_audio" (
	"site_id" uuid NOT NULL,
	"key" text NOT NULL,
	"phrase_hash" text NOT NULL,
	"voice" text NOT NULL,
	"language" text NOT NULL,
	"speed" double precision NOT NULL,
	"text" text NOT NULL,
	"file" text NOT NULL,
	"mime_type" text NOT NULL,
	"duration_ms" integer NOT NULL,
	"bytes" integer NOT NULL,
	"uploaded_by_token" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learn_audio_site_id_key_pk" PRIMARY KEY("site_id","key"),
	CONSTRAINT "learn_audio_size_positive" CHECK ("learn_audio"."duration_ms" > 0 AND "learn_audio"."bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "learn_audio_pairings" (
	"site_id" uuid PRIMARY KEY NOT NULL,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_by" uuid
);
--> statement-breakpoint
ALTER TABLE "api_tokens" ADD COLUMN "learn_audio" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "learn_audio" ADD CONSTRAINT "learn_audio_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_audio" ADD CONSTRAINT "learn_audio_uploaded_by_token_api_tokens_id_fk" FOREIGN KEY ("uploaded_by_token") REFERENCES "public"."api_tokens"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_audio_pairings" ADD CONSTRAINT "learn_audio_pairings_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_audio_pairings" ADD CONSTRAINT "learn_audio_pairings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "learn_audio_phrase_idx" ON "learn_audio" USING btree ("site_id","phrase_hash");--> statement-breakpoint
CREATE INDEX "learn_audio_voice_idx" ON "learn_audio" USING btree ("site_id","voice","speed");--> statement-breakpoint
CREATE UNIQUE INDEX "learn_audio_pairings_code_idx" ON "learn_audio_pairings" USING btree ("code_hash");