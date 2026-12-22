import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";

/** Navegador de mes/ciclo, igual en todas las pantallas. En el teléfono ocupa todo el ancho. */
export default function MonthNav({
  label,
  isCurrent,
  onPrev,
  onNext,
  onToday,
}: {
  label: string;
  isCurrent: boolean;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
}) {
  const arrow =
    "w-11 h-10 sm:w-7 sm:h-7 rounded-xl flex items-center justify-center hover:bg-white hover:text-zinc-950 text-zinc-600 transition-all cursor-pointer";
  return (
    <div className="flex items-center gap-2 w-full sm:w-auto">
      <div className="flex-1 sm:flex-none flex items-center justify-between bg-zinc-100/90 rounded-2xl p-0.5 sm:p-1 border border-zinc-200/60">
        <button type="button" onClick={onPrev} className={arrow} aria-label="Mes anterior" title="Mes anterior">
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </button>
        <span className="px-3 text-sm sm:text-xs font-semibold text-zinc-900 sm:min-w-[120px] text-center" aria-live="polite">
          {label}
        </span>
        <button type="button" onClick={onNext} className={arrow} aria-label="Mes siguiente" title="Mes siguiente">
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      {!isCurrent && (
        <button
          type="button"
          onClick={onToday}
          aria-label="Volver al ciclo actual"
          title="Volver al ciclo actual"
          className="flex items-center justify-center gap-1 w-11 h-11 sm:w-auto sm:h-9 sm:px-3 rounded-2xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold transition-all cursor-pointer border border-zinc-200/60"
        >
          <RotateCcw className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Ciclo actual</span>
        </button>
      )}
    </div>
  );
}
