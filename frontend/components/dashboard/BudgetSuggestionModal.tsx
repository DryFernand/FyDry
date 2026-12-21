"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, CheckCircle2, RotateCcw, Sparkles, X } from "lucide-react";
import type { BudgetItem, TransactionItem } from "./types";
import { useLanguage } from "@/context/LanguageContext";
import { createBudgetApi, fetchIncomesApi, updateBudgetApi } from "@/lib/api";
import { currencySymbol, formatMoney, parseAmount } from "@/lib/money";
import {
  buildBudgetSuggestion,
  MAX_SAFE_INCOME,
  type BudgetBucket,
} from "@/lib/budget503020";
import MoneyInput from "@/components/ui/MoneyInput";
import { useEscapeKey } from "./ConfirmDialog";

interface BudgetSuggestionModalProps {
  open: boolean;
  onClose: () => void;
  categories: string[];
  existingBudgets: BudgetItem[];
  currency: string;
  onApplied: () => void | Promise<void>;
}

interface RowOverride {
  included?: boolean;
  amount?: string;
}

const BUCKET_META: Record<
  BudgetBucket,
  {
    es: string;
    en: string;
    pct: number;
    badgeClass: string;
    barClass: string;
    budgetColor: string;
  }
> = {
  needs: {
    es: "Necesidades",
    en: "Needs",
    pct: 50,
    badgeClass: "bg-zinc-100 text-zinc-800 border-zinc-200",
    barClass: "bg-zinc-900",
    budgetColor: "bg-zinc-900",
  },
  wants: {
    es: "Deseos",
    en: "Wants",
    pct: 30,
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
    barClass: "bg-sky-500",
    budgetColor: "bg-sky-600",
  },
  savings: {
    es: "Ahorro",
    en: "Savings",
    pct: 20,
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    barClass: "bg-emerald-600",
    budgetColor: "bg-emerald-700",
  },
};

function normalizeKey(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function isInCurrentMonth(tx: TransactionItem, now: Date): boolean {
  const targetYear = now.getFullYear();
  const targetMonth = now.getMonth();
  const raw = (tx.date || "").trim();

  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(raw)) {
    const [y, m] = raw.split(/[-/]/).map(Number);
    return y === targetYear && m - 1 === targetMonth;
  }

  const parsed = new Date(raw || tx.createdAt || "");
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.getFullYear() === targetYear && parsed.getMonth() === targetMonth;
}

