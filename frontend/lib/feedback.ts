// Confirmación breve de acciones (Apple HIG: confirmar lo importante) + vibración corta donde el
// navegador lo permite (Android/Chrome; Safari en iPhone no expone la vibración).
export type FeedbackKind = "success" | "delete";
export const FEEDBACK_EVENT = "fydry_feedback";

export function confirmAction(message: string, kind: FeedbackKind = "success") {
  if (typeof window === "undefined") return;
  try {
    navigator.vibrate?.(kind === "delete" ? [12, 60, 12] : 12);
  } catch {}
  // Sin señal el registro queda en cola (ver offlineQueue): decirlo, no "registrado"
  if (!navigator.onLine) message = kind === "delete" ? "Se borrará al volver la señal" : "Guardado sin conexión";
  window.dispatchEvent(new CustomEvent(FEEDBACK_EVENT, { detail: { message, kind } }));
}
