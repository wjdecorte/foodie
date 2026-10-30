"use client";

import { useId } from "react";
import { CheckIcon } from "@/components/icons";

/**
 * Checkbox on a sign background. Checked = yellow fill with a check marker inside the 2px white
 * keyline (the markers.selection + fillKeyline rule); disabled = dashed outline.
 */
export function Checkbox({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={`flex min-h-11 items-center gap-2.5 py-1 text-sm ${disabled ? "opacity-80" : "cursor-pointer"}`}
    >
      <span className="relative inline-grid size-6 shrink-0 place-items-center">
        <input
          id={id}
          type="checkbox"
          className="ak-check f-sign peer"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <CheckIcon className="pointer-events-none absolute size-4 text-on-selection opacity-0 peer-checked:opacity-100" />
      </span>
      <span>{label}</span>
    </label>
  );
}
