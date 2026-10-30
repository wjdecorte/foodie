import { schema, type Db } from "@askkevin/db";
import { SEED } from "./seed-data";

const DAY = 86_400_000;

/** Inserts the synthetic establishments, cuisine tags and inspections (dates relative to today). */
export async function seedDatabase(db: Db, now: Date = new Date()): Promise<void> {
  const slugs = [...new Set(SEED.map((r) => r.cuisine).filter((c): c is string => c !== null))];
  await db.insert(schema.cuisineTag).values(slugs.map((slug) => ({ slug })));

  for (const r of SEED) {
    const [row] = await db
      .insert(schema.establishment)
      .values({
        dphId: r.dphId,
        name: r.name,
        address: r.address,
        city: r.city,
        county: r.county,
        area: r.area,
        lat: r.lat,
        lng: r.lng,
        type: "Food Service",
        googlePlaceId: r.googlePlaceId,
        matchConfidence: r.googlePlaceId ? 0.95 : null,
      })
      .returning({ id: schema.establishment.id });
    const id = row!.id;
    if (r.cuisine) await db.insert(schema.establishmentCuisine).values({ establishmentId: id, cuisineSlug: r.cuisine });
    if (r.scores.length > 0) {
      await db.insert(schema.inspection).values(
        r.scores.map((score, j) => ({
          establishmentId: id,
          // newest first, 30-600 days back: always inside the 24-month window
          inspectedOn: new Date(now.getTime() - (45 + j * 110) * DAY).toISOString().slice(0, 10),
          score,
          grade: score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : "F",
          sourceUrl: "https://example.invalid/synthetic",
        })),
      );
    }
  }
}
