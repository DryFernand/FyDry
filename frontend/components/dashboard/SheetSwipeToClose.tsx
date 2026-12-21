"use client";

import { useEffect } from "react";

const PHONE = "(max-width: 639.98px)";
const GRAB_ZONE = 72; // px desde el borde superior de la hoja donde se puede agarrar
const CLOSE_DISTANCE = 110;
const CLOSE_VELOCITY = 0.6; // px/ms

/**
 * En el teléfono, las hojas (.sheet-panel) se cierran deslizándolas hacia abajo desde su parte superior,
 * como en iPhone. Cierra igual que la tecla Escape, que ya manejan todas las hojas.
 */
export default function SheetSwipeToClose() {
  useEffect(() => {
    let panel: HTMLElement | null = null;
    let startY = 0;
    let startT = 0;
    let dy = 0;

    const onStart = (e: TouchEvent) => {
      if (!window.matchMedia(PHONE).matches || e.touches.length !== 1) return;
      const target = e.target as HTMLElement;
      const sheet = target.closest<HTMLElement>(".sheet-panel");
      if (!sheet || sheet.scrollTop > 0 || target.closest("input, textarea, select, [contenteditable]")) return;
      const y = e.touches[0].clientY;
      if (y - sheet.getBoundingClientRect().top > GRAB_ZONE) return;
      panel = sheet;
      startY = y;
      startT = performance.now();
      dy = 0;
    };

    const onMove = (e: TouchEvent) => {
      if (!panel) return;
      dy = Math.max(0, e.touches[0].clientY - startY);
      if (dy > 0) e.preventDefault(); // que no se desplace la página mientras se arrastra
      panel.style.transition = "none";
      panel.style.transform = `translateY(${dy}px)`;
    };

    const onEnd = () => {
      const sheet = panel;
      panel = null;
      if (!sheet) return;
      const fast = dy / Math.max(1, performance.now() - startT) > CLOSE_VELOCITY;
      if (dy > CLOSE_DISTANCE || (fast && dy > 30)) {
        sheet.style.transition = "transform 0.22s ease-in";
        sheet.style.transform = "translateY(100%)";
        window.setTimeout(() => {
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
          // Si la hoja no se cerró (p. ej. está guardando), vuelve a su lugar
          window.setTimeout(() => {
            if (sheet.isConnected) {
              sheet.style.transition = "transform 0.3s cubic-bezier(0.32, 0.72, 0, 1)";
              sheet.style.transform = "";
            }
          }, 120);
        }, 200);
      } else {
        sheet.style.transition = "transform 0.3s cubic-bezier(0.32, 0.72, 0, 1)";
        sheet.style.transform = "";
      }
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  return null;
}
