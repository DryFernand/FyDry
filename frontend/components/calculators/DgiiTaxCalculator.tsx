"use client";

import { useMemo, useState } from "react";
import { Info } from "lucide-react";
import { calculateDgiiTax, formatMoney } from "@/lib/calculators";

const QUICK_AMOUNTS = [10000, 25000, 50000, 100000, 250000];

export default function DgiiTaxCalculator() {
  const [amountInput, setAmountInput] = useState("50000");
  const [currency, setCurrency] = useState<"DOP" | "USD">("DOP");

  const amount = useMemo(() => {
    const parsed = Number(amountInput.replace(/,/g, ""));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [amountInput]);

  const result = useMemo(() => calculateDgiiTax(amount), [amount]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 rounded-2xl border border-zinc-200 bg-white p-6 sm:p-8 shadow-xs space-y-6">
        <div className="flex items-center justify-between gap-4">
          <label
            htmlFor="dgii-amount"
            className="text-sm font-semibold text-zinc-900"
          >
            Monto a transferir o pagar con cheque
          </label>
          <div
            role="group"
            aria-label="Moneda"
            className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs font-medium"
          >
            <button
              type="button"
              onClick={() => setCurrency("DOP")}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                currency === "DOP"
                  ? "bg-white text-zinc-950 shadow-xs"
                  : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              RD$
            </button>
            <button
              type="button"
              onClick={() => setCurrency("USD")}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                currency === "USD"
                  ? "bg-white text-zinc-950 shadow-xs"
                  : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              US$
            </button>
          </div>
        </div>

        <div className="relative">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-zinc-500">
            {currency === "USD" ? "US$" : "RD$"}
          </span>
          <input
            id="dgii-amount"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            placeholder="0.00"
            className="w-full rounded-xl border border-zinc-200 bg-zinc-50/60 pl-14 pr-4 py-3.5 text-lg font-semibold text-zinc-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:bg-white transition-colors"
          />
        </div>

        <div>
          <p className="text-xs font-medium text-zinc-500 mb-2.5">
            Montos rápidos
          </p>
          <div className="flex flex-wrap gap-2">
            {QUICK_AMOUNTS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAmountInput(String(preset))}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors tabular-nums ${
                  amount === preset
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                }`}
              >
                {formatMoney(preset, currency, 0)}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-4 flex items-start gap-3">
          <Info className="w-4 h-4 text-zinc-600 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-xs text-zinc-600 leading-relaxed">
            La tasa del impuesto sobre emisión de cheques y pagos por transferencias electrónicas en RD es de{" "}
            <strong className="text-zinc-900">0.15%</strong> (RD$ 1.50 por cada RD$ 1,000, Ley 288-04). Este cálculo es referencial; verifica con tu banco posibles exenciones (por ejemplo, transferencias entre cuentas propias).
          </p>
        </div>
      </div>

      <div className="lg:col-span-5 rounded-2xl bg-emerald-700 text-white p-6 sm:p-8 shadow-md">
        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-100">
          Impuesto DGII (0.15%)
        </p>
        <p className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight tabular-nums">
          {formatMoney(result.tax, currency)}
        </p>
        <p className="mt-1 text-xs text-emerald-100">
          Sobre {formatMoney(result.amount, currency)}
        </p>

        <dl className="mt-6 pt-5 border-t border-emerald-600/80 space-y-4 text-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <dt className="text-emerald-100 text-xs">Total a debitar de tu cuenta</dt>
              <dd className="text-[11px] text-emerald-200">
                Si quieres que reciban el monto exacto
              </dd>
            </div>
            <dd className="font-semibold text-white tabular-nums whitespace-nowrap">
              {formatMoney(result.totalToDebit, currency)}
            </dd>
          </div>

          <div className="flex items-start justify-between gap-4">
            <div>
              <dt className="text-emerald-100 text-xs">Neto si se descuenta el 0.15%</dt>
              <dd className="text-[11px] text-emerald-200">
                Monto restante tras restar el impuesto
              </dd>
            </div>
            <dd className="font-semibold text-white tabular-nums whitespace-nowrap">
              {formatMoney(result.netReceived, currency)}
            </dd>
          </div>

          <div className="flex items-center justify-between gap-4 pt-3 border-t border-emerald-600/60 text-xs">
            <dt className="text-emerald-100">Tasa aplicada</dt>
            <dd className="font-semibold text-white tabular-nums">
              {(result.rate * 100).toFixed(2)}%
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
