CREATE TYPE "public"."talent_availability" AS ENUM('available', 'partly', 'busy');--> statement-breakpoint
CREATE TABLE "talent_cvs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"lead_id" uuid,
	"title" text,
	"content" text NOT NULL,
	"lang" text,
	"model" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "talent_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"headline" text,
	"seniority" text,
	"skills" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"languages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"location" text,
	"rate_eur" integer,
	"hours_per_week" integer,
	"availability" "talent_availability" DEFAULT 'available' NOT NULL,
	"available_from" timestamp with time zone,
	"email" text,
	"notes" text,
	"cv_text" text,
	"cv_name" text,
	"cv_mime" text,
	"cv_size" integer,
	"cv_data" "bytea",
	"cv_updated_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "talent_cvs" ADD CONSTRAINT "talent_cvs_profile_id_talent_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."talent_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "talent_cvs" ADD CONSTRAINT "talent_cvs_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "talent_cvs_profile_idx" ON "talent_cvs" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "talent_active_idx" ON "talent_profiles" USING btree ("active");