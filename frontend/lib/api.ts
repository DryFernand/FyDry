import {
  AccountItem,
  TransactionItem,
  MovementItem,
  BudgetItem,
  DebtItem,
  NotificationItem,
  EmailIntegrationData,
  RecurringItem,
  GoalItem,
  InsightsData,
} from "@/components/dashboard/types";
import { apiErrorMessage } from "@/lib/money";
import type { CategoryItem } from "@/lib/categories";
import { DemoRequestError, exitDemoMode, handleDemoRequest, isDemoMode } from "@/lib/demo";
import {
  enqueue,
  flushQueue,
  isNetworkError,
  isOfflineId,
  offlineId,
  patchQueued,
  readQueue,
  removeQueued,
  type QueueKind,
  type QueuedItem,
} from "@/lib/offlineQueue";

const PUBLIC_AUTH_PATHS = new Set([
  "/auth/login",
  "/auth/register",
  "/auth/verify-email-otp",
  "/auth/resend-otp",
  "/auth/forgot-password",
  "/auth/verify-reset-otp",
  "/auth/reset-password",
  "/auth/google",
  "/auth/github",
  "/onboarding/status",
]);

export const getApiBase = () => {
  if (typeof window !== "undefined") {
    return process.env.NEXT_PUBLIC_API_URL || "https://fydry-api-dary.vercel.app/api/v1";
  }
  return "https://fydry-api-dary.vercel.app/api/v1";
};

