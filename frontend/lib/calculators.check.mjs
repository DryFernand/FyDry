import assert from "node:assert/strict";
import {
  calculateDgiiTax,
  calculateCardMinimumPayoff,
  compareCardMinimumPayoff,
  calculateLoanPayment,
  round2,
} from "./calculators.ts";

// 1. Precisión decimal básica
assert.equal(round2(0.1 + 0.2), 0.3);
assert.equal(round2(1.005), 1.01);
assert.equal(round2(-1.005), -1.01);

// 2. Impuesto DGII 0.15%
const dgiiBase = calculateDgiiTax(100000);
assert.deepEqual(dgiiBase, {
  amount: 100000,
  rate: 0.0015,
  tax: 150,
  totalToDebit: 100150,
  netReceived: 99850,
});

const dgiiSmall = calculateDgiiTax(100);
assert.equal(dgiiSmall.tax, 0.15);
assert.equal(dgiiSmall.totalToDebit, 100.15);
assert.equal(dgiiSmall.netReceived, 99.85);

const dgiiFloat = calculateDgiiTax(0.1 + 0.2);
assert.equal(dgiiFloat.amount, 0.3);

const dgiiZero = calculateDgiiTax(0);
assert.equal(dgiiZero.tax, 0);
assert.equal(dgiiZero.totalToDebit, 0);

const dgiiNegative = calculateDgiiTax(-5000);
assert.equal(dgiiNegative.amount, 0);
assert.equal(dgiiNegative.tax, 0);

const dgiiZeroRate = calculateDgiiTax(10000, 0);
assert.equal(dgiiZeroRate.tax, 0);
assert.equal(dgiiZeroRate.totalToDebit, 10000);
assert.equal(dgiiZeroRate.netReceived, 10000);

// 3. Pago mínimo de tarjeta
const cardZero = calculateCardMinimumPayoff(0, 48);
assert.equal(cardZero.months, 0);
assert.equal(cardZero.neverPaysOff, false);

const cardNegative = calculateCardMinimumPayoff(-1000, 48);
assert.equal(cardNegative.months, 0);

const cardZeroRate = calculateCardMinimumPayoff(1000, 0, 0, 250, 0);
assert.equal(cardZeroRate.months, 4);
assert.equal(cardZeroRate.totalInterest, 0);
assert.equal(cardZeroRate.totalPaid, 1000);
assert.equal(cardZeroRate.neverPaysOff, false);

const cardNever = calculateCardMinimumPayoff(100000, 60, 2, 500, 0);
assert.equal(cardNever.neverPaysOff, true);
assert.equal(cardNever.firstPayment, 2000);

const cardNoPayment = calculateCardMinimumPayoff(5000, 0, 0, 0, 0);
assert.equal(cardNoPayment.neverPaysOff, true);

const cardComparison = compareCardMinimumPayoff(50000, 36, 5, 500, 1500);
assert.equal(cardComparison.minimum.neverPaysOff, false);
assert.equal(cardComparison.withExtra.neverPaysOff, false);
assert.ok(cardComparison.monthsSaved > 0);
assert.ok(cardComparison.interestSaved > 0);
assert.equal(cardComparison.withExtra.firstPayment, 4000);

// 4. Cuota de préstamo (amortización francesa)
const loanZero = calculateLoanPayment(0, 14, 12);
assert.equal(loanZero.monthlyPayment, 0);
assert.equal(loanZero.schedulePreview.length, 0);

const loanNegativeMonths = calculateLoanPayment(100000, 14, -6);
assert.equal(loanNegativeMonths.monthlyPayment, 0);

const loanZeroRate = calculateLoanPayment(12000, 0, 12);
assert.equal(loanZeroRate.monthlyPayment, 1000);
assert.equal(loanZeroRate.totalInterest, 0);
assert.equal(loanZeroRate.totalPayment, 12000);
assert.equal(loanZeroRate.schedulePreview.length, 7); // primeros 6 + mes 12
assert.equal(loanZeroRate.schedulePreview[6].month, 12);
assert.equal(loanZeroRate.schedulePreview[6].remainingBalance, 0);

const loanBase = calculateLoanPayment(100000, 12, 12);
assert.equal(loanBase.monthlyPayment, 8884.88);
assert.equal(loanBase.schedulePreview.length, 7);
assert.equal(loanBase.schedulePreview[6].remainingBalance, 0);
assert.ok(loanBase.totalInterest > 6600 && loanBase.totalInterest < 6630);
assert.equal(round2(loanBase.totalPayment - loanBase.totalInterest), 100000);

const loanShort = calculateLoanPayment(6000, 0, 3);
assert.equal(loanShort.schedulePreview.length, 3);

// 5. Valores extremos (sin NaN, sin Infinity, sin overflow en neverPaysOff)
function assertAllFinite(value, label) {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value), `${label} debe ser finito, recibido: ${value}`);
  } else if (Array.isArray(value)) {
    value.forEach((item, idx) => assertAllFinite(item, `${label}[${idx}]`));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      assertAllFinite(v, `${label}.${k}`);
    }
  }
}

const dgiiExtreme = calculateDgiiTax(1e308);
assertAllFinite(dgiiExtreme, "dgiiExtreme");
assert.equal(dgiiExtreme.amount, 1_000_000_000_000);
assert.equal(dgiiExtreme.tax, 1_500_000_000);

const cardExtremeNever = calculateCardMinimumPayoff(1e308, 10000, 2, 500, 0);
assertAllFinite(cardExtremeNever, "cardExtremeNever");
assert.equal(cardExtremeNever.neverPaysOff, true);

const cardExtremePays = calculateCardMinimumPayoff(1e308, 0, 50, 500, 0);
assertAllFinite(cardExtremePays, "cardExtremePays");
assert.equal(cardExtremePays.neverPaysOff, false);

const cardExtremeCmp = compareCardMinimumPayoff(1e308, 10000, 2, 500, 100);
assertAllFinite(cardExtremeCmp, "cardExtremeCmp");
assert.equal(cardExtremeCmp.minimum.neverPaysOff, true);

const loanExtremeRate = calculateLoanPayment(100000, 10000, 600);
assertAllFinite(loanExtremeRate, "loanExtremeRate");
assert.ok(loanExtremeRate.monthlyPayment > 0);
assert.equal(loanExtremeRate.schedulePreview.at(-1).remainingBalance, 0);

const loanExtremeBoth = calculateLoanPayment(1e308, 10000, 600);
assertAllFinite(loanExtremeBoth, "loanExtremeBoth");
assert.ok(loanExtremeBoth.monthlyPayment > 0);

console.log("calculators.check.mjs: OK (todas las pruebas pasaron)");
