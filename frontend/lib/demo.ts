import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  SYSTEM_CATEGORY_DEFAULTS,
  type CategoryItem,
  type CategoryKind,
  type SystemCategoryKey,
} from "@/lib/categories";
import type { InsightsData } from "@/components/dashboard/types";
import type { PlanData } from "@/lib/planner";

const DEMO_FLAG_KEY = "fydry_demo_mode";
const DEMO_RESTRICTED_MESSAGE =
  "Esta acción no está disponible en modo demo. Crea tu cuenta gratis para usarla.";

export class DemoRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number = 403
  ) {
    super(message);
    this.name = "DemoRequestError";
  }
}

interface RawAccount {
  id: string;
  name: string;
  type: "bank" | "credit_card" | "debit_card" | "card" | "wallet" | "cash" | "savings";
  balance: number;
  currency: string;
  account_number?: string | null;
  card_number?: string | null;
  cutoff_day?: number | null;
  grace_days?: number | null;
  overdraft_limit?: number;
  credit_limit?: number;
  min_balance?: number;
}

interface RawTransaction {
  id: string;
  description: string;
  amount: number;
  category: string;
  account_id: string | null;
  account_name: string;
  date: string;
  created_at: string;
}

interface RawMovement {
  id: string;
  from_account_id: string | null;
  from_account_name: string;
  to_account_id: string | null;
  to_account_name: string;
  amount: number;
  to_amount: number | null;
  tax_amount: number;
  tax_expense_id?: string | null;
  description: string;
  date: string;
  affects_budget: boolean;
}

interface RawBudget {
  id: string;
  category: string;
  allocated_amount: number;
  color: string;
}

interface RawDebt {
  id: string;
  creditor: string;
  type: string;
  total_amount: number;
  remaining_amount: number;
  monthly_payment: number;
  interest_rate: number;
  due_date: string;
}

interface RawRecurring {
  id: string;
  kind: "expense" | "income";
  description: string;
  category: string;
  amount: number;
  account_id: string | null;
  account_name: string | null;
  frequency: "weekly" | "biweekly" | "monthly" | "yearly";
  next_date: string;
  is_active: boolean;
}

interface RawGoal {
  id: string;
  name: string;
  target_amount: number;
  saved_amount: number;
  target_date: string | null;
  color: string;
}

interface RawNotification {
  id: string;
  title: string;
  message: string;
  source: string;
  target_type: "expense" | "income" | "movement" | "budget" | "account";
  draft_data: {
    amount?: number;
    description?: string;
    category?: string;
    account_id?: string;
    account_name?: string;
    from_account_name?: string;
    to_account_name?: string;
    date?: string;
  };
  is_read: boolean;
  is_processed: boolean;
  created_at: string;
}

interface RawPlan {
  id: string;
  name: string;
  summary: {
    total_income?: number;
    final_total?: number;
    transferred?: number;
    taxes?: number;
  };
  data: unknown;
  created_at: string;
  updated_at: string;
}

interface RawUserSettings {
  full_name: string;
  email: string;
  phone: string | null;
  city: string | null;
  country: string | null;
  preferred_currency: string;
  language: string;
  budget_reset_day: number;
  transfer_tax_rate: number;
  notifications_enabled: boolean;
  email_notifications: boolean;
  budget_alerts: boolean;
  weekly_digest: boolean;
  employment_type: string | null;
  income_frequency: string | null;
  financial_situation_status: string | null;
  primary_goals: string[];
}

interface RawMerchantRule {
  id: string;
  merchant_key: string;
  category: string;
  kind: "expense" | "income";
  updated_at: string;
}

interface DemoStore {
  seq: number;
  user: {
    id: string;
    full_name: string;
    email: string;
    onboarding_completed: boolean;
  };
  settings: RawUserSettings;
  accounts: RawAccount[];
  categories: CategoryItem[];
  expenses: RawTransaction[];
  incomes: RawTransaction[];
  movements: RawMovement[];
  budgets: RawBudget[];
  debts: RawDebt[];
  recurring: RawRecurring[];
  goals: RawGoal[];
  notifications: RawNotification[];
  plans: RawPlan[];
  merchantRules: RawMerchantRule[];
}

