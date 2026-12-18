import type { MovementItem, TransactionItem } from "./types";

/** Etiqueta de un registro hecho sin conexión: pendiente de enviar o rechazado por el servidor. */
export default function SyncBadge({ item }: { item: Pick<TransactionItem | MovementItem, "syncStatus" | "syncError"> }) {
  if (item.syncStatus === "pending") {
    return (
      <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
        ⏳ Pendiente de enviar
      </span>
    );
  }
  if (item.syncStatus === "failed") {
    return (
      <span
        title={item.syncError}
        className="min-w-0 truncate text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200"
      >
        ⚠️ No se registró: {item.syncError}
      </span>
    );
  }
  return null;
}
