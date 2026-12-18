export type DashboardTab =
  | "home"
  | "movements"
  | "accounts"
  | "expenses"
  | "incomes"
  | "budget"
  | "debts"
  | "reports"
  | "planning"
  | "calculator";

export interface TransactionItem {
  id: string;
  description: string;
  category: string;
  account: string;
  /** Id de la cuenta: identifica la cuenta aunque se haya renombrado */
  accountId?: string;
  amount: number;
  type: "expense" | "income";
  date: string;
  createdAt?: string;
  receiptPath?: string | null;
  /** Registrado sin conexión: "pending" = se enviará solo; "failed" = el servidor lo rechazó (ver syncError) */
  syncStatus?: "pending" | "failed";
  syncError?: string;
}

export interface MovementItem {
  id: string;
  fromAccount: string;
  fromAccountId?: string;
  toAccount: string;
  toAccountId?: string;
  amount: number;
  /** Monto recibido en destino cuando las monedas difieren */
  toAmount?: number;
  taxAmount?: number;
  taxExpenseId?: string;
  description: string;
  date: string;
  /** Traspaso a ahorro: si cuenta en el presupuesto "Ahorro Programado" (por defecto sí) */
  affectsBudget?: boolean;
  /** Registrado sin conexión: "pending" = se enviará solo; "failed" = el servidor lo rechazó (ver syncError) */
  syncStatus?: "pending" | "failed";
  syncError?: string;
}

export interface AccountItem {
  id: string;
  name: string;
  type: "bank" | "credit_card" | "debit_card" | "card" | "wallet" | "cash" | "savings";
  balance: number;
  currency: string;
  accountNumber?: string;
  cardNumber?: string;
  cutoffDay?: number;
  graceDays?: number;
  overdraftLimit?: number;
  creditLimit?: number;
  minBalance?: number;
}

export interface BudgetItem {
  id: string;
  category: string;
  allocated: number;
  spent: number;
  color: string;
}

export interface DebtItem {
  id: string;
  creditor: string;
  type: string;
  totalAmount: number;
  remainingAmount: number;
  monthlyPayment: number;
  interestRate: number;
  dueDate: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  source: string;
  targetType: "expense" | "income" | "movement" | "budget" | "account";
  draftData: {
    amount?: number;
    description?: string;
    category?: string;
    account_id?: string;
    account_name?: string;
    from_account_name?: string;
    to_account_name?: string;
    date?: string;
  };
  isRead: boolean;
  isProcessed: boolean;
  createdAt?: string;
}

export type RecurringFrequency = "weekly" | "biweekly" | "monthly" | "yearly";

export interface RecurringItem {
  id: string;
  kind: "expense" | "income";
  description: string;
  category: string;
  amount: number;
  account: string;
  accountId?: string;
  frequency: RecurringFrequency;
  nextDate: string;
  isActive: boolean;
}

export interface GoalItem {
  id: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  targetDate?: string;
  color: string;
}

export interface InsightsData {
  currency: string;
  period_start: string;
  period_end: string;
  days_left: number;
  income_period: number;
  expenses_period: number;
  fixed_pending: number;
  goals_monthly_need: number;
  available_to_spend: number;
  daily_allowance: number;
  peace_score: number;
  small_expenses: {
    threshold: number;
    count: number;
    total: number;
    top: { description: string; count: number; total: number }[];
  };
  subscriptions: {
    description: string;
    amount: number;
    frequency: string;
    last_date: string;
    source: "recurring" | "detected";
  }[];
}

export interface EmailIntegrationData {
  id: string;
  provider: string;
  email: string;
  isActive: boolean;
  lastSyncedAt?: string;
  /** Último error al leer el correo (ej. permiso retirado en Google) */
  lastError?: string;
}
