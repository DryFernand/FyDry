import type { Metadata } from "next";
import CalculatorShell from "@/components/calculators/CalculatorShell";
import DgiiTaxCalculator from "@/components/calculators/DgiiTaxCalculator";

const title = "Calculadora del impuesto DGII 0.15% (1.5 por mil)";
const description =
  "Calcula al instante el impuesto del 0.15% de la DGII sobre cheques y transferencias electrónicas en República Dominicana. Conoce el total a debitar y el monto neto.";

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/calculadoras/impuesto-dgii-015",
  },
  openGraph: {
    title: `${title} | FyDry`,
    description,
    url: "/calculadoras/impuesto-dgii-015",
    type: "website",
    locale: "es_DO",
  },
};

export default function ImpuestoDgiiPage() {
  return (
    <CalculatorShell
      badge="DGII · República Dominicana"
      title={title}
      description="Ingresa el monto de tu transferencia o cheque para ver el 0.15% exacto, cuánto se debitará de tu cuenta y cuánto recibirías neto si lo descuentan."
    >
      <DgiiTaxCalculator />
    </CalculatorShell>
  );
}
