import { describe, expect, it } from "vitest";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { schema } from "../src/index.ts";

const { geographyPoint } = schema;

describe("schema definition", () => {
  it("cascades every foreign key to establishment/shortlist", () => {
    const cascading: PgTable[] = [
      schema.inspection,
      schema.establishmentCuisine,
      schema.shortlistItem,
      schema.shareToken,
      schema.matchReview,
    ];
    for (const t of cascading) {
      const fks = getTableConfig(t).foreignKeys.map((fk) => fk.reference());
      expect(fks.length).toBeGreaterThan(0);
      for (const fk of fks) {
        const name = getTableConfig(fk.foreignTable).name;
        if (name !== "cuisine_tag") {
          expect(["establishment", "shortlist"]).toContain(name);
        }
      }
    }
    const refs = getTableConfig(schema.establishmentCuisine).foreignKeys.map(
      (fk) => getTableConfig(fk.reference().foreignTable).name,
    );
    expect(refs.sort()).toEqual(["cuisine_tag", "establishment"]);
  });

  it("declares the expected establishment indexes", () => {
    const names = getTableConfig(schema.establishment).indexes.map((i) => i.config.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "establishment_location_gist",
        "establishment_area_idx",
        "establishment_city_idx",
        "establishment_county_idx",
      ]),
    );
  });

  it("maps the geography custom type", () => {
    const col = getTableConfig(schema.establishment).columns.find((c) => c.name === "location");
    expect(col?.getSQLType()).toBe("geography(Point,4326)");
    expect(typeof geographyPoint).toBe("function");
  });
});
