"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { compareCardMinimumPayoff, formatMoney } from "@/lib/calculators";

function parseNonNegative(raw: string): number {
  const parsed = Number(raw.replace(/,/g, ""));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function formatDuration(months: number): string {
  if (months <= 0) return "0 meses";
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (years === 0) return `${rem} ${rem === 1 ? "mes" : "meses"}`;
  if (rem === 0) return `${years} ${years === 1 ? "año" : "años"}`;
  return `${years} ${years === 1 ? "año" : "años"} y ${rem} ${rem === 1 ? "mes" : "meses"}`;
}

export default function CardMinimumCalculator() {
  const [balanceInput, setBalanceInput] = useState("50000");
  const [annualRateInput, setAnnualRateInput] = useState("48");
  const [minPctInput, setMinPctInput] = useState("5");
  const [minFloorInput, setMinFloorInput] = useState("500");
  const [extraInput, setExtraInput] = useState("1500");

  const balance = parseNonNegative(balanceInput);
  const annualRate = parseNonNegative(annualRateInput);
  const minPct = parseNonNegative(minPctInput);
  const minFloor = parseNonNegative(minFloorInput);
  const extraMonthly = parseNonNegative(extraInput);

  const comparison = useMemo(
    () => compareCardMinimumPayoff(balance, annualRate, minPct, minFloor, extraMonthly),
    [balance, annualRate, minPct, minFloor, extraMonthly]
  );

  const { minimum, withExtra, monthsSaved, interestSaved } = comparison;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 rounded-2xl border border-zinc-200 bg-white p-6 sm:p-8 shadow-xs space-y-5">
          <div>
            <label htmlFor="card-balance" className="block text-sm font-semibold text-zinc-900 mb-1.5">
              Saldo actual de la tarjeta (RD$)
            </label>
            <input
              id="card-balance"
              type="number"
              inputMode="decimal"
              min="0"
              step="100"
              value={balanceInput}
              onChange={(e) => setBalanceInput(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50/60 px-4 py-3 text-base font-semibold text-zinc-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:bg-white transition-colors"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="card-rate" className="block text-sm font-semibold text-zinc-900 mb-1.5">
                Tasa anual (%)
              </label>
              <input
                id="card-rate"
                type="number"
                inputMode="decimal"
                min="0"
                max="300"
                step="0.5"
                value={annualRateInput}
                onChange={(e) => setAnnualRateInput(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/60 px-4 py-3 text-base font-semibold text-zinc-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:bg-white transition-colors"
              />
              <p className="mt-1 text-[11px] text-zinc-500">
                Equivale a {(annualRate / 12).toFixed(2)}% mensual
              </p>
            </div>

            <div>
              <label htmlFor="card-min-pct" className="block text-sm font-semibold text-zinc-900 mb-1.5">
                Pago mínimo (%)
              </label>
              <input
                id="card-min-pct"
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="0.5"
                value={minPctInput}
                onChange={(e) => setMinPctInput(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/60 px-4 py-3 text-base font-semibold text-zinc-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:bg-white transition-colors"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="card-min-floor" className="block text-sm font-semibold text-zinc-900 mb-1.5">
                Piso mínimo mensual (RD$)
              </label>
              <input
                id="card-min-floor"
                type="number"
                inputMode="decimal"
                min="0"
                step="100"
                value={minFloorInput}
                onChange={(e) => setMinFloorInput(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/60 px-4 py-3 text-base font-semibold text-zinc-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:bg-white transition-colors"
              />
            </div>

            <div>
              <label htmlFor="card-extra" className="block text-sm font-semibold text-emerald-800 mb-1.5">
                Abono extra mensual (RD$)
              </label>
              <input
                id="card-extra"
                type="number"
                inputMode="decimal"
                min="0"
                step="250"
                value={extraInput}
                onChange={(e) => setExtraInput(e.target.value)}
                className="w-full rounded-xl border border-emerald-200 bg-emerald-50/40 px-4 py-3 text-base font-semibold text-zinc-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 focus:bg-white transition-colors"
              />
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-xs">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Solo pago mínimo
              </p>
              {minimum.neverPaysOff ? (
                <div className="mt-3 rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Con ese mínimo el saldo no se liquida: los intereses igualan o superan el pago.
                  </span>
                </div>
              ) : (
                <>
                  <p className="mt-2 text-2xl font-bold text-zinc-950 tabular-nums">
                    {formatDuration(minimum.months)}
                  </p>
                  <p className="text-xs text-zinc-500 tabular-nums">
                    {minimum.months} {minimum.months === 1 ? "cuota" : "cuotas"}
                  </p>
                </>
              )}

              <dl className="mt-5 pt-4 border-t border-zinc-100 space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Primer pago</dt>
                  <dd className="font-semibold text-zinc-900 tabular-nums">
                    {formatMoney(minimum.firstPayment)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Intereses totales</dt>
                  <dd className="font-semibold text-zinc-900 tabular-nums">
                    {minimum.neverPaysOff ? "Creciente" : formatMoney(minimum.totalInterest)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Total pagado</dt>
                  <dd className="font-semibold text-zinc-900 tabular-nums">
                    {minimum.neverPaysOff ? "No liquida" : formatMoney(minimum.totalPaid)}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="rounded-2xl bg-emerald-700 text-white p-6 shadow-md">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-100">
                Mínimo + extra
              </p>
              {withExtra.neverPaysOff ? (
                <div className="mt-3 rounded-xl bg-white/10 border border-white/20 p-3 text-xs text-white flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Aumenta el abono extra para superar el interés mensual y bajar el capital.
                  </span>
                </div>
              ) : (
                <>
                  <p className="mt-2 text-2xl font-bold text-white tabular-nums">
                    {formatDuration(withExtra.months)}
                  </p>
                  <p className="text-xs text-emerald-100 tabular-nums">
                    {withExtra.months} {withExtra.months === 1 ? "cuota" : "cuotas"}
                  </p>
                </>
              )}

              <dl className="mt-5 pt-4 border-t border-emerald-600/80 space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-100">Primer pago</dt>
                  <dd className="font-semibold text-white tabular-nums">
                    {formatMoney(withExtra.firstPayment)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-100">Intereses totales</dt>
                  <dd className="font-semibold text-white tabular-nums">
                    {withExtra.neverPaysOff ? "Creciente" : formatMoney(withExtra.totalInterest)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-emerald-100">Total pagado</dt>
                  <dd className="font-semibold text-white tabular-nums">
                    {withExtra.neverPaysOff ? "No liquida" : formatMoney(withExtra.totalPaid)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          {!minimum.neverPaysOff && !withExtra.neverPaysOff && extraMonthly > 0 && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-sm text-emerald-950">
                Sumando <strong className="tabular-nums">{formatMoney(extraMonthly)}</strong> al mes ahorras{" "}
                <strong className="tabular-nums">{formatMoney(interestSaved)}</strong> en intereses y sales de la deuda{" "}
                <strong>{formatDuration(monthsSaved)} antes</strong>.
              </div>
            </div>
          )}

          {minimum.neverPaysOff && !withExtra.neverPaysOff && balance > 0 && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-sm text-emerald-950">
                Con ese abono extra sí logras liquidar la tarjeta en{" "}
                <strong>{formatDuration(withExtra.months)}</strong>, en lugar de quedar atrapado solo pagando intereses.
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-zinc-500">
        Simulación referencial sin nuevos consumos, seguros, moras ni cargos por emisión. Tope máximo de simulación: 600 meses (50 años).
      </p>
    </div>
  );
}