export async function apiRequest(endpoint: string, options: RequestInit = {}) {
  const rawPath = (endpoint.startsWith("/") ? endpoint : `/${endpoint}`).split("?")[0];
  const normalizedPath = rawPath.length > 1 && rawPath.endsWith("/") ? rawPath.slice(0, -1) : rawPath;
  if (PUBLIC_AUTH_PATHS.has(normalizedPath)) {
    if (isDemoMode()) exitDemoMode();
  } else if (isDemoMode()) {
    try {
      let parsedBody: unknown = options.body;
      if (typeof options.body === "string" && options.body.length > 0) {
        try {
          parsedBody = JSON.parse(options.body);
        } catch {
          parsedBody = options.body;
        }
      }
      const data = handleDemoRequest(endpoint, options.method || "GET", parsedBody);
      return { ok: true, status: 200, data, error: null };
    } catch (err) {
      const status = err instanceof DemoRequestError || err instanceof ApiError ? err.status : 403;
      const error = err instanceof Error ? err.message : "Acción no disponible en modo demo.";
      return { ok: false, status, data: null, error };
    }
  }

  const url = `${getApiBase()}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
  const defaultHeaders: Record<string, string> = {
    "Content-Type": "application/json",
  };

  const res = await fetch(url, {
    ...options,
    headers: {
      ...defaultHeaders,
      ...options.headers,
    },
  });

  const isJson = res.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await res.json() : null;

  return {
    ok: res.ok,
    status: res.status,
    data: res.ok ? data : null,
    error: !res.ok ? apiErrorMessage(data, res.status) : null,
  };
}

const getAuthHeaders = () => {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("fydry_access_token") || localStorage.getItem("fydry_token");
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }
  return headers;
};

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** Petición autenticada que LANZA ApiError con el mensaje del backend si falla. Nunca simula éxito. */
async function send<T = any>(path: string, method: string = "GET", body?: unknown): Promise<T> {
  if (isDemoMode()) {
    try {
      return handleDemoRequest(path, method, body) as T;
    } catch (err) {
      if (err instanceof ApiError) throw err;
      const status = err instanceof DemoRequestError ? err.status : 403;
      const message = err instanceof Error ? err.message : "Acción no disponible en modo demo.";
      throw new ApiError(message, status);
    }
  }

  const res = await fetch(`${getApiBase()}${path}`, {
    method,
    headers: getAuthHeaders(),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(apiErrorMessage(data, res.status), res.status);
  return data as T;
}

/** Momento de la última lectura exitosa del servidor (la franja sin conexión muestra "datos de hace X"). */
export const LAST_ONLINE_KEY = "fydry_last_online";

/** Lectura con caché local de respaldo solo si la red falla (modo sin conexión). */
async function readCached<T>(path: string, cacheKey: string | null, map: (d: any) => T): Promise<T[]> {
  const demo = isDemoMode();
  try {
    const data = await send<any[]>(path);
    const items = data.map(map);
    if (!demo && cacheKey && typeof window !== "undefined") {
      localStorage.setItem(cacheKey, JSON.stringify(items));
      localStorage.setItem(LAST_ONLINE_KEY, String(Date.now()));
    }
    return items;
  } catch (err) {
    console.warn(`No se pudo cargar ${path}:`, err);
  }
  if (!demo && cacheKey && typeof window !== "undefined") {
    const cached = localStorage.getItem(cacheKey);
    if (cached) return JSON.parse(cached);
  }
  return [];
}

// ==========================================
// MAPPERS (backend snake_case -> UI)
// ==========================================
const toAccount = (d: any): AccountItem => ({
  id: d.id,
  name: d.name,
  type: d.type,
  balance: d.balance,
  currency: d.currency || "DOP",
  accountNumber: d.account_number,
  cardNumber: d.card_number,
  cutoffDay: d.cutoff_day,
  graceDays: d.grace_days,
  overdraftLimit: d.overdraft_limit,
  creditLimit: d.credit_limit,
  minBalance: d.min_balance,
});

const toTransaction = (type: "expense" | "income") => (d: any): TransactionItem => ({
  id: d.id,
  description: d.description,
  amount: d.amount,
  type,
  category: d.category,
  account: d.account_name,
  accountId: d.account_id ?? undefined,
  date: d.date,
  createdAt: d.created_at,
  ...(type === "expense" ? { receiptPath: d.receipt_path ?? null } : {}),
});

const toMovement = (d: any): MovementItem => ({
  id: d.id,
  fromAccount: d.from_account_name,
  fromAccountId: d.from_account_id,
  toAccount: d.to_account_name,
  toAccountId: d.to_account_id,
  amount: d.amount,
  toAmount: d.to_amount ?? undefined,
  taxAmount: d.tax_amount || 0,
  taxExpenseId: d.tax_expense_id,
  description: d.description,
  date: d.date,
  affectsBudget: d.affects_budget !== false,
});

const toBudget = (d: any): BudgetItem => ({
  id: d.id,
  category: d.category,
  allocated: d.allocated_amount,
  spent: 0,
  color: d.color || "bg-zinc-900",
});

const toDebt = (d: any): DebtItem => ({
  id: d.id,
  creditor: d.creditor,
  type: d.type,
  totalAmount: d.total_amount,
  remainingAmount: d.remaining_amount,
  monthlyPayment: d.monthly_payment,
  interestRate: d.interest_rate,
  dueDate: d.due_date,
});

const toNotification = (d: any): NotificationItem => ({
  id: d.id,
  title: d.title,
  message: d.message,
  source: d.source,
  targetType: d.target_type,
  draftData: d.draft_data || {},
  isRead: d.is_read,
  isProcessed: d.is_processed,
  createdAt: d.created_at,
});

const toEmailIntegration = (d: any): EmailIntegrationData => ({
  id: d.id,
  provider: d.provider,
  email: d.email,
  isActive: d.is_active,
  lastSyncedAt: d.last_synced_at,
  lastError: d.last_error ?? undefined,
});

const toRecurring = (d: any): RecurringItem => ({
  id: d.id,
  kind: d.kind,
  description: d.description,
  category: d.category,
  amount: d.amount,
  account: d.account_name || "",
  accountId: d.account_id || undefined,
  frequency: d.frequency,
  nextDate: d.next_date,
  isActive: d.is_active,
});

const toGoal = (d: any): GoalItem => ({
  id: d.id,
  name: d.name,
  targetAmount: d.target_amount,
  savedAmount: d.saved_amount,
  targetDate: d.target_date || undefined,
  color: d.color,
});

// ==========================================
// ACCOUNTS API
// ==========================================
export async function fetchAccountsApi(): Promise<AccountItem[]> {
  return readCached("/accounts", "fydry_accounts", toAccount);
}

const accountPayload = (account: Partial<AccountItem>) => ({
  name: account.name,
  type: account.type,
  balance: account.balance,
  currency: account.currency,
  account_number: account.accountNumber || null,
  card_number: account.cardNumber || null,
  cutoff_day: account.cutoffDay || null,
  grace_days: account.graceDays ?? null,
  overdraft_limit: account.overdraftLimit ?? 0,
  credit_limit: account.creditLimit ?? 0,
  min_balance: account.minBalance ?? 0,
});

export async function createAccountApi(account: Omit<AccountItem, "id">): Promise<AccountItem> {
  return toAccount(await send("/accounts", "POST", { ...accountPayload(account), currency: account.currency || "DOP" }));
}

export async function updateAccountApi(id: string, account: Partial<AccountItem>): Promise<void> {
  await send(`/accounts/${id}`, "PUT", accountPayload(account));
}

export async function deleteAccountApi(id: string): Promise<void> {
  await send(`/accounts/${id}`, "DELETE");
}

/** Paga una tarjeta de crédito desde una cuenta propia (única forma de reducir su consumo). */
export async function payCreditCardApi(
  cardId: string,
  payment: { fromAccountId: string; amount: number; taxAmount?: number; date?: string; description?: string }
): Promise<MovementItem> {
  return toMovement(await send(`/accounts/${cardId}/pay`, "POST", {
    from_account_id: payment.fromAccountId,
    amount: payment.amount,
    tax_amount: payment.taxAmount || 0,
    date: payment.date,
    description: payment.description,
  }));
}

// ==========================================
// EXPENSES & INCOMES API
// ==========================================
const transactionPayload = (tx: Partial<TransactionItem>) => ({
  description: tx.description,
  amount: tx.amount,
  category: tx.category,
  account_id: tx.accountId,
  account_name: tx.account,
  date: tx.date,
});

// ==========================================
// SIN CONEXIÓN: crear se encola si no hay red; editar/borrar lo aún no enviado toca solo la cola
// ==========================================
const syncFields = (q: QueuedItem) => ({
  id: offlineId(q.clientId),
  createdAt: q.queuedAt,
  syncStatus: q.error ? ("failed" as const) : ("pending" as const),
  syncError: q.error,
});

/** Registros aún no enviados de un tipo, con la misma forma que los que vienen del backend. */
function queuedAs<T>(kind: QueueKind, map: (d: Record<string, unknown>) => T): T[] {
  if (isDemoMode()) return [];
  return readQueue()
    .filter((q) => q.kind === kind)
    .reverse()
    .map((q) => ({ ...map(q.body), ...syncFields(q) }));
}

// randomUUID solo existe en https/localhost; al probar desde el teléfono por la IP local se usa el respaldo
const newClientId = () =>
  typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36)).join("")}`;

async function createOrQueue<T>(
  kind: QueueKind,
  path: string,
  body: Record<string, unknown>,
  map: (d: Record<string, unknown>) => T
): Promise<T> {
  if (isDemoMode()) return map(await send<Record<string, unknown>>(path, "POST", body));
  const payload = { ...body, client_id: newClientId() };
  if (navigator.onLine !== false) {
    try {
      return map(await send<Record<string, unknown>>(path, "POST", payload));
    } catch (err) {
      if (!isNetworkError(err)) throw err; // rechazo real del backend: se muestra como siempre
    }
  }
  const item: QueuedItem = { clientId: payload.client_id, kind, path, body: payload, queuedAt: new Date().toISOString() };
  enqueue(item);
  return { ...map(payload), ...syncFields(item) };
}

/** Envía lo registrado sin conexión. Devuelve cuántos se enviaron y cuántos rechazó el servidor. */
export async function syncOfflineQueueApi(): Promise<{ sent: number; rejected: number }> {
  if (isDemoMode()) return { sent: 0, rejected: 0 };
  return flushQueue(async (item) => {
    try {
      await send(item.path, "POST", item.body);
      return { outcome: "sent" };
    } catch (err) {
      // Sesión vencida, servidor caído o sin red: se reintenta más tarde sin marcarlo como fallido
      if (!(err instanceof ApiError) || err.status === 401 || err.status === 408 || err.status === 429 || err.status >= 500) {
        return { outcome: "retry-later" };
      }
      return { outcome: "rejected", message: err.message };
    }
  });
}

export async function fetchExpensesApi(): Promise<TransactionItem[]> {
  const map = toTransaction("expense");
  return [...queuedAs("expense", map), ...(await readCached("/expenses", "fydry_expenses", map))];
}

export async function createExpenseApi(exp: Omit<TransactionItem, "id" | "type">): Promise<TransactionItem> {
  return createOrQueue("expense", "/expenses", transactionPayload(exp), toTransaction("expense"));
}

export async function updateExpenseApi(id: string, exp: Partial<TransactionItem>): Promise<void> {
  if (isOfflineId(id)) return patchQueued(id, transactionPayload(exp));
  await send(`/expenses/${id}`, "PUT", transactionPayload(exp));
}

export async function deleteExpenseApi(id: string): Promise<void> {
  if (isOfflineId(id)) return removeQueued(id);
  await send(`/expenses/${id}`, "DELETE");
}

export async function fetchIncomesApi(): Promise<TransactionItem[]> {
  const map = toTransaction("income");
  return [...queuedAs("income", map), ...(await readCached("/incomes", "fydry_incomes", map))];
}

export async function createIncomeApi(inc: Omit<TransactionItem, "id" | "type">): Promise<TransactionItem> {
  return createOrQueue("income", "/incomes", transactionPayload(inc), toTransaction("income"));
}

export async function updateIncomeApi(id: string, inc: Partial<TransactionItem>): Promise<void> {
  if (isOfflineId(id)) return patchQueued(id, transactionPayload(inc));
  await send(`/incomes/${id}`, "PUT", transactionPayload(inc));
}

export async function deleteIncomeApi(id: string): Promise<void> {
  if (isOfflineId(id)) return removeQueued(id);
  await send(`/incomes/${id}`, "DELETE");
}

// ==========================================
// MOVEMENTS API (Transferencias entre Cuentas)
// ==========================================
const movementPayload = (mov: Partial<MovementItem>) => ({
  from_account_id: mov.fromAccountId || null,
  from_account_name: mov.fromAccount,
  to_account_id: mov.toAccountId || null,
  to_account_name: mov.toAccount,
  amount: mov.amount,
  to_amount: mov.toAmount ?? null,
  tax_amount: mov.taxAmount || 0,
  description: mov.description,
  date: mov.date,
  affects_budget: mov.affectsBudget,
});

export async function fetchMovementsApi(): Promise<MovementItem[]> {
  return [...queuedAs("movement", toMovement), ...(await readCached("/movements", "fydry_movements", toMovement))];
}

export async function createMovementApi(mov: Omit<MovementItem, "id">): Promise<MovementItem> {
  return createOrQueue("movement", "/movements", movementPayload(mov), toMovement);
}

export const createTransferApi = createMovementApi;

export async function updateMovementApi(id: string, mov: Partial<MovementItem>): Promise<void> {
  if (isOfflineId(id)) return patchQueued(id, movementPayload(mov));
  await send(`/movements/${id}`, "PUT", movementPayload(mov));
}

export async function deleteMovementApi(id: string): Promise<void> {
  if (isOfflineId(id)) return removeQueued(id);
  await send(`/movements/${id}`, "DELETE");
}

// ==========================================
// CATEGORIES API (personalizables por usuario)
// ==========================================
export async function fetchCategoriesApi(): Promise<CategoryItem[]> {
  return readCached("/categories", "fydry_categories", (d): CategoryItem => d);
}

export async function createCategoryApi(kind: CategoryItem["kind"], name: string): Promise<CategoryItem> {
  return send("/categories", "POST", { kind, name });
}

/** Renombra la categoría y todos sus gastos, ingresos, presupuestos y recurrentes. */
export async function renameCategoryApi(id: string, name: string): Promise<CategoryItem> {
  return send(`/categories/${id}`, "PUT", { name });
}

/** Elimina la categoría moviendo lo que tenía a `moveToId` (o a "Otros" si no se indica). */
export async function deleteCategoryApi(id: string, moveToId?: string): Promise<void> {
  await send(`/categories/${id}${moveToId ? `?move_to=${encodeURIComponent(moveToId)}` : ""}`, "DELETE");
}

// ==========================================
// TRANSACTIONS COMPATIBILITY BRIDGE
// ==========================================
const byNewest = (a: TransactionItem, b: TransactionItem) =>
  (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || "");

export async function fetchTransactionsApi(type?: "expense" | "income"): Promise<TransactionItem[]> {
  if (type === "expense") {
    return fetchExpensesApi();
  }
  if (type === "income") {
    return fetchIncomesApi();
  }
  const [exp, inc] = await Promise.all([fetchExpensesApi(), fetchIncomesApi()]);
  return [...exp, ...inc].sort(byNewest);
}

export async function createTransactionApi(tx: Omit<TransactionItem, "id">): Promise<TransactionItem> {
  const { type, ...rest } = tx;
  return type === "expense" ? createExpenseApi(rest) : createIncomeApi(rest);
}

export async function deleteTransactionApi(id: string, type?: "expense" | "income"): Promise<void> {
  if (type === "expense") {
    return deleteExpenseApi(id);
  } else if (type === "income") {
    return deleteIncomeApi(id);
  }
  // Sin tipo: intenta gasto y, si no existe, ingreso
  try {
    await deleteExpenseApi(id);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      await deleteIncomeApi(id);
    } else {
      throw err;
    }
  }
}

