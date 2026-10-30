ALTER TABLE "establishment" ADD COLUMN "match_attempted_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "establishment_google_place_id_uq" ON "establishment" USING btree ("google_place_id") WHERE "establishment"."google_place_id" IS NOT NULL;
-- Note: CREATE UNIQUE INDEX fails if duplicate google_place_id values already exist; none can
-- exist before this migration (nothing wrote the column before the matcher).
