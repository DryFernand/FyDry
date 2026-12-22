import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export interface ScreenAction {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  /** La acción principal va en color y siempre queda en la esquina derecha */
  primary?: boolean;
  disabled?: boolean;
}

/**
 * Cabecera única de todas las pantallas.
 * Teléfono (Apple HIG): título grande sobre el fondo, acciones como botones redondos de 44 px a la derecha
 * y los controles (período, mes) debajo a todo el ancho. Desde sm: tarjeta con botones de texto.
 */
export default function ScreenHeader({
  title,
  subtitle,
  meta,
  actions = [],
  keepSubtitle = false,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  /** Etiquetas junto al título; solo en pantallas grandes */
  meta?: ReactNode;
  actions?: ScreenAction[];
  /** Mostrar el subtítulo también en el teléfono (pantallas que necesitan explicación) */
  keepSubtitle?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="screen-header flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-5 sm:p-6 rounded-3xl border border-zinc-200/80 shadow-xs print:hidden">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl sm:text-2xl font-bold tracking-tight text-zinc-950">{title}</h1>
            {meta && <div className="hidden sm:flex flex-wrap items-center gap-2">{meta}</div>}
          </div>
          {subtitle && <p className={`text-xs text-zinc-500 ${keepSubtitle ? "" : "hidden sm:block"}`}>{subtitle}</p>}
        </div>
        {actions.length > 0 && (
          <div className="flex sm:hidden items-center gap-2 shrink-0">
            {actions.map(({ label, icon: Icon, onClick, primary, disabled }) => (
              <button
                key={label}
                type="button"
                onClick={onClick}
                disabled={disabled}
                aria-label={label}
                className={`w-11 h-11 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-50 ${
                  primary ? "bg-emerald-700 text-white" : "bg-zinc-200/70 text-zinc-800"
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>

      {(children || actions.length > 0) && (
        <div className={`flex-wrap items-center lg:justify-end gap-2.5 ${children ? "flex" : "hidden sm:flex"}`}>
          {children}
          {actions.map(({ label, icon: Icon, onClick, primary, disabled }) => (
            <button
              key={label}
              type="button"
              onClick={onClick}
              disabled={disabled}
              className={`hidden sm:flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50 ${
                primary
                  ? "bg-emerald-700 hover:bg-emerald-800 text-white"
                  : "border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 hover:text-zinc-950"
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