// ==========================================
// BUDGETS API
// ==========================================
export async function fetchBudgetsApi(): Promise<BudgetItem[]> {
  return readCached("/budgets", "fydry_budgets", toBudget);
}

export async function createBudgetApi(b: Omit<BudgetItem, "id" | "spent">): Promise<BudgetItem> {
  return toBudget(await send("/budgets", "POST", {
    category: b.category,
    allocated_amount: b.allocated,
    color: b.color || "bg-zinc-900",
  }));
}

export async function updateBudgetApi(id: string, b: Partial<BudgetItem>): Promise<void> {
  await send(`/budgets/${id}`, "PUT", {
    category: b.category,
    allocated_amount: b.allocated,
    color: b.color,
  });
}

export async function deleteBudgetApi(id: string): Promise<void> {
  await send(`/budgets/${id}`, "DELETE");
}

// ==========================================
// DEBTS API
// ==========================================
const debtPayload = (d: Partial<DebtItem>) => ({
  creditor: d.creditor,
  type: d.type,
  total_amount: d.totalAmount,
  remaining_amount: d.remainingAmount,
  monthly_payment: d.monthlyPayment,
  interest_rate: d.interestRate,
  due_date: d.dueDate,
});

export async function fetchDebtsApi(): Promise<DebtItem[]> {
  return readCached("/debts", "fydry_debts", toDebt);
}