let store: DemoStore | null = null;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isoDate(year: number, monthIndex: number, day: number): string {
  const d = new Date(year, monthIndex, day);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function monthDayClamped(year: number, monthIndex: number, preferredDay: number, maxDay?: number): string {
  const lastOfMonth = new Date(year, monthIndex + 1, 0).getDate();
  const upper = maxDay !== undefined ? Math.min(lastOfMonth, maxDay) : lastOfMonth;
  const clamped = Math.max(1, Math.min(preferredDay, upper));
  return isoDate(year, monthIndex, clamped);
}

function buildCategories(): CategoryItem[] {
  const systemByName = new Map<string, SystemCategoryKey>();
  (Object.entries(SYSTEM_CATEGORY_DEFAULTS) as [SystemCategoryKey, string][]).forEach(([key, label]) => {
    systemByName.set(label, key);
  });

  const expenses: CategoryItem[] = EXPENSE_CATEGORIES.map((name, idx) => ({
    id: `demo-cat-exp-${idx + 1}`,
    kind: "expense",
    name,
    system_key: systemByName.get(name) ?? null,
  }));

  const incomes: CategoryItem[] = INCOME_CATEGORIES.map((name, idx) => ({
    id: `demo-cat-inc-${idx + 1}`,
    kind: "income",
    name,
    system_key: systemByName.get(name) ?? null,
  }));

  return [...expenses, ...incomes];
}

function createInitialStore(): DemoStore {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const today = now.getDate();
  const todayStr = isoDate(y, m, today);
  const nowIso = now.toISOString();

  const d1 = monthDayClamped(y, m, 1, today);
  const d2 = monthDayClamped(y, m, Math.max(1, Math.min(3, today)));
  const d3 = monthDayClamped(y, m, Math.max(1, Math.min(5, today)));
  const d4 = monthDayClamped(y, m, Math.max(1, Math.min(8, today)));
  const d5 = monthDayClamped(y, m, Math.max(1, Math.min(10, today)));
  const d6 = monthDayClamped(y, m, Math.max(1, Math.min(12, today)));
  const d7 = monthDayClamped(y, m, Math.max(1, Math.min(15, today)));
  const d8 = monthDayClamped(y, m, Math.max(1, Math.min(18, today)));

  const nextMonth1 = isoDate(y, m + 1, 1);
  const nextMonth15 = today < 15 ? isoDate(y, m, 15) : isoDate(y, m + 1, 15);
  const nextMonth20 = today < 20 ? isoDate(y, m, 20) : isoDate(y, m + 1, 20);
  const debtDue1 = isoDate(y, m + 1, 5);
  const debtDue2 = isoDate(y, m + 1, 12);
  const goalDate1 = isoDate(y, m + 8, 1);
  const goalDate2 = isoDate(y, m + 4, 15);

  const accounts: RawAccount[] = [
    {
      id: "demo-acc-popular",
      name: "Banco Popular",
      type: "bank",
      balance: 68450,
      currency: "DOP",
      account_number: "•••• 4821",
      overdraft_limit: 0,
      credit_limit: 0,
      min_balance: 5000,
    },
    {
      id: "demo-acc-visa",
      name: "Visa BHD",
      type: "credit_card",
      balance: 14850,
      currency: "DOP",
      card_number: "•••• 9034",
      cutoff_day: 22,
      grace_days: 20,
      overdraft_limit: 0,
      credit_limit: 65000,
      min_balance: 0,
    },
    {
      id: "demo-acc-cash",
      name: "Efectivo",
      type: "cash",
      balance: 6200,
      currency: "DOP",
      overdraft_limit: 0,
      credit_limit: 0,
      min_balance: 0,
    },
    {
      id: "demo-acc-usd",
      name: "Ahorro USD",
      type: "savings",
      balance: 1420,
      currency: "USD",
      account_number: "•••• 7710",
      overdraft_limit: 0,
      credit_limit: 0,
      min_balance: 200,
    },
  ];

  // 8 gastos realistas en el mes actual (Supermercado: 10,200 / 12,000 = 85%)
  const expenses: RawTransaction[] = [
    {
      id: "demo-exp-1",
      description: "Alquiler apartamento",
      amount: 22000,
      category: "Vivienda & Alquiler",
      account_id: "demo-acc-popular",
      account_name: "Banco Popular",
      date: d1,
      created_at: `${d1}T09:15:00.000Z`,
    },
    {
      id: "demo-exp-2",
      description: "Supermercado Bravo",
      amount: 6450,
      category: "Supermercado & Alimentación",
      account_id: "demo-acc-visa",
      account_name: "Visa BHD",
      date: d2,
      created_at: `${d2}T18:20:00.000Z`,
    },
    {
      id: "demo-exp-3",
      description: "Factura Edesur y agua",
      amount: 3450,
      category: "Servicios Públicos (Luz/Agua/Gas)",
      account_id: "demo-acc-popular",
      account_name: "Banco Popular",
      date: d3,
      created_at: `${d3}T11:10:00.000Z`,
    },
    {
      id: "demo-exp-4",
      description: "Internet y móvil Claro",
      amount: 2650,
      category: "Telefonía & Internet",
      account_id: "demo-acc-popular",
      account_name: "Banco Popular",
      date: d4,
      created_at: `${d4}T14:05:00.000Z`,
    },
    {
      id: "demo-exp-5",
      description: "Combustible Texaco",
      amount: 2800,
      category: "Gasolina & Combustible",
      account_id: "demo-acc-visa",
      account_name: "Visa BHD",
      date: d5,
      created_at: `${d5}T16:40:00.000Z`,
    },
    {
      id: "demo-exp-6",
      description: "Compra semanal La Sirena",
      amount: 3750,
      category: "Supermercado & Alimentación",
      account_id: "demo-acc-visa",
      account_name: "Visa BHD",
      date: d6,
      created_at: `${d6}T19:00:00.000Z`,
    },
    {
      id: "demo-exp-7",
      description: "Cena con amigos y café",
      amount: 1850,
      category: "Restaurantes & Bares",
      account_id: "demo-acc-visa",
      account_name: "Visa BHD",
      date: d7,
      created_at: `${d7}T21:10:00.000Z`,
    },
    {
      id: "demo-exp-8",
      description: "Café y snacks de la semana",
      amount: 720,
      category: "Restaurantes & Bares",
      account_id: "demo-acc-cash",
      account_name: "Efectivo",
      date: d8,
      created_at: `${d8}T10:30:00.000Z`,
    },
  ];

  // 3 ingresos en el mes actual
  const incomes: RawTransaction[] = [
    {
      id: "demo-inc-1",
      description: "Primera quincena",
      amount: 42000,
      category: "Salario / Nómina Principal",
      account_id: "demo-acc-popular",
      account_name: "Banco Popular",
      date: d1,
      created_at: `${d1}T08:00:00.000Z`,
    },
    {
      id: "demo-inc-2",
      description: "Diseño web freelance",
      amount: 12500,
      category: "Servicios Freelance",
      account_id: "demo-acc-popular",
      account_name: "Banco Popular",
      date: d5,
      created_at: `${d5}T15:30:00.000Z`,
    },
    {
      id: "demo-inc-3",
      description: "Segunda quincena",
      amount: 42000,
      category: "Salario / Nómina Principal",
      account_id: "demo-acc-popular",
      account_name: "Banco Popular",
      date: d7,
      created_at: `${d7}T08:00:00.000Z`,
    },
  ];

  // 2 traspasos en el mes actual
  const movements: RawMovement[] = [
    {
      id: "demo-mov-1",
      from_account_id: "demo-acc-popular",
      from_account_name: "Banco Popular",
      to_account_id: "demo-acc-cash",
      to_account_name: "Efectivo",
      amount: 4000,
      to_amount: null,
      tax_amount: 0,
      description: "Retiro en cajero para gastos del día",
      date: d3,
      affects_budget: false,
    },
    {
      id: "demo-mov-2",
      from_account_id: "demo-acc-popular",
      from_account_name: "Banco Popular",
      to_account_id: "demo-acc-usd",
      to_account_name: "Ahorro USD",
      amount: 9000,
      to_amount: 150,
      tax_amount: 13.5,
      description: "Aporte mensual a ahorro en dólares",
      date: d6,
      affects_budget: true,
    },
  ];

  // 4 presupuestos (Supermercado al 85% exacto: 10,200 / 12,000)
  const budgets: RawBudget[] = [
    {
      id: "demo-bud-1",
      category: "Supermercado & Alimentación",
      allocated_amount: 12000,
      color: "bg-amber-500",
    },
    {
      id: "demo-bud-2",
      category: "Restaurantes & Bares",
      allocated_amount: 5500,
      color: "bg-emerald-600",
    },
    {
      id: "demo-bud-3",
      category: "Gasolina & Combustible",
      allocated_amount: 4500,
      color: "bg-sky-600",
    },
    {
      id: "demo-bud-4",
      category: "Servicios Públicos (Luz/Agua/Gas)",
      allocated_amount: 4200,
      color: "bg-zinc-900",
    },
  ];

  // 2 deudas
  const debts: RawDebt[] = [
    {
      id: "demo-debt-1",
      creditor: "Préstamo Vehículo Banreservas",
      type: "Préstamo Vehicular",
      total_amount: 480000,
      remaining_amount: 264000,
      monthly_payment: 12500,
      interest_rate: 12.5,
      due_date: debtDue1,
    },
    {
      id: "demo-debt-2",
      creditor: "Laptop a cuotas sin interés",
      type: "Financiamiento",
      total_amount: 45000,
      remaining_amount: 15000,
      monthly_payment: 3750,
      interest_rate: 0,
      due_date: debtDue2,
    },
  ];

  // 3 recurrentes (alquiler, Netflix, salario)
  const recurring: RawRecurring[] = [
    {
      id: "demo-rec-1",
      kind: "expense",
      description: "Alquiler apartamento",
      category: "Vivienda & Alquiler",
      amount: 22000,
      account_id: "demo-acc-popular",
      account_name: "Banco Popular",
      frequency: "monthly",
      next_date: nextMonth1,
      is_active: true,
    },
    {
      id: "demo-rec-2",
      kind: "expense",
      description: "Netflix Estándar",
      category: "Suscripciones Digitales",
      amount: 690,
      account_id: "demo-acc-visa",
      account_name: "Visa BHD",
      frequency: "monthly",
      next_date: nextMonth20,
      is_active: true,
    },
    {
      id: "demo-rec-3",
      kind: "income",
      description: "Salario quincenal",
      category: "Salario / Nómina Principal",
      amount: 42000,
      account_id: "demo-acc-popular",
      account_name: "Banco Popular",
      frequency: "biweekly",
      next_date: nextMonth15,
      is_active: true,
    },
  ];

  // 2 metas de ahorro
  const goals: RawGoal[] = [
    {
      id: "demo-goal-1",
      name: "Fondo de emergencia",
      target_amount: 150000,
      saved_amount: 92000,
      target_date: goalDate1,
      color: "bg-emerald-600",
    },
    {
      id: "demo-goal-2",
      name: "Viaje a Samaná",
      target_amount: 35000,
      saved_amount: 21000,
      target_date: goalDate2,
      color: "bg-sky-600",
    },
  ];

  // 2 notificaciones (1 borrador de Gmail, 1 alerta de presupuesto)
  const notifications: RawNotification[] = [
    {
      id: "demo-notif-1",
      title: "Consumo detectado en Gmail",
      message: "Se detectó un pago de RD$ 1,290.00 en Farmacia Carol con tu Visa BHD. Revísalo para registrarlo.",
      source: "gmail",
      target_type: "expense",
      draft_data: {
        amount: 1290,
        description: "Farmacia Carol",
        category: "Salud & Farmacia",
        from_account_name: "Visa BHD",
        date: todayStr,
      },
      is_read: false,
      is_processed: false,
      created_at: nowIso,
    },
    {
      id: "demo-notif-2",
      title: "Presupuesto al 85%",
      message: "Llevas RD$ 10,200.00 de RD$ 12,000.00 en Supermercado & Alimentación este mes.",
      source: "budget_alert",
      target_type: "budget",
      draft_data: {
        category: "Supermercado & Alimentación",
      },
      is_read: false,
      is_processed: false,
      created_at: `${d6}T19:05:00.000Z`,
    },
  ];

  // 1 plan guardado en calculadora de quincena
  const samplePlanData: PlanData = {
    version: 1,
    taxRate: 0.0015,
    accounts: [
      {
        id: "demo-acc-popular",
        name: "Banco Popular",
        currency: "DOP",
        realBalance: 68450,
        startBalance: "68450",
        keep: "5000",
      },
      {
        id: "demo-acc-cash",
        name: "Efectivo",
        currency: "DOP",
        realBalance: 6200,
        startBalance: "6200",
        keep: "0",
      },
    ],
    incomes: [
      {
        id: "demo-pi-1",
        label: "Quincena principal",
        amount: "42000",
        accountId: "demo-acc-popular",
      },
    ],
    expenses: [
      {
        id: "demo-pe-1",
        accountId: "demo-acc-popular",
        label: "Cuota vehículo",
        amount: "12500",
        kind: "gasto",
        applyTax: false,
      },
      {
        id: "demo-pe-2",
        accountId: "demo-acc-popular",
        label: "Pago parcial Visa BHD",
        amount: "10000",
        kind: "gasto",
        applyTax: true,
      },
    ],
    transfers: [
      {
        id: "demo-pt-1",
        fromId: "demo-acc-popular",
        toId: "demo-acc-cash",
        mode: "fixed",
        amount: "4000",
        applyTax: false,
      },
    ],
  };

  const plans: RawPlan[] = [
    {
      id: "demo-plan-1",
      name: "Distribución quincena actual",
      summary: {
        total_income: 42000,
        final_total: 94135,
        transferred: 4000,
        taxes: 15,
      },
      data: samplePlanData,
      created_at: `${d1}T09:00:00.000Z`,
      updated_at: `${d1}T09:00:00.000Z`,
    },
  ];

  return {
    seq: 100,
    user: {
      id: "demo-user",
      full_name: "Ana (Demo)",
      email: "demo@fydry.app",
      onboarding_completed: true,
    },
    settings: {
      full_name: "Ana (Demo)",
      email: "demo@fydry.app",
      phone: null,
      city: "Santo Domingo",
      country: "República Dominicana",
      preferred_currency: "DOP",
      language: "es",
      budget_reset_day: 1,
      transfer_tax_rate: 0.0015,
      notifications_enabled: true,
      email_notifications: true,
      budget_alerts: true,
      weekly_digest: false,
      employment_type: "Empleado",
      income_frequency: "Quincenal",
      financial_situation_status: "Organizando ahorros",
      primary_goals: ["Fondo de emergencia", "Controlar gastos"],
    },
    accounts,
    categories: buildCategories(),
    expenses,
    incomes,
    movements,
    budgets,
    debts,
    recurring,
    goals,
    notifications,
    plans,
    merchantRules: [
      {
        id: "demo-rule-1",
        merchant_key: "Supermercado Bravo",
        category: "Supermercado & Alimentación",
        kind: "expense",
        updated_at: `${d2}T18:20:00.000Z`,
      },
      {
        id: "demo-rule-2",
        merchant_key: "Farmacia Carol",
        category: "Salud & Farmacia",
        kind: "expense",
        updated_at: `${d6}T12:00:00.000Z`,
      },
    ],
  };
}

function getStore(): DemoStore {
  if (!store) {
    store = createInitialStore();
  }
  return store;
}

function nextId(prefix: string): string {
  const s = getStore();
  s.seq += 1;
  return `demo-${prefix}-${s.seq}`;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function asRecord(body: unknown): Record<string, unknown> {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return {};
}

function asString(val: unknown, fallback = ""): string {
  return typeof val === "string" ? val : fallback;
}

function asOptionalString(val: unknown): string | null {
  return typeof val === "string" && val.length > 0 ? val : null;
}

function asNumber(val: unknown, fallback = 0): number {
  const n = typeof val === "number" ? val : Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function findAccount(s: DemoStore, id?: string | null, name?: string | null): RawAccount | undefined {
  if (id) {
    const byId = s.accounts.find((a) => a.id === id);
    if (byId) return byId;
  }
  if (name) {
    const lower = name.trim().toLowerCase();
    return s.accounts.find((a) => a.name.trim().toLowerCase() === lower);
  }
  return undefined;
}

function computeInsights(s: DemoStore): InsightsData {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  const daysLeft = Math.max(1, lastDay - now.getDate() + 1);
  const periodStart = isoDate(y, m, 1);
  const periodEnd = isoDate(y, m, lastDay);

  const incomePeriod = s.incomes.reduce((acc, item) => acc + item.amount, 0);
  const expensesPeriod = s.expenses.reduce((acc, item) => acc + item.amount, 0);
  const fixedPending = s.recurring
    .filter((r) => r.is_active && r.kind === "expense" && r.next_date <= periodEnd)
    .reduce((acc, r) => acc + r.amount, 0);
  const goalsMonthlyNeed = Math.round(
    s.goals.reduce((acc, g) => acc + Math.max(0, g.target_amount - g.saved_amount) / 6, 0)
  );
  const availableToSpend = Math.max(0, Math.round(incomePeriod - expensesPeriod - fixedPending));
  const dailyAllowance = Math.max(0, Math.round(availableToSpend / daysLeft));
  const savingsRatio = incomePeriod > 0 ? Math.max(0, (incomePeriod - expensesPeriod) / incomePeriod) : 0;
  const peaceScore = Math.max(35, Math.min(96, Math.round(52 + savingsRatio * 55)));

  const smallThreshold = 1000;
  const smallList = s.expenses.filter((e) => e.amount <= smallThreshold);
  const smallTotal = smallList.reduce((acc, e) => acc + e.amount, 0);

  return {
    currency: s.settings.preferred_currency || "DOP",
    period_start: periodStart,
    period_end: periodEnd,
    days_left: daysLeft,
    income_period: incomePeriod,
    expenses_period: expensesPeriod,
    fixed_pending: fixedPending,
    goals_monthly_need: goalsMonthlyNeed,
    available_to_spend: availableToSpend,
    daily_allowance: dailyAllowance,
    peace_score: peaceScore,
    small_expenses: {
      threshold: smallThreshold,
      count: smallList.length,
      total: smallTotal,
      top: smallList.slice(0, 3).map((e) => ({
        description: e.description,
        count: 1,
        total: e.amount,
      })),
    },
    subscriptions: s.recurring
      .filter((r) => r.kind === "expense" && r.is_active)
      .map((r) => ({
        description: r.description,
        amount: r.amount,
        frequency: r.frequency,
        last_date: periodStart,
        source: "recurring",
      })),
  };
}

function isRestrictedPath(pathname: string): boolean {
  if (pathname.includes("/receipt") || pathname.startsWith("/imports/") || pathname === "/imports") {
    return true;
  }
  return (
    pathname === "/email-sync/connect" ||
    pathname === "/email-sync/scan" ||
    pathname === "/email-sync/scan-now" ||
    pathname === "/email-sync/disconnect" ||
    pathname === "/push/subscribe" ||
    pathname === "/push/unsubscribe" ||
    pathname === "/push/test" ||
    pathname === "/reset" ||
    pathname === "/reset-data"
  );
}

/** Devuelve true solo en cliente cuando la sesión actual está en modo demo. */
export function isDemoMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(DEMO_FLAG_KEY) === "1";
  } catch {
    return false;
  }
}

/** Activa el modo demo en sessionStorage e inicializa el dataset en memoria si está vacío. */
export function enterDemoMode(): void {
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(DEMO_FLAG_KEY, "1");
    } catch {
      // sessionStorage no disponible
    }
  }
  getStore();
}

