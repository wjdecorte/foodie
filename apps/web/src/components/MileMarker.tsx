import type { MarkerLabel } from "@/lib/row-format";

/**
 * The mile-marker badge: a green guide-sign plate with a white keyline. Shows miles from the
 * user's rounded position when Near me is active, otherwise the city name in the same shape.
 */
export function MileMarker({ label }: { label: MarkerLabel }) {
  return (
    <span
      data-testid="mile-marker"
      data-kind={label.kind}
      className="inline-flex max-w-full shrink-0 items-center whitespace-nowrap rounded-sm border-2 border-panel-keyline bg-guide px-2 text-sm font-bold leading-6 text-on-guide tabular-nums"
    >
      <span className="sr-only">{label.kind === "distance" ? "Distance from you: " : "City: "}</span>
      {label.text}
    </span>
  );
}
