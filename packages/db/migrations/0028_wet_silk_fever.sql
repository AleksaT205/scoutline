ALTER TABLE "leads" ADD COLUMN "saved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "saved_by" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "saved_note" text;--> statement-breakpoint
CREATE INDEX "leads_saved_idx" ON "leads" USING btree ("saved_at");