"use client";

import { useState, useEffect, useRef } from "react";
import { confirmAction } from "@/lib/feedback";
import { motion, AnimatePresence } from "motion/react";
import {
  Plus,
  X,
  PieChart,
  Trash2,
  Edit3,
  ChevronLeft,
  ChevronRight,
  Calendar,
  RotateCcw,
  CalendarDays,
  Clock,
  Layers,
  Home,
  ShoppingCart,
  Utensils,
  Zap,
  Wifi,
  Fuel,
  Bus,
  HeartPulse,
  ShieldCheck,
  Dumbbell,
  Shirt,
  Sparkles,
  GraduationCap,
  Film,
  Tv,
  Plane,
  PawPrint,
  Smartphone,
  Wrench,
  Gift,
  Receipt,
  CreditCard,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  PiggyBank,
  LucideIcon,
} from "lucide-react";
import { BudgetItem, TransactionItem, AccountItem, MovementItem } from "../types";
import { sameCategory } from "@/lib/categories";
import { useCategories } from "@/lib/useCategories";
import { useLanguage } from "@/context/LanguageContext";
import {
  fetchBudgetsApi,
  createBudgetApi,
  updateBudgetApi,
  deleteBudgetApi,
  fetchTransactionsApi,
  fetchUserSettingsApi,
  fetchAccountsApi,
  fetchMovementsApi,
} from "@/lib/api";
import { currencySymbol, formatMoney, parseAmount } from "@/lib/money";
import ConfirmDialog, { useEscapeKey } from "../ConfirmDialog";
import BudgetSuggestionModal from "../BudgetSuggestionModal";
import MoneyInput from "@/components/ui/MoneyInput";
import ScreenSkeleton from "../ScreenSkeleton";

const MONTH_NAMES_ES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
];

const MONTH_NAMES_EN = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

type BudgetPeriodView = "monthly" | "biweekly" | "weekly";
type CategoryFilter = "all" | "risk" | "ok";

export function getCategoryIcon(category: string): LucideIcon {
  const norm = (category || "").toLowerCase().trim();

  if (norm.includes("vivienda") || norm.includes("alquiler") || norm.includes("casa")) return Home;
  if (norm.includes("supermercado") || norm.includes("alimentación") || norm.includes("alimentacion") || norm.includes("comida")) return ShoppingCart;
  if (norm.includes("restaurante") || norm.includes("bar")) return Utensils;
  if (norm.includes("servicio") || norm.includes("luz") || norm.includes("agua") || norm.includes("gas")) return Zap;
  if (norm.includes("telefon") || norm.includes("internet") || norm.includes("móvil") || norm.includes("movil")) return Wifi;
  if (norm.includes("gasolina") || norm.includes("combustible")) return Fuel;
  if (norm.includes("transporte") || norm.includes("taxi") || norm.includes("bus")) return Bus;
  if (norm.includes("salud") || norm.includes("farmacia") || norm.includes("médic") || norm.includes("medic")) return HeartPulse;
  if (norm.includes("seguro") || norm.includes("póliza") || norm.includes("poliza")) return ShieldCheck;
  if (norm.includes("gimnasio") || norm.includes("deporte") || norm.includes("gym")) return Dumbbell;
  if (norm.includes("ropa") || norm.includes("calzado") || norm.includes("moda")) return Shirt;
  if (norm.includes("cuidado personal") || norm.includes("barbería") || norm.includes("barberia") || norm.includes("belleza")) return Sparkles;
  if (norm.includes("educación") || norm.includes("educacion") || norm.includes("curso")) return GraduationCap;
  if (norm.includes("entretenimiento") || norm.includes("cine")) return Film;
  if (norm.includes("suscripci") || norm.includes("streaming")) return Tv;
  if (norm.includes("viaje") || norm.includes("vacacion")) return Plane;
  if (norm.includes("mascota") || norm.includes("veterinari")) return PawPrint;
  if (norm.includes("tecnolog") || norm.includes("gadget")) return Smartphone;
  if (norm.includes("mantenimiento") || norm.includes("hogar") || norm.includes("reparaci")) return Wrench;
  if (norm.includes("regalo") || norm.includes("celebraci")) return Gift;
  if (norm.includes("impuesto") || norm.includes("tasa")) return Receipt;
  if (norm.includes("deuda") || norm.includes("préstamo") || norm.includes("prestamo")) return CreditCard;
  if (norm.includes("imprevisto") || norm.includes("emergencia")) return AlertTriangle;
  if (norm.includes("inversión") || norm.includes("inversion")) return TrendingUp;
  if (norm.includes("ahorro")) return PiggyBank;

  return PieChart;
}

