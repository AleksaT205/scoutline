CREATE TYPE "public"."engagement" AS ENUM('team', 'freelance', 'employment', 'unknown');--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "engagement" "engagement";--> statement-breakpoint
CREATE INDEX "leads_engagement_idx" ON "leads" USING btree ("engagement");