const MAX_SIMULATION_MONTHS = 600;
const DEFAULT_DGII_RATE = 0.0015;
const MAX_SAFE_AMOUNT = 1_000_000_000_000;
const MAX_ANNUAL_RATE_PCT = 1000;

export interface DgiiTaxResult {
  amount: number;
  rate: number;
  tax: number;
  totalToDebit: number;
  netReceived: number;
}

export interface CardPayoffResult {
  months: number;
  totalInterest: number;
  totalPaid: number;
  neverPaysOff: boolean;
  firstPayment: number;
}

export interface CardPayoffComparison {
  minimum: CardPayoffResult;
  withExtra: CardPayoffResult;
  monthsSaved: number;
  interestSaved: number;
}

export interface LoanScheduleRow {
  month: number;
  payment: number;
  principalPaid: number;
  interestPaid: number;
  remainingBalance: number;
}

export interface LoanPaymentResult {
  monthlyPayment: number;
  totalPayment: number;
  totalInterest: number;
  schedulePreview: LoanScheduleRow[];
}

function safeFinite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function clampAnnualRatePct(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(value, MAX_ANNUAL_RATE_PCT);
}

export function round2(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 0;
  const sign = value < 0 ? -1 : 1;
  return safeFinite((sign * Math.round((Math.abs(value) + Number.EPSILON) * 100)) / 100);
}

function toPositiveCents(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const clamped = Math.min(value, MAX_SAFE_AMOUNT);
  return Math.round((clamped + Number.EPSILON) * 100);
}

/**
 * Calcula el impuesto del 0.15% (1.5 por mil) de la DGII sobre cheques
 * y transferencias electrónicas en República Dominicana.
 */
export function calculateDgiiTax(
  amount: number,
  rate: number = DEFAULT_DGII_RATE
): DgiiTaxResult {
  const safeRate =
    Number.isFinite(rate) && rate >= 0 ? Math.min(rate, 1) : DEFAULT_DGII_RATE;
  const amountCents = toPositiveCents(amount);

  if (amountCents === 0) {
    return {
      amount: 0,
      rate: safeRate,
      tax: 0,
      totalToDebit: 0,
      netReceived: 0,
    };
  }

  const taxCents = Math.round(amountCents * safeRate + Number.EPSILON);
  const totalToDebitCents = amountCents + taxCents;
  const netReceivedCents = Math.max(0, amountCents - taxCents);

  return {
    amount: safeFinite(amountCents / 100),
    rate: safeRate,
    tax: safeFinite(taxCents / 100),
    totalToDebit: safeFinite(totalToDebitCents / 100),
    netReceived: safeFinite(netReceivedCents / 100),
  };
}

/**
 * Simula el pago mensual de una tarjeta de crédito pagando el mínimo
 * (más un abono extra opcional). Usa un límite de 600 meses (50 años).
 */
export function calculateCardMinimumPayoff(
  balance: number,
  annualRatePct: number,
  minPct: number = 5,
  minFloor: number = 500,
  extraMonthly: number = 0
): CardPayoffResult {
  const balanceCents = toPositiveCents(balance);

  if (balanceCents === 0) {
    return {
      months: 0,
      totalInterest: 0,
      totalPaid: 0,
      neverPaysOff: false,
      firstPayment: 0,
    };
  }

  const safeAnnualRate = clampAnnualRatePct(annualRatePct);
  const monthlyRate = safeAnnualRate / 100 / 12;
  const safeMinPct =
    Math.min(100, Number.isFinite(minPct) && minPct >= 0 ? minPct : 5) / 100;
  const minFloorCents = toPositiveCents(Number.isFinite(minFloor) ? minFloor : 500);
  const extraCents = toPositiveCents(extraMonthly);

  let remainingCents = balanceCents;
  let totalInterestCents = 0;
  let totalPaidCents = 0;
  let firstPaymentCents = 0;
  let months = 0;

  while (remainingCents > 0 && months < MAX_SIMULATION_MONTHS) {
    months += 1;
    const interestCents = Math.round(remainingCents * monthlyRate + Number.EPSILON);
    const balanceWithInterest = remainingCents + interestCents;
    const percentMinCents = Math.round(remainingCents * safeMinPct + Number.EPSILON);
    const plannedPaymentCents = Math.max(percentMinCents, minFloorCents) + extraCents;
    const paymentCents = Math.min(balanceWithInterest, plannedPaymentCents);

    if (months === 1) {
      firstPaymentCents = paymentCents;
    }

    totalInterestCents += interestCents;
    totalPaidCents += paymentCents;
    remainingCents = balanceWithInterest - paymentCents;

    if (remainingCents > 0 && paymentCents <= interestCents) {
      return {
        months: MAX_SIMULATION_MONTHS,
        totalInterest: safeFinite(totalInterestCents / 100),
        totalPaid: safeFinite(totalPaidCents / 100),
        neverPaysOff: true,
        firstPayment: safeFinite(firstPaymentCents / 100),
      };
    }
  }

  return {
    months: safeFinite(months),
    totalInterest: safeFinite(totalInterestCents / 100),
    totalPaid: safeFinite(totalPaidCents / 100),
    neverPaysOff: remainingCents > 0,
    firstPayment: safeFinite(firstPaymentCents / 100),
  };
}

