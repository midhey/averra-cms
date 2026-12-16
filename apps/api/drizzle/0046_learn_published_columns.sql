ALTER TABLE "learn_lessons" ADD COLUMN "published_title" text GENERATED ALWAYS AS (published->>'title') STORED;--> statement-breakpoint
ALTER TABLE "learn_lessons" ADD COLUMN "published_topic" text GENERATED ALWAYS AS (published->>'topic') STORED;--> statement-breakpoint
ALTER TABLE "learn_lessons" ADD COLUMN "has_vocabulary" boolean GENERATED ALWAYS AS (coalesce(published->'blocks' @> '[{"type":"vocabulary"}]'::jsonb, false)) STORED;--> statement-breakpoint
ALTER TABLE "learn_lessons" ADD COLUMN "grammar_ref" text GENERATED ALWAYS AS (published->>'grammarRef') STORED;--> statement-breakpoint
ALTER TABLE "learn_placement" ADD COLUMN "published_count" integer GENERATED ALWAYS AS (case when jsonb_typeof(published) = 'array' then jsonb_array_length(published) end) STORED;--> statement-breakpoint
CREATE INDEX "learn_lessons_grammar_ref_idx" ON "learn_lessons" USING btree ("grammar_ref");