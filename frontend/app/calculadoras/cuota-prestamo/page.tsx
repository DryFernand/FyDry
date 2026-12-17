import type { Metadata } from "next";
import CalculatorShell from "@/components/calculators/CalculatorShell";
import LoanPaymentCalculator from "@/components/calculators/LoanPaymentCalculator";

const title = "Calculadora de cuota de préstamo";
const description =
  "Calcula la cuota mensual fija de un préstamo con amortización francesa, el total de intereses a pagar y una tabla resumida de amortización.";

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/calculadoras/cuota-prestamo",
  },
  openGraph: {
    title: `${title} | FyDry`,
    description,
    url: "/calculadoras/cuota-prestamo",
    type: "website",
    locale: "es_DO",
  },
};

export default function CuotaPrestamoPage() {
  return (
    <CalculatorShell
      badge="Préstamos y financiamiento"
      title={title}
      description="Define el monto, la tasa anual y el plazo en meses para estimar tu cuota fija mensual, cuánto pagarás en intereses y cómo baja tu saldo."
    >
      <LoanPaymentCalculator />
    </CalculatorShell>
  );
}
