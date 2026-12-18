"use client";

import { useEffect, useRef } from "react";
import type { LucideIcon } from "lucide-react";
import type { DashboardTab } from "./types";

export interface MobileNavItem {
  id: DashboardTab;
  label: string;
  icon: LucideIcon;
}

interface MobileNavCarouselProps {
  items: MobileNavItem[];
  activeId: DashboardTab;
  onSelect: (id: DashboardTab) => void;
}

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Carrusel de navegación móvil: se arrastra con el scroll nativo (inercia del propio teléfono, sin lag)
 * y solo cambia de pantalla al TOCAR un ícono; el tocado se desliza al centro.
 * No escucha el scroll: nada se recalcula mientras el dedo arrastra.
 */
export default function MobileNavCarousel({ items, activeId, onSelect }: MobileNavCarouselProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef(new Map<DashboardTab, HTMLButtonElement>());
  const firstRun = useRef(true);

  // Centra la pantalla activa: al abrir sin animación; luego con el desplazamiento suave del navegador
  useEffect(() => {
    const track = trackRef.current;
    const item = itemRefs.current.get(activeId);
    if (!track || !item) return;
    const left = item.offsetLeft - (track.clientWidth - item.offsetWidth) / 2;
    track.scrollTo({ left, behavior: firstRun.current || prefersReducedMotion() ? "auto" : "smooth" });
    firstRun.current = false;
  }, [activeId]);

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label="Pantallas de FyDry"
      // relative: offsetLeft de los íconos se mide desde la pista. Padding de media pista a cada lado: así también el primero y el último pueden quedar en el centro
      className="relative flex-1 min-w-0 flex items-end overflow-x-auto overscroll-x-contain scrollbar-none touch-pan-x px-[calc(50%-2rem)] [mask-image:linear-gradient(to_right,transparent,black_18%,black_82%,transparent)]"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            ref={(el) => {
              if (el) itemRefs.current.set(item.id, el);
              else itemRefs.current.delete(item.id);
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelect(item.id)}
            className="shrink-0 w-16 flex flex-col items-center gap-0.5 py-1.5 cursor-pointer select-none [-webkit-tap-highlight-color:transparent]"
          >
            <span
              className={`flex items-center justify-center w-9 h-9 rounded-2xl transition-[transform,background-color,color] duration-300 ease-out motion-reduce:transition-none ${
                isActive ? "scale-110 bg-emerald-700 text-white shadow-md" : "scale-90 text-zinc-400"
              }`}
            >
              <Icon className="w-5 h-5" aria-hidden="true" />
            </span>
            <span
              className={`max-w-full truncate text-[10px] leading-tight transition-colors duration-300 ${
                isActive ? "text-zinc-950 font-semibold" : "text-zinc-400 font-medium"
              }`}
            >
              {item.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
