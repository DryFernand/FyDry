import type { Metadata } from "next";
import CalculatorShell from "@/components/calculators/CalculatorShell";
import CardMinimumCalculator from "@/components/calculators/CardMinimumCalculator";

const title = "Calculadora de pago mínimo de tarjeta de crédito";
const description =
  "Simula cuántos meses e intereses pagarás si solo cubres el mínimo de tu tarjeta en RD y compara cuánto ahorras al añadir un abono extra cada mes.";

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/calculadoras/pago-minimo-tarjeta",
  },
  openGraph: {
    title: `${title} | FyDry`,
    description,
    url: "/calculadoras/pago-minimo-tarjeta",
    type: "website",
    locale: "es_DO",
  },
};

export default function PagoMinimoTarjetaPage() {
  return (
    <CalculatorShell
      badge="Tarjetas de crédito · RD"
      title={title}
      description="Compara pagar solo el mínimo frente a sumar un abono extra mensual. Descubre el tiempo real para saldar tu tarjeta y los intereses que puedes evitar."
      ctaTitle="Controla las fechas de corte y pago de tus tarjetas"
      ctaDescription="FyDry te avisa antes del vencimiento para que no pagues intereses por descuido y veas tu deuda total en un solo lugar."
    >
      <CardMinimumCalculator />
    </CalculatorShell>
  );
}
