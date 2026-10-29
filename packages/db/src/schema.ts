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
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    location: geographyPoint("location").generatedAlwaysAs(
      sql`ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography`,
    ),
    type: text("type"),
    googlePlaceId: text("google_place_id"),
    yelpId: text("yelp_id"),
    matchConfidence: real("match_confidence"),
    coordsRefreshedAt: timestamp("coords_refreshed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("establishment_location_gist").using("gist", t.location),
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
