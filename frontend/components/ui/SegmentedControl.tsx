"use client";

export interface Segment<T extends string> {
  value: T;
  label: string;
  /** color del texto cuando está seleccionado (opcional) */
  activeClass?: string;
  disabled?: boolean;
  title?: string;
}

/**
 * Control segmentado estilo iPhone (Apple HIG): opciones del mismo ancho y una píldora que se desliza
 * hasta la seleccionada.
 */
export default function SegmentedControl<T extends string>({
  segments,
  value,
  onChange,
  label,
  className = "",
}: {
  segments: Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  const index = Math.max(0, segments.findIndex((s) => s.value === value));
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`relative grid p-[2px] rounded-[10px] bg-zinc-200/70 ${className}`}
      style={{ gridTemplateColumns: `repeat(${segments.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="segment-thumb absolute top-[2px] bottom-[2px] left-[2px] rounded-[8px] bg-white shadow-[0_3px_8px_rgba(0,0,0,0.12),0_3px_1px_rgba(0,0,0,0.04)] transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
        style={{ width: `calc((100% - 4px) / ${segments.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {segments.map((s) => {
        const active = s.value === value;
        return (
          <button
            key={s.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={s.disabled}
            title={s.title}
            onClick={() => onChange(s.value)}
            className={`relative z-10 h-8 px-2 truncate text-[13px] rounded-[8px] cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              active ? `font-semibold ${s.activeClass ?? "text-zinc-950"}` : "font-medium text-zinc-600"
            }`}
          >
            {s.label}
          </button>
        );
      })}
    </div>
  );
}
