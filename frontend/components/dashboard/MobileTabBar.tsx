"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "motion/react";
import { ChevronRight, Ellipsis, X, type LucideIcon } from "lucide-react";
import type { DashboardTab } from "./types";
import { useEscapeKey } from "./ConfirmDialog";

export interface MobileNavItem {
  id: DashboardTab;
  label: string;
  icon: LucideIcon;
}

/** Pestañas fijas de la barra (Apple HIG: pocas pestañas, sin desbordar); el resto va en "Más" */
const PRIMARY: DashboardTab[] = ["home", "expenses", "accounts", "planning"];
const SHORT_LABEL: Partial<Record<DashboardTab, string>> = { planning: "Plan" };

export default function MobileTabBar({
  items,
  activeId,
  onSelect,
  moreLabel,
}: {
  items: MobileNavItem[];
  activeId: DashboardTab;
  onSelect: (id: DashboardTab) => void;
  moreLabel: string;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  useEscapeKey(moreOpen, () => setMoreOpen(false));

  const primary = PRIMARY.map((id) => items.find((i) => i.id === id)).filter((i): i is MobileNavItem => Boolean(i));
  const rest = items.filter((i) => !PRIMARY.includes(i.id));
  const moreActive = rest.some((i) => i.id === activeId);

  const tab = (key: string, label: string, Icon: LucideIcon, active: boolean, onClick: () => void) => (
    <button
      key={key}
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`min-w-0 h-14 flex flex-col items-center justify-center gap-0.5 rounded-full border border-transparent cursor-pointer select-none transition-[background-color,box-shadow] duration-300 ${
        active ? "glass-pill" : ""
      }`}
    >
      <Icon
        className={`w-5 h-5 transition-colors ${active ? "text-zinc-950" : "text-zinc-500"}`}
        strokeWidth={active ? 2.4 : 2}
        aria-hidden="true"
      />
      <span
        className={`max-w-full px-1 truncate text-[11px] leading-tight ${active ? "text-zinc-950 font-semibold" : "text-zinc-500 font-medium"}`}
      >
        {label}
      </span>
    </button>
  );

  return (
    <>
      <div role="tablist" aria-label="Pantallas de FyDry" className="grid grid-cols-5 p-1">
        {primary.map((i) =>
          tab(i.id, SHORT_LABEL[i.id] ?? i.label, i.icon, i.id === activeId, () => onSelect(i.id))
        )}
        {tab("more", moreLabel, Ellipsis, moreActive, () => setMoreOpen(true))}
      </div>

      {/* "Más": hoja con las demás pantallas, en lista agrupada estilo iPhone. Va en <body>: la barra
          se mueve con transform y eso rompería el position: fixed de la hoja */}
      {typeof document !== "undefined" && createPortal(<AnimatePresence>
        {moreOpen && (
          <div
            className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-xs"
            onClick={() => setMoreOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={moreLabel}
              onClick={(e) => e.stopPropagation()}
              className="sheet-panel w-full bg-white pt-6 px-4 pb-6"
            >
              <div className="flex items-center justify-between mb-3 px-1">
                <h2 className="text-xl font-bold text-zinc-950">{moreLabel}</h2>
                <button
                  type="button"
                  onClick={() => setMoreOpen(false)}
                  aria-label="Cerrar"
                  className="w-8 h-8 rounded-full bg-zinc-100 text-zinc-500 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="ios-list rounded-2xl bg-zinc-100/70 px-4">
                {rest.map((i) => {
                  const Icon = i.icon;
                  const active = i.id === activeId;
                  return (
                    <button
                      key={i.id}
                      type="button"
                      onClick={() => {
                        onSelect(i.id);
                        setMoreOpen(false);
                      }}
                      className="w-full h-12 flex items-center gap-3 text-left cursor-pointer"
                    >
                      <span
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          active ? "bg-emerald-700 text-white" : "bg-white text-zinc-700"
                        }`}
                      >
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span className={`flex-1 text-base ${active ? "font-semibold text-zinc-950" : "text-zinc-900"}`}>
                        {i.label}
                      </span>
                      <ChevronRight className="w-4 h-4 text-zinc-400" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </AnimatePresence>, document.body)}
    </>
  );
}
