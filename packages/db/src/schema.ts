import { sql } from "drizzle-orm";
import {
  check,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const AREAS = ["cherokee", "forsyth", "cobb", "north-fulton", "dunwoody"] as const;
export const PROVIDERS = ["google", "yelp"] as const;

/** PostGIS geography(Point, 4326); read back as the EWKB hex string PostGIS emits. */
export const geographyPoint = customType<{ data: string }>({
  dataType() {
    return "geography(Point,4326)";
  },
});

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const establishment = pgTable(
  "establishment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dphId: text("dph_id").notNull().unique(),
    name: text("name").notNull(),
    address: text("address").notNull(),
    city: text("city").notNull(),
    county: text("county").notNull(),
    area: text("area", { enum: AREAS }),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    location: geographyPoint("location").generatedAlwaysAs(
      sql`ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography`,
    ),
    type: text("type"),
    googlePlaceId: text("google_place_id"),
    yelpId: text("yelp_id"),
    matchConfidence: real("match_confidence"),
    coordsRefreshedAt: timestamp("coords_refreshed_at", { withTimezone: true }),
    /** Last time the Google matcher looked at this row (match, queue or reject); drives retries. */
    matchAttemptedAt: timestamp("match_attempted_at", { withTimezone: true }),
    /** DPH "Last Inspection Date" seen at the last ingest; drives inspection re-fetch. */
    dphLastInspectedOn: date("dph_last_inspected_on", { mode: "string" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("establishment_location_gist").using("gist", t.location),
    uniqueIndex("establishment_google_place_id_uq")
      .on(t.googlePlaceId)
      .where(sql`${t.googlePlaceId} IS NOT NULL`),
    index("establishment_area_idx").on(t.area),
    index("establishment_city_idx").on(t.city),
    index("establishment_county_idx").on(t.county),
    check("establishment_area_valid", sql`${t.area} IS NULL OR ${t.area} IN ('cherokee','forsyth','cobb','north-fulton','dunwoody')`),
  ],
);

export const inspection = pgTable(
  "inspection",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    establishmentId: uuid("establishment_id")
      .notNull()
      .references(() => establishment.id, { onDelete: "cascade" }),
    inspectedOn: date("inspected_on", { mode: "string" }).notNull(),
    score: integer("score").notNull(),
    grade: text("grade").notNull(),
    violations: jsonb("violations"),
    sourceUrl: text("source_url").notNull(),
  },
  (t) => [
    unique("inspection_establishment_date_score_uq").on(t.establishmentId, t.inspectedOn, t.score),
    check("inspection_score_range", sql`${t.score} >= 0 AND ${t.score} <= 100`),
    index("inspection_establishment_date_idx").on(t.establishmentId, t.inspectedOn.desc()),
  ],
);

export const cuisineTag = pgTable("cuisine_tag", {
  slug: text("slug").primaryKey(),
});

export const establishmentCuisine = pgTable(
  "establishment_cuisine",
  {
    establishmentId: uuid("establishment_id")
      .notNull()
      .references(() => establishment.id, { onDelete: "cascade" }),
    cuisineSlug: text("cuisine_slug")
      .notNull()
      .references(() => cuisineTag.slug),
  },
  (t) => [primaryKey({ columns: [t.establishmentId, t.cuisineSlug] })],
);

export const shortlist = pgTable("shortlist", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

export const shortlistItem = pgTable(
  "shortlist_item",
  {
    shortlistId: uuid("shortlist_id")
      .notNull()
      .references(() => shortlist.id, { onDelete: "cascade" }),
    establishmentId: uuid("establishment_id")
      .notNull()
      .references(() => establishment.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.shortlistId, t.establishmentId] })],
);

export const shareToken = pgTable("share_token", {
  token: text("token").primaryKey(),
  shortlistId: uuid("shortlist_id")
    .notNull()
    .unique()
    .references(() => shortlist.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const matchReview = pgTable(
  "match_review",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    establishmentId: uuid("establishment_id")
      .notNull()
      .references(() => establishment.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: PROVIDERS }).notNull(),
    candidateId: text("candidate_id").notNull(),
    candidateName: text("candidate_name").notNull(),
    candidateAddress: text("candidate_address").notNull(),
    score: real("score").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("match_review_candidate_uq").on(t.establishmentId, t.provider, t.candidateId),
    check("match_review_provider_valid", sql`${t.provider} IN ('google','yelp')`),
  ],
);

/** One row per ingest invocation. */
export const ingestRun = pgTable("ingest_run", {
  id: uuid("id").primaryKey().defaultRandom(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  upserted: integer("upserted").notNull().default(0),
  skipped: integer("skipped").notNull().default(0),
  failedCounties: jsonb("failed_counties").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  status: text("status").notNull(),
  /** Short message (no stack) when status is "error". */
  errorMessage: text("error_message"),
});

/** Resumable crawl position per county. */
export const ingestCursor = pgTable("ingest_cursor", {
  county: text("county").primaryKey(),
  cycleStartedAt: timestamp("cycle_started_at", { withTimezone: true }).notNull(),
  nextPage: integer("next_page").notNull().default(0),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});
