"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, BellRing, Bot, MailCheck, Play, Sparkles } from "lucide-react";
import { SpotlightCard } from "./primitives";

const PILLARS = [
  {
    icon: MailCheck,
    badge: "Gmail",
    title: "Alertas de Gmail",
    description:
      "Lee las notificaciones de tu banco y prepara el borrador del gasto o ingreso para que solo confirmes con un toque.",
    hint: "Tú decides qué se guarda antes de entrar a tu balance.",
  },
  {
    icon: BellRing,
    badge: "Push",
    title: "Avisos push de corte y pago",
    description:
      "Recibe notificaciones incluso con la app cerrada para no pasar fechas límite de tarjetas ni salirte de tu presupuesto.",
    hint: "Recordatorios a tiempo para evitar intereses innecesarios.",
  },
  {
    icon: Bot,
    badge: "Asistente IA",
    title: "Camila, tu asistente",
    description:
      "Registra movimientos conversando con naturalidad y pregúntale en qué se está yendo tu dinero durante el mes.",
    hint: "“Cena 1,500 con la Visa” queda anotado en segundos.",
  },
];

export default function AutoFillSection() {
  return (
    <section
      id="se-llena-sola"
      className="py-20 md:py-28 bg-zinc-50/70 border-b border-zinc-200/80"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="max-w-2xl mx-auto text-center mb-14">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.45 }}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-zinc-200 text-zinc-800 text-xs font-semibold mb-3 shadow-xs"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
            <span>Menos carga manual</span>
          </motion.div>

          <motion.h2
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.08 }}
            className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-950"
          >
            Se llena sola, mientras sigues con tu día
          </motion.h2>

          <motion.p
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.16 }}
            className="mt-4 text-base text-zinc-600 leading-relaxed"
          >
            El motivo por el que casi todos abandonan una app de gastos es anotar cada recibo a mano. FyDry hace el trabajo pesado por ti.
          </motion.p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {PILLARS.map((item, index) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={item.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ duration: 0.5, delay: index * 0.08 }}
                className="h-full"
              >
                <SpotlightCard className="h-full rounded-2xl border border-zinc-200 bg-white p-6 sm:p-7 shadow-xs flex flex-col justify-between transition-colors hover:border-emerald-200">
                  <div>
                    <div className="flex items-center justify-between mb-5">
                      <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200/70 flex items-center justify-center text-emerald-700">
                        <Icon className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <span className="text-[11px] font-medium text-zinc-600 bg-zinc-100 px-2.5 py-1 rounded-full">
                        {item.badge}
                      </span>
                    </div>

                    <h3 className="text-lg font-semibold tracking-tight text-zinc-950">
                      {item.title}
                    </h3>
                    <p className="mt-2.5 text-sm text-zinc-600 leading-relaxed">
                      {item.description}
                    </p>
                  </div>

                  <p className="mt-6 pt-4 border-t border-zinc-100 text-xs text-zinc-500">
                    {item.hint}
                  </p>
                </SpotlightCard>
              </motion.div>
            );
          })}
        </div>

        <div className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            href="/register"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-zinc-900 hover:bg-emerald-800 text-white text-sm font-medium transition-colors shadow-xs"
          >
            <span>Crear cuenta gratis</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
          <Link
            href="/demo"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-white hover:bg-zinc-50 text-zinc-800 text-sm font-medium border border-zinc-200 transition-colors"
          >
            <Play className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
            <span>Explorar demo interactiva</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
