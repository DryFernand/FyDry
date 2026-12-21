"use client";

import { useState, useEffect } from "react";
import { confirmAction } from "@/lib/feedback";
import { motion, AnimatePresence } from "motion/react";
import {
  Plus,
  X,
  CreditCard,
  Building2,
  ShieldCheck,
  Trash2,
  Edit3,
  DollarSign,
  ArrowDownRight,
  CheckCircle2,
  Wallet,
  Home,
  Car,
  GraduationCap,
  Landmark,
  Users,
  Clock,
  Zap,
  Sparkles,
} from "lucide-react";
import { DebtItem, AccountItem } from "../types";
import { useLanguage } from "@/context/LanguageContext";
import {
  fetchDebtsApi,
  createDebtApi,
  updateDebtApi,
  deleteDebtApi,
  payDebtApi,
  fetchAccountsApi,
} from "@/lib/api";
import { accountOptionAmount, availableFunds, currencySymbol, formatMoney, parseAmount, todayISO } from "@/lib/money";
import ConfirmDialog, { useEscapeKey } from "../ConfirmDialog";
import MoneyInput from "@/components/ui/MoneyInput";
import ScreenSkeleton from "../ScreenSkeleton";

type DebtFilter = "all" | "active" | "liquidated";

const getDebtIcon = (type: string) => {
  switch (type) {
    case "Hipoteca Vivienda":
      return Home;
    case "Préstamo Coche / Auto":
      return Car;
    case "Préstamo Estudiantil":
      return GraduationCap;
    case "Tarjeta de Crédito":
      return CreditCard;
    case "Línea de Crédito":
      return Landmark;
    case "Deuda Familiar / Amigos":
      return Users;
    case "Préstamo Personal":
    default:
      return Building2;
  }
};

