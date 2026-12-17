import assert from "node:assert/strict";
import {
  MAX_SAFE_INCOME,
  classifyCategoryBucket,
  buildBudgetSuggestion,
} from "./budget503020.ts";

function assertAllFiniteNonNegative(value, label) {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value) && value >= 0, `${label} inválido: ${value}`);
  } else if (Array.isArray(value)) {
    value.forEach((item, idx) => assertAllFiniteNonNegative(item, `${label}[${idx}]`));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      assertAllFiniteNonNegative(v, `${label}.${k}`);
    }
  }
}

// 1. Clasificación ES/EN y normalización de acentos
assert.equal(classifyCategoryBucket("Vivienda"), "needs");
assert.equal(classifyCategoryBucket("Educación"), "needs");
assert.equal(classifyCategoryBucket("Alimentación y supermercado"), "needs");
assert.equal(classifyCategoryBucket("Salud y farmacia"), "needs");
assert.equal(classifyCategoryBucket("Gasolina"), "needs");
assert.equal(classifyCategoryBucket("Impuestos"), "needs");
assert.equal(classifyCategoryBucket("Groceries"), "needs");
assert.equal(classifyCategoryBucket("Health Insurance"), "needs");
assert.equal(classifyCategoryBucket("Ahorro Programado"), "savings");
assert.equal(classifyCategoryBucket("Inversión"), "savings");
assert.equal(classifyCategoryBucket("Fondo de emergencia"), "savings");
assert.equal(classifyCategoryBucket("Meta personal"), "savings");
assert.equal(classifyCategoryBucket("Savings"), "savings");
assert.equal(classifyCategoryBucket("Entretenimiento"), "wants");
assert.equal(classifyCategoryBucket("Restaurantes"), "wants");
assert.equal(classifyCategoryBucket("Gastos varios"), "wants");

// 2. Ingresos inválidos o 0
for (const invalid of [0, -100, NaN, Infinity, -Infinity]) {
  const res = buildBudgetSuggestion(invalid, ["Vivienda", "Ahorro"], []);
  assert.equal(res.income, 0);
  assert.equal(res.needsTotal, 0);
  assert.equal(res.wantsTotal, 0);
  assert.equal(res.savingsTotal, 0);
  assert.deepEqual(res.buckets, { needs: 0, wants: 0, savings: 0 });
  assert.equal(res.items.length, 0);
}

// 3. Suma exacta con 1000
const base = buildBudgetSuggestion(
  1000,
  ["Vivienda", "Supermercado", "Entretenimiento", "Ahorro"],
  ["vivienda"]
);
assert.equal(base.needsTotal, 500);
assert.equal(base.wantsTotal, 300);
assert.equal(base.savingsTotal, 200);
assert.equal(base.needsTotal + base.wantsTotal + base.savingsTotal, 1000);
assert.equal(base.items.find((i) => i.category === "Vivienda").isExisting, true);
assert.equal(base.items.find((i) => i.category === "Supermercado").isExisting, false);

// 4. Suma exacta al centavo con 33333.33
const odd = buildBudgetSuggestion(
  33333.33,
  ["Vivienda", "Luz", "Agua", "Restaurantes", "Cine", "Ahorro"],
  ["EDUCACIÓN"]
);
const bucketSumCents = Math.round(
  (odd.needsTotal + odd.wantsTotal + odd.savingsTotal) * 100
);
assert.equal(bucketSumCents, 3333333);
const itemsSumCents = odd.items.reduce((acc, i) => acc + Math.round(i.amount * 100), 0);
assert.equal(itemsSumCents, 3333333);
assertAllFiniteNonNegative(odd, "odd");

// 5. Bloque vacío (sin categorías de ahorro)
const emptyBucket = buildBudgetSuggestion(2000, ["Vivienda", "Restaurantes"], []);
assert.equal(emptyBucket.buckets.savings, 400);
assert.equal(emptyBucket.items.filter((i) => i.bucket === "savings").length, 0);

// 6. Valor extremo (1e308) acotado a MAX_SAFE_INCOME
const extreme = buildBudgetSuggestion(1e308, ["Vivienda", "Cine", "Ahorro"], []);
assertAllFiniteNonNegative(extreme, "extreme");
assert.equal(extreme.income, MAX_SAFE_INCOME);
assert.equal(
  extreme.needsTotal + extreme.wantsTotal + extreme.savingsTotal,
  MAX_SAFE_INCOME
);

console.log("budget503020.check.mjs: OK (todas las pruebas pasaron)");
