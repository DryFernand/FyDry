/**
 * Cola de registros hechos sin conexión (gastos, ingresos y traspasos).
 * Cada registro lleva un client_id generado en el teléfono: si el envío se corta y se reintenta,
 * el backend devuelve el mismo registro en vez de crear un duplicado.
 */
export type QueueKind = "expense" | "income" | "movement";

export interface QueuedItem {
  clientId: string;
  kind: QueueKind;
  path: string;
  /** Cuerpo listo para el backend (incluye client_id) */
  body: Record<string, unknown>;
  queuedAt: string;
  /** Usuario que lo registró: solo se envía a su cuenta, aunque otra persona inicie sesión en el teléfono */
  ownerId?: string | null;
  /** El backend lo rechazó (ej. sin fondos): queda a la espera de que el usuario lo edite o lo borre */
  error?: string;
}

export const OFFLINE_QUEUE_KEY = "fydry_offline_queue";
/** Se emite cuando la cola cambia (para la franja de "sin conexión") */
export const QUEUE_EVENT = "fydry_offline_queue_changed";
const OFFLINE_PREFIX = "offline-";

export const offlineId = (clientId: string) => `${OFFLINE_PREFIX}${clientId}`;
export const isOfflineId = (id: string | undefined | null) => !!id && id.startsWith(OFFLINE_PREFIX);
const clientIdOf = (id: string) => id.slice(OFFLINE_PREFIX.length);

function currentOwner(): string | null {
  try {
    return JSON.parse(localStorage.getItem("fydry_user") || "null")?.id ?? null;
  } catch {
    return null;
  }
}

function readAll(): QueuedItem[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Cola del usuario con sesión abierta. */
export function readQueue(): QueuedItem[] {
  const owner = currentOwner();
  return readAll().filter((q) => (q.ownerId ?? null) === owner);
}

/** Reemplaza la cola del usuario actual sin tocar la de otros usuarios del mismo teléfono. */
function writeQueue(mine: QueuedItem[]) {
  const owner = currentOwner();
  const others = readAll().filter((q) => (q.ownerId ?? null) !== owner);
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify([...others, ...mine]));
  window.dispatchEvent(new Event(QUEUE_EVENT));
}

export function enqueue(item: QueuedItem) {
  writeQueue([...readQueue(), { ...item, ownerId: currentOwner() }]);
}

/** Al cerrar sesión a propósito (tras confirmar): descarta lo que este usuario no llegó a enviar. */
export function clearMyQueue() {
  writeQueue([]);
}

export function removeQueued(id: string) {
  const clientId = isOfflineId(id) ? clientIdOf(id) : id;
  writeQueue(readQueue().filter((q) => q.clientId !== clientId));
}

/** Edita un registro aún no enviado; si había sido rechazado, vuelve a intentarse. */
export function patchQueued(id: string, changes: Record<string, unknown>) {
  const clientId = clientIdOf(id);
  const defined = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
  writeQueue(
    readQueue().map((q) => (q.clientId === clientId ? { ...q, body: { ...q.body, ...defined }, error: undefined } : q))
  );
}

/** fetch lanza TypeError cuando no hay red (a diferencia de una respuesta de error del backend). */
export const isNetworkError = (err: unknown) => err instanceof TypeError;

export type SendOutcome = "sent" | "rejected" | "retry-later";

let flushing: Promise<{ sent: number; rejected: number }> | null = null;

/**
 * Envía la cola en orden. `post` devuelve "rejected" con mensaje si el backend lo rechazó de forma
 * definitiva, o "retry-later" si no hay red / el servidor falló (se detiene y se reintenta luego).
 * Llamadas simultáneas comparten el mismo envío.
 */
export function flushQueue(
  post: (item: QueuedItem) => Promise<{ outcome: SendOutcome; message?: string }>
): Promise<{ sent: number; rejected: number }> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    let rejected = 0;
    for (const item of readQueue()) {
      if (item.error) continue;
      const { outcome, message } = await post(item);
      if (outcome === "retry-later") break;
      // Se relee la cola: el usuario pudo editar o borrar mientras se enviaba
      const current = readQueue();
      if (outcome === "sent") {
        sent++;
        writeQueue(current.filter((q) => q.clientId !== item.clientId));
      } else {
        rejected++;
        writeQueue(current.map((q) => (q.clientId === item.clientId ? { ...q, error: message || "No se pudo registrar." } : q)));
      }
    }
    return { sent, rejected };
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}
