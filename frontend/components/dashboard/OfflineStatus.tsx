"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CloudOff, AlertTriangle } from "lucide-react";
import { syncOfflineQueueApi, LAST_ONLINE_KEY } from "@/lib/api";
import { QUEUE_EVENT, readQueue } from "@/lib/offlineQueue";

const RETRY_EVERY_MS = 30_000;

/** "hace 5 min", "hace 3 h", "hace 2 días" */
function ago(ms: number): string {
  const min = Math.max(1, Math.round((Date.now() - ms) / 60_000));
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
}

/** Instala el service worker (la app abre sin internet) y guarda los archivos que ya cargó esta página. */
function registerOfflineShell() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register("/sw.js", { scope: "/" })
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => {
      const urls = [location.pathname, ...performance.getEntriesByType("resource").map((e) => e.name)];
      reg.active?.postMessage({ type: "cache-urls", urls });
    })
    .catch((err) => console.warn("No se pudo preparar el modo sin conexión:", err));
}

/**
 * Franja de estado sin conexión: avisa que se ven datos guardados, cuántos registros esperan enviarse
 * y envía la cola sola al volver la señal.
 */
export default function OfflineStatus({ disabled }: { disabled?: boolean }) {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(0);
  const [synced, setSynced] = useState(0);

  const readCounts = useCallback(() => {
    const queue = readQueue();
    setPending(queue.filter((q) => !q.error).length);
    setFailed(queue.filter((q) => q.error).length);
  }, []);

  const sync = useCallback(async () => {
    if (disabled || !navigator.onLine || readQueue().every((q) => q.error)) return;
    const { sent, rejected } = await syncOfflineQueueApi();
    if (sent + rejected > 0) {
      // Las pantallas recargan sus listas y saldos con lo que ya quedó en el servidor
      window.dispatchEvent(new Event("fydry_storage_updated"));
      window.dispatchEvent(new CustomEvent("fydry_refresh_data"));
    }
    if (sent > 0) setSynced(sent);
  }, [disabled]);

  useEffect(() => {
    if (disabled) return;
    registerOfflineShell();
    const update = () => {
      setOnline(navigator.onLine);
      readCounts();
    };
    const goOnline = () => {
      update();
      sync();
    };
    const onStorage = (e: StorageEvent) => e.key === "fydry_offline_queue" && readCounts();
    const first = window.setTimeout(goOnline, 0); // estado inicial, fuera del render
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", update);
    // Registro nuevo o corregido: se intenta enviar enseguida (si sigue sin red, se reintenta luego)
    const onQueueChange = () => {
      readCounts();
      sync();
    };
    window.addEventListener(QUEUE_EVENT, onQueueChange);
    window.addEventListener("storage", onStorage);
    // La señal puede volver sin evento "online" (wifi sin internet → con internet)
    const timer = window.setInterval(sync, RETRY_EVERY_MS);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", update);
      window.removeEventListener(QUEUE_EVENT, onQueueChange);
      window.removeEventListener("storage", onStorage);
      window.clearInterval(timer);
      window.clearTimeout(first);
    };
  }, [disabled, readCounts, sync]);

  useEffect(() => {
    if (!synced) return;
    const t = window.setTimeout(() => setSynced(0), 4000);
    return () => window.clearTimeout(t);
  }, [synced]);

  if (disabled) return null;

  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  let tone = "";
  let icon = null;
  let text = "";
  if (!online) {
    const last = Number(localStorage.getItem(LAST_ONLINE_KEY) || 0);
    tone = "bg-zinc-900 text-white";
    icon = <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    text = [
      "Sin conexión",
      pending ? `${plural(pending, "registro pendiente", "registros pendientes")} de enviar` : "puedes seguir registrando",
      last ? `datos de ${ago(last)}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  } else if (failed) {
    tone = "bg-rose-50 text-rose-800 border-b border-rose-200";
    icon = <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    text = `${plural(failed, "registro hecho sin conexión no se pudo guardar", "registros hechos sin conexión no se pudieron guardar")}. Edítalos o bórralos (marcados con ⚠️).`;
  } else if (pending) {
    tone = "bg-amber-50 text-amber-900 border-b border-amber-200";
    icon = <CloudOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    text = `Enviando ${plural(pending, "registro hecho", "registros hechos")} sin conexión…`;
  } else if (synced) {
    tone = "bg-emerald-50 text-emerald-800 border-b border-emerald-200";
    icon = <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    text = `${plural(synced, "registro sincronizado", "registros sincronizados")}`;
  } else {
    return null;
  }

  return (
    <div role="status" aria-live="polite" className={`flex items-center gap-2 px-4 sm:px-6 lg:px-8 py-2 text-xs font-medium print:hidden ${tone}`}>
      {icon}
      <span>{text}</span>
    </div>
  );
}