export async function createDebtApi(d: Omit<DebtItem, "id">): Promise<DebtItem> {
  return toDebt(await send("/debts", "POST", debtPayload(d)));
}

export async function updateDebtApi(id: string, d: Partial<DebtItem>): Promise<void> {
  await send(`/debts/${id}`, "PUT", debtPayload(d));
}

export async function deleteDebtApi(id: string): Promise<void> {
  await send(`/debts/${id}`, "DELETE");
}

export async function payDebtApi(
  id: string,
  payload: {
    amount: number;
    account_id?: string;
    account_name?: string;
    date?: string;
    description?: string;
  }
): Promise<DebtItem> {
  return toDebt(await send(`/debts/${id}/pay`, "POST", payload));
}

// ==========================================
// RECURRING, GOALS & INSIGHTS API
// ==========================================
const recurringPayload = (r: Partial<RecurringItem>) => ({
  kind: r.kind,
  description: r.description,
  category: r.category,
  amount: r.amount,
  account_id: r.accountId || null,
  account_name: r.account || null,
  frequency: r.frequency,
  next_date: r.nextDate,
  is_active: r.isActive,
});

export async function fetchRecurringApi(): Promise<RecurringItem[]> {
  return readCached("/recurring", null, toRecurring);
}

export async function createRecurringApi(r: Omit<RecurringItem, "id" | "isActive">): Promise<RecurringItem> {
  return toRecurring(await send("/recurring", "POST", recurringPayload({ ...r, isActive: true })));
}

