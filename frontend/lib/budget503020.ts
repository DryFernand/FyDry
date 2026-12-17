export const MAX_SAFE_INCOME = 1_000_000_000_000;

export type BudgetBucket = "needs" | "wants" | "savings";

export interface BudgetSuggestionItem {
  category: string;
  bucket: BudgetBucket;
  amount: number;
  isExisting: boolean;
}

export interface BudgetSuggestion {
  income: number;
  needsTotal: number;
  wantsTotal: number;
  savingsTotal: number;
  buckets: Record<BudgetBucket, number>;
  items: BudgetSuggestionItem[];
}

const SAVINGS_KEYWORDS = [
  "ahorro",
  "inversion",
  "emergencia",
  "meta",
  "saving",
  "invest",
  "emergency",
  "goal",
  "fondo",
];

const NEEDS_KEYWORDS = [
  "vivienda",
  "alquiler",
  "renta",
  "hipoteca",
  "supermercado",
  "alimentacion",
  "comida",
  "servicio",
  "luz",
  "electricidad",
  "agua",
  "internet",
  "telefon",
  "salud",
  "farmacia",
  "medic",
  "transporte",
  "gasolina",
  "combustible",
  "educacion",
  "seguro",
  "impuesto",
  "housing",
  "rent",
  "mortgage",
  "groceries",
  "food",
  "utilities",
  "electricity",
  "water",
  "health",
  "pharmacy",
  "transport",
  "fuel",
  "education",
  "insurance",
  "tax",
];

function safeFiniteNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function normalizeLabel(name: string): string {
  return (name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function classifyCategoryBucket(name: string): BudgetBucket {
  const normalized = normalizeLabel(name);
  if (!normalized) return "wants";

  if (SAVINGS_KEYWORDS.some((kw) => normalized.includes(kw))) {
    return "savings";
  }

  if (NEEDS_KEYWORDS.some((kw) => normalized.includes(kw))) {
    return "needs";
  }

  return "wants";
}

function distributeCents(totalCents: number, count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  const parts: number[] = [];
  for (let i = 0; i < count; i += 1) {
    parts.push(i < remainder ? base + 1 : base);
  }
  return parts;
}

/**
 * Construye una sugerencia de presupuesto mensual 50/30/20 (necesidades / deseos / ahorro)
 * usando aritmética en centavos para que la suma de bloques y categorías sea exacta.
 */
export function buildBudgetSuggestion(
  monthlyIncome: number,
  categories: string[],
  existingCategories: string[] = []
): BudgetSuggestion {
  if (!Number.isFinite(monthlyIncome) || monthlyIncome <= 0) {
    return {
      income: 0,
      needsTotal: 0,
      wantsTotal: 0,
      savingsTotal: 0,
      buckets: { needs: 0, wants: 0, savings: 0 },
      items: [],
    };
  }

  const clampedIncome = Math.min(monthlyIncome, MAX_SAFE_INCOME);
  const incomeCents = Math.round((clampedIncome + Number.EPSILON) * 100);
  const needsCents = Math.round(incomeCents * 0.5 + Number.EPSILON);
  const wantsCents = Math.round(incomeCents * 0.3 + Number.EPSILON);
  const savingsCents = Math.max(0, incomeCents - needsCents - wantsCents);

  const existingSet = new Set(
    existingCategories.map((c) => normalizeLabel(c)).filter(Boolean)
  );

  const seenCategories = new Set<string>();
  const grouped: Record<BudgetBucket, string[]> = {
    needs: [],
    wants: [],
    savings: [],
  };

  for (const rawCategory of categories) {
    const trimmed = (rawCategory || "").trim();
    const key = normalizeLabel(trimmed);
    if (!trimmed || !key || seenCategories.has(key)) continue;
    seenCategories.add(key);
    const bucket = classifyCategoryBucket(trimmed);
    grouped[bucket].push(trimmed);
  }

  const bucketCents: Record<BudgetBucket, number> = {
    needs: needsCents,
    wants: wantsCents,
    savings: savingsCents,
  };

  const items: BudgetSuggestionItem[] = [];
  const order: BudgetBucket[] = ["needs", "wants", "savings"];

  for (const bucket of order) {
    const list = grouped[bucket];
    if (list.length === 0) continue;
    const shares = distributeCents(bucketCents[bucket], list.length);
    list.forEach((category, idx) => {
      items.push({
        category,
        bucket,
        amount: safeFiniteNonNegative(shares[idx] / 100),
        isExisting: existingSet.has(normalizeLabel(category)),
      });
    });
  }

  const income = safeFiniteNonNegative(incomeCents / 100);
  const needsTotal = safeFiniteNonNegative(needsCents / 100);
  const wantsTotal = safeFiniteNonNegative(wantsCents / 100);
  const savingsTotal = safeFiniteNonNegative(savingsCents / 100);

  return {
    income,
    needsTotal,
    wantsTotal,
    savingsTotal,
    buckets: {
      needs: needsTotal,
      wants: wantsTotal,
      savings: savingsTotal,
    },
    items,
  };
}
