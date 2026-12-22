"use client";

import { useEffect, useMemo, useState } from "react";
import { confirmAction } from "@/lib/feedback";
import Switch from "@/components/ui/Switch";
import { motion, AnimatePresence } from "motion/react";
import { AlertTriangle, ArrowRight, Check, ChevronRight, Copy, CopyPlus, CreditCard, FilePlus2, History, Plus, RotateCcw, Save, Trash2, X } from "lucide-react";
import ScreenHeader from "@/components/ui/ScreenHeader";
import SegmentedControl from "@/components/ui/SegmentedControl";
import type { AccountItem } from "../types";
import {
  fetchAccountsApi,
  fetchUserSettingsApi,
  fetchPlansApi,
  fetchPlanApi,
  savePlanApi,
  deletePlanApi,
  type PlannerSummaryItem,
} from "@/lib/api";
import { formatMoney, isLiability, DEFAULT_TRANSFER_TAX_RATE } from "@/lib/money";
import {
  computePlan,
  autoPlanName,
  planSummaryText,
  type PlanData,
  type PlanAccount,
  type PlanTransfer,
  type PlanExpense,
} from "@/lib/planner";
import ConfirmDialog, { useEscapeKey } from "../ConfirmDialog";
import ScreenSkeleton from "../ScreenSkeleton";
import MoneyInput from "@/components/ui/MoneyInput";

const DRAFT_KEY = "fydry_planner_draft_v1";
const CURRENCY = "DOP";

const card = "bg-white rounded-3xl border border-zinc-200/80 shadow-xs";
const input =
  "w-full h-11 px-3 rounded-xl border border-zinc-200 bg-white text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900";
const fieldLabel = "block space-y-1.5 text-[13px] font-medium text-zinc-700";
const ghostBtn =
  "inline-flex items-center justify-center gap-1.5 min-h-11 sm:min-h-9 px-3.5 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer disabled:opacity-50";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 min-h-11 px-3 whitespace-nowrap rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-50";

const uid = () => Math.random().toString(36).slice(2, 10);
const money = (n: number) => formatMoney(n, CURRENCY);
const amt = (s: string) => Number(String(s).replace(/,/g, "")) || 0;

type ModalMode =
  | { entity: "account"; id: string }
  | { entity: "expense"; id: string | null }
  | { entity: "transfer"; id: string | null };

const emptyForm = {
  label: "",
  amount: "",
  accountId: "",
  toId: "",
  mode: "rest" as PlanTransfer["mode"],
  kind: "gasto" as PlanExpense["kind"],
  applyTax: false,
  startBalance: "",
  keep: "",
};

function toPlanAccount(a: AccountItem): PlanAccount {
  return { id: a.id, name: a.name, currency: a.currency || CURRENCY, realBalance: a.balance, startBalance: String(a.balance), keep: "0" };
}

function newPlan(accounts: AccountItem[], taxRate: number): PlanData {
  const first = accounts[0];
  return {
    version: 1,
    taxRate,
    accounts: first ? [toPlanAccount(first)] : [],
    incomes: [{ id: uid(), label: "Quincena", amount: "", accountId: first?.id || "" }],
    expenses: [],
    transfers: [],
  };
}

/** Agrega la cuenta al plan si aún no está (con su saldo real como punto de partida). */
function withAccount(plan: PlanData, accountId: string, real: AccountItem[]): PlanData {
  if (!accountId || plan.accounts.some((a) => a.id === accountId)) return plan;
  const acc = real.find((a) => a.id === accountId);
  return acc ? { ...plan, accounts: [...plan.accounts, toPlanAccount(acc)] } : plan;
}

