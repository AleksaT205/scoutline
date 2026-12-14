ALTER TABLE "leads" ADD COLUMN "base_score" integer;--> statement-breakpoint
UPDATE "leads" SET "base_score" = "score" WHERE "base_score" IS NULL;