export default function BudgetSuggestionModal({
  open,
  onClose,
  categories,
  existingBudgets,
  currency,
  onApplied,
}: BudgetSuggestionModalProps) {
  const { language } = useLanguage();
  const isEs = language === "es";

  const [incomeInput, setIncomeInput] = useState("");
  const [detectedIncome, setDetectedIncome] = useState<number | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, RowOverride>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleClose = () => {
    if (saving) return;
    setReplaceExisting(false);
    setOverrides({});
    setError(null);
    setFeedback(null);
    onClose();
  };

  useEscapeKey(open, handleClose);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    fetchIncomesApi()
      .then((incomes) => {
        if (cancelled) return;
        const now = new Date();
        const total = incomes
          .filter((tx) => isInCurrentMonth(tx, now))
          .reduce((acc, tx) => acc + (Number.isFinite(tx.amount) ? tx.amount : 0), 0);
        const rounded = Math.round(total * 100) / 100;
        setDetectedIncome(rounded);
        if (rounded > 0) {
          setIncomeInput((prev) => (prev === "" ? String(rounded) : prev));
        }
      })
      .catch(() => {
        if (!cancelled) setDetectedIncome(null);
      });

    return () => {
      cancelled = true;
      setReplaceExisting(false);
    };
  }, [open]);

  const parsedIncome = useMemo(() => {
    const n = parseAmount(incomeInput);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(n, MAX_SAFE_INCOME);
  }, [incomeInput]);

  const existingByKey = useMemo(() => {
    const map = new Map<string, BudgetItem>();
    for (const b of existingBudgets) {
      map.set(normalizeKey(b.category), b);
    }
    return map;
  }, [existingBudgets]);

  const suggestion = useMemo(
    () =>
      buildBudgetSuggestion(
        parsedIncome,
        categories,
        existingBudgets.map((b) => b.category)
      ),
    [parsedIncome, categories, existingBudgets]
  );

  const rows = useMemo(() => {
    return suggestion.items.map((item) => {
      const ov = overrides[item.category];
      const defaultIncluded = item.isExisting ? replaceExisting : item.amount > 0;
      const included = ov?.included ?? defaultIncluded;
      const amountStr = ov?.amount ?? item.amount.toFixed(2);
      const parsed = parseAmount(amountStr);
      const amountValue =
        Number.isFinite(parsed) && parsed > 0
          ? Math.min(parsed, MAX_SAFE_INCOME)
          : 0;
      const canApply = included && amountValue > 0 && (!item.isExisting || replaceExisting);
      return {
        ...item,
        included,
        amountStr,
        amountValue,
        canApply,
      };
    });
  }, [suggestion.items, overrides, replaceExisting]);

  const selectedTotal = useMemo(
    () => rows.reduce((acc, r) => (r.canApply ? acc + r.amountValue : acc), 0),
    [rows]
  );

  const selectedCount = useMemo(
    () => rows.filter((r) => r.canApply).length,
    [rows]
  );

  const hasExisting = useMemo(
    () => suggestion.items.some((i) => i.isExisting),
    [suggestion.items]
  );

  const emptyBuckets = useMemo(() => {
    const present = new Set(suggestion.items.map((i) => i.bucket));
    return (["needs", "wants", "savings"] as BudgetBucket[]).filter(
      (b) => !present.has(b)
    );
  }, [suggestion.items]);

  const handleIncomeChange = (val: string) => {
    setIncomeInput(val);
    setOverrides({});
    setFeedback(null);
    setError(null);
  };

  const handleToggleReplace = (checked: boolean) => {
    setReplaceExisting(checked);
    setOverrides((prev) => {
      const next = { ...prev };
      for (const item of suggestion.items) {
        if (item.isExisting && next[item.category]) {
          delete next[item.category];
        }
      }
      return next;
    });
    setFeedback(null);
  };

  const handleApply = async () => {
    if (saving) return;
    const targets = rows.filter((r) => r.canApply);
    if (targets.length === 0) return;

    setSaving(true);
    setError(null);
    setFeedback(null);

    let created = 0;
    let updated = 0;

    try {
      for (const row of targets) {
        const existing = existingByKey.get(normalizeKey(row.category));
        if (existing) {
          if (!replaceExisting) continue;
          await updateBudgetApi(existing.id, {
            category: existing.category,
            allocated: row.amountValue,
          });
          updated += 1;
        } else {
          await createBudgetApi({
            category: row.category,
            allocated: row.amountValue,
            color: BUCKET_META[row.bucket].budgetColor,
          });
          created += 1;
        }
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("fydry_storage_updated"));
      }
      await onApplied();

      if (isEs) {
        const parts: string[] = [];
        if (created > 0) parts.push(`${created} ${created === 1 ? "creado" : "creados"}`);
        if (updated > 0) parts.push(`${updated} ${updated === 1 ? "actualizado" : "actualizados"}`);
        setFeedback(`Presupuestos aplicados: ${parts.join(", ")}.`);
      } else {
        const parts: string[] = [];
        if (created > 0) parts.push(`${created} created`);
        if (updated > 0) parts.push(`${updated} updated`);
        setFeedback(`Budgets applied: ${parts.join(", ")}.`);
      }
      setOverrides({});
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEs
          ? "No se pudieron aplicar todos los presupuestos."
          : "Could not apply all budgets."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="budget-503020-title"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            className="sheet-panel w-full max-w-2xl max-h-[90vh] flex flex-col bg-white rounded-3xl border border-zinc-200 shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-zinc-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200/70 flex items-center justify-center text-emerald-700 shrink-0">
                  <Sparkles className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 id="budget-503020-title" className="text-base font-bold text-zinc-950">
                    {isEs ? "Presupuesto sugerido 50/30/20" : "Suggested 50/30/20 budget"}
                  </h3>
                  <p className="text-xs text-zinc-500">
                    {isEs
                      ? "Reparte tu ingreso mensual en necesidades, deseos y ahorro."
                      : "Split your monthly income into needs, wants, and savings."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClose}
                disabled={saving}
                aria-label={isEs ? "Cerrar" : "Close"}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Income input */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="suggestion-monthly-income"
                    className="text-xs font-semibold text-zinc-800"
                  >
                    {isEs
                      ? `Ingreso mensual base (${currencySymbol(currency)})`
                      : `Base monthly income (${currencySymbol(currency)})`}
                  </label>
                  {detectedIncome !== null && detectedIncome > 0 && (
                    <button
                      type="button"
                      onClick={() => handleIncomeChange(String(detectedIncome))}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:text-emerald-800 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>
                        {isEs
                          ? `Usar mes actual (${formatMoney(detectedIncome, currency)})`
                          : `Use this month (${formatMoney(detectedIncome, currency)})`}
                      </span>
                    </button>
                  )}
                </div>
                <MoneyInput
                  id="suggestion-monthly-income"
                  value={incomeInput}
                  onChange={(e) => handleIncomeChange(e.target.value)}
                  placeholder="Ej. 60,000.00"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 bg-zinc-50/60 text-sm font-semibold text-zinc-950 focus:outline-none focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-600/15 transition-colors"
                />
              </div>

              {/* 50 / 30 / 20 visual summary */}
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2.5">
                  {(["needs", "wants", "savings"] as BudgetBucket[]).map((bucket) => {
                    const meta = BUCKET_META[bucket];
                    const total = suggestion.buckets[bucket];
                    const isEmpty = emptyBuckets.includes(bucket);
                    return (
                      <div
                        key={bucket}
                        className="rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-3"
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-zinc-600">
                          <span className="truncate">{isEs ? meta.es : meta.en}</span>
                          <span className="text-zinc-900">{meta.pct}%</span>
                        </div>
                        <p className="mt-1 text-sm sm:text-base font-bold text-zinc-950 tabular-nums truncate">
                          {formatMoney(total, currency)}
                        </p>
                        {isEmpty && parsedIncome > 0 && (
                          <p className="mt-0.5 text-[11px] text-amber-700">
                            {isEs ? "Sin categorías" : "No categories"}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="h-2 w-full rounded-full overflow-hidden flex bg-zinc-100">
                  <div className="h-full bg-zinc-900 w-1/2" />
                  <div className="h-full bg-sky-500 w-[30%]" />
                  <div className="h-full bg-emerald-600 w-[20%]" />
                </div>
              </div>

              {/* Replace existing checkbox (unchecked by default) */}
              {hasExisting && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-zinc-200 bg-zinc-50/60 text-xs text-zinc-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={replaceExisting}
                    onChange={(e) => handleToggleReplace(e.target.checked)}
                    className="mt-0.5 rounded border-zinc-300 accent-emerald-700"
                  />
                  <span>
                    <strong className="text-zinc-900">
                      {isEs ? "Reemplazar presupuestos existentes" : "Replace existing budgets"}
                    </strong>
                    <span className="block text-[11px] text-zinc-500">
                      {isEs
                        ? "Si lo dejas desmarcado, solo se crearán las categorías que aún no tienen presupuesto."
                        : "Leave unchecked to only create categories that do not have a budget yet."}
                    </span>
                  </span>
                </label>
              )}

              {/* Editable category list */}
              {parsedIncome <= 0 ? (
                <div className="rounded-2xl border border-dashed border-zinc-200 p-8 text-center text-xs text-zinc-500">
                  {isEs
                    ? "Ingresa tu ingreso mensual para calcular la distribución sugerida."
                    : "Enter your monthly income to calculate the suggested distribution."}
                </div>
              ) : rows.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-zinc-200 p-8 text-center text-xs text-zinc-500">
                  {isEs
                    ? "No hay categorías de gasto disponibles para distribuir."
                    : "No expense categories available to distribute."}
                </div>
              ) : (
                <div className="rounded-2xl border border-zinc-200/80 divide-y divide-zinc-100 overflow-hidden">
                  {rows.map((row) => {
                    const meta = BUCKET_META[row.bucket];
                    const disabled = row.isExisting && !replaceExisting;
                    return (
                      <div
                        key={row.category}
                        className={`flex items-center justify-between gap-3 px-4 py-2.5 text-xs ${
                          disabled ? "bg-zinc-50/70 opacity-65" : "bg-white"
                        }`}
                      >
                        <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={row.included && !disabled}
                            disabled={disabled}
                            onChange={(e) =>
                              setOverrides((prev) => ({
                                ...prev,
                                [row.category]: {
                                  ...prev[row.category],
                                  included: e.target.checked,
                                },
                              }))
                            }
                            className="rounded border-zinc-300 accent-emerald-700 shrink-0"
                          />
                          <span className="font-semibold text-zinc-900 truncate">
                            {row.category}
                          </span>
                          <span
                            className={`hidden sm:inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${meta.badgeClass}`}
                          >
                            {isEs ? meta.es : meta.en}
                          </span>
                          {row.isExisting && (
                            <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                              {isEs ? "Existente" : "Existing"}
                            </span>
                          )}
                        </label>

                        <div className="w-32 shrink-0">
                          <MoneyInput
                            value={row.amountStr}
                            disabled={disabled || !row.included}
                            aria-label={`${row.category} (${currencySymbol(currency)})`}
                            onChange={(e) =>
                              setOverrides((prev) => ({
                                ...prev,
                                [row.category]: {
                                  ...prev[row.category],
                                  amount: e.target.value,
                                },
                              }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-right text-xs font-semibold text-zinc-900 tabular-nums focus:outline-none focus:border-emerald-600 disabled:bg-zinc-100 disabled:text-zinc-500"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              {feedback && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{feedback}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-t border-zinc-100 bg-zinc-50/70">
              <div className="text-xs text-zinc-600">
                <span>{isEs ? "Total a aplicar:" : "Total to apply:"} </span>
                <strong className="text-zinc-950 tabular-nums">
                  {formatMoney(selectedTotal, currency)}
                </strong>
                <span className="text-zinc-400 ml-1.5">
                  ({selectedCount} {isEs ? (selectedCount === 1 ? "categoría" : "categorías") : selectedCount === 1 ? "category" : "categories"})
                </span>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={saving}
                  className="py-2 px-4 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer disabled:opacity-50"
                >
                  {isEs ? "Cerrar" : "Close"}
                </button>
                <button
                  type="button"
                  onClick={handleApply}
                  disabled={saving || selectedCount === 0}
                  className="py-2 px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {saving
                    ? isEs
                      ? "Aplicando..."
                      : "Applying..."
                    : isEs
                    ? "Aplicar"
                    : "Apply"}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