/** Paso numerado con su pregunta y una explicación corta. */
function Step({ n, title, help, children }: { n: number; title: string; help: string; children: React.ReactNode }) {
  return (
    <section className={`${card} p-4 sm:p-5 space-y-4`} aria-labelledby={`calc-step-${n}`}>
      <div className="flex items-start gap-3">
        <span className="w-7 h-7 rounded-full bg-emerald-700 text-white text-[13px] font-semibold flex items-center justify-center shrink-0" aria-hidden="true">
          {n}
        </span>
        <div className="min-w-0">
          <h2 id={`calc-step-${n}`} className="text-base font-bold text-zinc-950">{title}</h2>
          <p className="text-[13px] text-zinc-500">{help}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

/** Fila que se toca para editar, con su monto y botón para quitarla. */
function PlanRow({ title, detail, amount, onEdit, onRemove }: { title: string; detail: string; amount: string; onEdit: () => void; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-1 py-1">
      <button type="button" onClick={onEdit} className="flex-1 min-w-0 min-h-11 flex items-center justify-between gap-3 text-left cursor-pointer">
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-zinc-950 truncate">{title}</span>
          <span className="block text-[13px] text-zinc-500">{detail}</span>
        </span>
        <span className="text-sm font-semibold text-zinc-950 shrink-0">{amount}</span>
      </button>
      <button type="button" onClick={onRemove} aria-label={`Quitar ${title}`} className="w-11 h-11 -mr-3 flex items-center justify-center text-zinc-400 hover:text-rose-600 cursor-pointer shrink-0">
        <Trash2 className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export default function CalculatorView() {
  const [realAccounts, setRealAccounts] = useState<AccountItem[]>([]);
  const [cards, setCards] = useState<AccountItem[]>([]);
  const [taxRate, setTaxRate] = useState(DEFAULT_TRANSFER_TAX_RATE);
  const [plan, setPlan] = useState<PlanData | null>(null);
  const [planName, setPlanName] = useState(autoPlanName());
  const [planId, setPlanId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<PlannerSummaryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PlannerSummaryItem | null>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const [modal, setModal] = useState<ModalMode | null>(null);
  const [form, setForm] = useState(emptyForm);

  // Carga cuentas reales (solo lectura) y la tasa DGII; restaura el borrador si existe
  useEffect(() => {
    (async () => {
      const [accs, settings] = await Promise.all([fetchAccountsApi(), fetchUserSettingsApi()]);
      const rate = typeof settings?.transfer_tax_rate === "number" ? settings.transfer_tax_rate : DEFAULT_TRANSFER_TAX_RATE;
      const usable = accs.filter((a) => !isLiability(a) && (a.currency || CURRENCY) === CURRENCY);
      setRealAccounts(usable);
      setCards(accs.filter((a) => isLiability(a) && a.balance > 0));
      setTaxRate(rate);
      try {
        const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
        if (draft?.plan?.version === 1) {
          setPlan({ ...draft.plan, taxRate: rate });
          setPlanName(draft.name || autoPlanName());
          setPlanId(draft.id || null);
          return;
        }
      } catch {
        // borrador corrupto o sin acceso: se empieza de cero
      }
      setPlan(newPlan(usable, rate));
    })();
  }, []);

  // Si cambias la tasa DGII en Configuración, el cálculo se actualiza al momento
  useEffect(() => {
    const onSettings = async () => {
      const settings = await fetchUserSettingsApi();
      if (typeof settings?.transfer_tax_rate !== "number") return;
      const rate = settings.transfer_tax_rate;
      setTaxRate(rate);
      setPlan((p) => (p ? { ...p, taxRate: rate } : p));
    };
    window.addEventListener("fydry_storage_updated", onSettings);
    return () => window.removeEventListener("fydry_storage_updated", onSettings);
  }, []);

  // Borrador automático para no perder lo escrito al cambiar de pantalla
  useEffect(() => {
    if (!plan) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ plan, name: planName, id: planId }));
    } catch {
      // sin almacenamiento: el plan sigue en memoria
    }
  }, [plan, planName, planId]);

  useEscapeKey(historyOpen && !pendingDelete, () => setHistoryOpen(false));
  useEscapeKey(!!modal, () => setModal(null));

  const result = useMemo(() => (plan ? computePlan(plan) : null), [plan]);

  if (!plan || !result) return <ScreenSkeleton screen="calculator" />;

  const update = (fn: (p: PlanData) => PlanData) => {
    setMessage(null);
    setPlan((p) => (p ? fn(p) : p));
  };
  const notInPlan = realAccounts.filter((a) => !plan.accounts.some((p) => p.id === a.id));
  const ratePct = Math.round(taxRate * 100000) / 1000;

  // ---------- acciones ----------
  const setIncome = (id: string, patch: Partial<PlanData["incomes"][number]>) =>
    update((p) => {
      const next = { ...p, incomes: p.incomes.map((i) => (i.id === id ? { ...i, ...patch } : i)) };
      return patch.accountId ? withAccount(next, patch.accountId, realAccounts) : next;
    });
  const setAccount = (id: string, patch: Partial<PlanAccount>) =>
    update((p) => ({ ...p, accounts: p.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)) }));
  const removeAccount = (id: string) =>
    update((p) => ({
      ...p,
      accounts: p.accounts.filter((a) => a.id !== id),
      incomes: p.incomes.map((i) => (i.accountId === id ? { ...i, accountId: "" } : i)),
      expenses: p.expenses.filter((e) => e.accountId !== id),
      transfers: p.transfers.filter((t) => t.fromId !== id && t.toId !== id),
    }));
  const addExpense = (expense: Omit<PlanExpense, "id">) =>
    update((p) => withAccount({ ...p, expenses: [...p.expenses, { id: uid(), ...expense }] }, expense.accountId, realAccounts));
  const setExpense = (id: string, patch: Partial<PlanExpense>) =>
    update((p) => {
      const next = { ...p, expenses: p.expenses.map((e) => (e.id === id ? { ...e, ...patch } : e)) };
      return patch.accountId ? withAccount(next, patch.accountId, realAccounts) : next;
    });
  const saveTransfer = (id: string | null, transfer: Omit<PlanTransfer, "id">, keep: string) =>
    update((p) => {
      const transfers = id ? p.transfers.map((t) => (t.id === id ? { id, ...transfer } : t)) : [...p.transfers, { id: uid(), ...transfer }];
      const next = withAccount(withAccount({ ...p, transfers }, transfer.fromId, realAccounts), transfer.toId, realAccounts);
      if (transfer.mode !== "rest") return next;
      return { ...next, accounts: next.accounts.map((a) => (a.id === transfer.fromId ? { ...a, keep: keep || "0" } : a)) };
    });

  // ---------- modales ----------
  /** Cuenta que se propone por defecto: donde cae el dinero */
  const mainAccountId = plan.incomes.find((i) => i.accountId)?.accountId || plan.accounts[0]?.id || realAccounts[0]?.id || "";
  const accountName = (id: string) => realAccounts.find((a) => a.id === id)?.name || plan.accounts.find((a) => a.id === id)?.name || "Elige una cuenta";
  const hasRest = (fromId: string, exceptId: string | null) =>
    plan.transfers.some((x) => x.fromId === fromId && x.mode === "rest" && x.id !== exceptId);

  const openAccount = (acc: PlanAccount) => {
    setModal({ entity: "account", id: acc.id });
    setForm({ ...emptyForm, startBalance: acc.startBalance });
  };
  const openExpense = (e?: PlanExpense) => {
    setModal({ entity: "expense", id: e?.id ?? null });
    setForm({ ...emptyForm, accountId: e?.accountId || mainAccountId, label: e?.label || "", amount: e?.amount || "", applyTax: e?.applyTax || false, kind: e?.kind || "gasto" });
  };
  const openTransfer = (t?: PlanTransfer) => {
    const fromId = t?.fromId || mainAccountId;
    setModal({ entity: "transfer", id: t?.id ?? null });
    setForm({
      ...emptyForm,
      accountId: fromId,
      toId: t?.toId || realAccounts.find((a) => a.id !== fromId)?.id || "",
      mode: t?.mode || "fixed",
      amount: t?.amount || "",
      applyTax: t?.applyTax ?? true,
      keep: plan.accounts.find((a) => a.id === fromId)?.keep || "0",
    });
  };
  const submitModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modal) return;
    if (modal.entity === "account") {
      setAccount(modal.id, { startBalance: form.startBalance });
    } else if (modal.entity === "expense") {
      const expense = { accountId: form.accountId, label: form.label.trim(), amount: form.amount, applyTax: form.applyTax, kind: form.kind };
      if (modal.id) setExpense(modal.id, expense);
      else addExpense(expense);
    } else {
      saveTransfer(modal.id, { fromId: form.accountId, toId: form.toId, mode: form.mode, amount: form.amount, applyTax: form.applyTax }, form.keep);
    }
    setModal(null);
  };

  const startNew = () => {
    setPlan(newPlan(realAccounts, taxRate));
    setPlanName(autoPlanName());
    setPlanId(null);
    setMessage(null);
  };

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const data = {
        ...plan,
        summary: {
          total_income: result.totals.income,
          final_total: result.totals.finalTotal,
          transferred: result.totals.transferred,
          taxes: result.totals.taxes,
        },
      };
      const saved = await savePlanApi(planName.trim() || autoPlanName(), data, planId || undefined);
      confirmAction("Plan guardado");
      setPlanId(saved.id);
      setMessage({ ok: true, text: planId ? "Cambios guardados." : "Plan guardado. Lo encuentras en Planes guardados." });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setSaving(false);
    }
  };

  const copySummary = async () => {
    try {
      await navigator.clipboard.writeText(planSummaryText(planName, result, money));
      setMessage({ ok: true, text: "Resumen copiado. Puedes pegarlo en WhatsApp o en tus notas." });
    } catch {
      setMessage({ ok: false, text: "No se pudo copiar el resumen." });
    }
  };

  const openHistory = async () => {
    setHistoryOpen(true);
    setHistoryLoading(true);
    try {
      setHistory(await fetchPlansApi());
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "No se pudieron cargar tus planes." });
    } finally {
      setHistoryLoading(false);
    }
  };

  /** Abrir: ver/editar el plan tal como se guardó. Duplicar: nueva quincena con saldos reales de hoy. */
  const loadFromHistory = async (item: PlannerSummaryItem, duplicate: boolean) => {
    try {
      const full = await fetchPlanApi(item.id);
      const data = full.data as PlanData;
      let accounts = data.accounts;
      if (duplicate) {
        accounts = data.accounts
          .filter((a) => realAccounts.some((r) => r.id === a.id))
          .map((a) => {
            const real = realAccounts.find((r) => r.id === a.id)!;
            return { ...a, name: real.name, realBalance: real.balance, startBalance: String(real.balance) };
          });
      }
      const ids = new Set(accounts.map((a) => a.id));
      setPlan({
        version: 1,
        taxRate,
        accounts,
        incomes: data.incomes.map((i) => (ids.has(i.accountId) ? i : { ...i, accountId: "" })),
        expenses: data.expenses.filter((e) => ids.has(e.accountId)),
        transfers: data.transfers.filter((t) => ids.has(t.fromId) && ids.has(t.toId)),
      });
      setPlanName(duplicate ? autoPlanName() : full.name);
      setPlanId(duplicate ? null : full.id);
      setHistoryOpen(false);
      setMessage({ ok: true, text: duplicate ? `Duplicada "${full.name}" con tus saldos de hoy.` : `Abriste "${full.name}".` });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "No se pudo abrir el plan." });
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deletePlanApi(pendingDelete.id);
      confirmAction("Plan eliminado", "delete");
      setHistory((h) => h.filter((x) => x.id !== pendingDelete.id));
      if (planId === pendingDelete.id) setPlanId(null);
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "No se pudo eliminar." });
    } finally {
      setPendingDelete(null);
    }
  };

  const modalAcc = modal?.entity === "account" ? plan.accounts.find((a) => a.id === modal.id) ?? null : null;
  const modalTitle = !modal
    ? ""
    : modal.entity === "account"
    ? modalAcc?.name ?? "Cuenta"
    : modal.entity === "expense"
    ? modal.id ? "Editar pago" : "Agregar un pago"
    : modal.id ? "Editar traspaso" : "Mover dinero";
  const pendingCards = cards.filter((c) => (c.currency || CURRENCY) === CURRENCY && !plan.expenses.some((e) => e.label === `Pago tarjeta ${c.name}`));
  const totals = result.totals;
  const hasContent = totals.income > 0 || plan.expenses.length > 0 || plan.transfers.length > 0;
  const transferResult = (id: string) => result.accounts.flatMap((a) => a.outgoing).find((o) => o.id === id);
  const sameAccount = modal?.entity === "transfer" && form.accountId === form.toId;

  return (
    <div className="space-y-6">
      <ScreenHeader
        title="Calculadora"
        keepSubtitle
        subtitle="Reparte tu quincena antes de gastarla. Responde los pasos y verás cuánto te queda. Es solo un plan: no mueve dinero ni cambia tus cuentas."
        actions={[
          { label: "Planes guardados", icon: History, onClick: openHistory },
          { label: "Empezar de nuevo", icon: FilePlus2, onClick: () => (hasContent ? setConfirmNew(true) : startNew()) },
        ]}
      />

      {realAccounts.length === 0 ? (
        <div className={`${card} p-10 text-center text-sm text-zinc-500`}>
          Para usar la calculadora necesitas una cuenta en pesos que no sea tarjeta de crédito. Agrégala en Cuentas.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 sm:gap-6 items-start">
          <div className="xl:col-span-2 space-y-4 sm:space-y-6">
            <Step n={1} title="¿Cuánto vas a recibir?" help="Tu quincena o cualquier dinero que vaya a entrar.">
              <div className="space-y-5">
                {plan.incomes.map((inc) => {
                  const acc = realAccounts.find((a) => a.id === inc.accountId);
                  return (
                    <div key={inc.id} className="space-y-3">
                      {plan.incomes.length > 1 && (
                        <div className="flex items-center gap-1">
                          <input
                            className={input}
                            value={inc.label}
                            aria-label="¿De dónde viene?"
                            placeholder="¿De dónde viene? Ej. Trabajo extra"
                            onChange={(e) => setIncome(inc.id, { label: e.target.value })}
                          />
                          <button
                            type="button"
                            aria-label={`Quitar ${inc.label || "ingreso"}`}
                            className="w-11 h-11 -mr-3 flex items-center justify-center text-zinc-400 hover:text-rose-600 cursor-pointer shrink-0"
                            onClick={() => update((p) => ({ ...p, incomes: p.incomes.filter((i) => i.id !== inc.id) }))}
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className={fieldLabel}>
                          <span>Monto (RD$)</span>
                          <MoneyInput className={input} value={inc.amount} placeholder="Ej. 30,000" onChange={(e) => setIncome(inc.id, { amount: e.target.value })} />
                        </label>
                        <label className={fieldLabel}>
                          <span>¿En qué cuenta cae?</span>
                          <select className={input} value={inc.accountId} onChange={(e) => setIncome(inc.id, { accountId: e.target.value })}>
                            <option value="">Elige una cuenta</option>
                            {realAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                          </select>
                          {acc && <span className="block font-normal text-zinc-500">Hoy tiene {money(acc.balance)}</span>}
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                className={ghostBtn}
                onClick={() => update((p) => ({ ...p, incomes: [...p.incomes, { id: uid(), label: p.incomes.length ? "" : "Quincena", amount: "", accountId: mainAccountId }] }))}
              >
                <Plus className="w-4 h-4" aria-hidden="true" /> {plan.incomes.length ? "Agregar otro ingreso" : "Agregar ingreso"}
              </button>
            </Step>

            <Step n={2} title="¿Qué tienes que pagar o ahorrar?" help="Alquiler, luz, comida, tarjetas, ahorro… lo que salga de ese dinero.">
              {plan.expenses.length > 0 && (
                <div className="divide-y divide-zinc-100">
                  {plan.expenses.map((e) => (
                    <PlanRow
                      key={e.id}
                      title={e.label || (e.kind === "ahorro" ? "Ahorro" : "Pago")}
                      detail={`${e.kind === "ahorro" ? "Ahorro · sale" : "Sale"} de ${accountName(e.accountId)}`}
                      amount={money(amt(e.amount))}
                      onEdit={() => openExpense(e)}
                      onRemove={() => update((p) => ({ ...p, expenses: p.expenses.filter((x) => x.id !== e.id) }))}
                    />
                  ))}
                </div>
              )}
              <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2.5">
                <button type="button" className={ghostBtn} onClick={() => openExpense()}>
                  <Plus className="w-4 h-4" aria-hidden="true" /> Agregar un pago
                </button>
                {pendingCards.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={ghostBtn}
                    onClick={() => addExpense({ accountId: mainAccountId, label: `Pago tarjeta ${c.name}`, amount: String(c.balance), kind: "gasto", applyTax: true })}
                  >
                    <CreditCard className="w-4 h-4" aria-hidden="true" /> Pagar {c.name}: {money(c.balance)}
                  </button>
                ))}
              </div>
            </Step>

            {realAccounts.length > 1 && (
              <Step n={3} title="¿Quieres pasar dinero a otra cuenta?" help="Opcional. Si no vas a mover nada, sáltate este paso.">
                {plan.transfers.length > 0 && (
                  <div className="divide-y divide-zinc-100">
                    {plan.transfers.map((t) => {
                      const r = transferResult(t.id);
                      return (
                        <PlanRow
                          key={t.id}
                          title={`${accountName(t.fromId)} → ${accountName(t.toId)}`}
                          detail={`${t.mode === "rest" ? "Todo lo que sobre" : "Cantidad fija"}${r && r.tax > 0 ? ` · impuesto ${money(r.tax)}` : ""}`}
                          amount={money(r?.amount || 0)}
                          onEdit={() => openTransfer(t)}
                          onRemove={() => update((p) => ({ ...p, transfers: p.transfers.filter((x) => x.id !== t.id) }))}
                        />
                      );
                    })}
                  </div>
                )}
                <button type="button" className={`${ghostBtn} w-full sm:w-auto`} onClick={() => openTransfer()}>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" /> Mover dinero
                </button>
              </Step>
            )}
          </div>

          {/* Resultado */}
          <aside className={`${card} p-4 sm:p-5 space-y-4 xl:sticky xl:top-6`} aria-labelledby="calc-result">
            <div>
              <h2 id="calc-result" className="text-sm font-semibold text-zinc-500">Te quedarán</h2>
              <div aria-live="polite" className={`text-3xl font-bold tracking-tight ${totals.finalTotal < 0 ? "text-rose-600" : "text-zinc-950"}`}>
                {money(totals.finalTotal)}
              </div>
              <p className="mt-1 text-[13px] text-zinc-500">
                {hasContent
                  ? "Lo que tienes hoy, más lo que entra, menos lo que sale."
                  : "Esto es lo que tienes hoy. Escribe en el paso 1 cuánto vas a recibir."}
              </p>
            </div>

            {result.errors.map((e) => (
              <p key={e} role="alert" className="text-[13px] text-rose-600 flex items-start gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" /> {e}
              </p>
            ))}

            <dl className="border-t border-zinc-100 pt-3 space-y-2 text-sm">
              {([
                ["Tienes hoy", result.accounts.reduce((s, r) => s + r.start, 0), "", true],
                ["Entra", totals.income, "+", true],
                ["Pagos", totals.expenses, "−", totals.expenses > 0],
                ["Ahorro", totals.savings, "−", totals.savings > 0],
                ["Impuesto por transferir", totals.taxes, "−", totals.taxes > 0],
              ] as const)
                .filter(([, , , show]) => show)
                .map(([label, value, sign]) => (
                  <div key={label} className="flex justify-between gap-3">
                    <dt className="text-zinc-500">{label}</dt>
                    <dd className="font-semibold text-zinc-950">{value ? sign : ""}{money(value)}</dd>
                  </div>
                ))}
            </dl>

            <div className="border-t border-zinc-100 pt-3">
              <h3 className="text-sm font-semibold text-zinc-950">Así queda cada cuenta</h3>
              <div className="divide-y divide-zinc-100">
                {plan.accounts.map((acc) => {
                  const r = result.accounts.find((x) => x.id === acc.id)!;
                  return (
                    <div key={acc.id} className="py-1">
                      <button type="button" onClick={() => openAccount(acc)} className="w-full min-h-11 flex items-center justify-between gap-2 text-left cursor-pointer">
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-zinc-950 truncate">{acc.name}</span>
                          <span className="block text-[13px] text-zinc-500">Empieza con {money(r.start)}</span>
                        </span>
                        <span className={`text-sm font-semibold shrink-0 ${r.final < 0 ? "text-rose-600" : "text-green-700"}`}>{money(r.final)}</span>
                        <ChevronRight className="w-4 h-4 text-zinc-300 shrink-0" aria-hidden="true" />
                      </button>
                      {r.issues.map((i) => (
                        <p key={i} role="alert" className="pb-1.5 text-[13px] text-rose-600 flex items-start gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" /> {i}
                        </p>
                      ))}
                    </div>
                  );
                })}
              </div>
              {notInPlan.length > 0 && (
                <select
                  className={`${input} mt-2`}
                  value=""
                  aria-label="Incluir otra cuenta en el plan"
                  onChange={(e) => { const id = e.target.value; update((p) => withAccount(p, id, realAccounts)); }}
                >
                  <option value="">Incluir otra cuenta…</option>
                  {notInPlan.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              )}
            </div>

            <div className="border-t border-zinc-100 pt-4 space-y-3">
              <label className={fieldLabel}>
                <span>Nombre del plan</span>
                <input className={input} value={planName} maxLength={120} onChange={(e) => setPlanName(e.target.value)} />
              </label>
              <div className="grid grid-cols-[auto_1fr] gap-2.5">
                <button type="button" className={ghostBtn} onClick={copySummary}>
                  <Copy className="w-4 h-4" aria-hidden="true" /> Copiar
                </button>
                <button type="button" className={primaryBtn} onClick={save} disabled={saving}>
                  <Save className="w-4 h-4" aria-hidden="true" /> {saving ? "Guardando…" : planId ? "Guardar cambios" : "Guardar plan"}
                </button>
              </div>
              {message && (
                <p role="status" className={`text-[13px] ${message.ok ? "text-green-700" : "text-rose-600"}`}>{message.text}</p>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Hoja para agregar o editar (pago, traspaso, cuenta) */}
      <AnimatePresence>
        {modal && (
          <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="calc-modal-title"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="sheet-panel w-full max-w-md bg-white rounded-3xl border border-zinc-200 p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 id="calc-modal-title" className="font-bold text-zinc-950 text-lg">{modalTitle}</h3>
                <button type="button" onClick={() => setModal(null)} aria-label="Cerrar" className="w-11 h-11 -mr-2 flex items-center justify-center text-zinc-400 hover:text-zinc-900 cursor-pointer">
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={submitModal} className="space-y-4">
                {modal.entity === "account" && modalAcc && (
                  <>
                    <label className={fieldLabel}>
                      <span>¿Con cuánto empieza? (RD$)</span>
                      <MoneyInput allowNegative className={input} value={form.startBalance} onChange={(e) => setForm({ ...form, startBalance: e.target.value })} />
                      <span className="block font-normal text-zinc-500">
                        Usamos el saldo que tenías registrado. Cámbialo si crees que tendrás otra cantidad cuando cobres.
                      </span>
                    </label>
                    {amt(form.startBalance) !== modalAcc.realBalance && (
                      <button type="button" className={`${ghostBtn} w-full`} onClick={() => setForm({ ...form, startBalance: String(modalAcc.realBalance) })}>
                        <RotateCcw className="w-4 h-4" aria-hidden="true" /> Volver a {money(modalAcc.realBalance)}
                      </button>
                    )}
                    <button
                      type="button"
                      className="w-full min-h-11 text-sm font-semibold text-rose-600 cursor-pointer"
                      onClick={() => { removeAccount(modalAcc.id); setModal(null); }}
                    >
                      Quitar esta cuenta del plan
                    </button>
                  </>
                )}

                {modal.entity === "expense" && (
                  <>
                    <SegmentedControl
                      label="Tipo"
                      value={form.kind}
                      onChange={(kind) => setForm({ ...form, kind })}
                      segments={[{ value: "gasto", label: "Es un pago" }, { value: "ahorro", label: "Es ahorro" }]}
                    />
                    <label className={fieldLabel}>
                      <span>¿Para qué es?</span>
                      <input required className={input} value={form.label} placeholder={form.kind === "ahorro" ? "Ej. Fondo de emergencia" : "Ej. Luz, alquiler, supermercado"} onChange={(e) => setForm({ ...form, label: e.target.value })} />
                    </label>
                    <label className={fieldLabel}>
                      <span>¿Cuánto? (RD$)</span>
                      <MoneyInput required className={input} value={form.amount} placeholder="0.00" onChange={(e) => setForm({ ...form, amount: e.target.value })} />
                    </label>
                    <label className={fieldLabel}>
                      <span>¿De qué cuenta sale?</span>
                      <select required className={input} value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })}>
                        <option value="">Elige una cuenta</option>
                        {realAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </label>
                  </>
                )}

                {modal.entity === "transfer" && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <label className={fieldLabel}>
                        <span>Sale de</span>
                        <select
                          required
                          className={input}
                          value={form.accountId}
                          onChange={(e) => {
                            const id = e.target.value;
                            setForm({
                              ...form,
                              accountId: id,
                              keep: plan.accounts.find((a) => a.id === id)?.keep || "0",
                              mode: hasRest(id, modal.id) ? "fixed" : form.mode,
                            });
                          }}
                        >
                          {realAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                        </select>
                      </label>
                      <label className={fieldLabel}>
                        <span>Llega a</span>
                        <select required className={input} value={form.toId} onChange={(e) => setForm({ ...form, toId: e.target.value })}>
                          {realAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                        </select>
                      </label>
                    </div>
                    {sameAccount && <p role="alert" className="text-[13px] text-rose-600">Elige dos cuentas distintas.</p>}
                    <SegmentedControl
                      label="¿Cuánto quieres mover?"
                      value={form.mode}
                      onChange={(mode) => setForm({ ...form, mode })}
                      segments={[
                        { value: "fixed", label: "Una cantidad" },
                        { value: "rest", label: "Todo lo que sobre", disabled: hasRest(form.accountId, modal.id), title: "Solo un traspaso por cuenta puede llevarse lo que sobre" },
                      ]}
                    />
                    {form.mode === "fixed" ? (
                      <label className={fieldLabel}>
                        <span>¿Cuánto? (RD$)</span>
                        <MoneyInput required className={input} value={form.amount} placeholder="0.00" onChange={(e) => setForm({ ...form, amount: e.target.value })} />
                      </label>
                    ) : (
                      <label className={fieldLabel}>
                        <span>¿Cuánto quieres dejar en {accountName(form.accountId)}? (RD$)</span>
                        <MoneyInput className={input} value={form.keep} onChange={(e) => setForm({ ...form, keep: e.target.value })} />
                        <span className="block font-normal text-zinc-500">Primero se apartan tus pagos y esta cantidad. Se mueve lo demás.</span>
                      </label>
                    )}
                  </>
                )}

                {modal.entity !== "account" && (
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-zinc-950">Sumar el impuesto por transferir</div>
                      <div className="text-[13px] text-zinc-500">
                        {ratePct}% de la DGII, si se hace por transferencia bancaria
                      </div>
                    </div>
                    <Switch checked={form.applyTax} onChange={(v) => setForm({ ...form, applyTax: v })} label="Sumar el impuesto por transferir" />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button type="button" onClick={() => setModal(null)} className={ghostBtn}>Cancelar</button>
                  <button type="submit" className={primaryBtn} disabled={sameAccount}>{modal.entity === "account" || modal.id ? "Guardar" : "Agregar"}</button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Historial */}
      {historyOpen && (
        <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onClick={() => setHistoryOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="calc-history-title" className="sheet-panel w-full max-w-lg bg-white rounded-3xl p-5 space-y-4 max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 id="calc-history-title" className="text-base font-bold text-zinc-950">Planes guardados</h3>
              <button type="button" aria-label="Cerrar historial" className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 cursor-pointer" onClick={() => setHistoryOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {historyLoading ? (
              <p className="text-xs text-zinc-400" role="status">Cargando…</p>
            ) : history.length === 0 ? (
              <p className="text-xs text-zinc-400">Aún no has guardado ningún plan.</p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {history.map((h) => (
                  <li key={h.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 flex items-center gap-1.5">
                        {h.name} {h.id === planId && <Check className="w-3.5 h-3.5 text-emerald-600" aria-label="Abierta" />}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {new Date(h.createdAt).toLocaleDateString("es-DO", { day: "numeric", month: "short", year: "numeric" })}
                        {typeof h.summary.total_income === "number" && ` · Ingresos ${money(h.summary.total_income)}`}
                        {typeof h.summary.final_total === "number" && ` · Quedan ${money(h.summary.final_total)}`}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button type="button" className={ghostBtn} onClick={() => loadFromHistory(h, false)}>Abrir</button>
                      <button type="button" className={ghostBtn} onClick={() => loadFromHistory(h, true)} title="Usar como base para una nueva quincena">
                        <CopyPlus className="w-3.5 h-3.5" aria-hidden="true" /> Duplicar
                      </button>
                      <button type="button" className="p-2 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer" aria-label={`Eliminar ${h.name}`} onClick={() => setPendingDelete(h)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title="Eliminar plan"
        message={`¿Eliminar "${pendingDelete?.name}" del historial? No afecta tus cuentas.`}
        confirmLabel="Eliminar"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
      <ConfirmDialog
        open={confirmNew}
        title="Empezar de nuevo"
        message="Se borrará lo que escribiste en este plan. Los planes guardados no cambian."
        confirmLabel="Empezar de nuevo"
        onConfirm={() => { startNew(); setConfirmNew(false); }}
        onCancel={() => setConfirmNew(false)}
      />
    </div>
  );
}
