"use client";

import { useMemo, useState } from "react";
import { calculateLoanPayment, formatMoney } from "@/lib/calculators";

function parseNonNegative(raw: string): number {
  const parsed = Number(raw.replace(/,/g, ""));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

const TERM_PRESETS = [12, 24, 36, 48, 60];

export default function LoanPaymentCalculator() {
  const [principalInput, setPrincipalInput] = useState("250000");
  const [annualRateInput, setAnnualRateInput] = useState("16");
  const [monthsInput, setMonthsInput] = useState("36");

  const principal = parseNonNegative(principalInput);
  const annualRate = parseNonNegative(annualRateInput);
  const months = Math.min(600, Math.floor(parseNonNegative(monthsInput)));

  const result = useMemo(
    () => calculateLoanPayment(principal, annualRate, months),
    [principal, annualRate, months]
  );

  const rawPrincipalPct =
    result.totalPayment > 0 ? Math.round((principal / result.totalPayment) * 100) : 0;
  const principalPct = Number.isFinite(rawPrincipalPct)
    ? Math.min(100, Math.max(0, rawPrincipalPct))
    : 0;
  const interestPct = result.totalPayment > 0 ? Math.max(0, 100 - principalPct) : 0;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-2xl border border-zinc-200 bg-white p-6 sm:p-8 shadow-xs space-y-5">
          <div>
            <label htmlFor="loan-principal" className="block text-sm font-semibold text-zinc-900 mb-1.5">
              Monto del préstamo (RD$)
            </label>
            <input
              id="loan-principal"
              type="number"
              inputMode="decimal"
              min="0"
              step="1000"
              value={principalInput}
              onChange={(e) => setPrincipalInput(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50/60 px-4 py-3 text-base font-semibold text-zinc-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:bg-white transition-colors"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="loan-rate" className="block text-sm font-semibold text-zinc-900 mb-1.5">
                Tasa de interés anual (%)
              </label>
              <input
                id="loan-rate"
                type="number"
                inputMode="decimal"
                min="0"
                max="200"
                step="0.25"
                value={annualRateInput}
                onChange={(e) => setAnnualRateInput(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/60 px-4 py-3 text-base font-semibold text-zinc-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:bg-white transition-colors"
              />
              <p className="mt-1 text-[11px] text-zinc-500">
                Puedes poner 0% para financiamiento sin intereses
              </p>
            </div>

            <div>
              <label htmlFor="loan-months" className="block text-sm font-semibold text-zinc-900 mb-1.5">
                Plazo en meses
              </label>
              <input
                id="loan-months"
                type="number"
                inputMode="numeric"
                min="1"
                max="600"
                step="1"
                value={monthsInput}
                onChange={(e) => setMonthsInput(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/60 px-4 py-3 text-base font-semibold text-zinc-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:bg-white transition-colors"
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-zinc-500 mb-2">Plazos frecuentes</p>
            <div className="flex flex-wrap gap-2">
              {TERM_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setMonthsInput(String(preset))}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors tabular-nums ${
                    months === preset
                      ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                      : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  {preset} meses
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-emerald-700 text-white p-6 sm:p-8 shadow-md">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-100">
            Cuota mensual estimada
          </p>
          <p className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight tabular-nums">
            {formatMoney(result.monthlyPayment)}
          </p>
          <p className="mt-1 text-xs text-emerald-100">
            Sistema francés (cuota fija) · {months} {months === 1 ? "mes" : "meses"}
          </p>

          <dl className="mt-6 pt-5 border-t border-emerald-600/80 space-y-3 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-emerald-100 text-xs">Capital solicitado</dt>
              <dd className="font-semibold text-white tabular-nums">
                {formatMoney(principal)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-emerald-100 text-xs">Total de intereses</dt>
              <dd className="font-semibold text-white tabular-nums">
                {formatMoney(result.totalInterest)}
              </dd>
            </div>
            <div className="flex justify-between gap-3 pt-3 border-t border-emerald-600/60">
              <dt className="text-emerald-100 text-xs">Total a pagar</dt>
              <dd className="font-bold text-white tabular-nums">
                {formatMoney(result.totalPayment)}
              </dd>
            </div>
          </dl>

          {result.totalPayment > 0 && (
            <div className="mt-6">
              <div className="flex justify-between text-[11px] text-emerald-100 mb-1.5">
                <span>Capital ({principalPct}%)</span>
                <span>Intereses ({interestPct}%)</span>
              </div>
              <div className="h-2 w-full rounded-full bg-emerald-900/60 overflow-hidden flex">
                <div
                  className="h-full bg-white"
                  style={{ width: `${principalPct}%` }}
                />
                <div
                  className="h-full bg-emerald-300"
                  style={{ width: `${interestPct}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {result.schedulePreview.length > 0 && (
        <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-zinc-100 flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-zinc-900">
              Vista previa de amortización
            </h2>
            <span className="text-xs text-zinc-500">
              {months > 7 ? `Primeros 6 meses y mes ${months}` : `Detalle de ${months} ${months === 1 ? "mes" : "meses"}`}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-zinc-50 text-zinc-500 text-xs">
                <tr>
                  <th className="px-6 py-3 font-medium">Mes</th>
                  <th className="px-6 py-3 font-medium text-right">Cuota</th>
                  <th className="px-6 py-3 font-medium text-right">Capital</th>
                  <th className="px-6 py-3 font-medium text-right">Interés</th>
                  <th className="px-6 py-3 font-medium text-right">Saldo restante</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 tabular-nums">
                {result.schedulePreview.map((row, idx) => {
                  const prev = result.schedulePreview[idx - 1];
                  const hasGap = prev !== undefined && row.month - prev.month > 1;
                  return (
                    <tr key={row.month} className={hasGap ? "border-t-2 border-dashed border-zinc-200 bg-zinc-50/50" : ""}>
                      <td className="px-6 py-3 font-medium text-zinc-900">
                        {hasGap ? `… Mes ${row.month}` : `Mes ${row.month}`}
                      </td>
                      <td className="px-6 py-3 text-right text-zinc-800">
                        {formatMoney(row.payment)}
                      </td>
                      <td className="px-6 py-3 text-right text-emerald-700 font-medium">
                        {formatMoney(row.principalPaid)}
                      </td>
                      <td className="px-6 py-3 text-right text-zinc-600">
                        {formatMoney(row.interestPaid)}
                      </td>
                      <td className="px-6 py-3 text-right font-semibold text-zinc-900">
                        {formatMoney(row.remainingBalance)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <p className="text-xs text-zinc-500">
        Cálculo referencial bajo amortización francesa con tasa fija. No incluye seguros de vida, gastos de cierre ni comisiones bancarias.
      </p>
    </div>
  );
}
