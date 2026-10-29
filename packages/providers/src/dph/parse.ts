import { z } from "zod";
import type { Inspection } from "@askkevin/core";
import { DphLayoutError, type DphRecord } from "./types";

// The portal's JSON puts labelled strings in numbered "columns" ("Score: 96").
// Look values up by label, never by position.
const columns = z.record(z.string(), z.string().nullable());

const facilitySchema = z.array(
  z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    mapAddress: z.string(),
    columns,
  }),
);

const inspectionSchema = z.array(
  z.object({
    inspectionId: z.union([z.number(), z.string()]),
    columns,
  }),
);

function labelled(cols: Record<string, string | null>, label: string): string | undefined {
  const prefix = `${label}:`;
  for (const v of Object.values(cols)) {
    if (v?.startsWith(prefix)) return v.slice(prefix.length).trim();
  }
  return undefined;
}

function layoutError(what: string, e: z.ZodError): DphLayoutError {
  const detail = e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  return new DphLayoutError(`Unexpected DPH ${what} shape (${detail})`);
}

/**
 * Parse one page of the portal's `search` response. The payload does not say which
 * county it was queried for, so the caller passes it.
 */
export function parseEstablishmentList(payload: unknown, county: string): DphRecord[] {
  const parsed = facilitySchema.safeParse(payload);
  if (!parsed.success) throw layoutError("establishment list", parsed.error);
  return parsed.data.map((f) => {
    // "2030 CUMMING HWY STE 100 \r\nCANTON, GA 30115"
    const lines = f.mapAddress.split(/\r?\n/).map((s) => s.trim());
    const cityLine = lines.length >= 2 ? lines[lines.length - 1] : undefined;
    const cityMatch = cityLine ? /^(.+?),\s*[A-Z]{2}\b/.exec(cityLine) : null;
    const address = lines.slice(0, -1).filter(Boolean).join(", ");
    const type = labelled(f.columns, "Permit Type");
    if (!cityMatch?.[1] || !address || !type) {
      throw new DphLayoutError(`Unexpected DPH address/permit layout for facility ${f.id}`);
    }
    return {
      dphId: f.id,
      name: f.name.trim(),
      address,
      city: cityMatch[1].trim(),
      county,
      type,
      lastInspectedOn: isoFromPortalDate(labelled(f.columns, "Last Inspection Date")),
    };
  });
}

function isoFromPortalDate(s: string | undefined): string | null {
  const m = s ? /^(\d{2})-(\d{2})-(\d{4})$/.exec(s) : null;
  if (!m) return null;
  const [, mm, dd, yyyy] = m;
  const d = new Date(`${yyyy}-${mm}-${dd}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== `${yyyy}-${mm}-${dd}`) return null;
  return `${yyyy}-${mm}-${dd}`;
}

/** Parse the portal's `inspectionsData` response. Unscored entries are skipped. */
export function parseInspections(payload: unknown): Inspection[] {
  const parsed = inspectionSchema.safeParse(payload);
  if (!parsed.success) throw layoutError("inspection list", parsed.error);
  const out: Inspection[] = [];
  for (const i of parsed.data) {
    const id = String(i.inspectionId);
    const inspectedOn = isoFromPortalDate(labelled(i.columns, "Date"));
    if (!inspectedOn) throw new DphLayoutError(`Unparseable inspection date for ${id}`);
    const rawScore = labelled(i.columns, "Score");
    if (rawScore === undefined) throw new DphLayoutError(`Missing score label for inspection ${id}`);
    if (rawScore === "") continue;
    const score = Number(rawScore);
    if (!/^\d{1,3}$/.test(rawScore) || score > 100) {
      throw new DphLayoutError(`Invalid score "${rawScore}" for inspection ${id}`);
    }
    out.push({ id, inspectedOn, score });
  }
  return out;
}
