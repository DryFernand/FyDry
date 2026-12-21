"use client";

import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Bell,
  Check,
  Trash2,
  ArrowUpRight,
  ArrowDownRight,
  ArrowLeftRight,
  ExternalLink,
  Calendar,
  Clock,
  ShieldAlert,
  PieChart,
  ArrowDownCircle,
  Loader2,
} from "lucide-react";
import { NotificationItem } from "./types";
import {
  fetchNotificationsApi,
  checkFinancialAlertsApi,
  markNotificationReadApi,
  deleteNotificationApi,
  clearNotificationsApi,
  approveNotificationApi,
  approveAllNotificationsApi,
} from "@/lib/api";
import { enablePush, getPushState, PushState } from "@/lib/pushNotifications";
import { useLanguage } from "@/context/LanguageContext";

function isDraftApprovable(n: NotificationItem): boolean {
  if (n.source !== "gmail" || n.isProcessed) return false;
  if (n.targetType !== "expense" && n.targetType !== "income") return false;
  const d = n.draftData;
  if (!d || typeof d.amount !== "number" || d.amount <= 0) return false;
  if (!d.category?.trim() || !d.description?.trim()) return false;
  return Boolean(
    d.account_id?.trim() ||
      d.from_account_name?.trim() ||
      d.to_account_name?.trim() ||
      d.account_name?.trim()
  );
}

interface NotificationBellProps {
  onOpenDraft: (item: NotificationItem) => void;
  notifications?: NotificationItem[];
  onRefresh?: () => void;
}

