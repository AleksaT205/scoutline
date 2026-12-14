CREATE TABLE "outreach_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"thread_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"step" integer DEFAULT 0 NOT NULL,
	"to_email" text NOT NULL,
	"to_name" text,
	"lang" text DEFAULT 'en' NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"send_after" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"sent_via" text,
	"message_id" text,
	"in_reply_to" text,
	"follow_ups" boolean DEFAULT true NOT NULL,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_by" text,
	"approved_by" text,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outreach_opt_outs" (
	"value" text PRIMARY KEY NOT NULL,
	"reason" text,
	"source" text NOT NULL,
	"actor" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outreach_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"thread_id" uuid,
	"lead_id" uuid,
	"from_email" text NOT NULL,
	"subject" text,
	"text" text,
	"class" text NOT NULL,
	"classified_by" text,
	"message_id" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outreach_messages" ADD CONSTRAINT "outreach_messages_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_replies" ADD CONSTRAINT "outreach_replies_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outreach_messages_status_idx" ON "outreach_messages" USING btree ("status","send_after");--> statement-breakpoint
CREATE INDEX "outreach_messages_thread_idx" ON "outreach_messages" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "outreach_messages_lead_idx" ON "outreach_messages" USING btree ("lead_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_messages_message_id_idx" ON "outreach_messages" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "outreach_replies_thread_idx" ON "outreach_replies" USING btree ("thread_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_replies_message_id_idx" ON "outreach_replies" USING btree ("message_id");