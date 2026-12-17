import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Play, Sparkles } from "lucide-react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { LandingMotion } from "@/components/landing/primitives";

interface CalculatorShellProps {
  badge?: string;
  title: string;
  description: string;
  showBackLink?: boolean;
  ctaTitle?: string;
  ctaDescription?: string;
  children: ReactNode;
}

export default function CalculatorShell({
  badge = "Herramienta gratuita · RD",
  title,
  description,
  showBackLink = true,
  ctaTitle = "Lleva estos cálculos a tu día a día sin hojas de cálculo",
  ctaDescription = "Con FyDry registras tus gastos, tarjetas, cuentas y metas en pesos y dólares, y sabes cuánto puedes gastar hoy.",
  children,
}: CalculatorShellProps) {
  return (
    <LandingMotion>
      <div className="min-h-screen flex flex-col bg-white text-zinc-900 selection:bg-zinc-900 selection:text-white">
        <Navbar />

        <main className="flex-1 bg-gradient-to-b from-zinc-50/80 via-white to-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-10 pb-20 sm:pt-14 sm:pb-24">
            {showBackLink && (
              <Link
                href="/calculadoras"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 mb-6 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Volver a calculadoras</span>
              </Link>
            )}

            <header className="max-w-2xl mb-10">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-zinc-200 text-zinc-700 text-xs font-semibold mb-3 shadow-xs">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                <span>{badge}</span>
              </div>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-950 leading-tight">
                {title}
              </h1>
              <p className="mt-3 text-base text-zinc-600 leading-relaxed">
                {description}
              </p>
            </header>

            {children}

            <section className="mt-16 rounded-2xl border border-zinc-200 bg-zinc-950 text-white p-7 sm:p-10 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
              <div className="max-w-xl">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                  {ctaTitle}
                </h2>
                <p className="mt-2 text-sm text-zinc-300 leading-relaxed">
                  {ctaDescription}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
                <Link
                  href="/register"
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors"
                >
                  <span>Comenzar gratis</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/demo"
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-medium border border-white/15 transition-colors"
                >
                  <Play className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Ver demo</span>
                </Link>
              </div>
            </section>
          </div>
        </main>

        <Footer />
      </div>
    </LandingMotion>
  );
}