export async function updateRecurringApi(id: string, r: Partial<RecurringItem>): Promise<RecurringItem> {
  return toRecurring(await send(`/recurring/${id}`, "PUT", recurringPayload(r)));
}

export async function deleteRecurringApi(id: string): Promise<void> {
  await send(`/recurring/${id}`, "DELETE");
}

/** Asienta las recurrentes vencidas. Devuelve cuántos movimientos se registraron. */
export async function postDueRecurringApi(): Promise<{ posted: number; skipped: string[] }> {
  return send("/recurring/post-due", "POST");
}

export async function fetchGoalsApi(): Promise<GoalItem[]> {
  return readCached("/goals", null, toGoal);
}

export async function createGoalApi(g: Omit<GoalItem, "id" | "savedAmount">): Promise<GoalItem> {
  return toGoal(await send("/goals", "POST", {
    name: g.name,
    target_amount: g.targetAmount,
    target_date: g.targetDate || null,
    color: g.color,
  }));
}

export async function updateGoalApi(id: string, g: Partial<GoalItem>): Promise<GoalItem> {
  return toGoal(await send(`/goals/${id}`, "PUT", {
    name: g.name,
    target_amount: g.targetAmount,
    target_date: g.targetDate || null,
    color: g.color,
  }));
}

/** amount > 0 aporta, < 0 retira. */
export async function contributeGoalApi(id: string, amount: number): Promise<GoalItem> {
  return toGoal(await send(`/goals/${id}/contribute`, "POST", { amount }));
}

export async function deleteGoalApi(id: string): Promise<void> {
  await send(`/goals/${id}`, "DELETE");
}

// ==========================================
// CALCULADORA DE QUINCENA (historial; no toca datos financieros)
// ==========================================
export interface PlannerSummaryItem {
  id: string;
  name: string;
  summary: { total_income?: number; final_total?: number; transferred?: number; taxes?: number };
  createdAt: string;
  updatedAt: string;
}

const toPlanSummary = (d: any): PlannerSummaryItem => ({
  id: d.id,
  name: d.name,
  summary: d.summary || {},
  createdAt: d.created_at,
  updatedAt: d.updated_at,
});

export async function fetchPlansApi(): Promise<PlannerSummaryItem[]> {
  return (await send<any[]>("/planner")).map(toPlanSummary);
}

export async function fetchPlanApi(id: string): Promise<PlannerSummaryItem & { data: unknown }> {
  const d = await send(`/planner/${id}`);
  return { ...toPlanSummary(d), data: d.data };
}

export async function savePlanApi(name: string, data: unknown, id?: string): Promise<PlannerSummaryItem> {
  return toPlanSummary(await send(id ? `/planner/${id}` : "/planner", id ? "PUT" : "POST", { name, data }));
}

export async function deletePlanApi(id: string): Promise<void> {
  await send(`/planner/${id}`, "DELETE");
}

