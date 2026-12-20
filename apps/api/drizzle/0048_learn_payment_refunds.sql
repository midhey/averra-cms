-- Возвраты платежей отдельной таблицей: частичный возврат из кабинета ЮKassa учитывается суммой, а
-- платёж становится «Возвращён» только при полном. Новая таблица, прежний API её не читает
CREATE TABLE "learn_payment_refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_refund_id" text NOT NULL,
	"amount_kopecks" integer NOT NULL,
	"succeeded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learn_payment_refunds_provider_id_unique" UNIQUE("provider","provider_refund_id"),
	CONSTRAINT "learn_payment_refunds_amount_positive" CHECK ("learn_payment_refunds"."amount_kopecks" > 0)
);
--> statement-breakpoint
ALTER TABLE "learn_payment_refunds" ADD CONSTRAINT "learn_payment_refunds_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_payment_refunds" ADD CONSTRAINT "learn_payment_refunds_payment_id_learn_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."learn_payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "learn_payment_refunds_payment_idx" ON "learn_payment_refunds" USING btree ("payment_id");
