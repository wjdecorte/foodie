import type { HealthSummary } from "@askkevin/core";
import { GradeShape } from "@/components/GradeShape";
import { OfficialRecordLink } from "@/components/HealthBadge";
import { healthBasis, latestInspectionText } from "@/lib/detail-format";
import { gradeLabel, healthState } from "@/lib/row-format";

export function HealthBlock({ health, sourceUrl }: { health: HealthSummary; sourceUrl: string }) {
  const state = healthState(health);
  const basis = healthBasis(health);
  const latest = latestInspectionText(health);
  const label = gradeLabel(health);
  return (
    <section
      data-testid="detail-health"
      data-block="health"
      aria-labelledby="health-heading"
      className="flex min-h-[14.25rem] flex-col items-start gap-2.5 rounded-sm border-2 border-border-strong bg-surface-raised p-4"
    >
      <h2 id="health-heading" className="text-md font-bold">
        Health
      </h2>
      {state.kind === "graded" ? (
        <div data-testid="health" data-state="graded" className="flex items-center gap-3">
          <GradeShape grade={state.grade} />
          <span aria-hidden="true" data-testid="health-number" className="text-2xl font-bold leading-none tabular-nums">
            {state.average}
          </span>
          <span aria-hidden="true" className="text-sm font-semibold">
            Grade {state.grade}
          </span>
          <span className="sr-only">{label}</span>
        </div>
      ) : (
        <div data-testid="health" data-state={state.kind} className="flex items-center gap-3">
          <GradeShape grade={null} />
          <span className="font-semibold leading-snug">{label}</span>
        </div>
      )}
      {basis && <p className="text-sm">{basis}</p>}
      {latest && <p className="text-sm">{latest}</p>}
      <OfficialRecordLink href={sourceUrl} />
    </section>
  );
}
