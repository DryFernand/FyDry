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
      className="relative flex-1 min-w-0 flex items-center overflow-x-auto overscroll-x-contain scrollbar-none touch-pan-x py-1 px-[calc(50%-2.25rem)] [mask-image:linear-gradient(to_right,transparent,black_14%,black_86%,transparent)]"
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
            className={`shrink-0 w-[4.5rem] h-14 flex flex-col items-center justify-center gap-0.5 rounded-full border border-transparent cursor-pointer select-none [-webkit-tap-highlight-color:transparent] transition-[background-color,box-shadow,border-color] duration-300 motion-reduce:transition-none ${
              isActive ? "glass-pill" : ""
            }`}
          >
            <Icon
              className={`w-5 h-5 transition-[transform,color] duration-300 ease-out motion-reduce:transition-none ${
                isActive ? "scale-110 text-zinc-950" : "text-zinc-500"
              }`}
              strokeWidth={isActive ? 2.4 : 2}
              aria-hidden="true"
            />
            <span
              className={`max-w-full px-1 truncate text-[10px] leading-tight transition-colors duration-300 ${
                isActive ? "text-zinc-950 font-semibold" : "text-zinc-500 font-medium"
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