/**
 * Compara liquidar la tarjeta pagando solo el mínimo frente a sumar un abono extra mensual.
 */
export function compareCardMinimumPayoff(
  balance: number,
  annualRatePct: number,
  minPct: number = 5,
  minFloor: number = 500,
  extraMonthly: number = 0
): CardPayoffComparison {
  const minimum = calculateCardMinimumPayoff(balance, annualRatePct, minPct, minFloor, 0);
  const withExtra = calculateCardMinimumPayoff(
    balance,
    annualRatePct,
    minPct,
    minFloor,
    extraMonthly
  );

  const comparable = !minimum.neverPaysOff && !withExtra.neverPaysOff;

  return {
    minimum,
    withExtra,
    monthsSaved: comparable ? Math.max(0, minimum.months - withExtra.months) : 0,
    interestSaved: comparable
      ? round2(Math.max(0, minimum.totalInterest - withExtra.totalInterest))
      : 0,
  };
}

/**
 * Calcula un préstamo mediante sistema de amortización francés (cuota fija).
 * Soporta tasa de 0% y retorna una vista previa con los primeros 6 meses y el último.
 */
export function calculateLoanPayment(
  principal: number,
  annualRatePct: number,
  months: number
): LoanPaymentResult {
  const principalCents = toPositiveCents(principal);
  const rawMonths = Number.isFinite(months) ? Math.floor(months) : 0;

  if (principalCents === 0 || rawMonths <= 0) {
    return {
      monthlyPayment: 0,
      totalPayment: 0,
      totalInterest: 0,
      schedulePreview: [],
    };
  }

  const safeMonths = Math.min(rawMonths, MAX_SIMULATION_MONTHS);
  const safeAnnualRate = clampAnnualRatePct(annualRatePct);
  const monthlyRate = safeAnnualRate / 100 / 12;
  const clampedPrincipal = principalCents / 100;

  let monthlyPaymentCents: number;
  if (monthlyRate === 0) {
    monthlyPaymentCents = Math.round(principalCents / safeMonths);
  } else {
    const factor = Math.pow(1 + monthlyRate, safeMonths);
    const rawMonthly = Number.isFinite(factor)
      ? (clampedPrincipal * monthlyRate * factor) / (factor - 1)
      : clampedPrincipal * monthlyRate;
    monthlyPaymentCents = safeFinite(Math.round((rawMonthly + Number.EPSILON) * 100));
  }

  let remainingCents = principalCents;
  let totalPaymentCents = 0;
  let totalInterestCents = 0;
  const schedulePreview: LoanScheduleRow[] = [];

  for (let month = 1; month <= safeMonths; month += 1) {
    const interestCents =
      monthlyRate === 0
        ? 0
        : Math.round(remainingCents * monthlyRate + Number.EPSILON);

    const isLastMonth = month === safeMonths;
    const principalPaidCents = isLastMonth
      ? remainingCents
      : Math.min(remainingCents, Math.max(0, monthlyPaymentCents - interestCents));
    const paymentCents = principalPaidCents + interestCents;

    remainingCents = Math.max(0, remainingCents - principalPaidCents);
    totalPaymentCents += paymentCents;
    totalInterestCents += interestCents;

    if (month <= 6 || isLastMonth) {
      schedulePreview.push({
        month,
        payment: safeFinite(paymentCents / 100),
        principalPaid: safeFinite(principalPaidCents / 100),
        interestPaid: safeFinite(interestCents / 100),
        remainingBalance: safeFinite(remainingCents / 100),
      });
    }
  }

  return {
    monthlyPayment: safeFinite(monthlyPaymentCents / 100),
    totalPayment: safeFinite(totalPaymentCents / 100),
    totalInterest: safeFinite(totalInterestCents / 100),
    schedulePreview,
  };
}

export function formatMoney(
  value: number,
  currency: "DOP" | "USD" = "DOP",
  decimals: number = 2
): string {
  const prefix = currency === "USD" ? "US$" : "RD$";
  const safe = Number.isFinite(value) ? value : 0;
  return `${prefix} ${safe.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}