export default function BudgetView() {
  const { t, language } = useLanguage();
  const { expense: EXPENSE_CATEGORIES, nameOf } = useCategories();
  const [loading, setLoading] = useState(true);
  const [budgets, setBudgets] = useState<BudgetItem[]>([]);
  const [expenses, setExpenses] = useState<TransactionItem[]>([]);
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [movements, setMovements] = useState<MovementItem[]>([]);
  const budgetCurrency = accounts[0]?.currency || "DOP";
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSuggestionOpen, setIsSuggestionOpen] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  useEscapeKey(isModalOpen, () => setIsModalOpen(false));
  const [editingBudget, setEditingBudget] = useState<BudgetItem | null>(null);

  // 3 Vistas de periodicidad: Mensual (base), Quincenal (÷2), Semanal (÷4)
  const [periodView, setPeriodView] = useState<BudgetPeriodView>("monthly");
  const periodFromProfile = useRef(false);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");

  // Sub-período interactivo para Quincenal (1 o 2) y Semanal (1, 2, 3, 4)
  const [selectedFortnight, setSelectedFortnight] = useState<1 | 2>(() => {
    const today = new Date().getDate();
    return today <= 15 ? 1 : 2;
  });

  const [selectedWeek, setSelectedWeek] = useState<1 | 2 | 3 | 4>(() => {
    const today = new Date().getDate();
    if (today <= 7) return 1;
    if (today <= 14) return 2;
    if (today <= 21) return 3;
    return 4;
  });

  // Selector de mes y año activo / base del ciclo
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [budgetResetDay, setBudgetResetDay] = useState<number>(1);

  const [newCat, setNewCat] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [newAllocated, setNewAllocated] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const loadData = async () => {
    const [budData, expData, settingsData, accData, movData] = await Promise.all([
      fetchBudgetsApi(),
      fetchTransactionsApi("expense"),
      fetchUserSettingsApi(),
      fetchAccountsApi(),
      fetchMovementsApi(),
    ]);
    setBudgets(budData);
    setExpenses(expData);
    setAccounts(accData);
    setMovements(movData);
    if (settingsData?.budget_reset_day !== undefined && settingsData.budget_reset_day !== null) {
      setBudgetResetDay(settingsData.budget_reset_day);
    }
    // Solo en la primera carga: arranca en la vista que coincide con cómo cobra (luego manda lo que elija)
    if (!periodFromProfile.current) {
      periodFromProfile.current = true;
      const freq = settingsData?.income_frequency;
      if (freq === "biweekly" || freq === "weekly") setPeriodView(freq);
    }
  };

  useEffect(() => {
    loadData().finally(() => setLoading(false));
    window.addEventListener("fydry_storage_updated", loadData);
    window.addEventListener("fydry_refresh_data", loadData);
    return () => {
      window.removeEventListener("fydry_storage_updated", loadData);
      window.removeEventListener("fydry_refresh_data", loadData);
    };
  }, []);

  // Helper para calcular el rango exacto de fechas del ciclo mensual según budgetResetDay
  const getCycleRange = (baseDate: Date, resetDay: number) => {
    const validResetDay = Math.max(1, Math.min(31, resetDay || 1));
    if (validResetDay === 1) {
      const year = baseDate.getFullYear();
      const month = baseDate.getMonth();
      const startDate = new Date(year, month, 1, 0, 0, 0, 0);
      const endDate = new Date(year, month + 1, 0, 23, 59, 59, 999);
      return { startDate, endDate, resetDay: 1 };
    }

    const currentDay = baseDate.getDate();
    let startYear = baseDate.getFullYear();
    let startMonth = baseDate.getMonth();

    if (currentDay < validResetDay) {
      const prev = new Date(startYear, startMonth - 1, 1);
      startYear = prev.getFullYear();
      startMonth = prev.getMonth();
    }

    const maxDaysStart = new Date(startYear, startMonth + 1, 0).getDate();
    const actualStartDay = Math.min(validResetDay, maxDaysStart);
    const startDate = new Date(startYear, startMonth, actualStartDay, 0, 0, 0, 0);

    const next = new Date(startYear, startMonth + 1, 1);
    const endYear = next.getFullYear();
    const endMonth = next.getMonth();
    const maxDaysEnd = new Date(endYear, endMonth + 1, 0).getDate();
    const actualEndDay = Math.min(validResetDay - 1, maxDaysEnd);
    const endDate = new Date(endYear, endMonth, actualEndDay, 23, 59, 59, 999);

    return { startDate, endDate, resetDay: validResetDay };
  };

  const cycleRange = getCycleRange(selectedDate, budgetResetDay);

  const isCurrentCycle = () => {
    const cur = getCycleRange(new Date(), budgetResetDay);
    return (
      cur.startDate.getTime() === cycleRange.startDate.getTime() &&
      cur.endDate.getTime() === cycleRange.endDate.getTime()
    );
  };

  const handlePrevMonth = () => {
    if (budgetResetDay === 1) {
      setSelectedDate((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
    } else {
      setSelectedDate(
        new Date(cycleRange.startDate.getFullYear(), cycleRange.startDate.getMonth() - 1, budgetResetDay)
      );
    }
  };

  const handleNextMonth = () => {
    if (budgetResetDay === 1) {
      setSelectedDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
    } else {
      setSelectedDate(
        new Date(cycleRange.startDate.getFullYear(), cycleRange.startDate.getMonth() + 1, budgetResetDay)
      );
    }
  };

  const handleCurrentMonth = () => {
    const now = new Date();
    setSelectedDate(now);
    const curRange = getCycleRange(now, budgetResetDay);
    const totalDuration = curRange.endDate.getTime() - curRange.startDate.getTime();
    const elapsed = now.getTime() - curRange.startDate.getTime();
    const progress = totalDuration > 0 ? elapsed / totalDuration : 0;
    setSelectedFortnight(progress < 0.5 ? 1 : 2);
    if (progress < 0.25) setSelectedWeek(1);
    else if (progress < 0.5) setSelectedWeek(2);
    else if (progress < 0.75) setSelectedWeek(3);
    else setSelectedWeek(4);
  };

  const formatCycleLabel = () => {
    if (budgetResetDay === 1) {
      const monthIndex = cycleRange.startDate.getMonth();
      const year = cycleRange.startDate.getFullYear();
      return language === "es"
        ? `${MONTH_NAMES_ES[monthIndex]} ${year}`
        : `${MONTH_NAMES_EN[monthIndex]} ${year}`;
    }

    const startMonth = cycleRange.startDate.getMonth();
    const endMonth = cycleRange.endDate.getMonth();
    const startDay = cycleRange.startDate.getDate();
    const endDay = cycleRange.endDate.getDate();
    const endYear = cycleRange.endDate.getFullYear();

    const monthNames = language === "es" ? MONTH_NAMES_ES : MONTH_NAMES_EN;
    const startMonthName = monthNames[startMonth].slice(0, 3);
    const endMonthName = monthNames[endMonth].slice(0, 3);

    return `${startDay} ${startMonthName} – ${endDay} ${endMonthName} ${endYear}`;
  };

  const monthLabel = formatCycleLabel();

  // Helper para normalizar y extraer el timestamp exacto de un string de fecha
  const parseDateToTimestamp = (dateStr?: string, fallbackYear?: number): number | null => {
    if (!dateStr || typeof dateStr !== "string") return null;
    const trimmed = dateStr.trim();

    // Caso 1: Formato "YYYY-MM-DD" o "YYYY/MM/DD"
    if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(trimmed)) {
      const parts = trimmed.split(/[-/]/);
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
        return new Date(y, m, d, 12, 0, 0).getTime();
      }
    }

    // Caso 2: Formato "DD/MM/YYYY" o "DD-MM-YYYY"
    if (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}/.test(trimmed)) {
      const parts = trimmed.split(/[-/]/);
      const d = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const y = parseInt(parts[2], 10);
      if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
        return new Date(y, m, d, 12, 0, 0).getTime();
      }
    }

    // Caso 3: Formato corto tipo "28 ago", "1 sept", "15 oct", "12 Nov 2026", "Aug 28"
    const spanishMonths: Record<string, number> = {
      ene: 0, feb: 1, mar: 2, abr: 3, may: 4, jun: 5,
      jul: 6, ago: 7, sep: 8, sept: 8, oct: 9, nov: 10, dic: 11,
    };
    const englishMonths: Record<string, number> = {
      jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
      jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
    };

    const words = trimmed.toLowerCase().split(/[\s,.-]+/);
    let detectedDay: number | null = null;
    let detectedMonth: number | null = null;
    let detectedYear: number | null = null;

    for (const w of words) {
      const num = parseInt(w, 10);
      if (!isNaN(num)) {
        if (num > 1000) {
          detectedYear = num;
        } else if (num >= 1 && num <= 31 && detectedDay === null) {
          detectedDay = num;
        }
      } else {
        for (const prefix in spanishMonths) {
          if (w.startsWith(prefix)) {
            detectedMonth = spanishMonths[prefix];
            break;
          }
        }
        if (detectedMonth === null) {
          for (const prefix in englishMonths) {
            if (w.startsWith(prefix)) {
              detectedMonth = englishMonths[prefix];
              break;
            }
          }
        }
      }
    }

    if (detectedDay !== null && detectedMonth !== null) {
      const year =
        detectedYear ||
        fallbackYear ||
        cycleRange.startDate.getFullYear();
      return new Date(year, detectedMonth, detectedDay, 12, 0, 0).getTime();
    }

    // Caso 4: Formato ISO o parseable por Date
    const parsed = new Date(trimmed).getTime();
    if (!isNaN(parsed)) {
      return parsed;
    }

    return null;
  };

  // Helper para normalizar y extraer el timestamp exacto de cualquier gasto
  const getExpenseTimestamp = (e: TransactionItem): number | null => {
    const ts = parseDateToTimestamp(
      e.date,
      e.createdAt ? new Date(e.createdAt).getFullYear() : cycleRange.startDate.getFullYear()
    );
    if (ts !== null) return ts;

    // Si tiene 'createdAt' con ISO timestamp de la base de datos
    if (e.createdAt) {
      const d = new Date(e.createdAt);
      if (!isNaN(d.getTime())) {
        return d.getTime();
      }
    }

    return null;
  };

  // Helper para normalizar y extraer el timestamp exacto de cualquier movimiento
  const getMovementTimestamp = (m: MovementItem): number | null => {
    return parseDateToTimestamp(m.date, cycleRange.startDate.getFullYear());
  };

  // Helper genérico para verificar si un timestamp pertenece estrictamente al ciclo y sub-período seleccionado
  const isTimestampInPeriod = (timestamp: number | null): boolean => {
    if (timestamp === null) {
      return false; // Si no tiene fecha válida, no computar en el ciclo actual
    }

    const { startDate, endDate } = cycleRange;

    // Aislamiento estricto de períodos: Solo incluir si cae exactamente entre startDate y endDate
    if (timestamp < startDate.getTime() || timestamp > endDate.getTime()) {
      return false;
    }

    if (periodView === "monthly") {
      return true;
    }

    const totalDuration = endDate.getTime() - startDate.getTime();

    if (periodView === "biweekly") {
      const midTime = startDate.getTime() + totalDuration / 2;
      if (selectedFortnight === 1) {
        return timestamp < midTime;
      } else {
        return timestamp >= midTime;
      }
    }

    if (periodView === "weekly") {
      const qTime = totalDuration / 4;
      const w1 = startDate.getTime() + qTime;
      const w2 = startDate.getTime() + qTime * 2;
      const w3 = startDate.getTime() + qTime * 3;

      if (selectedWeek === 1) return timestamp < w1;
      if (selectedWeek === 2) return timestamp >= w1 && timestamp < w2;
      if (selectedWeek === 3) return timestamp >= w2 && timestamp < w3;
      return timestamp >= w3;
    }

    return true;
  };

  // Helper para verificar si un gasto pertenece al sub-período seleccionado
  const isExpenseInPeriod = (e: TransactionItem): boolean => {
    return isTimestampInPeriod(getExpenseTimestamp(e));
  };

  // Helper para verificar si un movimiento pertenece al sub-período seleccionado
  const isMovementInPeriod = (m: MovementItem): boolean => {
    return isTimestampInPeriod(getMovementTimestamp(m));
  };

  // Multiplicador de límite según la vista
  const periodMultiplier = periodView === "monthly" ? 1 : periodView === "biweekly" ? 0.5 : 0.25;

  // Filtrar gastos del sub-período seleccionado
  const filteredExpenses = expenses.filter(isExpenseInPeriod);

  // Identificar cuentas de ahorro (type === 'savings')
  const savingsAccounts = accounts.filter((a) => a.type === "savings");
  const savingsAccountIds = new Set(savingsAccounts.map((a) => a.id));
  const savingsAccountNames = new Set(
    savingsAccounts.map((a) => a.name.toLowerCase().trim())
  );

  // Filtrar movimientos hacia cuentas de ahorro dentro del período seleccionado
  const filteredSavingsMovements = movements
    .filter(isMovementInPeriod)
    .filter((m) => m.affectsBudget !== false)
    .filter((m) => {
      const toIdMatch = m.toAccountId ? savingsAccountIds.has(m.toAccountId) : false;
      const toNameMatch = m.toAccount
        ? savingsAccountNames.has(m.toAccount.toLowerCase().trim())
        : false;
      return toIdMatch || toNameMatch;
    });

  const totalSavingsMovementsAmount = filteredSavingsMovements.reduce(
    (acc, curr) => acc + curr.amount,
    0
  );

  // Calcular gasto real acumulado y límite adaptado por cada categoría
  const budgetsWithSpent = budgets.map((b) => {
    const isTax =
      b.category.toLowerCase().includes("impuesto") &&
      !b.category.toLowerCase().includes("transporte") &&
      !b.category.toLowerCase().includes("taxi");

    // Presupuesto de ahorro: también suma los traspasos a cuentas de ahorro (aunque la categoría esté renombrada)
    const isSavings = sameCategory(b.category, nameOf("savings"));

    let actualSpent = filteredExpenses
      .filter((e) => {
        if (e.category.toLowerCase().trim() === b.category.toLowerCase().trim()) return true;
        if (
          isTax &&
          e.category.toLowerCase().includes("impuesto") &&
          !e.category.toLowerCase().includes("transporte") &&
          !e.category.toLowerCase().includes("taxi")
        ) {
          return true;
        }
        return false;
      })
      .reduce((acc, curr) => acc + curr.amount, 0);

    if (isSavings) {
      actualSpent += totalSavingsMovementsAmount;
    }

    const periodAllocated = b.allocated * periodMultiplier;
    const percentage = periodAllocated > 0 ? Math.round((actualSpent / periodAllocated) * 100) : 0;
    const isOver = actualSpent > periodAllocated;

    return {
      ...b,
      baseMonthlyAllocated: b.allocated,
      allocated: periodAllocated,
      spent: actualSpent,
      percentage,
      isOver,
      isTaxCategory: isTax,
    };
  });

  const totalAllocated = budgetsWithSpent.reduce((acc, curr) => acc + curr.allocated, 0);
  const totalSpent = budgetsWithSpent.reduce((acc, curr) => acc + curr.spent, 0);
  const remainingBudget = Math.max(totalAllocated - totalSpent, 0);
  const overallPercentage = totalAllocated > 0 ? Math.round((totalSpent / totalAllocated) * 100) : 0;

  const now = new Date();
  const daysRemaining = Math.max(
    0,
    Math.ceil((cycleRange.endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
  );

  // Métrica de Ritmo de Gasto Diario Sugerido ("Burn Rate") en el Resumen Global
  const dailySafeSpend = daysRemaining > 0 ? Math.max(0, remainingBudget / daysRemaining) : 0;

  // Progreso del tiempo transcurrido en el ciclo para Alerta de Ritmo Acelerado
  const cycleDurationDays = Math.max(
    1,
    Math.round((cycleRange.endDate.getTime() - cycleRange.startDate.getTime()) / (1000 * 60 * 60 * 24))
  );
  const daysPassed = Math.max(0, cycleDurationDays - daysRemaining);
  const timeElapsedPercent = Math.min(100, Math.round((daysPassed / cycleDurationDays) * 100));

  // Conteos y filtrado rápido de categorías
  const riskCount = budgetsWithSpent.filter((b) => b.isOver || b.percentage > 80).length;
  const okCount = budgetsWithSpent.filter((b) => !b.isOver && b.percentage <= 80).length;

  const displayedBudgets = budgetsWithSpent.filter((b) => {
    if (categoryFilter === "risk") return b.isOver || b.percentage > 80;
    if (categoryFilter === "ok") return !b.isOver && b.percentage <= 80;
    return true;
  });

  const openCreateModal = () => {
    setEditingBudget(null);
    setNewCat(EXPENSE_CATEGORIES[0]);
    setNewAllocated("");
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (b: BudgetItem & { baseMonthlyAllocated?: number }) => {
    setEditingBudget(b);
    setNewCat(b.category);
    // Cargar el límite base mensual al editar
    setNewAllocated((b.baseMonthlyAllocated || b.allocated).toString());
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCat || !newAllocated) return;

    const parsedAllocated = parseAmount(newAllocated) || 0;
    if (parsedAllocated <= 0) return;
    setFormError(null);

    try {
      if (editingBudget) {
        const updatedItem = {
          category: newCat,
          allocated: parsedAllocated,
        };
        await updateBudgetApi(editingBudget.id, updatedItem);
        confirmAction("Cambios guardados");
        setBudgets((prev) =>
          prev.map((item) => (item.id === editingBudget.id ? { ...item, ...updatedItem } : item))
        );
      } else {
        const created = await createBudgetApi({
          category: newCat,
          allocated: parsedAllocated,
          color: "bg-zinc-900",
        });
        confirmAction("Presupuesto creado");
        setBudgets((prev) => [...prev, created]);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo guardar el presupuesto.");
      return;
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("fydry_storage_updated"));
    }
    setIsModalOpen(false);
    setEditingBudget(null);
  };

  const handleDeleteBudget = (id: string) => setPendingDeleteId(id);

  const deleteBudgetConfirmed = async (id: string) => {
    setFormError(null);
    try {
      await deleteBudgetApi(id);
      confirmAction("Presupuesto eliminado", "delete");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo eliminar el presupuesto.");
      return;
    }
    setBudgets((prev) => prev.filter((b) => b.id !== id));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("fydry_storage_updated"));
    }
    setIsModalOpen(false);
    setEditingBudget(null);
  };

  // Etiqueta del período activo
  const getPeriodSubLabel = () => {
    if (periodView === "monthly") {
      return budgetResetDay === 1
        ? `Mes de ${monthLabel} · Reinicia el día 1`
        : `Ciclo ${monthLabel} · Reinicia cada día ${budgetResetDay}`;
    }
    if (periodView === "biweekly") {
      return selectedFortnight === 1
        ? `1ra Mitad del Ciclo · ${monthLabel}`
        : `2da Mitad del Ciclo · ${monthLabel}`;
    }
    if (periodView === "weekly") {
      return `Semana ${selectedWeek} de 4 · ${monthLabel}`;
    }
    return monthLabel;
  };

  if (loading) return <ScreenSkeleton screen="budget" />;

  return (
    <div className="space-y-6">
      {/* Header with Month Navigator & Period Selector */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 bg-white p-5 sm:p-6 rounded-3xl border border-zinc-200/80 shadow-xs">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-zinc-950">
              {t.budget.title}
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-zinc-100 text-zinc-700 border border-zinc-200/60 uppercase">
              {periodView === "monthly" ? "Mensual" : periodView === "biweekly" ? "Quincenal" : "Semanal"}
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/70">
              <RotateCcw className="w-3 h-3 text-emerald-600" />
              <span>Reinicia el día {budgetResetDay}</span>
            </span>
          </div>
          <p className="text-xs text-zinc-500 mt-1">
            {getPeriodSubLabel()} · {periodView === "monthly" ? "Límites del ciclo" : periodView === "biweekly" ? "Límites quincenales" : "Límites semanales"}
          </p>
        </div>

        {/* Controls: Period Tabs + Month Selector + New Button */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Selector de 3 Vistas: Mensual, Quincenal, Semanal */}
          <div className="flex items-center bg-zinc-100/90 rounded-2xl p-1 border border-zinc-200/60 shadow-2xs">
            <button
              type="button"
              onClick={() => setPeriodView("monthly")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                periodView === "monthly"
                  ? "bg-white text-zinc-950 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Mensual</span>
            </button>

            <button
              type="button"
              onClick={() => setPeriodView("biweekly")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                periodView === "biweekly"
                  ? "bg-white text-zinc-950 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Quincenal</span>
            </button>

            <button
              type="button"
              onClick={() => setPeriodView("weekly")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                periodView === "weekly"
                  ? "bg-white text-zinc-950 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Semanal</span>
            </button>
          </div>

          {/* Navegador de Meses */}
          <div className="flex items-center bg-zinc-100/90 rounded-2xl p-1 border border-zinc-200/60 shadow-2xs">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1.5 rounded-xl hover:bg-white hover:text-zinc-950 text-zinc-600 transition-all cursor-pointer shadow-2xs"
              title="Mes anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5 px-3 py-1 text-xs font-bold text-zinc-900 min-w-[125px] justify-center">
              <span>{monthLabel}</span>
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1.5 rounded-xl hover:bg-white hover:text-zinc-950 text-zinc-600 transition-all cursor-pointer shadow-2xs"
              title="Mes siguiente"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Botón Mes / Ciclo Actual */}
          {!isCurrentCycle() && (
            <button
              type="button"
              onClick={handleCurrentMonth}
              className="flex items-center gap-1 py-2 px-3 rounded-2xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold transition-all cursor-pointer border border-zinc-200/60"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Ciclo actual</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsSuggestionOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200/80 transition-all font-semibold text-xs shadow-2xs cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-emerald-600" />
            <span>{language === "es" ? "Sugerir 50/30/20" : "Suggest 50/30/20"}</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-700 text-white hover:bg-emerald-800 transition-all font-semibold text-xs shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t.budget.adjustLimit || "Nuevo presupuesto"}</span>
          </button>
        </div>
      </div>

      {/* Sub-selector de Quincenas o Semanas */}
      {periodView !== "monthly" && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-zinc-50 border border-zinc-200/80 p-3.5 rounded-2xl">
          <div className="flex items-center gap-2 text-xs font-bold text-zinc-800">
            <Layers className="w-4 h-4 text-zinc-600" />
            <span>{periodView === "biweekly" ? "Seleccionar Quincena:" : "Seleccionar Semana:"}</span>
          </div>

          {periodView === "biweekly" && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedFortnight(1)}
                className={`py-1.5 px-3.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  selectedFortnight === 1
                    ? "bg-emerald-700 text-white shadow-2xs"
                    : "bg-white border border-zinc-200 text-zinc-600 hover:text-zinc-950"
                }`}
              >
                1ra Quincena (Días 1 - 15)
              </button>
              <button
                type="button"
                onClick={() => setSelectedFortnight(2)}
                className={`py-1.5 px-3.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  selectedFortnight === 2
                    ? "bg-emerald-700 text-white shadow-2xs"
                    : "bg-white border border-zinc-200 text-zinc-600 hover:text-zinc-950"
                }`}
              >
                2da Quincena (Días 16 - Fin)
              </button>
            </div>
          )}

          {periodView === "weekly" && (
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 1, label: "Semana 1 (1-7)" },
                  { id: 2, label: "Semana 2 (8-14)" },
                  { id: 3, label: "Semana 3 (15-21)" },
                  { id: 4, label: "Semana 4 (22+)" },
                ] as const
              ).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setSelectedWeek(w.id)}
                  className={`py-1.5 px-3 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    selectedWeek === w.id
                      ? "bg-emerald-700 text-white shadow-2xs"
                      : "bg-white border border-zinc-200 text-zinc-600 hover:text-zinc-950"
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Budget Summary */}
      <div className="bg-white p-6 rounded-3xl border border-zinc-200/80 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-zinc-400 uppercase tracking-wider">
                {periodView === "monthly"
                  ? `Presupuesto Mensual (${monthLabel})`
                  : periodView === "biweekly"
                  ? `Presupuesto Quincenal · Q${selectedFortnight} (${monthLabel})`
                  : `Presupuesto Semanal · S${selectedWeek} (${monthLabel})`}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-zinc-100 text-zinc-700 border border-zinc-200/60">
                <Clock className="w-3 h-3 text-zinc-500" />
                <span>
                  {daysRemaining === 1
                    ? "Queda 1 día en este ciclo"
                    : `Quedan ${daysRemaining} días en este ciclo`}
                </span>
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold tracking-tight text-zinc-950">
                {formatMoney(totalAllocated, budgetCurrency)}
              </span>
              <span className="text-xs text-zinc-500 font-medium">
                / Gastado en el período: {formatMoney(totalSpent, budgetCurrency)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-6">
            <div className="text-right">
              <span className="text-xs font-semibold text-zinc-400 block">{t.budget.availableMargin || "Disponible"}</span>
              <span className="text-lg font-bold text-green-600">
                {formatMoney(remainingBudget, budgetCurrency)}
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs font-semibold text-zinc-400 block">{t.budget.used || "Consumido"}</span>
              <span className={`text-lg font-bold ${overallPercentage > 90 ? "text-rose-600" : "text-zinc-950"}`}>
                {overallPercentage}%
              </span>
            </div>
          </div>
        </div>

        {/* Global Progress Bar */}
        <div className="space-y-2">
          <div className="w-full h-3 bg-zinc-100 rounded-full overflow-hidden p-0.5">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${Math.min(overallPercentage, 100)}%` }}
              transition={{ duration: 0.8, ease: "easeOut" }}
              className={`h-full rounded-full transition-all ${
                overallPercentage > 100
                  ? "bg-rose-600"
                  : overallPercentage > 80
                  ? "bg-amber-500"
                  : "bg-emerald-700"
              }`}
            />
          </div>
          <div className="flex justify-between text-[11px] text-zinc-400 font-medium">
            <span>{formatMoney(0, budgetCurrency)}</span>
            <span>50%</span>
            <span>100%</span>
          </div>
        </div>

        {/* Ritmo de Gasto Diario Sugerido (Burn Rate) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-zinc-100 text-xs">
          <div className="inline-flex items-center gap-1.5 text-zinc-500 font-medium">
            <TrendingDown className="w-3.5 h-3.5 text-zinc-400" />
            <span>
              Ritmo seguro sugerido:{" "}
              <strong className="text-zinc-900 font-semibold">
                {formatMoney(dailySafeSpend, budgetCurrency)}
              </strong>{" "}
              / día
            </span>
          </div>
          <span className="text-[11px] text-zinc-400">
            {daysRemaining > 0
              ? `${daysRemaining} ${daysRemaining === 1 ? "día restante" : "días restantes"} en este ciclo`
              : "Ciclo concluido"}
          </span>
        </div>
      </div>

      {/* Category Filters Bar */}
      {budgets.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-1.5 bg-zinc-100/90 p-1 rounded-2xl border border-zinc-200/60 text-xs shadow-2xs">
            <button
              type="button"
              onClick={() => setCategoryFilter("all")}
              className={`px-3 py-1.5 rounded-xl font-semibold transition-all cursor-pointer ${
                categoryFilter === "all"
                  ? "bg-white text-zinc-950 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              Todas ({budgetsWithSpent.length})
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter("risk")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-semibold transition-all cursor-pointer ${
                categoryFilter === "risk"
                  ? "bg-white text-zinc-950 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              <span>En Riesgo / Excedidas ({riskCount})</span>
              {riskCount > 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter("ok")}
              className={`px-3 py-1.5 rounded-xl font-semibold transition-all cursor-pointer ${
                categoryFilter === "ok"
                  ? "bg-white text-zinc-950 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              Con Margen ({okCount})
            </button>
          </div>
        </div>
      )}

      {/* Category Budgets Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {displayedBudgets.map((b) => {
          const percentage = b.percentage;
          const isOver = b.isOver;
          const remaining = b.allocated - b.spent;
          const CategoryIcon = getCategoryIcon(b.category);

          const isCurrent = isCurrentCycle();
          const hasAcceleratedBurn =
            isCurrent &&
            daysRemaining > 0 &&
            percentage > timeElapsedPercent + 25 &&
            percentage > 40 &&
            !isOver;

          return (
            <motion.div
              key={b.id}
              whileHover={{ y: -2 }}
              onClick={() => openEditModal(b)}
              className="bg-white p-5 rounded-3xl border border-zinc-200/80 shadow-xs flex flex-col justify-between space-y-4 hover:border-zinc-400 transition-all cursor-pointer group"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-zinc-100 text-zinc-900 border border-zinc-200/60 flex items-center justify-center font-bold text-xs">
                      <CategoryIcon className="w-5 h-5 text-zinc-700" />
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h3 className="text-sm font-bold text-zinc-950 group-hover:text-zinc-700">
                          {b.category}
                        </h3>
                        <Edit3 className="w-3 h-3 text-zinc-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        {periodView === "monthly" ? "Tope Mensual" : periodView === "biweekly" ? `Quincena ${selectedFortnight}` : `Semana ${selectedWeek}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {hasAcceleratedBurn && (
                      <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200/60 rounded px-1.5 py-0.5 font-medium">
                        Ritmo acelerado
                      </span>
                    )}
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                        isOver
                          ? "bg-rose-50 text-rose-700"
                          : percentage > 80
                          ? "bg-amber-50 text-amber-700"
                          : "bg-zinc-100 text-zinc-700"
                      }`}
                    >
                      {percentage}%
                    </span>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="w-full h-2 bg-zinc-100 rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.min(percentage, 100)}%` }}
                    transition={{ duration: 0.8, ease: "easeOut" }}
                    className={`h-full rounded-full ${
                      isOver ? "bg-rose-600" : percentage > 80 ? "bg-amber-500" : "bg-emerald-700"
                    }`}
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-zinc-100 space-y-2">
                <div className="flex items-baseline justify-between">
                  <div>
                    <span className="text-[11px] text-zinc-400 block">Gastado en período</span>
                    <span className={`text-sm font-bold ${isOver ? "text-rose-600" : "text-zinc-950"}`}>
                      {formatMoney(b.spent, budgetCurrency)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] text-zinc-400 block">
                      {periodView === "monthly" ? "Límite Mes" : periodView === "biweekly" ? "Límite Quincenal" : "Límite Semanal"}
                    </span>
                    <span className="text-sm font-bold text-zinc-500">
                      {formatMoney(b.allocated, budgetCurrency)}
                    </span>
                  </div>
                </div>

                {/* Saldo Remanente Directo por Tarjeta */}
                <div className="flex items-center justify-between pt-1.5 border-t border-dashed border-zinc-200/80 text-xs">
                  <span className="text-[11px] text-zinc-500 font-medium">
                    {remaining >= 0 ? "Te quedan:" : "Excedido por:"}
                  </span>
                  <span className={remaining >= 0 ? "text-zinc-950 font-bold" : "text-rose-600 font-bold"}>
                    {formatMoney(Math.abs(remaining), budgetCurrency)}
                  </span>
                </div>

                {periodView !== "monthly" && (
                  <div className="text-[11px] text-zinc-400 text-right">
                    Base mensual: {formatMoney(b.baseMonthlyAllocated, budgetCurrency)}
                  </div>
                )}
              </div>
            </motion.div>
          );
        })}

        {budgets.length > 0 && displayedBudgets.length === 0 && (
          <div className="col-span-full bg-white p-12 rounded-3xl border border-zinc-200/80 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-zinc-100 flex items-center justify-center mx-auto text-zinc-400">
              <Sparkles className="w-6 h-6 text-emerald-600" />
            </div>
            <h3 className="font-bold text-zinc-900 text-sm">
              {categoryFilter === "risk"
                ? "No hay categorías en riesgo en este período 🎉"
                : categoryFilter === "ok"
                ? "Todas las categorías han superado su margen o están en riesgo"
                : "No hay categorías para mostrar"}
            </h3>
            <p className="text-xs text-zinc-500 max-w-sm mx-auto">
              {categoryFilter === "risk"
                ? "¡Excelente trabajo! Todos tus gastos se mantienen dentro de límites saludables."
                : "Revisa los límites asignados o ajusta los filtros para visualizar tus categorías."}
            </p>
            <button
              type="button"
              onClick={() => setCategoryFilter("all")}
              className="py-2 px-4 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold transition-all cursor-pointer border border-zinc-200/60"
            >
              Ver todas las categorías
            </button>
          </div>
        )}

        {budgets.length === 0 && (
          <div className="col-span-full bg-white p-12 rounded-3xl border border-zinc-200 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-zinc-100 flex items-center justify-center mx-auto text-zinc-400">
              <PieChart className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-zinc-900 text-sm">No tienes categorías presupuestadas</h3>
            <p className="text-xs text-zinc-500 max-w-sm mx-auto">
              Define presupuestos mensuales y consulta tus metas en vistas quincenales y semanales.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="py-2 px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-all cursor-pointer"
            >
              Crear primer presupuesto
            </button>
          </div>
        )}
      </div>

      {/* Modal Crear / Editar Presupuesto (Siempre base Mensual) */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="budget-modal-title"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="sheet-panel w-full max-w-sm bg-white rounded-3xl border border-zinc-200 shadow-2xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-zinc-100 flex items-center justify-center text-zinc-900 border border-zinc-200/60">
                    {(() => {
                      const ModalIcon = getCategoryIcon(newCat);
                      return <ModalIcon className="w-4 h-4 text-zinc-700" />;
                    })()}
                  </div>
                  <h3 id="budget-modal-title" className="font-bold text-zinc-950 text-sm">
                    {editingBudget ? "Editar límite mensual" : "Nuevo presupuesto mensual"}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="p-1 rounded-lg text-zinc-400 hover:text-zinc-900 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveBudget} className="space-y-4">
                {/* Category Select */}
                <div>
                  <label className="block text-xs font-semibold text-zinc-800 mb-1.5">
                    {t.budget.category}
                  </label>
                  <select
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs"
                  >
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Allocated Amount (Mensual Principal) */}
                <div>
                  <label className="block text-xs font-semibold text-zinc-800 mb-1.5">
                    Límite Mensual ({currencySymbol(budgetCurrency)}) *
                  </label>
                  <MoneyInput
                    required
                    value={newAllocated}
                    onChange={(e) => setNewAllocated(e.target.value)}
                    placeholder="Ej. 1000.00"
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs"
                  />

                  {/* Equivalencias automáticas en tiempo real */}
                  {parseAmount(newAllocated) > 0 && (
                    <div className="mt-2.5 p-2.5 rounded-xl bg-zinc-50 border border-zinc-100 text-[11px] text-zinc-600 space-y-1">
                      <div className="flex justify-between">
                        <span>Quincenal:</span>
                        <span className="font-bold text-zinc-900">
                          {formatMoney((parseAmount(newAllocated) / 2), budgetCurrency)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Semanal:</span>
                        <span className="font-bold text-zinc-900">
                          {formatMoney((parseAmount(newAllocated) / 4), budgetCurrency)}
                        </span>
                      </div>
                    </div>
                  )}

                  <span className="text-[11px] text-zinc-400 mt-1.5 block">
                    Este monto base se renovará mensualmente y se dividirá en las vistas quincenales y semanales.
                  </span>
                </div>

                {formError && (
                  <div className="p-3 bg-rose-50 rounded-2xl border border-rose-100 text-xs text-rose-700">
                    {formError}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2.5 pt-2">
                  {editingBudget ? (
                    <button
                      type="button"
                      onClick={() => handleDeleteBudget(editingBudget.id)}
                      className="flex items-center gap-1 py-2.5 px-3 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Revertir</span>
                    </button>
                  ) : (
                    <div />
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsModalOpen(false)}
                      className="py-2.5 px-4 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="py-2.5 px-4 rounded-xl bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                    >
                      {editingBudget ? "Actualizar" : "Guardar"}
                    </button>
                  </div>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <BudgetSuggestionModal
        open={isSuggestionOpen}
        onClose={() => setIsSuggestionOpen(false)}
        categories={EXPENSE_CATEGORIES}
        existingBudgets={budgets}
        currency={budgetCurrency}
        onApplied={loadData}
      />

      <ConfirmDialog
        open={pendingDeleteId !== null}
        message="¿Estás seguro de eliminar este límite de presupuesto?"
        confirmLabel="Revertir"
        onCancel={() => setPendingDeleteId(null)}
        onConfirm={() => {
          const id = pendingDeleteId;
          setPendingDeleteId(null);
          if (id) deleteBudgetConfirmed(id);
        }}
      />
    </div>
  );
}
