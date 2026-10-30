import type { Grade } from "@askkevin/core";
import { gradeShapes } from "@askkevin/ui-tokens";

type ShapeKey = Grade | "none";

/*
 * Grade colour is never the only cue: letter + number + this shape (tokens `gradeShapes`), drawn
 * with one 2px keyline in borderStrong (the `fillKeyline` rule: grade fills are under 3:1 against
 * the page). Class names are written out in full so Tailwind can see them.
 */
const FILL: Record<ShapeKey, string> = {
  A: "fill-grade-a",
  B: "fill-grade-b",
  C: "fill-grade-c",
  F: "fill-grade-f",
  none: "fill-grade-none",
};
const INK: Record<ShapeKey, string> = {
  A: "fill-on-grade-a",
  B: "fill-on-grade-b",
  C: "fill-on-grade-c",
  F: "fill-on-grade-f",
  none: "fill-on-grade-none",
};

function Outline({ shape }: { shape: (typeof gradeShapes)[ShapeKey] }) {
  switch (shape) {
    case "circle":
      return <circle cx="20" cy="20" r="18" />;
    case "dashed-circle":
      return <circle cx="20" cy="20" r="18" strokeDasharray="5 3.5" />;
    case "shield":
      return <path d="M20 2 36 7v14c0 8-7 14-16 17C11 35 4 29 4 21V7z" />;
    case "square":
      return <rect x="3" y="3" width="34" height="34" rx="3" />;
    case "warning-diamond":
      return <path d="M20 1.5 38.5 20 20 38.5 1.5 20z" />;
  }
}

/** Decorative: the text next to it (and the accessible name) carry the meaning. */
export function GradeShape({ grade, size = "md" }: { grade: Grade | null; size?: "md" | "sm" }) {
  const key: ShapeKey = grade ?? "none";
  const shape = gradeShapes[key];
  return (
    <svg
      viewBox="0 0 40 40"
      width="40"
      height="40"
      aria-hidden="true"
      focusable="false"
      data-grade-shape={shape}
      className={`${size === "sm" ? "size-7" : "size-10"} shrink-0`}
    >
      <g className={`${FILL[key]} stroke-border-strong`} strokeWidth="2" strokeLinejoin="round">
        <Outline shape={shape} />
      </g>
      {grade && (
        <text
          x="20"
          y={shape === "warning-diamond" ? 25.5 : 26}
          textAnchor="middle"
          fontSize={shape === "warning-diamond" ? 16 : 19}
          fontWeight="700"
          className={`${INK[key]} stroke-none`}
        >
          {grade}
        </text>
      )}
    </svg>
  );
}
