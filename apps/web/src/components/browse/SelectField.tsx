"use client";

import { useId } from "react";
import { ChevronDownIcon } from "@/components/icons";

export interface Option {
  value: string;
  label: string;
}

/** A labelled native select (the OS draws the list, so it is never clipped), on a sign background. */
export function SelectField({
  label,
  value,
  options,
  onChange,
  disabled,
  className,
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  // A value that arrived through a hand-edited URL still shows truthfully.
  const shown = options.some((o) => o.value === value) ? options : [...options, { value, label: value }];
  return (
    <div className={`flex flex-col gap-1 ${className ?? ""}`}>
      <label htmlFor={id} className="text-xs font-semibold">
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          className="ak-select f-sign"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        >
          {shown.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDownIcon
          className={`pointer-events-none absolute right-2.5 top-1/2 size-5 -translate-y-1/2 ${disabled ? "text-disabled-ink" : "text-ink"}`}
        />
      </div>
    </div>
  );
}
