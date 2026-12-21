"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import {
  fetchPlanningCalendarApi,
  type CalendarEventItem,
  type PlanningCalendarResponse,
} from "@/lib/api";
import { formatMoney } from "@/lib/money";
import { useLanguage } from "@/context/LanguageContext";

const WEEKDAYS_ES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const WEEKDAYS_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toIso(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function dotColor(direction: CalendarEventItem["direction"]): string {
  if (direction === "in") return "bg-emerald-500";
  if (direction === "out") return "bg-rose-500";
  return "bg-amber-500";
}

function eventIcon(kind: CalendarEventItem["kind"]) {
  if (kind === "recurring_income") return <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600" />;
  if (kind === "card_cutoff" || kind === "card_due") return <CreditCard className="w-3.5 h-3.5 text-zinc-700" />;
  if (kind === "debt_due") return <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />;
  return <ArrowDownRight className="w-3.5 h-3.5 text-rose-600" />;
}

interface PaymentCalendarProps {
  currency?: string;
}

export default function PaymentCalendar({ currency = "DOP" }: PaymentCalendarProps) {
  const { language } = useLanguage();
  const isEn = language === "en";
  const tr = (es: string, en: string) => (isEn ? en : es);

  const today = useMemo(() => new Date(), []);
  const todayIso = toIso(today.getFullYear(), today.getMonth() + 1, today.getDate());

  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth() + 1);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [data, setData] = useState<PlanningCalendarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  const loadCalendar = useCallback(async (y: number, m: number) => {
    const safeYear = Math.max(MIN_YEAR, Math.min(MAX_YEAR, y));
    const safeMonth = Math.max(1, Math.min(12, m));
    const reqId = reqIdRef.current + 1;
    reqIdRef.current = reqId;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPlanningCalendarApi(safeYear, safeMonth);
      if (reqIdRef.current !== reqId) return;
      setData(res);
    } catch (err) {
      if (reqIdRef.current !== reqId) return;
      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? "Could not load payment calendar."
            : "No se pudo cargar el calendario de pagos."
      );
    } finally {
      if (reqIdRef.current === reqId) {
        setLoading(false);
      }
    }
  }, [isEn]);

  useEffect(() => {
    let alive = true;
    const tid = window.setTimeout(() => {
      if (alive) void loadCalendar(year, month);
    }, 0);
    const onRefresh = () => {
      if (alive) void loadCalendar(year, month);
    };
    window.addEventListener("fydry_refresh_data", onRefresh);
    window.addEventListener("fydry_storage_updated", onRefresh);
    return () => {
      alive = false;
      window.clearTimeout(tid);
      window.removeEventListener("fydry_refresh_data", onRefresh);
      window.removeEventListener("fydry_storage_updated", onRefresh);
    };
  }, [year, month, loadCalendar]);

  const canGoPrev = year > MIN_YEAR || month > 1;
  const canGoNext = year < MAX_YEAR || month < 12;

  const goPrevMonth = () => {
    if (!canGoPrev) return;
    const nextMonth = month === 1 ? 12 : month - 1;
    const nextYear = month === 1 ? year - 1 : year;
    setYear(nextYear);
    setMonth(nextMonth);
    setSelectedDate(toIso(nextYear, nextMonth, 1));
  };

  const goNextMonth = () => {
    if (!canGoNext) return;
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    setYear(nextYear);
    setMonth(nextMonth);
    setSelectedDate(toIso(nextYear, nextMonth, 1));
  };

  const goToday = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    setYear(y);
    setMonth(m);
    setSelectedDate(toIso(y, m, now.getDate()));
  };

  const monthLabel = useMemo(() => {
    const dt = new Date(year, month - 1, 1);
    const formatted = dt.toLocaleDateString(isEn ? "en-US" : "es-DO", {
      month: "long",
      year: "numeric",
    });
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }, [year, month, isEn]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>();
    for (const ev of data?.events ?? []) {
      const list = map.get(ev.date) ?? [];
      list.push(ev);
      map.set(ev.date, list);
    }
    return map;
  }, [data]);

  const gridCells = useMemo(() => {
    const firstWeekday = (new Date(year, month - 1, 1).getDay() + 6) % 7; // 0 = Lun
    const daysInMonth = new Date(year, month, 0).getDate();
    const cells: ({ day: number; iso: string } | null)[] = [];
    for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ day: d, iso: toIso(year, month, d) });
    }
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [year, month]);

  const agendaDays = useMemo(() => {
    return Array.from(eventsByDate.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [eventsByDate]);

  const selectedEvents = eventsByDate.get(selectedDate) ?? [];
  const totals = data?.totals ?? { expected_expenses: 0, expected_incomes: 0, net: 0 };
  const unscheduled = data?.unscheduled_debts ?? [];
  const weekdays = isEn ? WEEKDAYS_EN : WEEKDAYS_ES;

  const formatDayHeader = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    return dt.toLocaleDateString(isEn ? "en-US" : "es-DO", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
  };

  return (
    <div className="space-y-4">
      {/* Navigation & KPI summary */}
      <div className="bg-white p-5 rounded-3xl border border-zinc-200/80 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarIcon className="w-4 h-4 text-emerald-700" aria-hidden="true" />
            <h2 className="text-sm font-bold text-zinc-950">{monthLabel}</h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={goPrevMonth}
              disabled={!canGoPrev}
              aria-label={tr("Mes anterior", "Previous month")}
              className="p-2 rounded-xl border border-zinc-200 text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={goToday}
              className="px-3 py-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50 transition-colors cursor-pointer"
            >
              {tr("Hoy", "Today")}
            </button>
            <button
              type="button"
              onClick={goNextMonth}
              disabled={!canGoNext}
              aria-label={tr("Mes siguiente", "Next month")}
              className="p-2 rounded-xl border border-zinc-200 text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl bg-zinc-50 border border-zinc-200/60 p-3.5">
            <span className="text-[11px] font-medium text-zinc-500">
              {tr("Gastos esperados", "Expected expenses")}
            </span>
            <div className="text-lg font-bold text-rose-700 mt-0.5">
              {formatMoney(totals.expected_expenses, currency)}
            </div>
          </div>
          <div className="rounded-2xl bg-zinc-50 border border-zinc-200/60 p-3.5">
            <span className="text-[11px] font-medium text-zinc-500">
              {tr("Ingresos esperados", "Expected incomes")}
            </span>
            <div className="text-lg font-bold text-emerald-700 mt-0.5">
              {formatMoney(totals.expected_incomes, currency)}
            </div>
          </div>
          <div className="rounded-2xl bg-zinc-50 border border-zinc-200/60 p-3.5">
            <span className="text-[11px] font-medium text-zinc-500">
              {tr("Balance neto", "Net balance")}
            </span>
            <div
              className={`text-lg font-bold mt-0.5 ${
                totals.net >= 0 ? "text-zinc-950" : "text-rose-700"
              }`}
            >
              {totals.net >= 0 ? "+" : ""}
              {formatMoney(totals.net, currency)}
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200/80 text-rose-700 text-xs">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="bg-white p-10 rounded-3xl border border-zinc-200/80 flex items-center justify-center text-zinc-400" role="status">
          <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
          <span className="sr-only">{tr("Cargando calendario", "Loading calendar")}</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Desktop 7-column grid */}
          <div className="lg:col-span-2 bg-white p-4 sm:p-5 rounded-3xl border border-zinc-200/80 shadow-xs">
            <div className="hidden md:grid grid-cols-7 gap-1.5 mb-2">
              {weekdays.map((day) => (
                <div
                  key={day}
                  className="text-center text-[11px] font-semibold uppercase tracking-wider text-zinc-400 py-1"
                >
                  {day}
                </div>
              ))}
            </div>
            <div className="hidden md:grid grid-cols-7 gap-1.5">
              {gridCells.map((cell, idx) => {
                if (!cell) {
                  return <div key={`empty-${idx}`} className="h-16 rounded-2xl bg-zinc-50/50" />;
                }
                const dayEvents = eventsByDate.get(cell.iso) ?? [];
                const isToday = cell.iso === todayIso;
                const isSelected = cell.iso === selectedDate;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => setSelectedDate(cell.iso)}
                    className={`h-16 p-2 rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                      isSelected
                        ? "border-emerald-700 bg-emerald-50/70 ring-1 ring-emerald-700"
                        : isToday
                          ? "border-zinc-900 bg-zinc-50"
                          : "border-zinc-200/70 hover:border-zinc-300 hover:bg-zinc-50/70"
                    }`}
                  >
                    <span
                      className={`text-xs font-semibold ${
                        isSelected
                          ? "text-emerald-800"
                          : isToday
                            ? "text-zinc-950 font-bold"
                            : "text-zinc-700"
                      }`}
                    >
                      {cell.day}
                    </span>
                    {dayEvents.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap">
                        {dayEvents.slice(0, 4).map((ev) => (
                          <span
                            key={ev.id}
                            className={`w-1.5 h-1.5 rounded-full ${dotColor(ev.direction)}`}
                          />
                        ))}
                        {dayEvents.length > 4 && (
                          <span className="text-[11px] text-zinc-400 font-semibold">
                            +{dayEvents.length - 4}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Mobile compact agenda */}
            <div className="md:hidden space-y-2">
              {agendaDays.length === 0 ? (
                <p className="text-xs text-zinc-400 text-center py-6">
                  {tr("Sin eventos programados este mes.", "No scheduled events this month.")}
                </p>
              ) : (
                agendaDays.map(([iso, list]) => {
                  const isSelected = iso === selectedDate;
                  return (
                    <button
                      key={iso}
                      type="button"
                      onClick={() => setSelectedDate(iso)}
                      className={`w-full p-3 rounded-2xl border text-left transition-colors cursor-pointer ${
                        isSelected
                          ? "border-emerald-700 bg-emerald-50/60"
                          : "border-zinc-200/70 bg-white hover:bg-zinc-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-zinc-900 capitalize">
                          {formatDayHeader(iso)}
                        </span>
                        <div className="flex items-center gap-1">
                          {list.slice(0, 4).map((ev) => (
                            <span
                              key={ev.id}
                              className={`w-2 h-2 rounded-full ${dotColor(ev.direction)}`}
                            />
                          ))}
                        </div>
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-1 truncate">
                        {list.map((ev) => ev.title).join(" · ")}
                      </p>
                    </button>
                  );
                })
              )}
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-4 pt-3 mt-3 border-t border-zinc-100 text-[11px] text-zinc-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                {tr("Salida / pago", "Outflow / Payment")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                {tr("Ingreso", "Income")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                {tr("Corte / aviso", "Cutoff / Info")}
              </span>
            </div>
          </div>

          {/* Selected day details */}
          <div className="bg-white p-5 rounded-3xl border border-zinc-200/80 shadow-xs space-y-3">
            <div>
              <h3 className="text-xs font-bold text-zinc-950 capitalize">
                {formatDayHeader(selectedDate)}
              </h3>
              <p className="text-[11px] text-zinc-400">
                {selectedEvents.length}{" "}
                {selectedEvents.length === 1
                  ? tr("evento", "event")
                  : tr("eventos", "events")}
              </p>
            </div>

            {selectedEvents.length === 0 ? (
              <p className="text-xs text-zinc-400 py-6 text-center">
                {tr("No hay pagos ni eventos para este día.", "No payments or events on this day.")}
              </p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {selectedEvents.map((ev) => (
                  <li key={ev.id} className="py-2.5 flex items-start gap-2.5">
                    <div className="w-7 h-7 rounded-xl bg-zinc-100 border border-zinc-200/60 flex items-center justify-center shrink-0 mt-0.5">
                      {eventIcon(ev.kind)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-zinc-900 truncate">{ev.title}</div>
                      <div className="text-[11px] text-zinc-500 truncate">{ev.subtitle}</div>
                    </div>
                    {ev.amount !== null && (
                      <span
                        className={`text-xs font-bold shrink-0 ${
                          ev.direction === "in"
                            ? "text-emerald-700"
                            : ev.direction === "out"
                              ? "text-zinc-950"
                              : "text-zinc-500"
                        }`}
                      >
                        {ev.direction === "in" ? "+" : ev.direction === "out" ? "-" : ""}
                        {formatMoney(ev.amount, ev.currency || currency)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {unscheduled.length > 0 && (
        <div className="bg-zinc-50 p-4 rounded-2xl border border-zinc-200/80 space-y-2">
          <h4 className="text-xs font-bold text-zinc-800">
            {tr("Deudas sin fecha fija", "Debts without a fixed date")}
          </h4>
          <ul className="divide-y divide-zinc-200/60">
            {unscheduled.map((d) => (
              <li key={d.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-zinc-700 truncate">
                  {d.creditor}
                  {d.due_date ? <span className="text-zinc-400"> · {d.due_date}</span> : null}
                </span>
                <span className="font-semibold text-zinc-900 shrink-0">
                  {formatMoney(d.monthly_payment, currency)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
