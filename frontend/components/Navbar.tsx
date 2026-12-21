"use client";

import { motion } from "motion/react";
import { ArrowRight, Sparkles } from "lucide-react";
import Link from "next/link";
import Image from "next/image";

export default function Navbar() {
  return (
    <motion.header
      initial={{ y: -20, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className="sticky top-0 z-50 w-full border-b border-zinc-200/80 bg-white/80 backdrop-blur-md"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        {/* Brand Logo */}
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="relative w-8 h-8 transition-transform duration-200 group-hover:scale-105 shrink-0 flex items-center justify-center">
            <Image
              src="/logo_vino.png"
              alt="FyDry Logo"
              fill
              sizes="32px"
              className="object-contain"
              priority
            />
          </div>
          {/* En teléfonos muy angostos solo el logo, para que quepan los dos botones */}
          <span className="hidden min-[360px]:inline font-semibold text-lg tracking-tight text-zinc-900">
            FyDry
          </span>
        </Link>

        {/* Navigation Links */}
        <nav className="hidden md:flex items-center gap-6 lg:gap-8 text-sm text-zinc-600">
          <Link
            href="/#caracteristicas"
            className="hover:text-zinc-950 transition-colors duration-150"
          >
            Características
          </Link>
          <Link
            href="/#simulador"
            className="hover:text-zinc-950 transition-colors duration-150"
          >
            Simulador
          </Link>
          <Link
            href="/calculadoras"
            className="hover:text-zinc-950 transition-colors duration-150"
          >
            Calculadoras
          </Link>
          <Link
            href="/#comparativa"
            className="hover:text-zinc-950 transition-colors duration-150"
          >
            Beneficios
          </Link>
          <Link
            href="/#precios"
            className="hover:text-zinc-950 transition-colors duration-150"
          >
            Precios
          </Link>
          <Link
            href="/#faq"
            className="hover:text-zinc-950 transition-colors duration-150"
          >
            FAQ
          </Link>
        </nav>

        {/* Action Buttons */}
        <div className="flex items-center gap-1.5 sm:gap-3">
          {/* Visible también en el teléfono: quien ya tiene cuenta entra directo */}
          <Link
            href="/login"
            className="inline-flex whitespace-nowrap text-sm font-medium text-zinc-700 hover:text-zinc-950 px-2 sm:px-3 py-1.5 transition-colors"
          >
            Iniciar sesión
          </Link>
          <motion.a
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            href="/#empezar"
            className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium bg-zinc-900 hover:bg-emerald-800 text-white px-3 sm:px-4 py-2 rounded-lg shadow-sm transition-all duration-200"
          >
            <span>Probar gratis</span>
            <ArrowRight className="hidden sm:block w-4 h-4" />
          </motion.a>
        </div>
      </div>
    </motion.header>
  );
}
