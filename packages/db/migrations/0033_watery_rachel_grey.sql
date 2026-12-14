CREATE TABLE "lead_candidates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"cv_id" uuid,
	"message" text,
	"note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lead_candidates" ADD CONSTRAINT "lead_candidates_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_candidates" ADD CONSTRAINT "lead_candidates_person_id_talent_profiles_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."talent_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_candidates" ADD CONSTRAINT "lead_candidates_cv_id_talent_cvs_id_fk" FOREIGN KEY ("cv_id") REFERENCES "public"."talent_cvs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lead_candidates_lead_person_idx" ON "lead_candidates" USING btree ("lead_id","person_id");--> statement-breakpoint
CREATE INDEX "lead_candidates_person_idx" ON "lead_candidates" USING btree ("person_id");