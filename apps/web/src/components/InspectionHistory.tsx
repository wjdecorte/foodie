import { GradeShape } from "@/components/GradeShape";
import type { InspectionRow } from "@/lib/detail-format";

/**
 * Every stored inspection, newest first, as a real table (caption, column headers, a row header per
 * date). The grade is letter + shape + the score beside it; an inspection older than the 24-month
 * window is labelled in words. No inspection at all is a statement, not an empty table.
 */
export function InspectionHistory({ rows }: { rows: InspectionRow[] }) {
  return (
    <section data-testid="detail-history" aria-labelledby="history-heading" className="flex flex-col gap-2.5">
      <h2 id="history-heading" className="text-md font-bold">
        Inspection history
      </h2>
      {rows.length === 0 ? (
        <p data-testid="history-empty" className="rounded-sm border-2 border-border-strong bg-surface-raised p-4 font-semibold">
          No inspection on record
        </p>
      ) : (
        <div className="rounded-sm border-2 border-border-strong bg-surface-raised">
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">
              Inspection history, newest first. Rows marked outside the average window are older than 24 months and are not part of the average.
            </caption>
            <thead>
              <tr className="border-b-2 border-border-strong bg-surface-sunken text-sm">
                <th scope="col" className="px-3 py-2 font-semibold">
                  Date
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Score
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Grade
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id} data-testid="inspection-row" data-outside-window={r.outsideWindow}>
                  <th scope="row" className="px-3 py-2 font-normal tabular-nums">
                    {r.date}
                    {r.outsideWindow && (
                      <span data-testid="outside-window" className="block text-xs leading-4 text-ink-muted">
                        Outside the average window
                      </span>
                    )}
                  </th>
                  <td className="px-3 py-2 font-semibold tabular-nums">{r.score}</td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-2">
                      <GradeShape grade={r.grade} size="sm" />
                      <span className="font-semibold">{r.grade}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
