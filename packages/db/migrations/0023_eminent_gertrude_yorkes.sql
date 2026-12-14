CREATE TABLE "contact_marks" (
	"email" text PRIMARY KEY NOT NULL,
	"domain" text NOT NULL,
	"mark" text NOT NULL,
	"actor" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contact_searches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid,
	"batch_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"query" text NOT NULL,
	"domain" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"diagnostic" text,
	"error" text,
	"candidates" jsonb,
	"result" jsonb,
	"log" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"max_pages" integer DEFAULT 40 NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	"requested_by" text,
	"started_at" timestamp with time zone,
	"deadline_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contact_searches" ADD CONSTRAINT "contact_searches_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contact_searches_status_idx" ON "contact_searches" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "contact_searches_lead_idx" ON "contact_searches" USING btree ("lead_id");--> statement-breakpoint
CREATE INDEX "contact_searches_batch_idx" ON "contact_searches" USING btree ("batch_id");