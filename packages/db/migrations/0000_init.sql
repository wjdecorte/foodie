CREATE EXTENSION IF NOT EXISTS postgis;
--> statement-breakpoint
CREATE TABLE "cuisine_tag" (
	"slug" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "establishment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dph_id" text NOT NULL,
	"name" text NOT NULL,
	"address" text NOT NULL,
	"city" text NOT NULL,
	"county" text NOT NULL,
	"area" text,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"location" geography(Point,4326) GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED,
	"type" text,
	"google_place_id" text,
	"yelp_id" text,
	"match_confidence" real,
	"coords_refreshed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "establishment_dph_id_unique" UNIQUE("dph_id"),
	CONSTRAINT "establishment_area_valid" CHECK ("establishment"."area" IS NULL OR "establishment"."area" IN ('cherokee','forsyth','cobb','north-fulton','dunwoody'))
);
--> statement-breakpoint
CREATE TABLE "establishment_cuisine" (
	"establishment_id" uuid NOT NULL,
	"cuisine_slug" text NOT NULL,
	CONSTRAINT "establishment_cuisine_establishment_id_cuisine_slug_pk" PRIMARY KEY("establishment_id","cuisine_slug")
);
--> statement-breakpoint
CREATE TABLE "inspection" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"establishment_id" uuid NOT NULL,
	"inspected_on" date NOT NULL,
	"score" integer NOT NULL,
	"grade" text NOT NULL,
	"violations" jsonb,
	"source_url" text NOT NULL,
	CONSTRAINT "inspection_establishment_date_score_uq" UNIQUE("establishment_id","inspected_on","score"),
	CONSTRAINT "inspection_score_range" CHECK ("inspection"."score" >= 0 AND "inspection"."score" <= 100)
);
--> statement-breakpoint
CREATE TABLE "match_review" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"establishment_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"candidate_id" text NOT NULL,
	"candidate_name" text NOT NULL,
	"candidate_address" text NOT NULL,
	"score" real NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "match_review_candidate_uq" UNIQUE("establishment_id","provider","candidate_id"),
	CONSTRAINT "match_review_provider_valid" CHECK ("match_review"."provider" IN ('google','yelp'))
);
--> statement-breakpoint
CREATE TABLE "share_token" (
	"token" text PRIMARY KEY NOT NULL,
	"shortlist_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "share_token_shortlist_id_unique" UNIQUE("shortlist_id")
);
--> statement-breakpoint
CREATE TABLE "shortlist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shortlist_item" (
	"shortlist_id" uuid NOT NULL,
	"establishment_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shortlist_item_shortlist_id_establishment_id_pk" PRIMARY KEY("shortlist_id","establishment_id")
);
--> statement-breakpoint
ALTER TABLE "establishment_cuisine" ADD CONSTRAINT "establishment_cuisine_establishment_id_establishment_id_fk" FOREIGN KEY ("establishment_id") REFERENCES "public"."establishment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "establishment_cuisine" ADD CONSTRAINT "establishment_cuisine_cuisine_slug_cuisine_tag_slug_fk" FOREIGN KEY ("cuisine_slug") REFERENCES "public"."cuisine_tag"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inspection" ADD CONSTRAINT "inspection_establishment_id_establishment_id_fk" FOREIGN KEY ("establishment_id") REFERENCES "public"."establishment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_review" ADD CONSTRAINT "match_review_establishment_id_establishment_id_fk" FOREIGN KEY ("establishment_id") REFERENCES "public"."establishment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_token" ADD CONSTRAINT "share_token_shortlist_id_shortlist_id_fk" FOREIGN KEY ("shortlist_id") REFERENCES "public"."shortlist"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shortlist_item" ADD CONSTRAINT "shortlist_item_shortlist_id_shortlist_id_fk" FOREIGN KEY ("shortlist_id") REFERENCES "public"."shortlist"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shortlist_item" ADD CONSTRAINT "shortlist_item_establishment_id_establishment_id_fk" FOREIGN KEY ("establishment_id") REFERENCES "public"."establishment"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "establishment_location_gist" ON "establishment" USING gist ("location");--> statement-breakpoint
CREATE INDEX "establishment_area_idx" ON "establishment" USING btree ("area");--> statement-breakpoint
CREATE INDEX "establishment_city_idx" ON "establishment" USING btree ("city");--> statement-breakpoint
CREATE INDEX "establishment_county_idx" ON "establishment" USING btree ("county");--> statement-breakpoint
CREATE INDEX "inspection_establishment_date_idx" ON "inspection" USING btree ("establishment_id","inspected_on" DESC NULLS LAST);