/** Sale del modo demo, limpia el flag en sessionStorage y descarta los datos en memoria. */
export function exitDemoMode(): void {
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(DEMO_FLAG_KEY);
    } catch {
      // sessionStorage no disponible
    }
  }
  store = null;
}

function approveDemoNotification(
  s: DemoStore,
  notif: RawNotification
): { ok: true; createdId: string; kind: "expense" | "income" } | { ok: false; error: string } {
  if (notif.target_type !== "expense" && notif.target_type !== "income") {
    return { ok: false, error: "Este borrador no es un gasto ni un ingreso." };
  }
  const d = notif.draft_data || {};
  const amount = typeof d.amount === "number" ? d.amount : 0;
  const description = (d.description || "").trim();
  const category = (d.category || "").trim();
  const accName = (
    d.account_name ||
    (notif.target_type === "income" ? d.to_account_name : d.from_account_name) ||
    d.from_account_name ||
    d.to_account_name ||
    ""
  ).trim();
  const acc = findAccount(s, d.account_id ?? null, accName || null);

  if (amount <= 0 || !description || !category || !acc) {
    return { ok: false, error: "El borrador está incompleto o la cuenta no existe." };
  }
  if (notif.target_type === "expense" && acc.type !== "credit_card" && acc.balance < amount) {
    return { ok: false, error: "Fondos insuficientes en la cuenta seleccionada." };
  }

  const now = new Date();
  const txDate = d.date || isoDate(now.getFullYear(), now.getMonth(), now.getDate());
  const created: RawTransaction = {
    id: nextId(notif.target_type === "expense" ? "exp" : "inc"),
    description,
    amount,
    category,
    account_id: acc.id,
    account_name: acc.name,
    date: txDate,
    created_at: now.toISOString(),
  };

  if (notif.target_type === "expense") {
    acc.balance =
      acc.type === "credit_card"
        ? Math.round((acc.balance + amount) * 100) / 100
        : Math.round((acc.balance - amount) * 100) / 100;
    s.expenses.unshift(created);
  } else {
    acc.balance = Math.round((acc.balance + amount) * 100) / 100;
    s.incomes.unshift(created);
  }

  notif.is_processed = true;
  notif.is_read = true;
  return { ok: true, createdId: created.id, kind: notif.target_type };
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
  return isoDate(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

interface RawCardStatement {
  account_id: string;
  account_name: string;
  currency: string;
  current_balance: number;
  last_cutoff_date: string;
  next_cutoff_date: string;
  due_date: string | null;
  grace_days: number | null;
  post_cutoff_charges: number;
  payment_no_interest: number;
}

function computeDemoCardStatements(s: DemoStore): RawCardStatement[] {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const today = now.getDate();

  return s.accounts
    .filter((a) => a.type === "credit_card" && typeof a.cutoff_day === "number" && a.cutoff_day >= 1)
    .map((acc) => {
      const cutoffDay = acc.cutoff_day as number;
      const lastCutoff =
        today >= cutoffDay
          ? monthDayClamped(y, m, cutoffDay)
          : monthDayClamped(y, m - 1, cutoffDay);
      const nextCutoff =
        today >= cutoffDay
          ? monthDayClamped(y, m + 1, cutoffDay)
          : monthDayClamped(y, m, cutoffDay);
      const graceDays = typeof acc.grace_days === "number" ? acc.grace_days : null;
      const dueDate = graceDays !== null ? addDaysIso(lastCutoff, graceDays) : null;

      const postCutoffCharges = s.expenses
        .filter(
          (e) =>
            (e.account_id === acc.id || e.account_name === acc.name) &&
            e.date > lastCutoff
        )
        .reduce((sum, e) => sum + e.amount, 0);

      const postCutoffCredits = s.incomes
        .filter(
          (i) =>
            (i.account_id === acc.id || i.account_name === acc.name) &&
            i.date > lastCutoff
        )
        .reduce((sum, i) => sum + i.amount, 0);

      const netPostCutoff = Math.round((postCutoffCharges - postCutoffCredits) * 100) / 100;
      const paymentNoInterest = Math.max(
        0,
        Math.round((acc.balance - Math.max(0, netPostCutoff)) * 100) / 100
      );

      return {
        account_id: acc.id,
        account_name: acc.name,
        currency: acc.currency || "DOP",
        current_balance: acc.balance,
        last_cutoff_date: lastCutoff,
        next_cutoff_date: nextCutoff,
        due_date: dueDate,
        grace_days: graceDays,
        post_cutoff_charges: Math.max(0, netPostCutoff),
        payment_no_interest: paymentNoInterest,
      };
    });
}

function computeDemoPlanningCalendar(s: DemoStore, year: number, month: number) {
  const monthIndex = month - 1;
  const monthPrefix = `${year}-${pad2(month)}-`;
  const monthStart = isoDate(year, monthIndex, 1);
  const monthEnd = isoDate(year, monthIndex + 1, 0);
  const defaultCurrency = s.settings.preferred_currency || "DOP";

  const events: {
    id: string;
    date: string;
    kind: "card_cutoff" | "card_due" | "recurring_expense" | "recurring_income" | "debt_due";
    direction: "in" | "out" | "info";
    title: string;
    subtitle: string;
    amount: number | null;
    currency: string;
    source_id: string;
  }[] = [];

  const statements = computeDemoCardStatements(s);
  const stmtById = new Map(statements.map((st) => [st.account_id, st]));

  for (const acc of s.accounts) {
    if (acc.type !== "credit_card" || typeof acc.cutoff_day !== "number") continue;
    const cutoff = monthDayClamped(year, monthIndex, acc.cutoff_day);
    events.push({
      id: `card-cutoff-${acc.id}-${cutoff}`,
      date: cutoff,
      kind: "card_cutoff",
      direction: "info",
      title: `Corte ${acc.name}`,
      subtitle: "Cierre de ciclo de tarjeta",
      amount: null,
      currency: acc.currency || defaultCurrency,
      source_id: acc.id,
    });

    if (typeof acc.grace_days === "number") {
      const prevCutoff = monthDayClamped(year, monthIndex - 1, acc.cutoff_day);
      for (const baseCutoff of [prevCutoff, cutoff]) {
        const due = addDaysIso(baseCutoff, acc.grace_days);
        if (due.startsWith(monthPrefix)) {
          const st = stmtById.get(acc.id);
          events.push({
            id: `card-due-${acc.id}-${due}`,
            date: due,
            kind: "card_due",
            direction: "out",
            title: `Pago ${acc.name}`,
            subtitle: "Fecha límite sin intereses",
            amount: st ? st.payment_no_interest : acc.balance,
            currency: acc.currency || defaultCurrency,
            source_id: acc.id,
          });
        }
      }
    }
  }

  const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
  const MAX_STEPS = 400;

  for (const rec of s.recurring) {
    if (!rec.is_active) continue;
    if (!isoDateRe.test(rec.next_date)) continue;
    const dates: string[] = [];
    const anchorDay = Number(rec.next_date.split("-")[2]) || 1;
    const anchorMonth = Number(rec.next_date.split("-")[1]) || 1;

    if (rec.frequency === "monthly") {
      dates.push(monthDayClamped(year, monthIndex, anchorDay));
    } else if (rec.frequency === "yearly") {
      if (anchorMonth === month) dates.push(monthDayClamped(year, monthIndex, anchorDay));
    } else {
      const step = rec.frequency === "weekly" ? 7 : 14;
      let cursor = rec.next_date;
      let steps = 0;
      while (cursor > monthStart && steps < MAX_STEPS) {
        const next = addDaysIso(cursor, -step);
        if (!isoDateRe.test(next) || next >= cursor) break;
        cursor = next;
        steps += 1;
      }
      steps = 0;
      while (cursor <= monthEnd && steps < MAX_STEPS) {
        if (cursor >= monthStart) dates.push(cursor);
        const next = addDaysIso(cursor, step);
        if (!isoDateRe.test(next) || next <= cursor) break;
        cursor = next;
        steps += 1;
      }
    }

    for (const dt of dates) {
      events.push({
        id: `rec-${rec.id}-${dt}`,
        date: dt,
        kind: rec.kind === "income" ? "recurring_income" : "recurring_expense",
        direction: rec.kind === "income" ? "in" : "out",
        title: rec.description,
        subtitle: rec.account_name ? `${rec.category} · ${rec.account_name}` : rec.category,
        amount: rec.amount,
        currency: defaultCurrency,
        source_id: rec.id,
      });
    }
  }

  const unscheduled_debts: {
    id: string;
    creditor: string;
    monthly_payment: number;
    due_date: string;
  }[] = [];

  for (const debt of s.debts) {
    if (debt.remaining_amount <= 0) continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(debt.due_date)) {
      const day = Number(debt.due_date.split("-")[2]) || 1;
      const dt = monthDayClamped(year, monthIndex, day);
      events.push({
        id: `debt-${debt.id}-${dt}`,
        date: dt,
        kind: "debt_due",
        direction: "out",
        title: debt.creditor,
        subtitle: "Cuota mensual de deuda",
        amount: debt.monthly_payment,
        currency: defaultCurrency,
        source_id: debt.id,
      });
    } else {
      unscheduled_debts.push({
        id: debt.id,
        creditor: debt.creditor,
        monthly_payment: debt.monthly_payment,
        due_date: debt.due_date,
      });
    }
  }

  events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));

  const expected_expenses = Math.round(
    events
      .filter((e) => e.direction === "out" && typeof e.amount === "number")
      .reduce((sum, e) => sum + (e.amount || 0), 0) * 100
  ) / 100;
  const expected_incomes = Math.round(
    events
      .filter((e) => e.direction === "in" && typeof e.amount === "number")
      .reduce((sum, e) => sum + (e.amount || 0), 0) * 100
  ) / 100;

  return {
    year,
    month,
    events,
    unscheduled_debts,
    totals: {
      expected_expenses,
      expected_incomes,
      net: Math.round((expected_incomes - expected_expenses) * 100) / 100,
    },
  };
}