export async function fetchInsightsApi(): Promise<InsightsData | null> {
  try {
    return await send<InsightsData>("/insights");
  } catch (err) {
    console.warn("No se pudieron cargar los indicadores:", err);
    return null;
  }
}

// ==========================================
// COMPLETE ONBOARDING API
// ==========================================
export async function completeOnboardingApi(): Promise<void> {
  try {
    await send("/auth/complete-onboarding", "POST");
  } catch (err) {
    console.warn("Error marking onboarding as completed:", err);
  }
}

// ==========================================
// USER SETTINGS & PREFERENCES API
// ==========================================
export interface UserSettingsData {
  full_name: string;
  email: string;
  phone?: string | null;
  city?: string | null;
  country?: string | null;
  preferred_currency: string;
  language: string;
  budget_reset_day?: number;
  /** Impuesto DGII a transferencias como fracción (0.0015 = 0.15%) */
  transfer_tax_rate?: number;
  notifications_enabled: boolean;
  email_notifications: boolean;
  budget_alerts: boolean;
  weekly_digest: boolean;
  /** Perfil del onboarding (solo lectura) */
  employment_type?: string | null;
  income_frequency?: string | null;
  financial_situation_status?: string | null;
  primary_goals?: string[];
}

export async function fetchUserSettingsApi(): Promise<UserSettingsData | null> {
  const demo = isDemoMode();
  try {
    const data = await send<UserSettingsData>("/auth/settings");
    if (!demo && typeof window !== "undefined") {
      localStorage.setItem("fydry_user_settings", JSON.stringify(data));
    }
    return data;
  } catch (err) {
    console.warn("Backend unavailable, using cached settings:", err);
  }

  if (!demo && typeof window !== "undefined") {
    const cached = localStorage.getItem("fydry_user_settings");
    if (cached) return JSON.parse(cached);
  }
  return null;
}

export async function updateUserSettingsApi(settings: Partial<UserSettingsData>): Promise<UserSettingsData | null> {
  const demo = isDemoMode();
  try {
    const data = await send<UserSettingsData>("/auth/settings", "PUT", settings);
    if (typeof window !== "undefined") {
      if (!demo) {
        localStorage.setItem("fydry_user_settings", JSON.stringify(data));
      }
      window.dispatchEvent(new Event("fydry_storage_updated"));
    }
    return data;
  } catch (err) {
    console.warn("Error updating user settings on backend:", err);
  }
  return null;
}

export async function resetUserDataApi(): Promise<boolean> {
  if (isDemoMode()) return false;
  try {
    await send("/reset-data", "POST");
    if (typeof window !== "undefined") {
      for (const key of ["fydry_accounts", "fydry_expenses", "fydry_incomes", "fydry_movements", "fydry_budgets", "fydry_debts", "fydry_notifications"]) {
        localStorage.removeItem(key);
      }
      window.dispatchEvent(new Event("fydry_storage_updated"));
    }
    return true;
  } catch (err) {
    console.warn("Error resetting user data on backend:", err);
  }
  return false;
}

// ==========================================
// NOTIFICATIONS API
// ==========================================
export async function fetchNotificationsApi(): Promise<NotificationItem[]> {
  return readCached("/notifications", "fydry_notifications", toNotification);
}

export async function markNotificationReadApi(id: string): Promise<void> {
  try {
    await send(`/notifications/${id}/read`, "PUT");
  } catch (err) {
    console.warn("Error marking notification read:", err);
  }
}

export async function markNotificationProcessedApi(id: string): Promise<void> {
  try {
    await send(`/notifications/${id}/process`, "PUT");
  } catch (err) {
    console.warn("Error marking notification processed:", err);
  }
}

export async function deleteNotificationApi(id: string): Promise<void> {
  try {
    await send(`/notifications/${id}`, "DELETE");
  } catch (err) {
    console.warn("Error deleting notification:", err);
  }
}

// ==========================================
// PUSH NOTIFICATIONS API (Web Push)
// ==========================================
export async function fetchPushPublicKeyApi(): Promise<string> {
  return (await send<{ public_key: string }>("/push/public-key")).public_key;
}

/** Registra la suscripción push de este dispositivo (lo que devuelve PushSubscription.toJSON()). */
export async function subscribePushApi(subscription: PushSubscriptionJSON): Promise<void> {
  await send("/push/subscribe", "POST", { endpoint: subscription.endpoint, keys: subscription.keys });
}

export async function unsubscribePushApi(endpoint: string): Promise<void> {
  await send("/push/unsubscribe", "POST", { endpoint });
}

/** Envía una notificación de prueba a todos los dispositivos del usuario. */
export async function sendTestPushApi(): Promise<number> {
  return (await send<{ sent: number }>("/push/test", "POST")).sent;
}

