interface ProgressLineProps {
  value: number;
  max: number;
  /** What the line counts, for a screen reader: "Sets rated". */
  label: string;
}

/** How far a person is through a list, as a thin line. Write the numbers beside it. */
export default function ProgressLine({ value, max, label }: ProgressLineProps) {
  const done = Math.min(Math.max(value, 0), max);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={done}
      aria-valuetext={`${done} of ${max}`}
      className="h-1 overflow-hidden rounded-full bg-[var(--color-overlay-5)]"
    >
      <div
        className="h-full rounded-full bg-text-primary transition-[width] duration-(--duration-med) ease-(--ease-out)"
        style={{ width: `${max > 0 ? (done / max) * 100 : 0}%` }}
      />
    </div>
  );
}
