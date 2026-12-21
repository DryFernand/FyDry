"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDownRight, ArrowLeftRight, ArrowUpRight, Loader2, Search, X } from "lucide-react";
import { searchGlobalApi, type SearchResultItem } from "@/lib/api";
import { formatMoney } from "@/lib/money";
import { useLanguage } from "@/context/LanguageContext";

type SearchTargetTab = "expenses" | "incomes" | "movements";

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTab: (tab: SearchTargetTab) => void;
}

const KIND_TO_TAB: Record<SearchResultItem["kind"], SearchTargetTab> = {
  expense: "expenses",
  income: "incomes",
  movement: "movements",
};

export default function GlobalSearchModal({ isOpen, onClose, onSelectTab }: GlobalSearchModalProps) {
  const { language } = useLanguage();
  const isEn = language === "en";
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    if (!isOpen) return;
    const focusId = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(focusId);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      reqIdRef.current += 1;
      const clearId = window.setTimeout(() => {
        setResults([]);
        setError(null);
        setIsLoading(false);
        setActiveIndex(0);
      }, 0);
      return () => window.clearTimeout(clearId);
    }

    const currentReqId = reqIdRef.current + 1;
    reqIdRef.current = currentReqId;

    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      setError(null);
      try {
        const items = await searchGlobalApi(trimmed, 20);
        if (reqIdRef.current !== currentReqId) return;
        setResults(items);
        setActiveIndex(0);
      } catch (err) {
        if (reqIdRef.current !== currentReqId) return;
        setResults([]);
        setError(
          err instanceof Error
            ? err.message
            : isEn
              ? "Could not search right now."
              : "No se pudo buscar en este momento."
        );
      } finally {
        if (reqIdRef.current === currentReqId) {
          setIsLoading(false);
        }
      }
    }, 200);

    return () => window.clearTimeout(timer);
  }, [query, isOpen, isEn]);

  const handleClose = () => {
    setQuery("");
    setResults([]);
    setError(null);
    setActiveIndex(0);
    onClose();
  };

  const handleSelect = (item: SearchResultItem) => {
    const tab = KIND_TO_TAB[item.kind];
    setQuery("");
    setResults([]);
    setError(null);
    setActiveIndex(0);
    onSelectTab(tab);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      handleClose();
      return;
    }
    if (results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = results[activeIndex];
      if (chosen) handleSelect(chosen);
    }
  };

  const renderKindIcon = (kind: SearchResultItem["kind"]) => {
    if (kind === "income") return <ArrowUpRight className="w-4 h-4 text-emerald-600" />;
    if (kind === "movement") return <ArrowLeftRight className="w-4 h-4 text-sky-600" />;
    return <ArrowDownRight className="w-4 h-4 text-zinc-700" />;
  };

  const kindLabel = (kind: SearchResultItem["kind"]) => {
    if (kind === "income") return isEn ? "Income" : "Ingreso";
    if (kind === "movement") return isEn ? "Transfer" : "Movimiento";
    return isEn ? "Expense" : "Gasto";
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onClick={handleClose}
          className="fixed inset-0 z-50 bg-zinc-950/40 backdrop-blur-xs flex items-start justify-center p-4 pt-[12vh]"
          role="dialog"
          aria-modal="true"
          aria-label={isEn ? "Global search" : "Búsqueda global"}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.15 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-3xl border border-zinc-200 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-zinc-100">
              <Search className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                maxLength={120}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  isEn
                    ? "Search expenses, incomes, transfers, amount or date (YYYY-MM-DD)..."
                    : "Buscar gastos, ingresos, traspasos, monto o fecha (AAAA-MM-DD)..."
                }
                aria-label={isEn ? "Search query" : "Texto de búsqueda"}
                className="flex-1 bg-transparent text-xs sm:text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none"
              />
              {isLoading && <Loader2 className="w-4 h-4 animate-spin text-zinc-400 shrink-0" />}
              <button
                type="button"
                onClick={handleClose}
                aria-label={isEn ? "Close search" : "Cerrar búsqueda"}
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[360px] overflow-y-auto divide-y divide-zinc-100">
              {error && (
                <p role="alert" className="px-4 py-6 text-center text-xs text-rose-600 font-medium">
                  {error}
                </p>
              )}

              {!error && !query.trim() && (
                <div className="px-4 py-8 text-center space-y-1">
                  <p className="text-xs font-semibold text-zinc-700">
                    {isEn ? "Type to search across your movements" : "Escribe para buscar en tus movimientos"}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {isEn
                      ? "Use ↑↓ to navigate, Enter to open, Esc to close."
                      : "Usa ↑↓ para moverte, Enter para abrir y Esc para cerrar."}
                  </p>
                </div>
              )}

              {!error && query.trim() && !isLoading && results.length === 0 && (
                <div className="px-4 py-8 text-center">
                  <p className="text-xs font-semibold text-zinc-700">
                    {isEn ? "No matching records found" : "Sin resultados para tu búsqueda"}
                  </p>
                </div>
              )}

              {!error &&
                results.map((item, idx) => {
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={`${item.kind}-${item.id}`}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(item)}
                      className={`w-full px-4 py-3 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                        isActive ? "bg-emerald-50/80" : "hover:bg-zinc-50"
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-2xl flex items-center justify-center shrink-0 border ${
                          isActive
                            ? "bg-white border-emerald-200"
                            : "bg-zinc-100/80 border-zinc-200/60"
                        }`}
                      >
                        {renderKindIcon(item.kind)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-zinc-900 truncate">
                            {item.title}
                          </span>
                          <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-md bg-zinc-100 text-zinc-600 shrink-0">
                            {kindLabel(item.kind)}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-500 truncate mt-0.5">{item.subtitle}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`text-xs font-bold ${
                            item.kind === "income"
                              ? "text-emerald-700"
                              : item.kind === "movement"
                                ? "text-zinc-700"
                                : "text-zinc-950"
                          }`}
                        >
                          {item.kind === "income" ? "+" : item.kind === "expense" ? "-" : ""}
                          {formatMoney(item.amount, "DOP")}
                        </div>
                        <div className="text-[11px] text-zinc-400">{item.date}</div>
                      </div>
                    </button>
                  );
                })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