export default function NotificationBell({
  onOpenDraft,
  notifications: externalNotifications,
  onRefresh,
}: NotificationBellProps) {
  const { language } = useLanguage();
  const isEn = language === "en";
  const [internalNotifications, setInternalNotifications] = useState<NotificationItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [isApprovingAll, setIsApprovingAll] = useState(false);
  const [approveFeedback, setApproveFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const approvingRef = useRef(false);
  // Push en este dispositivo: el botón "Activar" solo se muestra mientras no esté activo
  const [pushState, setPushState] = useState<PushState>("unsupported");
  const [pushError, setPushError] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  const notifications = externalNotifications || internalNotifications;

  const loadNotificationsAndCheckAlerts = async () => {
    if (externalNotifications) {
      if (onRefresh) onRefresh();
      return;
    }
    // Chequeo de alertas automáticas
    const alerts = await checkFinancialAlertsApi();
    const activeAlerts = alerts.filter((n) => !n.isProcessed);
    setInternalNotifications(activeAlerts);
  };

  useEffect(() => {
    if (!externalNotifications) {
      loadNotificationsAndCheckAlerts();
      window.addEventListener("fydry_storage_updated", loadNotificationsAndCheckAlerts);
    }

    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      if (!externalNotifications) {
        window.removeEventListener("fydry_storage_updated", loadNotificationsAndCheckAlerts);
      }
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [externalNotifications]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const approvableCount = notifications.filter(isDraftApprovable).length;

  const notifyDataChanged = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("fydry_storage_updated"));
      window.dispatchEvent(new CustomEvent("fydry_refresh_data"));
    }
  };

  const handleApproveDraft = async (e: React.MouseEvent, item: NotificationItem) => {
    e.stopPropagation();
    if (approvingRef.current || approvingId !== null || isApprovingAll) return;
    approvingRef.current = true;
    setApprovingId(item.id);
    setApproveFeedback(null);
    try {
      await approveNotificationApi(item.id);
      if (!externalNotifications) {
        setInternalNotifications((prev) => prev.filter((n) => n.id !== item.id));
      }
      notifyDataChanged();
    } catch (err) {
      setApproveFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : isEn
              ? "Could not approve draft."
              : "No se pudo aprobar el borrador.",
      });
    } finally {
      approvingRef.current = false;
      setApprovingId(null);
    }
  };

  const handleApproveAll = async () => {
    if (approvingRef.current || isApprovingAll || approvingId !== null) return;
    approvingRef.current = true;
    setIsApprovingAll(true);
    setApproveFeedback(null);
    try {
      const res = await approveAllNotificationsApi();
      if (!externalNotifications && res.approved_ids.length > 0) {
        const approvedSet = new Set(res.approved_ids);
        setInternalNotifications((prev) => prev.filter((n) => !approvedSet.has(n.id)));
      }
      setApproveFeedback({
        ok: true,
        text: isEn
          ? `${res.approved} approved, ${res.skipped} skipped`
          : `${res.approved} aprobados, ${res.skipped} omitidos`,
      });
      notifyDataChanged();
    } catch (err) {
      setApproveFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : isEn
              ? "Could not approve drafts."
              : "No se pudieron aprobar los borradores.",
      });
    } finally {
      approvingRef.current = false;
      setIsApprovingAll(false);
    }
  };

  const handleOpenDraft = async (item: NotificationItem) => {
    await markNotificationReadApi(item.id);
    if (!externalNotifications) {
      setInternalNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n))
      );
    }
    setIsOpen(false);
    onOpenDraft(item);
  };

  const handleDismiss = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!externalNotifications) {
      setInternalNotifications((prev) => prev.filter((n) => n.id !== id));
    }
    await deleteNotificationApi(id);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("fydry_storage_updated"));
    }
  };

  const handleClearAll = async () => {
    setIsClearing(true);
    try {
      await clearNotificationsApi();
      if (!externalNotifications) setInternalNotifications([]);
      setConfirmClear(false);
      window.dispatchEvent(new Event("fydry_storage_updated"));
    } catch (err) {
      console.warn("No se pudieron borrar las notificaciones:", err);
    } finally {
      setIsClearing(false);
    }
  };

  const handleEnableSystemNotifications = async () => {
    setPushError("");
    try {
      await enablePush();
    } catch (err) {
      setPushError(err instanceof Error ? err.message : "No se pudieron activar las notificaciones.");
    }
    setPushState(await getPushState());
  };

  const isCriticalAlert = (item: NotificationItem) => {
    const title = item.title.toLowerCase();
    return (
      title.includes("sobregiro") ||
      title.includes("límite superado") ||
      title.includes("limite superado")
    );
  };

  const getItemIcon = (item: NotificationItem) => {
    if (isCriticalAlert(item)) {
      return <ShieldAlert className="w-4 h-4 text-rose-600" />;
    }
    if (item.targetType === "income" || item.title.toLowerCase().includes("ingreso")) {
      return <ArrowUpRight className="w-4 h-4 text-emerald-600" />;
    }
    if (item.targetType === "budget") {
      return <PieChart className="w-4 h-4 text-zinc-700" />;
    }
    if (item.title.toLowerCase().includes("corte")) {
      return <Calendar className="w-4 h-4 text-zinc-700" />;
    }
    if (
      item.title.toLowerCase().includes("pago") ||
      item.title.toLowerCase().includes("límite de pago") ||
      item.title.toLowerCase().includes("limite de pago")
    ) {
      return <Clock className="w-4 h-4 text-zinc-700" />;
    }
    if (
      item.title.toLowerCase().includes("mínimo") ||
      item.title.toLowerCase().includes("minimo")
    ) {
      return <ArrowDownCircle className="w-4 h-4 text-zinc-700" />;
    }
    if (item.targetType === "movement") {
      return <ArrowLeftRight className="w-4 h-4 text-zinc-700" />;
    }
    return <ArrowDownRight className="w-4 h-4 text-zinc-700" />;
  };

  const getItemBadgeBg = (item: NotificationItem) => {
    if (isCriticalAlert(item)) {
      return "bg-rose-50 border border-rose-100 text-rose-600";
    }
    if (item.targetType === "income" || item.title.toLowerCase().includes("ingreso")) {
      return "bg-emerald-50 border border-emerald-100 text-emerald-600";
    }
    return "bg-zinc-100 border border-zinc-200/60";
  };

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Botón de Campanita */}
      <button
        type="button"
        onClick={() => {
          if (!isOpen) getPushState().then(setPushState).catch(() => setPushState("unsupported"));
          setIsOpen(!isOpen);
          setConfirmClear(false);
          setPushError("");
          setApproveFeedback(null);
        }}
        className="relative p-2.5 rounded-2xl bg-zinc-100/80 hover:bg-zinc-200/80 text-zinc-700 hover:text-zinc-950 transition-all cursor-pointer border border-zinc-200/60 flex items-center justify-center"
        title="Notificaciones y alertas financieras"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-emerald-700 text-[11px] font-bold text-white shadow-xs ring-2 ring-white">
            {unreadCount}
          </span>
        )}
      </button>

      {/* Popover / Menú desplegable */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.15 }}
            className="fixed right-3 top-16 w-[calc(100vw-1.5rem)] max-w-sm sm:absolute sm:right-0 sm:top-auto sm:mt-2 sm:w-96 sm:max-w-none bg-white rounded-3xl border border-zinc-200 shadow-2xl z-50 overflow-hidden"
          >
            {/* Header */}
            <div className="p-4 border-b border-zinc-100 flex items-center justify-between bg-zinc-50/50">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-xl bg-zinc-100 text-zinc-900 border border-zinc-200/60 flex items-center justify-center">
                  <Bell className="w-3.5 h-3.5" />
                </div>
                <h3 className="text-xs font-bold text-zinc-950">
                  Alertas y notificaciones
                </h3>
              </div>

              {pushState !== "on" && pushState !== "unsupported" && (
                <button
                  type="button"
                  onClick={handleEnableSystemNotifications}
                  className="text-[11px] font-semibold text-zinc-600 hover:text-zinc-950 bg-zinc-100 hover:bg-zinc-200/70 border border-zinc-200/60 px-2 py-1 rounded-lg transition-colors cursor-pointer"
                >
                  Activar en PC y celular
                </button>
              )}
            </div>

            {pushError && (
              <p role="alert" className="px-4 py-2 border-b border-zinc-100 text-[11px] text-red-600">{pushError}</p>
            )}

            {approveFeedback && (
              <p
                role={approveFeedback.ok ? "status" : "alert"}
                className={`px-4 py-2 border-b border-zinc-100 text-[11px] font-medium ${
                  approveFeedback.ok ? "text-emerald-700 bg-emerald-50/60" : "text-rose-600 bg-rose-50/60"
                }`}
              >
                {approveFeedback.text}
              </p>
            )}

            {/* Aprobar todos / Borrar todas (con confirmación en línea) */}
            {notifications.length > 0 && (
              <div className="px-4 py-2 border-b border-zinc-100 flex items-center justify-end gap-2 text-[11px]">
                {confirmClear ? (
                  <>
                    <span className="text-zinc-600 mr-auto">¿Borrar las {notifications.length} notificaciones?</span>
                    <button type="button" onClick={() => setConfirmClear(false)} disabled={isClearing}
                      className="px-2.5 py-1 rounded-lg border border-zinc-200 bg-white font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer disabled:opacity-50">
                      Cancelar
                    </button>
                    <button type="button" onClick={handleClearAll} disabled={isClearing}
                      className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 font-semibold text-white cursor-pointer disabled:opacity-50">
                      {isClearing ? "Borrando..." : "Sí, borrar"}
                    </button>
                  </>
                ) : (
                  <>
                    {approvableCount > 0 && (
                      <button
                        type="button"
                        onClick={handleApproveAll}
                        disabled={isApprovingAll || approvingId !== null}
                        className="mr-auto inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        {isApprovingAll ? (
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Check className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>{isEn ? "Approve all" : "Aprobar todos"}</span>
                      </button>
                    )}
                    <button type="button" onClick={() => setConfirmClear(true)}
                      className="flex items-center gap-1 font-semibold text-zinc-500 hover:text-red-600 cursor-pointer">
                      <Trash2 className="w-3 h-3" aria-hidden="true" /> Borrar todas
                    </button>
                  </>
                )}
              </div>
            )}

            {/* List */}
            <div className="max-h-[380px] overflow-y-auto divide-y divide-zinc-100">
              {notifications.map((item) => (
                <div
                  key={item.id}
                  onClick={() => handleOpenDraft(item)}
                  className={`p-3.5 flex items-start gap-3 hover:bg-zinc-50 transition-colors cursor-pointer group ${
                    !item.isRead ? "bg-zinc-50/90" : ""
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-2xl flex items-center justify-center shrink-0 mt-0.5 ${getItemBadgeBg(item)}`}
                  >
                    {getItemIcon(item)}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-zinc-900 truncate">
                        {item.title}
                      </span>
                      {!item.isRead && (
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            (item.targetType as string) === "overdraft" ||
                            item.title.toLowerCase().includes("alerta") ||
                            isCriticalAlert(item)
                              ? "bg-rose-500"
                              : "bg-emerald-700"
                          }`}
                        />
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-500 line-clamp-2 mt-0.5">
                      {item.message}
                    </p>

                    <div className="flex items-center justify-between pt-2 mt-1">
                      <span className="text-xs font-semibold text-zinc-900 group-hover:text-zinc-600 flex items-center gap-1 transition-colors">
                        <span>{item.source === "system" ? "Ver Detalle" : "Revisar & Asentar"}</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </span>

                      <div className="flex items-center gap-1">
                        {isDraftApprovable(item) && (
                          <button
                            type="button"
                            onClick={(e) => handleApproveDraft(e, item)}
                            disabled={approvingId !== null || isApprovingAll}
                            className="p-1 rounded-lg text-emerald-700 bg-emerald-50 hover:bg-emerald-700 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                            title={isEn ? "Approve draft" : "Aprobar borrador"}
                            aria-label={isEn ? "Approve draft" : "Aprobar borrador"}
                          >
                            {approvingId === item.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Check className="w-3 h-3" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => handleDismiss(e, item.id)}
                          className="p-1 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Descartar"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}

              {notifications.length === 0 && (
                <div className="py-10 text-center px-4 space-y-2">
                  <div className="w-10 h-10 rounded-2xl bg-zinc-100 text-zinc-400 flex items-center justify-center mx-auto">
                    <Check className="w-5 h-5" />
                  </div>
                  <div className="text-xs font-bold text-zinc-900">Sin alertas pendientes</div>
                  <p className="text-[11px] text-zinc-400 max-w-[220px] mx-auto">
                    Tus tarjetas, presupuestos y saldos de cuentas están en orden.
                  </p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