/** Descarta todas las notificaciones activas. Lanza el error del servidor si falla. */
export async function clearNotificationsApi(): Promise<number> {
  return (await send<{ cleared: number }>("/notifications/clear", "POST")).cleared;
}

// ==========================================
// EMAIL SYNC (GMAIL) API
// ==========================================
export async function fetchEmailSyncStatusApi(): Promise<EmailIntegrationData | null> {
  try {
    const data = await send("/email-sync/status");
    return data ? toEmailIntegration(data) : null;
  } catch (err) {
    console.warn("Error fetching email sync status:", err);
  }
  return null;
}

/** Canjea el código de Google (permiso de solo lectura de Gmail). Lanza el error del servidor si falla. */
export async function connectEmailSyncApi(code: string, redirectUri: string): Promise<EmailIntegrationData> {
  return toEmailIntegration(await send("/email-sync/connect", "POST", { code, redirect_uri: redirectUri }));
}

export async function disconnectEmailSyncApi(): Promise<boolean> {
  try {
    await send("/email-sync/disconnect", "POST");
    return true;
  } catch (err) {
    console.warn("Error disconnecting email sync:", err);
    return false;
  }
}

export interface EmailScanResult {
  ok: boolean;
  scannedCount: number;
  newFound: number;
  /** Correos bancarios que quedan por revisar (se leen por tandas) */
  remaining: number;
  message: string;
}

export async function scanEmailsNowApi(): Promise<EmailScanResult> {
  try {
    const data = await send("/email-sync/scan-now", "POST");
    return {
      ok: true,
      scannedCount: data.scanned_count,
      newFound: data.new_found,
      remaining: data.remaining ?? 0,
      message: data.message,
    };
  } catch (err) {
    return {
      ok: false,
      scannedCount: 0,
      newFound: 0,
      remaining: 0,
      message: err instanceof Error ? err.message : "No se pudo conectar con el servidor para escanear correos.",
    };
  }
}

export async function checkFinancialAlertsApi(): Promise<NotificationItem[]> {
  const demo = isDemoMode();
  try {
    const items = (await send<any[]>("/notifications/check-alerts", "POST")).map(toNotification);
    if (!demo && typeof window !== "undefined") {
      localStorage.setItem("fydry_notifications", JSON.stringify(items));
    }
    return items;
  } catch (err) {
    console.warn("Error checking financial alerts:", err);
  }
  return [];
}

// ==========================================
// GLOBAL SEARCH API
// ==========================================
export interface SearchResultItem {
  id: string;
  kind: "expense" | "income" | "movement";
  title: string;
  subtitle: string;
  amount: number;
  date: string;
  category: string | null;
  account_name: string | null;
}

export async function searchGlobalApi(query: string, limit = 20): Promise<SearchResultItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const data = await send<{ results: SearchResultItem[] }>(
    `/search?q=${encodeURIComponent(trimmed)}&limit=${encodeURIComponent(String(limit))}`
  );
  return Array.isArray(data?.results) ? data.results : [];
}

// ==========================================
// NOTIFICATION APPROVAL API
// ==========================================
export interface ApproveNotificationResult {
  status: string;
  notification: NotificationItem;
  created_id: string;
  kind: "expense" | "income";
}

export async function approveNotificationApi(id: string): Promise<ApproveNotificationResult> {
  const data = await send<{
    status: string;
    notification: unknown;
    created_id: string;
    kind: "expense" | "income";
  }>(`/notifications/${encodeURIComponent(id)}/approve`, "POST");
  return {
    status: data.status,
    notification: toNotification(data.notification),
    created_id: data.created_id,
    kind: data.kind,
  };
}

export interface ApproveAllNotificationsResult {
  approved: number;
  skipped: number;
  approved_ids: string[];
}

export async function approveAllNotificationsApi(): Promise<ApproveAllNotificationsResult> {
  return send<ApproveAllNotificationsResult>("/notifications/approve-all", "POST");
}

// ==========================================
// MERCHANT CATEGORY RULES API
// ==========================================
export interface MerchantRuleItem {
  id: string;
  merchant_key: string;
  category: string;
  kind: "expense" | "income";
  updated_at: string;
}

export async function fetchMerchantRulesApi(): Promise<MerchantRuleItem[]> {
  return send<MerchantRuleItem[]>("/merchant-rules");
}

export async function deleteMerchantRuleApi(id: string): Promise<void> {
  await send(`/merchant-rules/${encodeURIComponent(id)}`, "DELETE");
}

