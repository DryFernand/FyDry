import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CreditCard, Landmark, Percent } from "lucide-react";
import CalculatorShell from "@/components/calculators/CalculatorShell";

const title = "Calculadoras financieras para República Dominicana";
const description =
  "Herramientas gratuitas y claras para calcular el impuesto DGII 0.15%, el costo real de pagar el mínimo de tu tarjeta y la cuota mensual de un préstamo en RD.";

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: "/calculadoras",
  },
  openGraph: {
    title: `${title} | FyDry`,
    description,
    url: "/calculadoras",
    type: "website",
    locale: "es_DO",
  },
};

const CALCULATORS = [
  {
    href: "/calculadoras/impuesto-dgii-015",
    icon: Percent,
    tag: "Transferencias y cheques",
    title: "Impuesto DGII 0.15%",
    description:
      "Calcula el 1.5 por mil sobre transferencias electrónicas y cheques en RD$ o US$. Ve cuánto se debita de tu cuenta y cuánto queda neto.",
    cta: "Calcular 0.15%",
  },
  {
    href: "/calculadoras/pago-minimo-tarjeta",
    icon: CreditCard,
    tag: "Tarjetas de crédito",
    title: "Pago mínimo de tarjeta",
    description:
      "Descubre cuántos meses e intereses cuesta pagar solo el mínimo y cuánto ahorras al sumar un abono extra mensual.",
    cta: "Simular pago mínimo",
  },
  {
    href: "/calculadoras/cuota-prestamo",
    icon: Landmark,
    tag: "Amortización francesa",
    title: "Cuota de préstamo",
    description:
      "Estima tu cuota mensual fija, el total de intereses y una vista previa de amortización para préstamos personales, vehículos o equipos.",
    cta: "Calcular cuota",
  },
];

export default function CalculadorasPage() {
  return (
    <CalculatorShell
      badge="Calculadoras gratuitas · FyDry"
      title={title}
      description="Sin registros ni anuncios. Usa estas calculadoras rápidas para tomar mejores decisiones antes de transferir, financiar o pagar tu tarjeta."
      showBackLink={false}
    >
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {CALCULATORS.map((calc) => {
          const Icon = calc.icon;
          return (
            <Link
              key={calc.href}
              href={calc.href}
              className="group rounded-2xl border border-zinc-200 bg-white p-6 sm:p-7 shadow-xs hover:border-emerald-300 hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-5">
                  <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200/70 flex items-center justify-center text-emerald-700">
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <span className="text-[11px] font-medium text-zinc-600 bg-zinc-100 px-2.5 py-1 rounded-full">
                    {calc.tag}
                  </span>
                </div>

                <h2 className="text-lg font-semibold tracking-tight text-zinc-950 group-hover:text-emerald-800 transition-colors">
                  {calc.title}
                </h2>
                <p className="mt-2.5 text-sm text-zinc-600 leading-relaxed">
                  {calc.description}
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-zinc-100 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <span>{calc.cta}</span>
                <ArrowRight
                  className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </div>
            </Link>
          );
        })}
      </div>
    </CalculatorShell>
  );
}