export default function DebtsView() {
  const { t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [debts, setDebts] = useState<DebtItem[]>([]);
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState<DebtItem | null>(null);
  const [debtFilter, setDebtFilter] = useState<DebtFilter>("all");

  // Modal de Pago / Abono
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [payingDebt, setPayingDebt] = useState<DebtItem | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [payDesc, setPayDesc] = useState("");
  const [payError, setPayError] = useState("");
  const [isPaying, setIsPaying] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  useEscapeKey(isModalOpen, () => setIsModalOpen(false));
  useEscapeKey(isPayModalOpen, () => setIsPayModalOpen(false));
  const mainCurrency = accounts[0]?.currency || "DOP";
  const payAccountCurrency =
    accounts.find((a) => a.name === selectedAccountId || a.id === selectedAccountId)?.currency || mainCurrency;

  // Form states
  const [creditor, setCreditor] = useState("");
  const [type, setType] = useState("Préstamo Personal");
  const [total, setTotal] = useState("");
  const [remaining, setRemaining] = useState("");
  const [monthly, setMonthly] = useState("");
  const [rate, setRate] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const loadData = async () => {
    const [debtsData, accountsData] = await Promise.all([
      fetchDebtsApi(),
      fetchAccountsApi(),
    ]);
    setDebts(debtsData);
    setAccounts(accountsData);
    if (accountsData.length > 0 && !selectedAccountId) {
      setSelectedAccountId(accountsData[0].name);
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

  const totalRemaining = debts.reduce((acc, curr) => acc + curr.remainingAmount, 0);
  const totalMonthlyCommitment = debts.reduce((acc, curr) => acc + curr.monthlyPayment, 0);
  const totalOriginalPrincipal = debts.reduce((acc, curr) => acc + curr.totalAmount, 0);
  const totalAmortized = Math.max(totalOriginalPrincipal - totalRemaining, 0);
  const liquidationPercent =
    totalOriginalPrincipal > 0 ? Math.round((totalAmortized / totalOriginalPrincipal) * 100) : 100;

  // Filtros de estado y contadores
  const activeDebtsCount = debts.filter((d) => d.remainingAmount > 0).length;
  const liquidatedDebtsCount = debts.filter((d) => d.remainingAmount <= 0).length;

  const displayedDebts = debts.filter((d) => {
    if (debtFilter === "active") return d.remainingAmount > 0;
    if (debtFilter === "liquidated") return d.remainingAmount <= 0;
    return true;
  });

  // Estrategia Inteligente de Amortización (Bola de Nieve / Avalancha)
  const activeDebts = debts.filter((d) => d.remainingAmount > 0);

  // 1. Prioridad Avalancha: Mayor interés activo (interestRate > 0)
  let highestRateDebtId: string | null = null;
  const debtsWithInterest = activeDebts.filter((d) => d.interestRate > 0);
  if (debtsWithInterest.length > 0) {
    const maxRate = Math.max(...debtsWithInterest.map((d) => d.interestRate));
    const highestDebt = debtsWithInterest.find((d) => d.interestRate === maxRate);
    if (highestDebt) {
      highestRateDebtId = highestDebt.id;
    }
  }

  // 2. Prioridad Bola de Nieve: Menor saldo pendiente (si hay > 1 activa y no es la misma que avalancha)
  let lowestBalanceDebtId: string | null = null;
  if (activeDebts.length > 1) {
    const sortedByBalance = [...activeDebts].sort((a, b) => a.remainingAmount - b.remainingAmount);
    const lowestDebt = sortedByBalance.find((d) => d.id !== highestRateDebtId);
    if (lowestDebt) {
      lowestBalanceDebtId = lowestDebt.id;
    }
  }

  const openCreateModal = () => {
    setEditingDebt(null);
    setCreditor("");
    setType("Préstamo Personal");
    setTotal("");
    setRemaining("");
    setMonthly("");
    setRate("");
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (d: DebtItem) => {
    setEditingDebt(d);
    setCreditor(d.creditor);
    setType(d.type);
    setTotal(d.totalAmount.toString());
    setRemaining(d.remainingAmount.toString());
    setMonthly(d.monthlyPayment.toString());
    setRate(d.interestRate.toString());
    setFormError(null);
    setIsModalOpen(true);
  };

  const openPayModal = (e: React.MouseEvent, d: DebtItem) => {
    e.stopPropagation();
    setPayingDebt(d);
    // Sugerir la cuota mensual si es mayor a 0 y menor que el restante, de lo contrario el restante
    const suggested = d.monthlyPayment > 0 && d.monthlyPayment <= d.remainingAmount
      ? d.monthlyPayment.toString()
      : d.remainingAmount.toString();
    setPayAmount(suggested);
    setSelectedAccountId(accounts.length > 0 ? accounts[0].name : "Cuenta Principal");
    setPayDesc(`Abono a ${d.creditor}`);
    setPayError("");
    setIsPayModalOpen(true);
  };

  const handleSaveDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditor || !remaining) return;

    const parsedRemaining = Math.max(0, parseAmount(remaining) || 0);
    if (parsedRemaining <= 0) return;

    const rawTotal = parseAmount(total);
    const parsedTotal = !isNaN(rawTotal) && rawTotal > 0 ? Math.max(rawTotal, parsedRemaining) : parsedRemaining;
    const parsedMonthly = Math.max(0, parseAmount(monthly) || 0);
    const parsedRate = Math.max(0, parseFloat(rate) || 0);
    setFormError(null);

    try {
      if (editingDebt) {
        const updatedItem = {
          creditor,
          type,
          totalAmount: parsedTotal,
          remainingAmount: parsedRemaining,
          monthlyPayment: parsedMonthly,
          interestRate: parsedRate,
        };
        await updateDebtApi(editingDebt.id, updatedItem);
        confirmAction("Cambios guardados");
        setDebts((prev) =>
          prev.map((item) => (item.id === editingDebt.id ? { ...item, ...updatedItem } : item))
        );
      } else {
        const created = await createDebtApi({
          creditor,
          type,
          totalAmount: parsedTotal,
          remainingAmount: parsedRemaining,
          monthlyPayment: parsedMonthly,
          interestRate: parsedRate,
          dueDate: "Fin de mes",
        });
        confirmAction("Deuda registrada");
        setDebts((prev) => [...prev, created]);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo guardar la deuda.");
      return;
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("fydry_storage_updated"));
    }
    setIsModalOpen(false);
    setEditingDebt(null);
  };
  const handleDeleteDebt = (id: string) => setPendingDeleteId(id);

  const deleteDebtConfirmed = async (id: string) => {
    setFormError(null);
    try {
      await deleteDebtApi(id);
      confirmAction("Deuda eliminada", "delete");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo eliminar la deuda.");
      return;
    }
    setDebts((prev) => prev.filter((d) => d.id !== id));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("fydry_storage_updated"));
    }
    setIsModalOpen(false);
    setEditingDebt(null);
  };

  const handleExecutePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingDebt) return;
    setPayError("");

    const parsedAmount = parseAmount(payAmount);
    if (!parsedAmount || parsedAmount <= 0) {
      setPayError("Ingresa un monto válido mayor a 0.");
      return;
    }

    if (parsedAmount > payingDebt.remainingAmount) {
      setPayError(
        `El monto a pagar (${formatMoney(parsedAmount, mainCurrency)}) no puede ser mayor a la deuda pendiente (${formatMoney(payingDebt.remainingAmount, mainCurrency)}).`
      );
      return;
    }

    const selectedAcc = accounts.find((a) => a.name === selectedAccountId || a.id === selectedAccountId);
    if (selectedAcc) {
      const funds = availableFunds(selectedAcc);
      if (funds !== Infinity && parsedAmount > funds) {
        setPayError(
          `Fondos insuficientes: La cuenta seleccionada solo dispone de ${formatMoney(funds, selectedAcc.currency)} (incluyendo sobregiro).`
        );
        return;
      }
    }

    setIsPaying(true);
    try {
      const updatedDebt = await payDebtApi(payingDebt.id, {
        amount: parsedAmount,
        account_id: selectedAcc?.id,
        account_name: selectedAcc?.name || selectedAccountId,
        description: payDesc || `Abono a ${payingDebt.creditor}`,
        date: todayISO(),
      });
      confirmAction("Pago registrado");

      if (updatedDebt) {
        setDebts((prev) =>
          prev.map((d) => (d.id === updatedDebt.id ? updatedDebt : d))
        );
      } else {
        setDebts((prev) =>
          prev.map((d) =>
            d.id === payingDebt.id
              ? { ...d, remainingAmount: Math.max(0, d.remainingAmount - parsedAmount) }
              : d
          )
        );
      }

      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("fydry_storage_updated"));
      }

      setIsPayModalOpen(false);
      setPayingDebt(null);
    } catch (err: any) {
      setPayError(err.message || "No se pudo registrar el pago. Revisa tu conexión e inténtalo de nuevo.");
    } finally {
      setIsPaying(false);
    }
  };

  if (loading) return <ScreenSkeleton screen="debts" />;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 sm:p-6 rounded-3xl border border-zinc-200/80 shadow-xs">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950">
            {t.debts.title}
          </h1>
          <p className="text-xs text-zinc-500 mt-1">
            {t.debts.subtitle} · Paga cuotas e impacta tu presupuesto
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-700 text-white hover:bg-emerald-800 transition-all font-semibold text-xs shadow-xs cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{t.debts.addDebt}</span>
        </button>
      </div>

      {/* Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Total Deuda Pendiente */}
        <div className="bg-white p-5 rounded-3xl border border-zinc-200/80 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-500">{t.debts.totalPendingDebt}</span>
            <Building2 className="w-4 h-4 text-zinc-500" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-zinc-950">
            {formatMoney(totalRemaining, mainCurrency)}
          </div>
          <div className="text-[11px] text-zinc-400">
            {debts.length} {t.debts.activeDebts}
          </div>
        </div>

        {/* Cuota Mensual Comprometida */}
        <div className="bg-white p-5 rounded-3xl border border-zinc-200/80 shadow-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-500">{t.debts.monthlyCommitment}</span>
            <CreditCard className="w-4 h-4 text-zinc-500" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-zinc-950">
            {formatMoney(totalMonthlyCommitment, mainCurrency)}
            <span className="text-xs font-normal text-zinc-400">/mes</span>
          </div>
          <div className="text-[11px] text-zinc-400">{t.debts.recurringPayment}</div>
        </div>

        {/* Progreso de Liquidación */}
        <div className="bg-white p-5 rounded-3xl border border-zinc-200/80 shadow-xs space-y-2 sm:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-500">{t.debts.liquidationProgress}</span>
            <span className="text-xs font-bold text-zinc-950">
              {liquidationPercent}% {t.debts.paidTag}
            </span>
          </div>
          <div className="w-full bg-zinc-100 rounded-full h-2 overflow-hidden mt-2">
            <motion.div
              className={`${liquidationPercent === 100 ? "bg-green-600" : "bg-emerald-700"} h-2 rounded-full`}
              initial={{ width: "0%" }}
              animate={{ width: `${liquidationPercent}%` }}
              transition={{ duration: 0.8, ease: "easeOut" }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-zinc-400 pt-1">
            <span>Amortizado: {formatMoney(totalAmortized, mainCurrency)}</span>
            <span>Total: {formatMoney(totalOriginalPrincipal, mainCurrency)}</span>
          </div>
        </div>
      </div>

      {/* Debts List */}
      <div className="space-y-4">
        {debts.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 bg-zinc-100/90 p-1 rounded-2xl border border-zinc-200/60 text-xs shadow-2xs w-fit">
              <button
                type="button"
                onClick={() => setDebtFilter("all")}
                className={`px-3 py-1.5 rounded-xl font-semibold transition-all cursor-pointer ${
                  debtFilter === "all"
                    ? "bg-white text-zinc-950 shadow-2xs"
                    : "text-zinc-500 hover:text-zinc-900"
                }`}
              >
                Todas ({debts.length})
              </button>
              <button
                type="button"
                onClick={() => setDebtFilter("active")}
                className={`px-3 py-1.5 rounded-xl font-semibold transition-all cursor-pointer ${
                  debtFilter === "active"
                    ? "bg-white text-zinc-950 shadow-2xs"
                    : "text-zinc-500 hover:text-zinc-900"
                }`}
              >
                Activas ({activeDebtsCount})
              </button>
              <button
                type="button"
                onClick={() => setDebtFilter("liquidated")}
                className={`px-3 py-1.5 rounded-xl font-semibold transition-all cursor-pointer ${
                  debtFilter === "liquidated"
                    ? "bg-white text-zinc-950 shadow-2xs"
                    : "text-zinc-500 hover:text-zinc-900"
                }`}
              >
                Liquidadas ({liquidatedDebtsCount})
              </button>
            </div>

            <div className="text-[11px] text-zinc-400 font-medium">
              Mostrando {displayedDebts.length} {displayedDebts.length === 1 ? "compromiso" : "compromisos"}
            </div>
          </div>
        )}

        {displayedDebts.map((d) => {
          const paidAmount = d.totalAmount - d.remainingAmount;
          const percentPaid = d.totalAmount > 0 ? Math.round((paidAmount / d.totalAmount) * 100) : 0;
          const isLiquidated = d.remainingAmount <= 0;
          const DebtIcon = getDebtIcon(d.type);
          const estimatedMonths = d.monthlyPayment > 0 ? Math.ceil(d.remainingAmount / d.monthlyPayment) : null;
          const isAvalanche = !isLiquidated && d.id === highestRateDebtId;
          const isSnowball = !isLiquidated && d.id === lowestBalanceDebtId;

          return (
            <motion.div
              key={d.id}
              whileHover={{ y: -2 }}
              onClick={() => openEditModal(d)}
              className="bg-white p-5 sm:p-6 rounded-3xl border border-zinc-200/80 shadow-xs space-y-4 cursor-pointer hover:border-zinc-400 transition-all group"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-2xl flex items-center justify-center font-bold text-xs shrink-0 border ${
                      isLiquidated
                        ? "bg-green-50 text-green-700 border-green-200/60"
                        : "bg-zinc-100 text-zinc-700 border-zinc-200/60"
                    }`}
                  >
                    {isLiquidated ? (
                      <CheckCircle2 className="w-5 h-5" />
                    ) : (
                      <DebtIcon className="w-5 h-5" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-sm font-bold text-zinc-950 group-hover:text-zinc-700">
                        {d.creditor}
                      </h3>
                      <Edit3 className="w-3 h-3 text-zinc-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                      {isLiquidated && (
                        <span className="px-2 py-0.5 rounded-md bg-green-50 text-green-700 text-[11px] font-bold">
                          Liquidada
                        </span>
                      )}
                      {isAvalanche && (
                        <span className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/60 rounded px-1.5 py-0.5 inline-flex items-center gap-1 font-medium">
                          <Zap className="w-3 h-3 text-amber-600" />
                          <span>Prioridad avalancha (mayor interés)</span>
                        </span>
                      )}
                      {isSnowball && (
                        <span className="text-[11px] text-blue-800 bg-blue-50 border border-blue-200/60 rounded px-1.5 py-0.5 inline-flex items-center gap-1 font-medium">
                          <Sparkles className="w-3 h-3 text-blue-600" />
                          <span>Prioridad bola de nieve (menor saldo)</span>
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-zinc-400 flex items-center gap-2 mt-0.5">
                      <span>{d.type}</span>
                      <span>•</span>
                      <span>TIN: {d.interestRate}%</span>
                      <span>•</span>
                      <span>{d.dueDate}</span>
                    </div>
                    {!isLiquidated && (
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-600 text-[11px] font-medium border border-zinc-200/60 mt-1.5">
                        <Clock className="w-3 h-3 text-zinc-400" />
                        <span>
                          {d.monthlyPayment > 0 && estimatedMonths !== null
                            ? `~${estimatedMonths} ${estimatedMonths === 1 ? "mes" : "meses"} para liquidar`
                            : "Sin cuota fija definida"}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4">
                  <div className="text-left sm:text-right">
                    <div className={`text-base font-bold ${isLiquidated ? "text-green-600 line-through" : "text-zinc-950"}`}>
                      {formatMoney(d.remainingAmount, mainCurrency)}{" "}
                      <span className="text-xs text-zinc-400 font-normal">
                        de {formatMoney(d.totalAmount, mainCurrency)}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-500 font-medium">
                      {t.debts.monthlyFee}: {formatMoney(d.monthlyPayment, mainCurrency)}/mes
                    </div>
                  </div>

                  {/* Botón Pagar / Abonar */}
                  {!isLiquidated && (
                    <button
                      type="button"
                      onClick={(e) => openPayModal(e, d)}
                      className="flex items-center gap-1.5 py-2 px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shadow-2xs transition-all cursor-pointer shrink-0"
                    >
                      <DollarSign className="w-3.5 h-3.5 text-zinc-300" />
                      <span>Pagar</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] text-zinc-500 font-medium">
                  <span>{t.debts.amortized}: {formatMoney(paidAmount, mainCurrency)}</span>
                  <span>{percentPaid}% {t.debts.completed}</span>
                </div>
                <div className="w-full bg-zinc-100 rounded-full h-2 overflow-hidden">
                  <motion.div
                    className={`${isLiquidated ? "bg-green-600" : "bg-emerald-700"} h-2 rounded-full`}
                    initial={{ width: "0%" }}
                    animate={{ width: `${percentPaid}%` }}
                    transition={{ duration: 0.6, ease: "easeOut" }}
                  />
                </div>
              </div>
            </motion.div>
          );
        })}

        {/* Empty state: No debts at all */}
        {debts.length === 0 && (
          <div className="py-16 text-center bg-white rounded-3xl border border-zinc-200/80 p-8 space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-green-50 text-green-600 flex items-center justify-center mx-auto border border-green-100">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="text-sm font-bold text-zinc-900">¡Libre de deudas! Cero compromisos pendientes</div>
            <p className="text-xs text-zinc-400 max-w-sm mx-auto">
              No tienes préstamos ni pasivos registrados. Si tienes compromisos bancarios o tarjetas a plazo, regístralas para monitorear su amortización y pagos mensuales.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 py-2.5 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer mt-2"
            >
              <Plus className="w-4 h-4" />
              <span>{t.debts.addDebt}</span>
            </button>
          </div>
        )}

        {/* Empty state contextual when filter has no items */}
        {debts.length > 0 && displayedDebts.length === 0 && debtFilter === "liquidated" && (
          <div className="py-12 text-center bg-white rounded-3xl border border-zinc-200/80 p-8 space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-zinc-100 text-zinc-500 flex items-center justify-center mx-auto border border-zinc-200">
              <CheckCircle2 className="w-6 h-6 text-zinc-400" />
            </div>
            <div className="text-sm font-bold text-zinc-900">Aún no tienes deudas liquidadas</div>
            <p className="text-xs text-zinc-400 max-w-sm mx-auto">
              Aún no tienes deudas liquidadas. ¡Sigue avanzando paso a paso hacia tu paz financiera!
            </p>
            <button
              type="button"
              onClick={() => setDebtFilter("active")}
              className="inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold transition-colors cursor-pointer mt-1"
            >
              <span>Ver Deudas Activas ({activeDebtsCount})</span>
            </button>
          </div>
        )}

        {debts.length > 0 && displayedDebts.length === 0 && debtFilter === "active" && (
          <div className="py-12 text-center bg-white rounded-3xl border border-zinc-200/80 p-8 space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-green-50 text-green-600 flex items-center justify-center mx-auto border border-green-100">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="text-sm font-bold text-zinc-900">¡Todas tus deudas están liquidadas!</div>
            <p className="text-xs text-zinc-400 max-w-sm mx-auto">
              No tienes ningún saldo pendiente de pago activo en este momento. ¡Felicidades por tu disciplina financiera!
            </p>
            <button
              type="button"
              onClick={() => setDebtFilter("all")}
              className="inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold transition-colors cursor-pointer mt-1"
            >
              <span>Ver Historial Completo ({debts.length})</span>
            </button>
          </div>
        )}
      </div>

      {/* Modal de Pago / Abono de Deuda */}
      <AnimatePresence>
        {isPayModalOpen && payingDebt && (
          <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="debt-pay-modal-title"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="sheet-panel w-full max-w-md bg-white rounded-3xl border border-zinc-200 p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                    <DollarSign className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 id="debt-pay-modal-title" className="font-bold text-zinc-950 text-sm">
                      Pagar a deuda
                    </h3>
                    <p className="text-[11px] text-zinc-400">{payingDebt.creditor} ({payingDebt.type})</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPayModalOpen(false)}
                  className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {payError && (
                <div className="p-3 bg-rose-50 border border-rose-200/80 rounded-2xl text-xs text-rose-700 font-medium">
                  {payError}
                </div>
              )}

              {/* Info de Deuda Pendiente */}
              <div className="bg-zinc-50 p-3.5 rounded-2xl border border-zinc-100 flex items-center justify-between text-xs">
                <span className="text-zinc-500 font-medium">Saldo restante:</span>
                <span className="font-bold text-rose-600 text-sm">
                  {formatMoney(payingDebt.remainingAmount, mainCurrency)}
                </span>
              </div>

              <form onSubmit={handleExecutePayment} className="space-y-4">
                {/* Accesos rápidos */}
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-500 mb-1.5">
                    Opciones rápidas de abono:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {payingDebt.monthlyPayment > 0 && (
                      <button
                        type="button"
                        onClick={() => setPayAmount(Math.min(payingDebt.monthlyPayment, payingDebt.remainingAmount).toString())}
                        className="py-2 px-2.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 transition-colors text-left"
                      >
                        <span className="block text-[11px] text-zinc-400 font-normal">Pagar cuota</span>
                        {formatMoney(payingDebt.monthlyPayment, mainCurrency)}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPayAmount(payingDebt.remainingAmount.toString())}
                      className="py-2 px-2.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 transition-colors text-left"
                    >
                      <span className="block text-[11px] text-zinc-400 font-normal">Liquidar Total</span>
                      {formatMoney(payingDebt.remainingAmount, mainCurrency)}
                    </button>
                  </div>
                </div>

                {/* Monto a Pagar */}
                <div>
                  <label className="block text-xs font-semibold text-zinc-800 mb-1.5">
                    Monto a Pagar ({currencySymbol(payAccountCurrency)}) *
                  </label>
                  <MoneyInput
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs"
                  />
                </div>

                {/* Cuenta de Origen */}
                <div>
                  <label className="block text-xs font-semibold text-zinc-800 mb-1.5">
                    Cuenta debitada *
                  </label>
                  <select
                    value={selectedAccountId}
                    onChange={(e) => setSelectedAccountId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs"
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.name}>
                        {acc.name} · {accountOptionAmount(acc)}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-zinc-400 mt-1 block">
                    Se restará de esta cuenta y se asentará el gasto en «Pago de Deudas & Préstamos» para tu presupuesto.
                  </span>
                </div>

                {/* Concepto / Nota */}
                <div>
                  <label className="block text-xs font-semibold text-zinc-800 mb-1.5">
                    Concepto (Opcional)
                  </label>
                  <input
                    type="text"
                    value={payDesc}
                    onChange={(e) => setPayDesc(e.target.value)}
                    placeholder={`Ej. Abono cuota mensual ${payingDebt.creditor}`}
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
                  <button
                    type="button"
                    onClick={() => setIsPayModalOpen(false)}
                    className="py-2.5 px-4 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isPaying}
                    className="py-2.5 px-4 rounded-xl bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{isPaying ? "Procesando..." : "Confirmar pago"}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal Crear / Editar Deuda */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="debt-modal-title"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="sheet-panel w-full max-w-md bg-white rounded-3xl border border-zinc-200 p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 id="debt-modal-title" className="text-lg font-bold text-zinc-950">
                  {editingDebt ? "Editar compromiso de deuda" : t.debts.modalTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveDebt} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-zinc-800 mb-1.5">
                    {t.debts.creditor}
                  </label>
                  <input
                    type="text"
                    required
                    value={creditor}
                    onChange={(e) => setCreditor(e.target.value)}
                    placeholder="Ej. Santander, BBVA, Familiar..."
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-800 mb-1.5">
                      Tipo de compromiso
                    </label>
                    <select
                      value={type}
                      onChange={(e) => setType(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs"
                    >
                      <option value="Préstamo Personal">Préstamo Personal</option>
                      <option value="Hipoteca Vivienda">Hipoteca Vivienda</option>
                      <option value="Préstamo Coche / Auto">Préstamo Auto</option>
                      <option value="Tarjeta de Crédito">Tarjeta de Crédito</option>
                      <option value="Línea de Crédito">Línea de Crédito</option>
                      <option value="Préstamo Estudiantil">Préstamo Estudiantil</option>
                      <option value="Deuda Familiar / Amigos">Familiar / Amigos</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-800 mb-1.5">
                      {t.debts.totalOriginal.replace("$", currencySymbol(mainCurrency))}
                    </label>
                    <MoneyInput
                      value={total}
                      onChange={(e) => setTotal(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-800 mb-1.5">
                      {t.debts.pendingBalance.replace("$", currencySymbol(mainCurrency))}
                    </label>
                    <MoneyInput
                      required
                      value={remaining}
                      onChange={(e) => setRemaining(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-800 mb-1.5">
                      {t.debts.monthlyPaymentInput.replace("$", currencySymbol(mainCurrency))}
                    </label>
                    <MoneyInput
                      value={monthly}
                      onChange={(e) => setMonthly(e.target.value)}
                      placeholder="0.00"
                      className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-800 mb-1.5">
                    {t.debts.interestRateInput}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={rate}
                    onChange={(e) => setRate(e.target.value)}
                    placeholder="Ej. 6.5"
                    className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs"
                  />
                </div>

                {formError && (
                  <div className="p-3 bg-rose-50 rounded-2xl border border-rose-100 text-xs text-rose-700">
                    {formError}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2.5 pt-2">
                  {editingDebt ? (
                    <button
                      type="button"
                      onClick={() => handleDeleteDebt(editingDebt.id)}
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
                      {editingDebt ? "Actualizar" : "Guardar"}
                    </button>
                  </div>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        open={pendingDeleteId !== null}
        message="¿Deseas eliminar este registro de deuda?"
        confirmLabel="Revertir"
        onCancel={() => setPendingDeleteId(null)}
        onConfirm={() => {
          const id = pendingDeleteId;
          setPendingDeleteId(null);
          if (id) deleteDebtConfirmed(id);
        }}
      />
    </div>
  );
}