// ==========================================
// CARD STATEMENTS (PAGO SIN INTERESES) API
// ==========================================
export interface CardStatementItem {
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

export async function fetchCardStatementsApi(): Promise<CardStatementItem[]> {
  return send<CardStatementItem[]>("/accounts/card-statements");
}

// ==========================================
// PLANNING CALENDAR API
// ==========================================
export type CalendarEventKind =
  | "card_cutoff"
  | "card_due"
  | "recurring_expense"
  | "recurring_income"
  | "debt_due";

export interface CalendarEventItem {
  id: string;
  date: string;
  kind: CalendarEventKind;
  direction: "in" | "out" | "info";
  title: string;
  subtitle: string;
  amount: number | null;
  currency: string;
  source_id: string;
}

export interface UnscheduledDebtItem {
  id: string;
  creditor: string;
  monthly_payment: number;
  due_date: string;
}

export interface PlanningCalendarResponse {
  year: number;
  month: number;
  events: CalendarEventItem[];
  unscheduled_debts: UnscheduledDebtItem[];
  totals: {
    expected_expenses: number;
    expected_incomes: number;
    net: number;
  };
}

export async function fetchPlanningCalendarApi(
  year?: number,
  month?: number
): Promise<PlanningCalendarResponse> {
  const params = new URLSearchParams();
  if (typeof year === "number") params.set("year", String(year));
  if (typeof month === "number") params.set("month", String(month));
  const qs = params.toString();
  return send<PlanningCalendarResponse>(`/planning/calendar${qs ? `?${qs}` : ""}`);
}

// ==========================================
// EXPENSE RECEIPTS API
// ==========================================
export type ReceiptContentType = "image/jpeg" | "image/png" | "image/webp";

export interface ReceiptUploadUrlResponse {
  upload_url: string;
  token: string;
  receipt_path: string;
  content_type: ReceiptContentType;
}

export async function requestReceiptUploadUrlApi(
  expenseId: string,
  contentType: ReceiptContentType
): Promise<ReceiptUploadUrlResponse> {
  return send<ReceiptUploadUrlResponse>(
    `/expenses/${encodeURIComponent(expenseId)}/receipt-upload-url`,
    "POST",
    { content_type: contentType }
  );
}

export async function confirmExpenseReceiptApi(
  expenseId: string,
  receiptPath: string
): Promise<TransactionItem> {
  return toTransaction("expense")(
    await send(`/expenses/${encodeURIComponent(expenseId)}/receipt`, "PUT", {
      receipt_path: receiptPath,
    })
  );
}

export async function fetchExpenseReceiptUrlApi(
  expenseId: string
): Promise<{ url: string; expires_in: number }> {
  return send<{ url: string; expires_in: number }>(
    `/expenses/${encodeURIComponent(expenseId)}/receipt-url`
  );
}

export async function deleteExpenseReceiptApi(expenseId: string): Promise<void> {
  await send(`/expenses/${encodeURIComponent(expenseId)}/receipt`, "DELETE");
}

// ==========================================
// STATEMENT IMPORTS (CSV / PDF) API
// ==========================================
export interface ImportRowInput {
  date: string;
  description: string;
  amount: number;
  kind: "expense" | "income";
  category?: string;
}

export interface ImportPreviewRow {
  index: number;
  date: string;
  description: string;
  amount: number;
  kind: "expense" | "income";
  suggested_category: string;
  is_duplicate: boolean;
  error: string | null;
}

export interface ParseImportPdfResponse {
  rows: { date: string; description: string; amount: number; kind: "expense" | "income" }[];
  pages: number;
  source: "regex" | "ai";
}

export interface CommitImportResponse {
  imported: number;
  skipped: number;
  errors: { index: number; reason: string }[];
}

export async function previewImportDedupeApi(
  accountId: string,
  rows: ImportRowInput[]
): Promise<{ rows: ImportPreviewRow[] }> {
  return send<{ rows: ImportPreviewRow[] }>("/imports/preview-dedupe", "POST", {
    account_id: accountId,
    rows,
  });
}

export async function parseImportPdfApi(file: File): Promise<ParseImportPdfResponse> {
  if (isDemoMode()) {
    throw new ApiError(
      "Esta acción no está disponible en modo demo. Crea tu cuenta gratis para usarla.",
      403
    );
  }
  const formData = new FormData();
  formData.append("file", file);
  const auth = getAuthHeaders();
  const headers: Record<string, string> = {};
  if (auth.Authorization) {
    headers.Authorization = auth.Authorization;
  }
  const res = await fetch(`${getApiBase()}/imports/parse-pdf`, {
    method: "POST",
    headers,
    body: formData,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(apiErrorMessage(data, res.status), res.status);
  return data as ParseImportPdfResponse;
}

export async function commitImportApi(
  accountId: string,
  rows: ImportRowInput[]
): Promise<CommitImportResponse> {
  return send<CommitImportResponse>("/imports/commit", "POST", {
    account_id: accountId,
    rows,
  });
}