/** Resuelve peticiones de la API contra el store en memoria mientras el modo demo está activo. */
export function handleDemoRequest(
  path: string,
  method: string = "GET",
  body?: unknown
): unknown {
  const s = getStore();
  const upper = method.toUpperCase();
  const [rawPathname, queryString = ""] = path.split("?");
  const pathname = rawPathname.startsWith("/") ? rawPathname : `/${rawPathname}`;
  const cleanPath = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  const params = new URLSearchParams(queryString);
  const payload = asRecord(body);

  if (isRestrictedPath(cleanPath)) {
    throw new DemoRequestError(DEMO_RESTRICTED_MESSAGE, 403);
  }

  // Auth & settings
  if (cleanPath === "/auth/me" && upper === "GET") {
    return clone(s.user);
  }
  if (cleanPath === "/auth/complete-onboarding" && upper === "POST") {
    s.user.onboarding_completed = true;
    return { ok: true };
  }
  if (
    cleanPath === "/auth/settings" ||
    cleanPath === "/onboarding/settings" ||
    cleanPath === "/user/settings"
  ) {
    if (upper === "GET") return clone(s.settings);
    if (upper === "PUT" || upper === "PATCH") {
      s.settings = {
        ...s.settings,
        full_name: asString(payload.full_name, s.settings.full_name),
        phone: payload.phone === undefined ? s.settings.phone : asOptionalString(payload.phone),
        city: payload.city === undefined ? s.settings.city : asOptionalString(payload.city),
        country: payload.country === undefined ? s.settings.country : asOptionalString(payload.country),
        preferred_currency: asString(payload.preferred_currency, s.settings.preferred_currency),
        language: asString(payload.language, s.settings.language),
        budget_reset_day:
          payload.budget_reset_day === undefined
            ? s.settings.budget_reset_day
            : asNumber(payload.budget_reset_day, s.settings.budget_reset_day),
        transfer_tax_rate:
          payload.transfer_tax_rate === undefined
            ? s.settings.transfer_tax_rate
            : asNumber(payload.transfer_tax_rate, s.settings.transfer_tax_rate),
        notifications_enabled:
          typeof payload.notifications_enabled === "boolean"
            ? payload.notifications_enabled
            : s.settings.notifications_enabled,
        email_notifications:
          typeof payload.email_notifications === "boolean"
            ? payload.email_notifications
            : s.settings.email_notifications,
        budget_alerts:
          typeof payload.budget_alerts === "boolean"
            ? payload.budget_alerts
            : s.settings.budget_alerts,
        weekly_digest:
          typeof payload.weekly_digest === "boolean"
            ? payload.weekly_digest
            : s.settings.weekly_digest,
      };
      return clone(s.settings);
    }
  }

  // External status / push key
  if (cleanPath === "/email-sync/status" && upper === "GET") {
    return null;
  }
  if (cleanPath === "/push/public-key" && upper === "GET") {
    return { public_key: "" };
  }

  // Insights
  if (cleanPath === "/insights" && upper === "GET") {
    return computeInsights(s);
  }

  // Accounts
  if (cleanPath === "/accounts/card-statements" && upper === "GET") {
    return computeDemoCardStatements(s);
  }
  if (cleanPath === "/planning/calendar" && upper === "GET") {
    const now = new Date();
    const year = Math.max(2000, Math.min(2100, Math.trunc(asNumber(params.get("year"), now.getFullYear()))));
    const month = Math.max(1, Math.min(12, Math.trunc(asNumber(params.get("month"), now.getMonth() + 1))));
    return computeDemoPlanningCalendar(s, year, month);
  }
  if (cleanPath === "/accounts") {
    if (upper === "GET") return clone(s.accounts);
    if (upper === "POST") {
      const created: RawAccount = {
        id: nextId("acc"),
        name: asString(payload.name, "Nueva cuenta"),
        type: (asString(payload.type, "bank") as RawAccount["type"]),
        balance: asNumber(payload.balance, 0),
        currency: asString(payload.currency, "DOP"),
        account_number: asOptionalString(payload.account_number),
        card_number: asOptionalString(payload.card_number),
        cutoff_day: payload.cutoff_day == null ? null : asNumber(payload.cutoff_day, 1),
        grace_days: payload.grace_days == null ? null : asNumber(payload.grace_days, 20),
        overdraft_limit: asNumber(payload.overdraft_limit, 0),
        credit_limit: asNumber(payload.credit_limit, 0),
        min_balance: asNumber(payload.min_balance, 0),
      };
      s.accounts.push(created);
      return clone(created);
    }
  }
  const accountPayMatch = cleanPath.match(/^\/accounts\/([^/]+)\/pay$/);
  if (accountPayMatch && upper === "POST") {
    const card = s.accounts.find((a) => a.id === accountPayMatch[1]);
    if (!card) throw new DemoRequestError("Tarjeta no encontrada.", 404);
    const from = findAccount(s, asOptionalString(payload.from_account_id), null);
    if (!from) throw new DemoRequestError("Cuenta origen no encontrada.", 404);
    const amount = asNumber(payload.amount, 0);
    const taxAmount = asNumber(payload.tax_amount, 0);
    from.balance = Math.round((from.balance - amount - taxAmount) * 100) / 100;
    card.balance = Math.max(0, Math.round((card.balance - amount) * 100) / 100);
    const movement: RawMovement = {
      id: nextId("mov"),
      from_account_id: from.id,
      from_account_name: from.name,
      to_account_id: card.id,
      to_account_name: card.name,
      amount,
      to_amount: null,
      tax_amount: taxAmount,
      description: asString(payload.description, `Pago a ${card.name}`),
      date: asString(payload.date, isoDate(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())),
      affects_budget: false,
    };
    s.movements.unshift(movement);
    return clone(movement);
  }
  const accountMatch = cleanPath.match(/^\/accounts\/([^/]+)$/);
  if (accountMatch) {
    const idx = s.accounts.findIndex((a) => a.id === accountMatch[1]);
    if (idx === -1) throw new DemoRequestError("Cuenta no encontrada.", 404);
    if (upper === "PUT") {
      const prev = s.accounts[idx];
      s.accounts[idx] = {
        ...prev,
        name: payload.name === undefined ? prev.name : asString(payload.name, prev.name),
        type: payload.type === undefined ? prev.type : (asString(payload.type, prev.type) as RawAccount["type"]),
        balance: payload.balance === undefined ? prev.balance : asNumber(payload.balance, prev.balance),
        currency: payload.currency === undefined ? prev.currency : asString(payload.currency, prev.currency),
        account_number: payload.account_number === undefined ? prev.account_number : asOptionalString(payload.account_number),
        card_number: payload.card_number === undefined ? prev.card_number : asOptionalString(payload.card_number),
        cutoff_day: payload.cutoff_day === undefined ? prev.cutoff_day : (payload.cutoff_day === null ? null : asNumber(payload.cutoff_day, 1)),
        grace_days: payload.grace_days === undefined ? prev.grace_days : (payload.grace_days === null ? null : asNumber(payload.grace_days, 20)),
        overdraft_limit: payload.overdraft_limit === undefined ? prev.overdraft_limit : asNumber(payload.overdraft_limit, 0),
        credit_limit: payload.credit_limit === undefined ? prev.credit_limit : asNumber(payload.credit_limit, 0),
        min_balance: payload.min_balance === undefined ? prev.min_balance : asNumber(payload.min_balance, 0),
      };
      return clone(s.accounts[idx]);
    }
    if (upper === "DELETE") {
      s.accounts.splice(idx, 1);
      return { ok: true };
    }
  }

  // Expenses
  if (cleanPath === "/expenses") {
    if (upper === "GET") return clone(s.expenses);
    if (upper === "POST") {
      const acc = findAccount(s, asOptionalString(payload.account_id), asOptionalString(payload.account_name));
      const amount = asNumber(payload.amount, 0);
      if (acc) {
        acc.balance =
          acc.type === "credit_card"
            ? Math.round((acc.balance + amount) * 100) / 100
            : Math.round((acc.balance - amount) * 100) / 100;
      }
      const created: RawTransaction = {
        id: nextId("exp"),
        description: asString(payload.description, "Gasto"),
        amount,
        category: asString(payload.category, SYSTEM_CATEGORY_DEFAULTS.other_expense),
        account_id: acc?.id ?? asOptionalString(payload.account_id),
        account_name: acc?.name ?? asString(payload.account_name, "Efectivo"),
        date: asString(payload.date, isoDate(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())),
        created_at: new Date().toISOString(),
      };
      s.expenses.unshift(created);
      return clone(created);
    }
  }
  const expenseMatch = cleanPath.match(/^\/expenses\/([^/]+)$/);
  if (expenseMatch) {
    const idx = s.expenses.findIndex((e) => e.id === expenseMatch[1]);
    if (idx === -1) throw new DemoRequestError("Gasto no encontrado.", 404);
    if (upper === "PUT") {
      const prev = s.expenses[idx];
      const nextAcc = findAccount(s, asOptionalString(payload.account_id), asOptionalString(payload.account_name));
      s.expenses[idx] = {
        ...prev,
        description: payload.description === undefined ? prev.description : asString(payload.description, prev.description),
        amount: payload.amount === undefined ? prev.amount : asNumber(payload.amount, prev.amount),
        category: payload.category === undefined ? prev.category : asString(payload.category, prev.category),
        account_id: nextAcc ? nextAcc.id : prev.account_id,
        account_name: nextAcc ? nextAcc.name : (payload.account_name === undefined ? prev.account_name : asString(payload.account_name, prev.account_name)),
        date: payload.date === undefined ? prev.date : asString(payload.date, prev.date),
      };
      return clone(s.expenses[idx]);
    }
    if (upper === "DELETE") {
      const [removed] = s.expenses.splice(idx, 1);
      const acc = findAccount(s, removed.account_id, removed.account_name);
      if (acc) {
        acc.balance =
          acc.type === "credit_card"
            ? Math.max(0, Math.round((acc.balance - removed.amount) * 100) / 100)
            : Math.round((acc.balance + removed.amount) * 100) / 100;
      }
      return { ok: true };
    }
  }

  // Incomes
  if (cleanPath === "/incomes") {
    if (upper === "GET") return clone(s.incomes);
    if (upper === "POST") {
      const acc = findAccount(s, asOptionalString(payload.account_id), asOptionalString(payload.account_name));
      const amount = asNumber(payload.amount, 0);
      if (acc) {
        acc.balance = Math.round((acc.balance + amount) * 100) / 100;
      }
      const created: RawTransaction = {
        id: nextId("inc"),
        description: asString(payload.description, "Ingreso"),
        amount,
        category: asString(payload.category, SYSTEM_CATEGORY_DEFAULTS.other_income),
        account_id: acc?.id ?? asOptionalString(payload.account_id),
        account_name: acc?.name ?? asString(payload.account_name, "Banco Popular"),
        date: asString(payload.date, isoDate(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())),
        created_at: new Date().toISOString(),
      };
      s.incomes.unshift(created);
      return clone(created);
    }
  }
  const incomeMatch = cleanPath.match(/^\/incomes\/([^/]+)$/);
  if (incomeMatch) {
    const idx = s.incomes.findIndex((i) => i.id === incomeMatch[1]);
    if (idx === -1) throw new DemoRequestError("Ingreso no encontrado.", 404);
    if (upper === "PUT") {
      const prev = s.incomes[idx];
      const nextAcc = findAccount(s, asOptionalString(payload.account_id), asOptionalString(payload.account_name));
      s.incomes[idx] = {
        ...prev,
        description: payload.description === undefined ? prev.description : asString(payload.description, prev.description),
        amount: payload.amount === undefined ? prev.amount : asNumber(payload.amount, prev.amount),
        category: payload.category === undefined ? prev.category : asString(payload.category, prev.category),
        account_id: nextAcc ? nextAcc.id : prev.account_id,
        account_name: nextAcc ? nextAcc.name : (payload.account_name === undefined ? prev.account_name : asString(payload.account_name, prev.account_name)),
        date: payload.date === undefined ? prev.date : asString(payload.date, prev.date),
      };
      return clone(s.incomes[idx]);
    }
    if (upper === "DELETE") {
      const [removed] = s.incomes.splice(idx, 1);
      const acc = findAccount(s, removed.account_id, removed.account_name);
      if (acc) {
        acc.balance = Math.round((acc.balance - removed.amount) * 100) / 100;
      }
      return { ok: true };
    }
  }

  // Movements
  if (cleanPath === "/movements") {
    if (upper === "GET") return clone(s.movements);
    if (upper === "POST") {
      const from = findAccount(s, asOptionalString(payload.from_account_id), asOptionalString(payload.from_account_name));
      const to = findAccount(s, asOptionalString(payload.to_account_id), asOptionalString(payload.to_account_name));
      const amount = asNumber(payload.amount, 0);
      const toAmount = payload.to_amount == null ? null : asNumber(payload.to_amount, amount);
      const taxAmount = asNumber(payload.tax_amount, 0);
      if (from) from.balance = Math.round((from.balance - amount - taxAmount) * 100) / 100;
      if (to) to.balance = Math.round((to.balance + (toAmount ?? amount)) * 100) / 100;
      const created: RawMovement = {
        id: nextId("mov"),
        from_account_id: from?.id ?? asOptionalString(payload.from_account_id),
        from_account_name: from?.name ?? asString(payload.from_account_name, ""),
        to_account_id: to?.id ?? asOptionalString(payload.to_account_id),
        to_account_name: to?.name ?? asString(payload.to_account_name, ""),
        amount,
        to_amount: toAmount,
        tax_amount: taxAmount,
        description: asString(payload.description, "Transferencia"),
        date: asString(payload.date, isoDate(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())),
        affects_budget: payload.affects_budget !== false,
      };
      s.movements.unshift(created);
      return clone(created);
    }
  }
  const movementMatch = cleanPath.match(/^\/movements\/([^/]+)$/);
  if (movementMatch) {
    const idx = s.movements.findIndex((m) => m.id === movementMatch[1]);
    if (idx === -1) throw new DemoRequestError("Movimiento no encontrado.", 404);
    if (upper === "PUT") {
      const prev = s.movements[idx];
      s.movements[idx] = {
        ...prev,
        amount: payload.amount === undefined ? prev.amount : asNumber(payload.amount, prev.amount),
        to_amount: payload.to_amount === undefined ? prev.to_amount : (payload.to_amount === null ? null : asNumber(payload.to_amount, 0)),
        tax_amount: payload.tax_amount === undefined ? prev.tax_amount : asNumber(payload.tax_amount, 0),
        description: payload.description === undefined ? prev.description : asString(payload.description, prev.description),
        date: payload.date === undefined ? prev.date : asString(payload.date, prev.date),
        affects_budget: payload.affects_budget === undefined ? prev.affects_budget : payload.affects_budget !== false,
      };
      return clone(s.movements[idx]);
    }
    if (upper === "DELETE") {
      const [removed] = s.movements.splice(idx, 1);
      const from = findAccount(s, removed.from_account_id, removed.from_account_name);
      const to = findAccount(s, removed.to_account_id, removed.to_account_name);
      if (from) from.balance = Math.round((from.balance + removed.amount + removed.tax_amount) * 100) / 100;
      if (to) to.balance = Math.round((to.balance - (removed.to_amount ?? removed.amount)) * 100) / 100;
      return { ok: true };
    }
  }

  // Categories
  if (cleanPath === "/categories") {
    if (upper === "GET") return clone(s.categories);
    if (upper === "POST") {
      const kind: CategoryKind = payload.kind === "income" ? "income" : "expense";
      const created: CategoryItem = {
        id: nextId("cat"),
        kind,
        name: asString(payload.name, "Nueva categoría").trim(),
        system_key: null,
      };
      s.categories.push(created);
      return clone(created);
    }
  }
  const categoryMatch = cleanPath.match(/^\/categories\/([^/]+)$/);
  if (categoryMatch) {
    const idx = s.categories.findIndex((c) => c.id === categoryMatch[1]);
    if (idx === -1) throw new DemoRequestError("Categoría no encontrada.", 404);
    if (upper === "PUT") {
      const prev = s.categories[idx];
      const nextName = asString(payload.name, prev.name).trim() || prev.name;
      s.categories[idx] = { ...prev, name: nextName };
      return clone(s.categories[idx]);
    }
    if (upper === "DELETE") {
      const target = s.categories[idx];
      if (target.system_key) {
        throw new DemoRequestError("Las categorías del sistema no se pueden eliminar.", 400);
      }
      const moveToId = params.get("move_to");
      const fallbackName =
        s.categories.find((c) => c.id === moveToId)?.name ??
        (target.kind === "income" ? SYSTEM_CATEGORY_DEFAULTS.other_income : SYSTEM_CATEGORY_DEFAULTS.other_expense);
      s.expenses.forEach((e) => {
        if (e.category === target.name) e.category = fallbackName;
      });
      s.incomes.forEach((i) => {
        if (i.category === target.name) i.category = fallbackName;
      });
      s.categories.splice(idx, 1);
      return { ok: true };
    }
  }

  // Budgets
  if (cleanPath === "/budgets") {
    if (upper === "GET") return clone(s.budgets);
    if (upper === "POST") {
      const created: RawBudget = {
        id: nextId("bud"),
        category: asString(payload.category, SYSTEM_CATEGORY_DEFAULTS.other_expense),
        allocated_amount: asNumber(payload.allocated_amount, 0),
        color: asString(payload.color, "bg-zinc-900"),
      };
      s.budgets.push(created);
      return clone(created);
    }
  }
  const budgetMatch = cleanPath.match(/^\/budgets\/([^/]+)$/);
  if (budgetMatch) {
    const idx = s.budgets.findIndex((b) => b.id === budgetMatch[1]);
    if (idx === -1) throw new DemoRequestError("Presupuesto no encontrado.", 404);
    if (upper === "PUT") {
      const prev = s.budgets[idx];
      s.budgets[idx] = {
        ...prev,
        category: payload.category === undefined ? prev.category : asString(payload.category, prev.category),
        allocated_amount: payload.allocated_amount === undefined ? prev.allocated_amount : asNumber(payload.allocated_amount, prev.allocated_amount),
        color: payload.color === undefined ? prev.color : asString(payload.color, prev.color),
      };
      return clone(s.budgets[idx]);
    }
    if (upper === "DELETE") {
      s.budgets.splice(idx, 1);
      return { ok: true };
    }
  }

  // Debts
  if (cleanPath === "/debts") {
    if (upper === "GET") return clone(s.debts);
    if (upper === "POST") {
      const created: RawDebt = {
        id: nextId("debt"),
        creditor: asString(payload.creditor, "Acreedor"),
        type: asString(payload.type, "Préstamo Personal"),
        total_amount: asNumber(payload.total_amount, 0),
        remaining_amount: asNumber(payload.remaining_amount, asNumber(payload.total_amount, 0)),
        monthly_payment: asNumber(payload.monthly_payment, 0),
        interest_rate: asNumber(payload.interest_rate, 0),
        due_date: asString(payload.due_date, isoDate(new Date().getFullYear(), new Date().getMonth() + 1, 1)),
      };
      s.debts.push(created);
      return clone(created);
    }
  }
  const debtPayMatch = cleanPath.match(/^\/debts\/([^/]+)\/pay$/);
  if (debtPayMatch && upper === "POST") {
    const debt = s.debts.find((d) => d.id === debtPayMatch[1]);
    if (!debt) throw new DemoRequestError("Deuda no encontrada.", 404);
    const amount = asNumber(payload.amount, 0);
    debt.remaining_amount = Math.max(0, Math.round((debt.remaining_amount - amount) * 100) / 100);
    const acc = findAccount(s, asOptionalString(payload.account_id), asOptionalString(payload.account_name));
    if (acc) {
      acc.balance = Math.round((acc.balance - amount) * 100) / 100;
    }
    return clone(debt);
  }
  const debtMatch = cleanPath.match(/^\/debts\/([^/]+)$/);
  if (debtMatch) {
    const idx = s.debts.findIndex((d) => d.id === debtMatch[1]);
    if (idx === -1) throw new DemoRequestError("Deuda no encontrada.", 404);
    if (upper === "PUT") {
      const prev = s.debts[idx];
      s.debts[idx] = {
        ...prev,
        creditor: payload.creditor === undefined ? prev.creditor : asString(payload.creditor, prev.creditor),
        type: payload.type === undefined ? prev.type : asString(payload.type, prev.type),
        total_amount: payload.total_amount === undefined ? prev.total_amount : asNumber(payload.total_amount, prev.total_amount),
        remaining_amount: payload.remaining_amount === undefined ? prev.remaining_amount : asNumber(payload.remaining_amount, prev.remaining_amount),
        monthly_payment: payload.monthly_payment === undefined ? prev.monthly_payment : asNumber(payload.monthly_payment, prev.monthly_payment),
        interest_rate: payload.interest_rate === undefined ? prev.interest_rate : asNumber(payload.interest_rate, prev.interest_rate),
        due_date: payload.due_date === undefined ? prev.due_date : asString(payload.due_date, prev.due_date),
      };
      return clone(s.debts[idx]);
    }
    if (upper === "DELETE") {
      s.debts.splice(idx, 1);
      return { ok: true };
    }
  }

  // Recurring
  if (cleanPath === "/recurring/post-due" && upper === "POST") {
    return { posted: 0, skipped: [] };
  }
  if (cleanPath === "/recurring") {
    if (upper === "GET") return clone(s.recurring);
    if (upper === "POST") {
      const acc = findAccount(s, asOptionalString(payload.account_id), asOptionalString(payload.account_name));
      const created: RawRecurring = {
        id: nextId("rec"),
        kind: payload.kind === "income" ? "income" : "expense",
        description: asString(payload.description, "Recurrente"),
        category: asString(payload.category, SYSTEM_CATEGORY_DEFAULTS.other_expense),
        amount: asNumber(payload.amount, 0),
        account_id: acc?.id ?? asOptionalString(payload.account_id),
        account_name: acc?.name ?? asOptionalString(payload.account_name),
        frequency: (asString(payload.frequency, "monthly") as RawRecurring["frequency"]),
        next_date: asString(payload.next_date, isoDate(new Date().getFullYear(), new Date().getMonth() + 1, 1)),
        is_active: payload.is_active !== false,
      };
      s.recurring.push(created);
      return clone(created);
    }
  }
  const recurringMatch = cleanPath.match(/^\/recurring\/([^/]+)$/);
  if (recurringMatch) {
    const idx = s.recurring.findIndex((r) => r.id === recurringMatch[1]);
    if (idx === -1) throw new DemoRequestError("Recurrente no encontrado.", 404);
    if (upper === "PUT") {
      const prev = s.recurring[idx];
      s.recurring[idx] = {
        ...prev,
        kind: payload.kind === undefined ? prev.kind : (payload.kind === "income" ? "income" : "expense"),
        description: payload.description === undefined ? prev.description : asString(payload.description, prev.description),
        category: payload.category === undefined ? prev.category : asString(payload.category, prev.category),
        amount: payload.amount === undefined ? prev.amount : asNumber(payload.amount, prev.amount),
        account_id: payload.account_id === undefined ? prev.account_id : asOptionalString(payload.account_id),
        account_name: payload.account_name === undefined ? prev.account_name : asOptionalString(payload.account_name),
        frequency: payload.frequency === undefined ? prev.frequency : (asString(payload.frequency, prev.frequency) as RawRecurring["frequency"]),
        next_date: payload.next_date === undefined ? prev.next_date : asString(payload.next_date, prev.next_date),
        is_active: payload.is_active === undefined ? prev.is_active : Boolean(payload.is_active),
      };
      return clone(s.recurring[idx]);
    }
    if (upper === "DELETE") {
      s.recurring.splice(idx, 1);
      return { ok: true };
    }
  }

  // Goals
  if (cleanPath === "/goals") {
    if (upper === "GET") return clone(s.goals);
    if (upper === "POST") {
      const created: RawGoal = {
        id: nextId("goal"),
        name: asString(payload.name, "Nueva meta"),
        target_amount: asNumber(payload.target_amount, 0),
        saved_amount: 0,
        target_date: asOptionalString(payload.target_date),
        color: asString(payload.color, "bg-emerald-600"),
      };
      s.goals.push(created);
      return clone(created);
    }
  }
  const goalContribMatch = cleanPath.match(/^\/goals\/([^/]+)\/contribute$/);
  if (goalContribMatch && upper === "POST") {
    const goal = s.goals.find((g) => g.id === goalContribMatch[1]);
    if (!goal) throw new DemoRequestError("Meta no encontrada.", 404);
    const delta = asNumber(payload.amount, 0);
    goal.saved_amount = Math.max(0, Math.round((goal.saved_amount + delta) * 100) / 100);
    return clone(goal);
  }
  const goalMatch = cleanPath.match(/^\/goals\/([^/]+)$/);
  if (goalMatch) {
    const idx = s.goals.findIndex((g) => g.id === goalMatch[1]);
    if (idx === -1) throw new DemoRequestError("Meta no encontrada.", 404);
    if (upper === "PUT") {
      const prev = s.goals[idx];
      s.goals[idx] = {
        ...prev,
        name: payload.name === undefined ? prev.name : asString(payload.name, prev.name),
        target_amount: payload.target_amount === undefined ? prev.target_amount : asNumber(payload.target_amount, prev.target_amount),
        target_date: payload.target_date === undefined ? prev.target_date : asOptionalString(payload.target_date),
        color: payload.color === undefined ? prev.color : asString(payload.color, prev.color),
      };
      return clone(s.goals[idx]);
    }
    if (upper === "DELETE") {
      s.goals.splice(idx, 1);
      return { ok: true };
    }
  }

  // Planner / Plans
  if (cleanPath === "/planner" || cleanPath === "/plans") {
    if (upper === "GET") {
      return s.plans.map(({ id, name, summary, created_at, updated_at }) =>
        clone({ id, name, summary, created_at, updated_at })
      );
    }
    if (upper === "POST") {
      const nowIso = new Date().toISOString();
      const created: RawPlan = {
        id: nextId("plan"),
        name: asString(payload.name, "Plan guardado"),
        summary: {},
        data: payload.data ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      };
      s.plans.unshift(created);
      return clone({
        id: created.id,
        name: created.name,
        summary: created.summary,
        created_at: created.created_at,
        updated_at: created.updated_at,
      });
    }
  }
  const planMatch = cleanPath.match(/^\/(?:planner|plans)\/([^/]+)$/);
  if (planMatch) {
    const idx = s.plans.findIndex((p) => p.id === planMatch[1]);
    if (idx === -1) throw new DemoRequestError("Plan no encontrado.", 404);
    if (upper === "GET") return clone(s.plans[idx]);
    if (upper === "PUT") {
      const prev = s.plans[idx];
      s.plans[idx] = {
        ...prev,
        name: payload.name === undefined ? prev.name : asString(payload.name, prev.name),
        data: payload.data === undefined ? prev.data : payload.data,
        updated_at: new Date().toISOString(),
      };
      const updated = s.plans[idx];
      return clone({
        id: updated.id,
        name: updated.name,
        summary: updated.summary,
        created_at: updated.created_at,
        updated_at: updated.updated_at,
      });
    }
    if (upper === "DELETE") {
      s.plans.splice(idx, 1);
      return { ok: true };
    }
  }

  // Notifications
  if (cleanPath === "/notifications" && upper === "GET") {
    return clone(s.notifications);
  }
  if (cleanPath === "/notifications/check-alerts" && upper === "POST") {
    return clone(s.notifications);
  }
  if (cleanPath === "/notifications/clear" && upper === "POST") {
    const cleared = s.notifications.length;
    s.notifications = [];
    return { cleared };
  }
  const notifReadMatch = cleanPath.match(/^\/notifications\/([^/]+)\/read$/);
  if (notifReadMatch && upper === "PUT") {
    const notif = s.notifications.find((n) => n.id === notifReadMatch[1]);
    if (notif) notif.is_read = true;
    return { ok: true };
  }
  const notifProcessMatch = cleanPath.match(/^\/notifications\/([^/]+)\/process$/);
  if (notifProcessMatch && upper === "PUT") {
    const notif = s.notifications.find((n) => n.id === notifProcessMatch[1]);
    if (notif) {
      notif.is_processed = true;
      notif.is_read = true;
    }
    return { ok: true };
  }
  const notifDeleteMatch = cleanPath.match(/^\/notifications\/([^/]+)$/);
  if (notifDeleteMatch && upper === "DELETE") {
    s.notifications = s.notifications.filter((n) => n.id !== notifDeleteMatch[1]);
    return { ok: true };
  }
  const notifApproveMatch = cleanPath.match(/^\/notifications\/([^/]+)\/approve$/);
  if (notifApproveMatch && upper === "POST") {
    const notif = s.notifications.find((n) => n.id === notifApproveMatch[1]);
    if (!notif || notif.is_processed) {
      throw new DemoRequestError("Notificación no encontrada o ya procesada.", 404);
    }
    const result = approveDemoNotification(s, notif);
    if (!result.ok) {
      throw new DemoRequestError(result.error, 400);
    }
    return {
      status: "approved",
      notification: clone(notif),
      created_id: result.createdId,
      kind: result.kind,
    };
  }
  if (cleanPath === "/notifications/approve-all" && upper === "POST") {
    let approved = 0;
    let skipped = 0;
    const approvedIds: string[] = [];
    for (const notif of s.notifications) {
      if (notif.is_processed || notif.source !== "gmail") continue;
      const result = approveDemoNotification(s, notif);
      if (result.ok) {
        approved += 1;
        approvedIds.push(notif.id);
      } else {
        skipped += 1;
      }
    }
    return { approved, skipped, approved_ids: approvedIds };
  }

  // Global search
  if (cleanPath === "/search" && upper === "GET") {
    const q = (params.get("q") || "").trim();
    const limit = Math.max(1, Math.min(50, asNumber(params.get("limit"), 20)));
    if (!q) return { results: [] };
    const lower = q.toLowerCase();
    const isIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(q);
    const numericCandidate = Number(q.replace(/,/g, ""));
    const isNumeric = !isIsoDate && q !== "" && Number.isFinite(numericCandidate);

    const matches = (fields: (string | null | undefined)[], amount: number, date: string): boolean => {
      if (isIsoDate && date === q) return true;
      if (isNumeric && Math.abs(amount - numericCandidate) < 0.005) return true;
      return fields.some((f) => typeof f === "string" && f.toLowerCase().includes(lower));
    };

    const results: {
      id: string;
      kind: "expense" | "income" | "movement";
      title: string;
      subtitle: string;
      amount: number;
      date: string;
      category: string | null;
      account_name: string | null;
    }[] = [];

    for (const e of s.expenses) {
      if (matches([e.description, e.category, e.account_name], e.amount, e.date)) {
        results.push({
          id: e.id,
          kind: "expense",
          title: e.description,
          subtitle: `${e.category} · ${e.account_name}`,
          amount: e.amount,
          date: e.date,
          category: e.category,
          account_name: e.account_name,
        });
      }
    }
    for (const i of s.incomes) {
      if (matches([i.description, i.category, i.account_name], i.amount, i.date)) {
        results.push({
          id: i.id,
          kind: "income",
          title: i.description,
          subtitle: `${i.category} · ${i.account_name}`,
          amount: i.amount,
          date: i.date,
          category: i.category,
          account_name: i.account_name,
        });
      }
    }
    for (const m of s.movements) {
      if (matches([m.description, m.from_account_name, m.to_account_name], m.amount, m.date)) {
        results.push({
          id: m.id,
          kind: "movement",
          title: m.description,
          subtitle: `${m.from_account_name} → ${m.to_account_name}`,
          amount: m.amount,
          date: m.date,
          category: null,
          account_name: m.from_account_name,
        });
      }
    }

    results.sort((a, b) => b.date.localeCompare(a.date));
    return { results: results.slice(0, limit) };
  }

  // Merchant rules
  if (cleanPath === "/merchant-rules" && upper === "GET") {
    return clone(s.merchantRules);
  }
  const ruleMatch = cleanPath.match(/^\/merchant-rules\/([^/]+)$/);
  if (ruleMatch && upper === "DELETE") {
    const idx = s.merchantRules.findIndex((r) => r.id === ruleMatch[1]);
    if (idx === -1) throw new DemoRequestError("Regla no encontrada.", 404);
    s.merchantRules.splice(idx, 1);
    return { status: "success", message: "Regla eliminada." };
  }

  throw new DemoRequestError(DEMO_RESTRICTED_MESSAGE, 403);
}
