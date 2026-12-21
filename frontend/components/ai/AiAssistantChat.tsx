"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Bot,
  X,
  MoreVertical,
  Maximize2,
  Minimize2,
  Trash2,
  Send,
  Settings,
  ArrowDownRight,
  ArrowUpRight,
  ArrowRightLeft,
  Wallet,
  PieChart,
  CreditCard,
  Banknote,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RotateCcw,
  Sparkles,
  Mic,
  Square,
} from "lucide-react";
import { sameCategory } from "@/lib/categories";
import { isDemoMode } from "@/lib/demo";
import { categoryNames, systemCategoryName, useCategories } from "@/lib/useCategories";
import {
  createExpenseApi,
  createIncomeApi,
  createMovementApi,
  createAccountApi,
  createBudgetApi,
  createDebtApi,
  payDebtApi,
  payCreditCardApi,
  fetchDebtsApi,
  fetchAccountsApi,
  fetchUserSettingsApi,
} from "@/lib/api";
import { AccountItem } from "@/components/dashboard/types";
import { formatMoney, currencySymbol, todayISO, isLiability, transferTax, DEFAULT_TRANSFER_TAX_RATE, parseAmount } from "@/lib/money";
import MoneyInput from "@/components/ui/MoneyInput";
import CamilaFace from "@/components/ai/CamilaFace";

export interface PendingAction {
  id: string;
  name: string;
  arguments: Record<string, any>;
  status: "pending" | "executing" | "completed" | "cancelled" | "failed";
  error?: string;
}

export interface MissingDetailField {
  id: string;
  label: string;
  placeholder?: string;
  type?: "text" | "number" | "category_select" | "account_select" | "date" | string;
  value?: string;
  suggestions?: string[];
}

export interface MissingDetailsPayload {
  action_type: string;
  message: string;
  fields: MissingDetailField[];
  suggestions?: string[];
  isSubmitted?: boolean;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: Date;
  pendingAction?: PendingAction;
  missingDetails?: MissingDetailsPayload;
  /** Texto del usuario a reenviar si la respuesta falló */
  retryText?: string;
}

export function stripAsterisks(text?: string | null): string {
  if (!text) return "";
  return String(text).replace(/\*+/g, "").trim();
}

export function sanitizeAssistantText(text?: string | null): string {
  if (!text) return "";
  let clean = stripAsterisks(text);
  // Eliminar residuos como (Por ejemplo: "Cena...", ...)
  clean = clean.replace(/\(\s*Por ejemplo\s*:[^)]*\)/gi, "");
  clean = clean.replace(/\(\s*ejemplo\s*:[^)]*\)/gi, "");
  // Eliminar listados de cuentas disponibles en texto plano
  clean = clean.replace(/(?:Tus\s+)?cuentas\s+disponibles\s+son\s*:[^\n.]*(?:\.|\n|$)/gi, "");
  clean = clean.replace(/Cuentas\s+disponibles\s*:[^\n.]*(?:\.|\n|$)/gi, "");
  clean = clean.replace(/Cuentas\s+registradas\s*:[^\n.]*(?:\.|\n|$)/gi, "");
  // Eliminar "Por ejemplo: ..." sin paréntesis
  clean = clean.replace(/Por\s+ejemplo\s*:[^\n.]*(?:\.|\n|$)/gi, "");
  // Limpieza de residuos de puntuación y espacios
  clean = clean.replace(/\s+/g, " ").replace(/\(\s*\)/g, "").trim();
  clean = clean.replace(/^[,\s.:;-]+/, "").replace(/[,\s.:;-]+$/, "").trim();
  return clean;
}

const ALLOWED_TOOLS = new Set([
  "create_expense",
  "create_income",
  "create_transfer",
  "create_account",
  "create_budget",
  "create_debt",
  "pay_debt",
  "pay_credit_card",
  "request_missing_details",
]);

const ALLOWED_ACCOUNT_TYPES = new Set([
  "bank",
  "cash",
  "credit_card",
  "savings",
  "wallet",
  "investment",
]);

function parseStrictAmount(val: any): number {
  const num = typeof val === "number" ? val : parseAmount(String(val));
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error("El monto debe ser un número válido y estrictamente mayor a 0.");
  }
  return Math.round(num * 100) / 100;
}

function parseInitialBalance(val: any): number {
  const num = typeof val === "number" ? val : parseAmount(String(val || 0));
  if (!Number.isFinite(num) || num < 0) {
    throw new Error("El balance inicial debe ser un número válido mayor o igual a 0.");
  }
  return Math.round(num * 100) / 100;
}

function sanitizeDate(dateStr?: any): string {
  if (typeof dateStr === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
    return dateStr.trim();
  }
  return todayISO();
}

/** Moneda de una cuenta por nombre; si no se encuentra, la moneda principal del usuario. */
function currencyFor(accountName: unknown, accounts: AccountItem[]): string {
  const found = typeof accountName === "string" ? findMatchingAccount(accountName, accounts) : null;
  return found?.currency || accounts[0]?.currency || "DOP";
}

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function findClosestCategory(
  categoryInput: string,
  type: "expense" | "income"
): string {
  // Categorías del usuario (personalizables); "Otros" con el nombre que tenga ahora
  const categories = categoryNames(type);
  const defaultCategory = systemCategoryName(type === "expense" ? "other_expense" : "other_income");

  if (!categoryInput || !categoryInput.trim()) {
    return defaultCategory;
  }

  const raw = categoryInput.trim();

  // 1. Coincidencia exacta
  const exact = categories.find((c) => c === raw);
  if (exact) return exact;

  const normalizedInput = normalizeText(raw);

  // 2. Coincidencia normalizada exacta (sin tildes ni mayúsculas)
  const normExact = categories.find((c) => normalizeText(c) === normalizedInput);
  if (normExact) return normExact;

  // 3. Contención directa (categoría contiene input o viceversa)
  const containsMatch = categories.find((c) => {
    const normC = normalizeText(c);
    return normC.includes(normalizedInput) || normalizedInput.includes(normC);
  });
  if (containsMatch) return containsMatch;

  // 4. Mapeo semántico y heurístico de palabras clave comunes
  const keywordsMap: Record<string, string[]> =
    type === "expense"
      ? {
          "Vivienda & Alquiler": ["alquiler", "renta", "casa", "depa", "departamento", "hipoteca", "vivienda", "arriendo"],
          "Supermercado & Alimentación": ["super", "mercado", "supermercado", "despensa", "mandado", "viveres", "compras", "alimento", "alimentos"],
          "Restaurantes & Bares": ["restaurante", "bar", "comida", "almuerzo", "cena", "desayuno", "cafe", "cafeteria", "starbucks", "mcdonalds", "pizza", "hamburguesa", "tragos", "cerveza"],
          "Servicios Públicos (Luz/Agua/Gas)": ["luz", "agua", "gas", "electricidad", "cfe", "servicio", "servicios"],
          "Telefonía & Internet": ["telefono", "telefonia", "celular", "internet", "wifi", "recarga", "movistar", "claro", "telcel"],
          "Gasolina & Combustible": ["gasolina", "combustible", "nafta", "diesel", "tanque"],
          "Transporte Público & Taxi": ["transporte", "uber", "taxi", "didi", "cabify", "metro", "bus", "camion", "pasaje", "peaje", "estacionamiento"],
          "Salud & Farmacia": ["salud", "farmacia", "medicina", "medicamento", "doctor", "medico", "consulta", "dentista", "optica", "hospital", "clinica"],
          "Seguros & Pólizas": ["seguro", "seguros", "poliza", "aseguradora"],
          "Gimnasio & Deporte": ["gym", "gimnasio", "deporte", "fitness", "crossfit", "entrenamiento", "padel", "futbol"],
          "Ropa & Calzado": ["ropa", "calzado", "zapatos", "zapatillas", "vestimenta", "moda", "tienda"],
          "Cuidado Personal & Barbería": ["barberia", "peluqueria", "corte", "estetica", "belleza", "skincare", "cuidado", "unas"],
          "Educación & Cursos": ["educacion", "curso", "cursos", "universidad", "colegio", "escuela", "udemy", "platzi", "matricula", "libro", "libros"],
          "Entretenimiento & Cine": ["cine", "pelicula", "entretenimiento", "concierto", "fiesta", "salida", "juegos", "videojuegos", "steam"],
          "Suscripciones Digitales": ["suscripcion", "suscripciones", "netflix", "spotify", "youtube", "amazon", "disney", "apple", "icloud"],
          "Viajes & Vacaciones": ["viaje", "viajes", "vacaciones", "hotel", "vuelo", "pasajes", "airbnb", "turismo"],
          "Mascotas & Veterinario": ["mascota", "mascotas", "perro", "gato", "veterinario", "veterinaria", "croquetas"],
          "Tecnología & Gadgets": ["tecnologia", "gadget", "gadgets", "laptop", "computadora", "celular", "audifonos"],
          "Mantenimiento del Hogar": ["mantenimiento", "reparacion", "plomero", "electricista", "pintura", "ferreteria", "hogar"],
          "Regalos & Celebraciones": ["regalo", "regalos", "cumpleanos", "celebracion", "aniversario", "navidad"],
          "Impuestos & Tasas": ["impuesto", "impuestos", "sat", "tasas", "tributo"],
          "Pago de Deudas & Préstamos": ["deuda", "prestamo", "tarjeta", "credito", "interes", "intereses", "abono"],
          "Imprevistos & Emergencias": ["imprevisto", "imprevistos", "emergencia", "urgencia"],
          "Inversiones": ["inversion", "inversiones", "acciones", "cetes", "fondos"],
          "Ahorro Programado": ["ahorro", "ahorros"],
          "Otros Gastos": ["otros", "otro", "gasto", "general", "varios"],
        }
      : {
          "Salario / Nómina Principal": ["salario", "sueldo", "nomina", "quincena", "pago", "empleo", "trabajo"],
          "Horas Extras & Guardias": ["horas extras", "guardias", "hora extra"],
          "Bonificaciones & Comisiones": ["bono", "bonos", "comision", "comisiones", "aguinaldo", "prima"],
          "Servicios Freelance": ["freelance", "proyecto", "trabajo independiente", "freelancer", "chamba"],
          "Consultoría & Asesoría": ["consultoria", "asesoria", "asesor"],
          "Negocio Propio / Ventas": ["negocio", "venta", "ventas", "comercio", "tienda", "emprendimiento"],
          "Dividendos & Acciones": ["dividendo", "dividendos", "acciones", "bolsa"],
          "Rentas / Alquileres de Inmuebles": ["renta", "alquiler", "arriendo", "inmueble"],
          "Rendimientos & Intereses Bancarios": ["rendimiento", "rendimientos", "interes", "intereses", "banco", "plazo fijo"],
          "Reembolsos & Devoluciones": ["reembolso", "devolucion", "retorno"],
          "Venta de Artículos de Segunda Mano": ["segunda mano", "usado", "garage", "marketplace"],
          "Premios & Sorteos": ["premio", "premios", "sorteo", "sorteos", "loteria"],
          "Regalos & Ayudas Familiares": ["regalo", "regalos", "ayuda", "familiar", "remesa", "donacion"],
          "Criptomonedas & Staking": ["cripto", "crypto", "bitcoin", "staking", "usdt", "ethereum"],
          "Otros Ingresos": ["otros", "otro", "ingreso", "general", "varios"],
        };

  const words = normalizedInput.split(/[\s,+/&-]+/).filter((w) => w.length >= 3);
  for (const [cat, kws] of Object.entries(keywordsMap)) {
    for (const kw of kws) {
      const normKw = normalizeText(kw);
      if (normalizedInput.includes(normKw) || words.some((w) => normKw.includes(w) || w.includes(normKw))) {
        // Las palabras clave apuntan a nombres predefinidos: solo sirven si el usuario aún la tiene así
        const hit = categories.find((c) => sameCategory(c, cat));
        if (hit) return hit;
      }
    }
  }

  // 5. Comparación token por token con los nombres de categorías oficiales
  for (const cat of categories) {
    const catWords = normalizeText(cat).split(/[\s,+/&()-]+/).filter((w) => w.length >= 3);
    for (const w of words) {
      if (catWords.some((cw) => cw.includes(w) || w.includes(cw))) {
        return cat;
      }
    }
  }

  return defaultCategory;
}

export function findMatchingAccount(
  accountInput: string,
  accounts: AccountItem[]
): AccountItem | null {
  if (!accountInput || !accountInput.trim() || !accounts || accounts.length === 0) {
    return null;
  }

  const validAccounts = accounts.filter(
    (a) => a && typeof a?.name === "string" && a.name.trim().length > 0
  );
  if (validAccounts.length === 0) return null;

  const raw = accountInput.trim();
  const normInput = normalizeText(raw);
  if (!normInput) return null;

  // 1. Coincidencia exacta por nombre
  const exact = validAccounts.find((a) => a.name.trim().toLowerCase() === raw.toLowerCase());
  if (exact) return exact;

  // 2. Coincidencia normalizada exacta
  const normExact = validAccounts.find((a) => normalizeText(a.name) === normInput);
  if (normExact) return normExact;

  // 3. Coincidencia si el nombre de la cuenta contiene el término buscado (ej. "popular" dentro de "Banco Popular")
  if (normInput.length >= 3) {
    const nameContainsInput = validAccounts.find((a) => {
      const normA = normalizeText(a.name);
      return normA.includes(normInput);
    });
    if (nameContainsInput) return nameContainsInput;
  }

  // 4. Coincidencia si el input del usuario contiene el nombre completo de la cuenta
  const inputContainsName = validAccounts.find((a) => {
    const normA = normalizeText(a.name);
    return normA.length >= 3 && normInput.includes(normA);
  });
  if (inputContainsName) return inputContainsName;

  // 5. Coincidencia por palabras clave no genéricas si el input tiene varias palabras
  const GENERIC_WORDS = new Set(["banco", "tarjeta", "cuenta", "de", "del", "la", "el", "los", "las", "mi", "mis"]);
  const inputWords = normInput
    .split(/[\s,+/&-]+/)
    .filter((w) => w.length >= 3 && !GENERIC_WORDS.has(w));

  if (inputWords.length > 0) {
    const wordMatch = validAccounts.find((a) => {
      const normA = normalizeText(a.name);
      return inputWords.some((w) => normA.includes(w));
    });
    if (wordMatch) return wordMatch;
  }

  return null;
}

const CHAT_STORAGE_KEY = "fydry_ai_chat_v1";
const MAX_STORED_MESSAGES = 60;
const MAX_RECORDING_SECONDS = 60;
const PREFERRED_AUDIO_MIMES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

function formatRecordingTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function audioExtensionForMime(mime: string): string {
  const base = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base === "audio/mp4") return "m4a";
  if (base === "audio/ogg") return "ogg";
  if (base === "audio/mpeg") return "mp3";
  if (base === "audio/wav") return "wav";
  if (base === "audio/aac") return "aac";
  return "webm";
}

const QUICK_PROMPTS = [
  "¿Cuánto puedo gastar hoy?",
  "¿Cómo voy este mes?",
  "Registra un gasto",
  "¿Cuánto debo en total?",
  "Dame un consejo para ahorrar",
];

const INITIAL_GREETING =
  "Hola, soy Camila, tu asistente de bienestar financiero en FyDry. Estoy aquí para acompañarte a organizar tus gastos, revisar tus presupuestos o resolver inquietudes sobre tus finanzas con calma y claridad.\n\n¿En qué te gustaría que nos enfoquemos hoy?";

const DEMO_REPLIES = [
  "Con estos datos de ejemplo vas a buen ritmo este mes: tus ingresos cubren tus gastos fijos y aún tienes margen para ahorrar. Si creas tu cuenta gratis, podré revisar tus números reales y ayudarte a tomar decisiones con calma.",
  "En este espacio de prueba tu presupuesto de Supermercado y Alimentación ya está al 85%, un buen momento para planificar la próxima compra. Crea tu cuenta gratis para activar alertas y conversar sobre tus propios presupuestos.",
  "En el modo demo puedo mostrarte cómo se siente conversar conmigo, pero no consulto ni guardo información real. Crea tu cuenta gratis cuando quieras y registraremos tus gastos, ingresos y metas juntos.",
];

/** Restaura el historial guardado; las acciones que quedaron a medias se marcan como canceladas. */
function loadStoredMessages(): ChatMessage[] | null {
  if (isDemoMode()) return null;
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as (Omit<ChatMessage, "timestamp"> & { timestamp: string })[];
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed.map((m) => ({
      ...m,
      content: typeof m.id === "string" && m.id.startsWith("initial-greeting") ? INITIAL_GREETING : m.content,
      timestamp: new Date(m.timestamp),
      pendingAction:
        m.pendingAction && m.pendingAction.status === "executing"
          ? { ...m.pendingAction, status: "cancelled" as const }
          : m.pendingAction,
    }));
  } catch {
    return null;
  }
}

function splitAssistantResponse(text: string): string[] {
  const cleaned = stripAsterisks(text);
  const trimmed = cleaned.trim();
  if (!trimmed) return [];
  if (trimmed.length <= 250 && !trimmed.includes("\n\n")) {
    return [trimmed];
  }

  const paragraphs = trimmed
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const chunks: string[] = [];

  for (const p of paragraphs) {
    if (p.length <= 280) {
      chunks.push(p);
    } else {
      const sentences = p.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [p];
      let currentChunk = "";

      for (const sentence of sentences) {
        const trimmedSent = sentence.trim();
        if (!trimmedSent) continue;

        if (
          currentChunk &&
          currentChunk.length + trimmedSent.length + 1 > 260
        ) {
          chunks.push(currentChunk.trim());
          currentChunk = trimmedSent;
        } else {
          currentChunk = currentChunk
            ? `${currentChunk} ${trimmedSent}`
            : trimmedSent;
        }
      }

      if (currentChunk.trim()) {
        chunks.push(currentChunk.trim());
      }
    }
  }

  return chunks.length > 0 ? chunks : [trimmed];
}

interface ActionCardProps {
  action: PendingAction;
  accounts: AccountItem[];
  taxRate: number;
  onConfirm: () => void;
  onCancel: () => void;
}

function ActionCard({ action, accounts, taxRate, onConfirm, onCancel }: ActionCardProps) {
  const args = action.arguments || {};
  const money = (n: number, account?: unknown) => formatMoney(n, currencyFor(account, accounts));
  let title = "Operación Financiera";
  let badge = "Acción";
  let icon = <Bot className="w-4 h-4 text-zinc-900" />;
  const details: { label: string; value: string }[] = [];

  switch (action.name) {
    case "create_expense": {
      title = "Registrar Gasto";
      badge = "Gasto";
      icon = <ArrowDownRight className="w-4 h-4 text-rose-600" />;
      const amt = Number(args.amount) || 0;
      details.push({ label: "Monto", value: money(amt, args.account) });
      details.push({ label: "Concepto", value: args.description || "Gasto" });
      details.push({
        label: "Categoría",
        value: findClosestCategory(String(args.category || ""), "expense"),
      });
      details.push({ label: "Cuenta", value: args.account || "Efectivo" });
      if (args.date) details.push({ label: "Fecha", value: args.date });
      break;
    }
    case "create_income": {
      title = "Registrar Ingreso";
      badge = "Ingreso";
      icon = <ArrowUpRight className="w-4 h-4 text-green-600" />;
      const amt = Number(args.amount) || 0;
      details.push({ label: "Monto", value: money(amt, args.account) });
      details.push({ label: "Concepto", value: args.description || "Ingreso" });
      details.push({
        label: "Categoría",
        value: findClosestCategory(String(args.category || ""), "income"),
      });
      details.push({ label: "Cuenta", value: args.account || "Banco" });
      if (args.date) details.push({ label: "Fecha", value: args.date });
      break;
    }
    case "create_transfer": {
      title = "Transferencia";
      badge = "Movimiento";
      icon = <ArrowRightLeft className="w-4 h-4 text-blue-600" />;
      const amt = Number(args.amount) || 0;
      details.push({ label: "Monto", value: money(amt, args.from_account) });
      details.push({ label: "Origen", value: args.from_account || "Cuenta Origen" });
      details.push({ label: "Destino", value: args.to_account || "Cuenta Destino" });
      if (args.description) details.push({ label: "Concepto", value: args.description });
      break;
    }
    case "create_account": {
      title = "Nueva Cuenta";
      badge = "Cuenta";
      icon = <Wallet className="w-4 h-4 text-purple-600" />;
      details.push({ label: "Nombre", value: args.name || "Cuenta" });
      details.push({ label: "Tipo", value: args.type || "bank" });
      const bal = Number(args.initial_balance) || 0;
      details.push({ label: "Saldo Inicial", value: formatMoney(bal, args.currency || accounts[0]?.currency || "DOP") });
      break;
    }
    case "create_budget": {
      title = "Nuevo Presupuesto";
      badge = "Presupuesto";
      icon = <PieChart className="w-4 h-4 text-amber-600" />;
      details.push({
        label: "Categoría",
        value: findClosestCategory(String(args.category || ""), "expense"),
      });
      const lim = Number(args.limit_amount) || 0;
      details.push({ label: "Límite Mensual", value: money(lim) });
      break;
    }
    case "create_debt": {
      title = "Registrar Deuda";
      badge = "Deuda";
      icon = <CreditCard className="w-4 h-4 text-orange-600" />;
      details.push({ label: "Acreedor", value: args.creditor || "Acreedor" });
      const tot = Number(args.total_amount) || 0;
      details.push({ label: "Monto Total", value: money(tot) });
      if (args.due_date) details.push({ label: "Fecha Límite", value: args.due_date });
      break;
    }
    case "pay_debt": {
      title = "Abono a Deuda";
      badge = "Pago Deuda";
      icon = <Banknote className="w-4 h-4 text-teal-600" />;
      details.push({ label: "Deuda", value: args.debt_id_or_name || "Deuda" });
      const amt = Number(args.amount) || 0;
      details.push({ label: "Monto Abono", value: money(amt, args.from_account) });
      details.push({ label: "Cuenta Origen", value: args.from_account || "Cuenta" });
      break;
    }
    case "pay_credit_card": {
      title = "Pago de Tarjeta";
      badge = "Tarjeta";
      icon = <CreditCard className="w-4 h-4 text-sky-600" />;
      details.push({ label: "Tarjeta", value: args.card || "Tarjeta" });
      details.push({ label: "Monto", value: money(Number(args.amount) || 0, args.card) });
      details.push({ label: "Pagar desde", value: args.from_account || "Cuenta" });
      details.push({
        label: "Impuesto",
        value: money(args.tax_amount !== undefined ? Number(args.tax_amount) || 0 : transferTax(Number(args.amount) || 0, taxRate), args.card),
      });
      if (args.date) details.push({ label: "Fecha", value: args.date });
      break;
    }
    default:
      title = "Acción del Asistente";
      break;
  }

  return (
    <div className="mt-2.5 p-3 rounded-2xl bg-white border border-zinc-200/90 shadow-2xs space-y-2.5 text-zinc-900 w-full select-none">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-xl bg-zinc-100 flex items-center justify-center shrink-0">
            {icon}
          </div>
          <span className="text-xs font-semibold text-zinc-900 tracking-tight">
            {title}
          </span>
        </div>
        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 border border-zinc-200/60 shrink-0">
          {badge}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[11px] bg-zinc-50/80 p-2.5 rounded-xl border border-zinc-100">
        {details.map((d, idx) => (
          <div key={idx} className="flex flex-col min-w-0">
            <span className="text-[10px] text-zinc-400 font-medium">
              {stripAsterisks(d.label)}
            </span>
            <span className="text-zinc-800 font-semibold truncate" title={stripAsterisks(d.value)}>
              {stripAsterisks(d.value)}
            </span>
          </div>
        ))}
      </div>

      {action.status === "pending" && (
        <div className="flex items-center gap-2 pt-1 border-t border-zinc-100">
          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 flex items-center justify-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-medium py-1.5 px-3 rounded-xl text-xs transition-colors cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Confirmar</span>
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 flex items-center justify-center gap-1.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-700 font-medium py-1.5 px-3 rounded-xl text-xs transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5 text-zinc-400" />
            <span>Cancelar</span>
          </button>
        </div>
      )}

      {action.status === "executing" && (
        <div className="flex items-center gap-2 pt-1 border-t border-zinc-100 text-zinc-600 text-[11px]">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-950" />
          <span>Registrando en FyDry...</span>
        </div>
      )}

      {action.status === "completed" && (
        <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-100 text-green-700 text-[11px] font-medium">
          <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
          <span>Registrado exitosamente</span>
        </div>
      )}

      {action.status === "cancelled" && (
        <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-100 text-zinc-500 text-[11px]">
          <X className="w-3.5 h-3.5 text-zinc-400" />
          <span>Operación cancelada</span>
        </div>
      )}

      {action.status === "failed" && (
        <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-100 text-rose-600 text-[11px] font-medium">
          <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
          <span>{action.error || "No se pudo procesar la solicitud"}</span>
        </div>
      )}
    </div>
  );
}

const DEFAULT_CONCEPT_SUGGESTIONS: Record<string, string[]> = {
  expense: [
    "Cena con amigos",
    "Transporte / Taxi",
    "Supermercado",
    "Servicios del hogar",
    "Gasolina",
    "Farmacia & Salud",
  ],
  income: [
    "Sueldo quincenal",
    "Servicios Freelance",
    "Venta de producto",
    "Bono laboral",
    "Rendimientos bancarios",
  ],
  transfer: ["Ahorro mensual", "Pago de tarjeta de crédito", "Fondo de emergencia"],
  budget: ["Alimentación & Supermercado", "Transporte & Gasolina", "Entretenimiento", "Servicios"],
  debt: ["Tarjeta de Crédito", "Préstamo Personal", "Préstamo Bancario"],
  pay_debt: ["Abono mensual a capital", "Pago mínimo", "Liquidación total"],
  account: ["Cuenta Corriente", "Billetera Efectivo", "Cuenta de Ahorros"],
};

const POPULAR_EXPENSE_CATEGORIES = [
  "Supermercado & Alimentación",
  "Restaurantes & Bares",
  "Transporte Público & Taxi",
  "Servicios Públicos (Luz/Agua/Gas)",
];

const POPULAR_INCOME_CATEGORIES = [
  "Salario / Nómina Principal",
  "Servicios Freelance",
  "Negocio Propio / Ventas",
];

function getActionIcon(actionType: string) {
  switch (actionType) {
    case "expense":
      return <ArrowDownRight className="w-3.5 h-3.5 text-rose-500" />;
    case "income":
      return <ArrowUpRight className="w-3.5 h-3.5 text-green-500" />;
    case "transfer":
      return <ArrowRightLeft className="w-3.5 h-3.5 text-blue-500" />;
    case "account":
      return <Wallet className="w-3.5 h-3.5 text-purple-500" />;
    case "budget":
      return <PieChart className="w-3.5 h-3.5 text-amber-500" />;
    case "debt":
      return <CreditCard className="w-3.5 h-3.5 text-orange-500" />;
    case "pay_debt":
      return <Banknote className="w-3.5 h-3.5 text-teal-500" />;
    default:
      return <Bot className="w-3.5 h-3.5 text-zinc-900" />;
  }
}

function getActionTitle(actionType: string) {
  switch (actionType) {
    case "expense":
      return "Registrar Gasto";
    case "income":
      return "Registrar Ingreso";
    case "transfer":
      return "Transferir Fondos";
    case "account":
      return "Crear Nueva Cuenta";
    case "budget":
      return "Nuevo Presupuesto";
    case "debt":
      return "Registrar Deuda";
    case "pay_debt":
      return "Abono a Deuda";
    default:
      return "Completar Operación";
  }
}

function getSubmitButtonLabel(actionType: string) {
  switch (actionType) {
    case "expense":
      return "Registrar Gasto";
    case "income":
      return "Registrar Ingreso";
    case "transfer":
      return "Registrar Transferencia";
    case "account":
      return "Crear Cuenta";
    case "budget":
      return "Crear Presupuesto";
    case "debt":
      return "Registrar Deuda";
    case "pay_debt":
      return "Confirmar Abono";
    default:
      return "Confirmar Datos";
  }
}

export function shouldShowAccountPills(text: string): boolean {
  if (!text) return false;
  const lower = stripAsterisks(text).toLowerCase();
  return (
    lower.includes("cuentas disponibles") ||
    lower.includes("cuenta registrada") ||
    lower.includes("cuentas registrada") ||
    lower.includes("asociar el movimiento") ||
    lower.includes("asociar la transferencia") ||
    lower.includes("asociar el pago") ||
    lower.includes("deseas asociar") ||
    lower.includes("qué cuenta") ||
    lower.includes("que cuenta") ||
    lower.includes("con cuál cuenta") ||
    lower.includes("con cual cuenta") ||
    lower.includes("cuál de tus cuentas") ||
    lower.includes("cual de tus cuentas") ||
    lower.includes("mencionas pagar") ||
    lower.includes("mencionas recibir") ||
    lower.includes("cuenta de origen") ||
    lower.includes("cuenta de destino") ||
    lower.includes("selecciona una cuenta") ||
    lower.includes("elige una cuenta")
  );
}

interface MissingDetailsFormProps {
  messageId: string;
  missingDetails: MissingDetailsPayload;
  accountsList: AccountItem[];
  onSubmit: (
    messageId: string,
    answers: Record<string, string>,
    actionType: string,
    fields: MissingDetailField[]
  ) => void;
}

function MissingDetailsForm({
  messageId,
  missingDetails,
  accountsList,
  onSubmit,
}: MissingDetailsFormProps) {
  const { action_type, fields, isSubmitted } = missingDetails;
  const { expense: EXPENSE_CATEGORIES, income: INCOME_CATEGORIES } = useCategories();

  const [formValues, setFormValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    fields.forEach((field) => {
      if (field.value) {
        initial[field.id] = field.value;
      } else if (
        (field.type === "account_select" ||
          field.id === "account" ||
          field.id === "from_account") &&
        accountsList.length > 0
      ) {
        initial[field.id] = accountsList[0].name;
      } else if (field.id === "to_account" && accountsList.length > 1) {
        initial[field.id] = accountsList[1].name;
      } else if (field.type === "category_select" || field.id === "category") {
        const catList = action_type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
        initial[field.id] = catList[0] || "";
      } else if (field.type === "date" || field.id === "date") {
        initial[field.id] = todayISO();
      } else {
        initial[field.id] = "";
      }
    });
    return initial;
  });

  const handleChange = (id: string, value: string) => {
    setFormValues((prev) => ({ ...prev, [id]: value }));
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitted) return;
    const anyEmpty = fields.some((f) => !formValues[f.id] || !formValues[f.id].trim());
    if (anyEmpty) return;
    onSubmit(messageId, formValues, action_type, fields);
  };

  const isCategoryExpense = action_type === "expense" || action_type === "budget";
  const categoryOptions = isCategoryExpense ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
  const popularCategories = (isCategoryExpense ? POPULAR_EXPENSE_CATEGORIES : POPULAR_INCOME_CATEGORIES).filter((c) =>
    categoryOptions.includes(c)
  );

  const hasEmptyField = fields.some((f) => {
    const val = formValues[f.id];
    return !val || !val.trim();
  });

  return (
    <form
      onSubmit={handleFormSubmit}
      className="mt-3 p-3.5 sm:p-4 rounded-2xl bg-white border border-zinc-200/90 shadow-xs space-y-3.5 text-zinc-900 w-full select-none"
    >
      {/* Header estilo modal con Icono y Badge */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-100 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0 shadow-xs">
            {getActionIcon(action_type)}
          </div>
          <div>
            <h4 className="text-xs font-bold text-zinc-900 tracking-tight leading-tight">
              {getActionTitle(action_type)}
            </h4>
            <p className="text-[10px] text-zinc-500 font-medium">
              Completa los datos para registrar en FyDry
            </p>
          </div>
        </div>
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 border border-zinc-200/70 shrink-0 uppercase tracking-wider">
          {action_type}
        </span>
      </div>

      <div className="space-y-3">
        {fields.map((field) => {
          const currentVal = formValues[field.id] ?? "";
          const cleanLabel = stripAsterisks(field.label);
          const cleanPlaceholder = field.placeholder ? stripAsterisks(field.placeholder) : "";

          const isAccountField =
            field.type === "account_select" ||
            field.id === "account" ||
            field.id === "from_account" ||
            field.id === "to_account";

          const isCategoryField =
            field.type === "category_select" || field.id === "category";

          const isAmountField =
            field.type === "number" ||
            field.id === "amount" ||
            field.id === "total_amount" ||
            field.id === "limit_amount" ||
            field.id === "initial_balance";

          const isDateField =
            field.type === "date" ||
            field.id === "date" ||
            field.id === "due_date";

          // Sugerencias de conceptos para campos de texto
          const conceptSuggestions: string[] = (
            field.suggestions && field.suggestions.length > 0
              ? field.suggestions
              : DEFAULT_CONCEPT_SUGGESTIONS[action_type] || []
          ).map((s) => stripAsterisks(s));

          return (
            <div key={field.id} className="space-y-1.5">
              <label
                htmlFor={`field-${messageId}-${field.id}`}
                className="block text-xs font-semibold text-zinc-800 leading-snug"
              >
                {cleanLabel} <span className="text-rose-500">*</span>
              </label>

              {/* 1. Selección de Cuenta Dinámica por Botones/Pills con Saldo */}
              {isAccountField ? (
                accountsList.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap gap-1.5">
                      {accountsList.map((acc) => {
                        const isSelected = currentVal === acc.name;
                        return (
                          <button
                            key={acc.id || acc.name}
                            type="button"
                            disabled={isSubmitted}
                            onClick={() => handleChange(field.id, acc.name)}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                              isSelected
                                ? "bg-emerald-700 text-white shadow-xs font-semibold ring-1 ring-zinc-950 scale-[1.02]"
                                : "bg-zinc-100 hover:bg-zinc-200 text-zinc-700 border border-zinc-200/70"
                            } disabled:opacity-60 disabled:cursor-not-allowed`}
                          >
                            <Wallet
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isSelected ? "text-emerald-400" : "text-zinc-500"
                              }`}
                            />
                            <span className="truncate max-w-[140px]">{stripAsterisks(acc.name)}</span>
                            <span
                              className={`text-[10px] ${
                                isSelected ? "text-zinc-300 font-normal" : "text-zinc-400"
                              }`}
                            >
                              · {formatMoney(Number(acc.balance || 0), acc.currency)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {currentVal && (
                      <p className="text-[10px] text-zinc-500 font-medium">
                        Cuenta seleccionada: <span className="font-semibold text-zinc-900">{stripAsterisks(currentVal)}</span>
                      </p>
                    )}
                  </div>
                ) : (
                  <input
                    id={`field-${messageId}-${field.id}`}
                    type="text"
                    value={currentVal}
                    disabled={isSubmitted}
                    placeholder={cleanPlaceholder || "Nombre de la cuenta..."}
                    onChange={(e) => handleChange(field.id, e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                )
              ) : isCategoryField ? (
                /* 2. Categorías oficiales con selector y pills rápidas */
                <div className="space-y-1.5">
                  <select
                    id={`field-${messageId}-${field.id}`}
                    value={currentVal}
                    disabled={isSubmitted}
                    onChange={(e) => handleChange(field.id, e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs focus:outline-none focus:border-zinc-900 transition-colors shadow-2xs cursor-pointer truncate disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {categoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>

                  {!isSubmitted && (
                    <div className="flex flex-wrap gap-1">
                      {popularCategories.map((catName) => {
                        const isSelected = currentVal === catName;
                        return (
                          <button
                            key={catName}
                            type="button"
                            onClick={() => handleChange(field.id, catName)}
                            className={`text-[10px] px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                              isSelected
                                ? "bg-zinc-900 text-white border-zinc-900 font-medium shadow-2xs"
                                : "bg-zinc-50 hover:bg-zinc-100 text-zinc-600 border-zinc-200/70"
                            }`}
                          >
                            {catName}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : isAmountField ? (
                /* 3. Monto Numérico con prefijo $ limpio */
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 font-bold text-xs pointer-events-none">
                    {currencySymbol(currencyFor(formValues.account || formValues.from_account, accountsList))}
                  </span>
                  <MoneyInput
                    id={`field-${messageId}-${field.id}`}
                    required
                    value={currentVal}
                    disabled={isSubmitted}
                    placeholder={cleanPlaceholder || "0.00"}
                    onChange={(e) => handleChange(field.id, e.target.value)}
                    className="w-full pl-11 pr-3 py-2 rounded-xl border border-zinc-200 bg-white text-zinc-950 font-bold text-sm placeholder:text-zinc-300 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                </div>
              ) : isDateField ? (
                /* 4. Fecha */
                <input
                  id={`field-${messageId}-${field.id}`}
                  type="date"
                  required
                  value={currentVal}
                  disabled={isSubmitted}
                  onChange={(e) => handleChange(field.id, e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs focus:outline-none focus:border-zinc-900 transition-colors shadow-2xs cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                />
              ) : (
                /* 5. Concepto / Descripción con Chips de Sugerencias Clickeables */
                <div className="space-y-1.5">
                  <input
                    id={`field-${messageId}-${field.id}`}
                    type="text"
                    required
                    maxLength={255}
                    value={currentVal}
                    disabled={isSubmitted}
                    placeholder={cleanPlaceholder || "Escribe el concepto..."}
                    onChange={(e) => handleChange(field.id, e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white text-zinc-900 text-xs placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-1 focus:ring-zinc-900 transition-colors shadow-2xs disabled:opacity-60 disabled:cursor-not-allowed"
                  />

                  {conceptSuggestions.length > 0 && !isSubmitted && (
                    <div className="flex flex-wrap gap-1">
                      {conceptSuggestions.map((sug) => {
                        const isMatch = currentVal.trim().toLowerCase() === sug.trim().toLowerCase();
                        return (
                          <button
                            key={sug}
                            type="button"
                            onClick={() => handleChange(field.id, sug)}
                            className={`text-[10px] px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                              isMatch
                                ? "bg-zinc-900 text-white border-zinc-900 font-semibold shadow-2xs"
                                : "bg-zinc-50 hover:bg-zinc-100/90 text-zinc-600 border-zinc-200/80 hover:text-zinc-900"
                            }`}
                          >
                            {sug}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Botón de Acción Destacado */}
      <div className="pt-2 border-t border-zinc-100">
        <button
          type="submit"
          disabled={isSubmitted || hasEmptyField}
          className="w-full flex items-center justify-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold py-2.5 px-4 rounded-xl text-xs transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
        >
          {isSubmitted ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Datos enviados</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>{getSubmitButtonLabel(action_type)}</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}

export default function AiAssistantChat({ hidden = false }: { hidden?: boolean } = {}) {
  useCategories(); // carga las categorías del usuario que usa findClosestCategory al registrar
  const startedInDemoRef = useRef(isDemoMode());
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [requireConfirmation, setRequireConfirmation] = useState<boolean>(true);
  const [inputMessage, setInputMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [accountsList, setAccountsList] = useState<AccountItem[]>([]);
  const [taxRate, setTaxRate] = useState(DEFAULT_TRANSFER_TAX_RATE);

  // Cargar cuentas registradas del usuario
  const loadAccounts = useCallback(async () => {
    try {
      const [data, settings] = await Promise.all([fetchAccountsApi(), fetchUserSettingsApi()]);
      if (Array.isArray(data)) {
        setAccountsList(data);
      }
      if (typeof settings?.transfer_tax_rate === "number") setTaxRate(settings.transfer_tax_rate);
    } catch (err) {
      console.error("[AiAssistantChat] Error al cargar cuentas:", err);
    }
  }, []);

  useEffect(() => {
    loadAccounts();
    const handleRefresh = () => {
      loadAccounts();
    };
    if (typeof window !== "undefined") {
      window.addEventListener("fydry_refresh_data", handleRefresh);
      window.addEventListener("fydry_storage_updated", handleRefresh);
    }
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("fydry_refresh_data", handleRefresh);
        window.removeEventListener("fydry_storage_updated", handleRefresh);
      }
    };
  }, [loadAccounts]);

  // Inicializar preferencia de confirmación desde localStorage
  useEffect(() => {
    if (isDemoMode()) startedInDemoRef.current = true;
    if (typeof window !== "undefined" && !startedInDemoRef.current && !isDemoMode()) {
      const saved = localStorage.getItem("fydry_ai_confirm_actions");
      if (saved !== null) {
        setRequireConfirmation(saved === "true");
      }
    }
  }, []);

  const handleToggleConfirmation = (checked: boolean) => {
    setRequireConfirmation(checked);
    if (typeof window !== "undefined" && !startedInDemoRef.current && !isDemoMode()) {
      localStorage.setItem("fydry_ai_confirm_actions", String(checked));
    }
  };

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: "initial-greeting",
      role: "assistant",
      content: INITIAL_GREETING,
      timestamp: new Date(),
    },
  ]);

  // Historial persistente entre recargas (por navegador; se borra al cerrar sesión)
  const historyLoadedRef = useRef(false);
  useEffect(() => {
    if (isDemoMode()) startedInDemoRef.current = true;
    const stored = startedInDemoRef.current ? null : loadStoredMessages();
    if (stored) setMessages(stored);
    historyLoadedRef.current = true;
  }, []);

  useEffect(() => {
    if (!historyLoadedRef.current || startedInDemoRef.current || isDemoMode()) return;
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)));
    } catch {
      // almacenamiento lleno o bloqueado: el chat sigue funcionando sin historial
    }
  }, [messages]);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const abortTimeoutsRef = useRef<number[]>([]);
  const demoReplyIndexRef = useRef(0);
  const [micSupported, setMicSupported] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceNotice, setVoiceNotice] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingCancelledRef = useRef(false);
  const voiceBusyRef = useRef(false);
  const mountedRef = useRef(true);

  const stopMediaResources = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  const handleCancelRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    const hasStream = mediaStreamRef.current !== null;
    if (!recorder && !hasStream) return;
    recordingCancelledRef.current = true;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
        return;
      } catch {
        // continúa con limpieza manual de recursos
      }
    }
    stopMediaResources();
    if (mountedRef.current) {
      setIsRecording(false);
      setRecordingSeconds(0);
    }
    voiceBusyRef.current = false;
  }, [stopMediaResources]);

  useEffect(() => {
    mountedRef.current = true;
    const tid = window.setTimeout(() => {
      if (mountedRef.current) {
        setMicSupported(
          typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia)
        );
      }
    }, 0);
    return () => {
      mountedRef.current = false;
      window.clearTimeout(tid);
      recordingCancelledRef.current = true;
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // el grabador ya estaba detenido
        }
      }
      stopMediaResources();
    };
  }, [stopMediaResources]);

  // Limpiar temporizadores pendientes si el componente se desmonta
  const clearPendingTimeouts = useCallback(() => {
    abortTimeoutsRef.current.forEach((id) => window.clearTimeout(id));
    abortTimeoutsRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearPendingTimeouts();
    };
  }, [clearPendingTimeouts]);

  // Scroll automático hacia el final del chat
  const scrollToBottom = useCallback((smooth = true) => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({
        behavior: smooth ? "smooth" : "auto",
        block: "end",
      });
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      scrollToBottom(false);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 150);
    }
  }, [isOpen, scrollToBottom]);

  useEffect(() => {
    scrollToBottom(true);
  }, [messages, isTyping, scrollToBottom]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (isSettingsOpen) setIsSettingsOpen(false);
      else if (menuOpen) setMenuOpen(false);
      else {
        handleCancelRecording();
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, isSettingsOpen, menuOpen, handleCancelRecording]);

  // Cualquier cierre del chat detiene y descarta una grabación activa
  useEffect(() => {
    if (isOpen) return;
    if (!mediaRecorderRef.current && !mediaStreamRef.current) return;
    recordingCancelledRef.current = true;
    const tid = window.setTimeout(() => handleCancelRecording(), 0);
    return () => window.clearTimeout(tid);
  }, [isOpen, handleCancelRecording]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [inputMessage]);

  // Cerrar menú al hacer clic fuera
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [menuOpen]);

  const transcribeAudioBlob = useCallback(async (blob: Blob, mimeType: string) => {
    if (startedInDemoRef.current || isDemoMode()) {
      voiceBusyRef.current = false;
      return;
    }
    if (blob.size > 4 * 1024 * 1024) {
      if (mountedRef.current) {
        setVoiceNotice({
          tone: "error",
          text: "El audio supera el límite permitido de 4 MB. Intenta una grabación más corta.",
        });
      }
      voiceBusyRef.current = false;
      return;
    }
    voiceBusyRef.current = true;
    setIsTranscribing(true);
    setVoiceNotice(null);
    try {
      const token =
        typeof window !== "undefined"
          ? localStorage.getItem("fydry_token") || localStorage.getItem("fydry_access_token")
          : null;
      const formData = new FormData();
      formData.append("file", blob, `audio.${audioExtensionForMime(mimeType)}`);

      const response = await fetch("/api/ai/transcribe", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: formData,
      });
      const data = (await response.json().catch(() => null)) as
        | { text?: unknown; message?: unknown }
        | null;

      if (!mountedRef.current) return;

      if (!response.ok || typeof data?.text !== "string") {
        const msg =
          typeof data?.message === "string"
            ? data.message
            : "No se pudo transcribir el audio. Intenta de nuevo.";
        setVoiceNotice({ tone: "error", text: msg });
        return;
      }

      const clean = stripAsterisks(data.text);
      if (clean) {
        setInputMessage((prev) => {
          const base = prev.trim();
          const combined = base ? `${base} ${clean}` : clean;
          return combined.slice(0, 1500);
        });
        window.setTimeout(() => inputRef.current?.focus(), 20);
      }
    } catch {
      if (mountedRef.current) {
        setVoiceNotice({
          tone: "error",
          text: "No se pudo transcribir el audio. Revisa tu conexión e intenta de nuevo.",
        });
      }
    } finally {
      if (mountedRef.current) {
        setIsTranscribing(false);
      }
      voiceBusyRef.current = false;
    }
  }, []);

  const handleStartRecording = async () => {
    if (voiceBusyRef.current || isRecording || isTranscribing || isLoading || isTyping) return;
    setVoiceNotice(null);

    if (startedInDemoRef.current || isDemoMode()) {
      setVoiceNotice({
        tone: "info",
        text: "El micrófono no está disponible en modo demo. Crea tu cuenta gratis para usarlo.",
      });
      return;
    }

    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setVoiceNotice({
        tone: "error",
        text: "Tu navegador no soporta grabación de audio.",
      });
      return;
    }

    voiceBusyRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        voiceBusyRef.current = false;
        return;
      }

      const supportedMime =
        typeof MediaRecorder.isTypeSupported === "function"
          ? PREFERRED_AUDIO_MIMES.find((m) => MediaRecorder.isTypeSupported(m))
          : undefined;
      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);

      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      recordingCancelledRef.current = false;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        stopMediaResources();
        if (mountedRef.current) {
          setIsRecording(false);
          setRecordingSeconds(0);
          setVoiceNotice({
            tone: "error",
            text: "Ocurrió un error al grabar el audio. Intenta de nuevo.",
          });
        }
        voiceBusyRef.current = false;
      };

      recorder.onstop = () => {
        const wasCancelled = recordingCancelledRef.current;
        const chunks = audioChunksRef.current;
        const actualMime = recorder.mimeType || supportedMime || "audio/webm";
        audioChunksRef.current = [];
        stopMediaResources();

        if (!mountedRef.current) {
          voiceBusyRef.current = false;
          return;
        }
        setIsRecording(false);
        setRecordingSeconds(0);

        if (wasCancelled || chunks.length === 0) {
          voiceBusyRef.current = false;
          return;
        }

        const audioBlob = new Blob(chunks, { type: actualMime });
        void transcribeAudioBlob(audioBlob, actualMime);
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordingSeconds(0);

      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => {
          const next = prev + 1;
          if (next >= MAX_RECORDING_SECONDS) {
            voiceBusyRef.current = true;
            recordingCancelledRef.current = false;
            const activeRecorder = mediaRecorderRef.current;
            if (activeRecorder && activeRecorder.state !== "inactive") {
              try {
                activeRecorder.stop();
              } catch {
                stopMediaResources();
                voiceBusyRef.current = false;
              }
            }
            return MAX_RECORDING_SECONDS;
          }
          return next;
        });
      }, 1000);
      voiceBusyRef.current = false;
    } catch (err) {
      stopMediaResources();
      if (mountedRef.current) {
        const isDenied =
          err instanceof DOMException &&
          (err.name === "NotAllowedError" || err.name === "PermissionDeniedError");
        setVoiceNotice({
          tone: "error",
          text: isDenied
            ? "Permiso de micrófono denegado. Habilítalo en tu navegador para dictar."
            : "No se pudo acceder al micrófono.",
        });
      }
      voiceBusyRef.current = false;
    }
  };

  const handleStopRecording = () => {
    if (voiceBusyRef.current || !isRecording) return;
    voiceBusyRef.current = true;
    recordingCancelledRef.current = false;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        stopMediaResources();
        setIsRecording(false);
        voiceBusyRef.current = false;
      }
    } else {
      stopMediaResources();
      setIsRecording(false);
      voiceBusyRef.current = false;
    }
  };

  // Reiniciar conversación al saludo inicial
  const handleClearChat = () => {
    clearPendingTimeouts();
    handleCancelRecording();
    setVoiceNotice(null);
    if (!startedInDemoRef.current && !isDemoMode()) {
      try {
        localStorage.removeItem(CHAT_STORAGE_KEY);
      } catch {
        // sin acceso a localStorage
      }
    }
    setIsTyping(false);
    setIsLoading(false);
    setMessages([
      {
        id: `initial-greeting-${Date.now()}`,
        role: "assistant",
        content: INITIAL_GREETING,
        timestamp: new Date(),
      },
    ]);
    setMenuOpen(false);
  };

  // Ejecución segura de las herramientas de FyDry
  const executeAction = async (action: PendingAction, messageId?: string) => {
    if (messageId) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId && m.pendingAction
            ? { ...m, pendingAction: { ...m.pendingAction, status: "executing" } }
            : m
        )
      );
    }

    try {
      const { name, arguments: args } = action;
      let confirmNote = "";

      if (!ALLOWED_TOOLS.has(name)) {
        throw new Error(`Acción desconocida o no permitida: ${name}`);
      }

      if (name === "create_expense") {
        const amount = parseStrictAmount(args.amount);
        const description = String(args.description || "Gasto general");
        const category = findClosestCategory(String(args.category || ""), "expense");
        let account = String(args.account || "Efectivo");
        if (accountsList.length > 0) {
          const matched = findMatchingAccount(account, accountsList);
          if (!matched) {
            throw new Error(`La cuenta "${account}" no está registrada en tus cuentas de FyDry.`);
          }
          account = matched.name;
        }
        const date = sanitizeDate(args.date);

        await createExpenseApi({
          amount,
          description,
          category,
          account,
          date,
        });
        confirmNote = `Listo, registré el gasto de ${formatMoney(amount, currencyFor(account, accountsList))} (${description}) en "${category}" con ${account}.`;
      } else if (name === "create_income") {
        const amount = parseStrictAmount(args.amount);
        const description = String(args.description || "Ingreso general");
        const category = findClosestCategory(String(args.category || ""), "income");
        let account = String(args.account || "Efectivo");
        if (accountsList.length > 0) {
          const matched = findMatchingAccount(account, accountsList);
          if (!matched) {
            throw new Error(`La cuenta "${account}" no está registrada en tus cuentas de FyDry.`);
          }
          account = matched.name;
        }
        const date = sanitizeDate(args.date);

        await createIncomeApi({
          amount,
          description,
          category,
          account,
          date,
        });
        confirmNote = `Listo, registré el ingreso de ${formatMoney(amount, currencyFor(account, accountsList))} (${description}) en "${category}" en ${account}.`;
      } else if (name === "create_transfer") {
        const amount = parseStrictAmount(args.amount);
        let fromAccount = String(args.from_account || "Cuenta Origen");
        let toAccount = String(args.to_account || "Cuenta Destino");
        if (accountsList.length > 0) {
          const matchedFrom = findMatchingAccount(fromAccount, accountsList);
          if (!matchedFrom) {
            throw new Error(`La cuenta "${fromAccount}" no está registrada en tus cuentas de FyDry.`);
          }
          fromAccount = matchedFrom.name;

          const matchedTo = findMatchingAccount(toAccount, accountsList);
          if (!matchedTo) {
            throw new Error(`La cuenta "${toAccount}" no está registrada en tus cuentas de FyDry.`);
          }
          toAccount = matchedTo.name;
        }
        const description = String(args.description || `Transferencia de ${fromAccount} a ${toAccount}`);
        const date = sanitizeDate(args.date);

        await createMovementApi({
          amount,
          fromAccount,
          toAccount,
          description,
          date,
        });
        confirmNote = `Listo, registré la transferencia de ${formatMoney(amount, currencyFor(fromAccount, accountsList))} de ${fromAccount} hacia ${toAccount}.`;
      } else if (name === "create_account") {
        const nameAcc = String(args.name || "Nueva Cuenta");
        const accountType = ALLOWED_ACCOUNT_TYPES.has(String(args.type).toLowerCase())
          ? (String(args.type).toLowerCase() as any)
          : "bank";
        const balance = parseInitialBalance(args.initial_balance);

        const accCurrency = args.currency === "USD" ? "USD" : args.currency === "DOP" ? "DOP" : accountsList[0]?.currency || "DOP";
        await createAccountApi({
          name: nameAcc,
          type: accountType,
          balance,
          currency: accCurrency,
        });
        confirmNote = `Listo, creé la cuenta "${nameAcc}" con un saldo inicial de ${formatMoney(balance, accCurrency)}.`;
      } else if (name === "create_budget") {
        const category = findClosestCategory(String(args.category || ""), "expense");
        const limit = parseStrictAmount(args.limit_amount);

        await createBudgetApi({
          category,
          allocated: limit,
          color: "bg-zinc-900",
        });
        confirmNote = `Listo, creé el presupuesto para "${category}" con un límite mensual de ${formatMoney(limit, accountsList[0]?.currency || "DOP")}.`;
      } else if (name === "create_debt") {
        const creditor = String(args.creditor || "Acreedor");
        const total = parseStrictAmount(args.total_amount);
        const dueDate = args.due_date ? sanitizeDate(args.due_date) : "Fin de mes";

        await createDebtApi({
          creditor,
          type: "Préstamo Personal",
          totalAmount: total,
          remainingAmount: total,
          monthlyPayment: 0,
          interestRate: 0,
          dueDate,
        });
        confirmNote = `Listo, registré la deuda con ${creditor} por ${formatMoney(total, accountsList[0]?.currency || "DOP")}.`;
      } else if (name === "pay_debt") {
        const debtRef = String(args.debt_id_or_name || "");
        if (!debtRef || debtRef.trim().length === 0) {
          throw new Error("Debe indicarse el nombre o identificador de la deuda a abonar.");
        }
        const amount = parseStrictAmount(args.amount);
        let fromAccount = String(args.from_account || "Cuenta Principal");
        if (accountsList.length > 0) {
          const matchedFrom = findMatchingAccount(fromAccount, accountsList);
          if (!matchedFrom) {
            throw new Error(`La cuenta "${fromAccount}" no está registrada en tus cuentas de FyDry.`);
          }
          fromAccount = matchedFrom.name;
        }

        const debtsList = await fetchDebtsApi();
        const search = debtRef.toLowerCase().trim();
        const found = debtsList.find(
          (d) =>
            d.id === debtRef ||
            d.creditor.toLowerCase().trim() === search ||
            (search.length >= 3 && d.creditor.toLowerCase().includes(search))
        );
        if (!found) {
          throw new Error(`No se encontró ninguna deuda activa correspondiente a "${debtRef}".`);
        }
        const targetDebtId = found.id;

        await payDebtApi(targetDebtId, {
          amount,
          account_name: fromAccount,
          date: sanitizeDate(args.date),
          description: `Abono a deuda ${found.creditor || debtRef}`,
        });
        confirmNote = `Listo, registré el abono de ${formatMoney(amount, currencyFor(fromAccount, accountsList))} a ${found.creditor} desde ${fromAccount}.`;
      } else if (name === "pay_credit_card") {
        const card = findMatchingAccount(String(args.card || ""), accountsList.filter((a) => isLiability(a)));
        if (!card) throw new Error(`No encontré una tarjeta de crédito llamada "${args.card}".`);
        const source = findMatchingAccount(String(args.from_account || ""), accountsList.filter((a) => !isLiability(a)));
        if (!source) throw new Error(`La cuenta "${args.from_account}" no existe o es una tarjeta; elige una cuenta de banco, efectivo o ahorro.`);
        const amount = parseStrictAmount(args.amount);
        // Tasa DGII configurada por defecto si el modelo no indicó el impuesto
        const tax = args.tax_amount !== undefined && Number.isFinite(Number(args.tax_amount)) && Number(args.tax_amount) >= 0
          ? Math.round(Number(args.tax_amount) * 100) / 100
          : transferTax(amount, taxRate);
        await payCreditCardApi(card.id, { fromAccountId: source.id, amount, taxAmount: tax, date: sanitizeDate(args.date) });
        confirmNote = `Listo, registré el pago de ${formatMoney(amount, card.currency)} a ${card.name} desde ${source.name}${tax > 0 ? ` (impuesto ${formatMoney(tax, card.currency)})` : ""}.`;
      } else {
        throw new Error(`Acción desconocida: ${name}`);
      }

      // Sincronización en tiempo real
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("fydry_refresh_data"));
        window.dispatchEvent(new Event("fydry_storage_updated"));
      }
      loadAccounts();

      if (messageId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId && m.pendingAction
              ? { ...m, pendingAction: { ...m.pendingAction, status: "completed" } }
              : m
          )
        );
      }

      if (confirmNote) {
        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-confirm-${Date.now()}`,
            role: "assistant",
            content: confirmNote,
            timestamp: new Date(),
          },
        ]);
      }
    } catch (err) {
      console.error("[AiAssistantChat] Error al ejecutar la acción:", err);
      // El backend devuelve mensajes claros (fondos insuficientes, cuenta inexistente...): se muestran tal cual
      const reason = err instanceof Error && err.message ? err.message : "No se pudo guardar. Intenta de nuevo.";
      if (messageId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === messageId && m.pendingAction
              ? { ...m, pendingAction: { ...m.pendingAction, status: "failed", error: reason } }
              : m
          )
        );
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          role: "assistant",
          content: `No pude completar la operación: ${reason}`,
          timestamp: new Date(),
        },
      ]);
    }
  };

  const handleCancelAction = (messageId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.pendingAction
          ? { ...m, pendingAction: { ...m.pendingAction, status: "cancelled" } }
          : m
      )
    );
    setMessages((prev) => [
      ...prev,
      {
        id: `assistant-cancel-${Date.now()}`,
        role: "assistant",
        content: "Entendido, no realizaré ningún cambio. Si necesitas algo más, dime.",
        timestamp: new Date(),
      },
    ]);
  };

  const handleMissingDetailsSubmit = (
    messageId: string,
    answers: Record<string, string>,
    actionType: string,
    fields: MissingDetailField[]
  ) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.missingDetails
          ? {
              ...m,
              missingDetails: {
                ...m.missingDetails,
                isSubmitted: true,
              },
            }
          : m
      )
    );

    const answerLines = fields
      .map((f) => {
        const val = (answers[f.id] || "").trim();
        if (!val) return null;
        return `${stripAsterisks(f.label)}: ${val}`;
      })
      .filter(Boolean);

    const userText =
      answerLines.length > 0
        ? `Aquí tienes los datos solicitados:\n${answerLines.join("\n")}`
        : `Datos completados para la operación.`;

    handleSendMessage(undefined, stripAsterisks(userText));
  };

  const handleSendMessage = async (
    e?: React.FormEvent,
    customText?: string
  ) => {
    if (e) e.preventDefault();
    const textToSend = typeof customText === "string" ? customText.trim() : inputMessage.trim();
    if (!textToSend || isLoading || isTyping) return;
    const failWith = (content: string) =>
      setMessages((prev) => [
        ...prev,
        { id: `error-${Date.now()}`, role: "assistant", content, timestamp: new Date(), retryText: textToSend },
      ]);

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: stripAsterisks(textToSend),
      timestamp: new Date(),
    };

    // Los mensajes de error no se envían al modelo como contexto
    const newHistory = [...messages.filter((m) => !m.retryText), userMsg];
    setMessages(newHistory);
    if (!customText) {
      setInputMessage("");
    }
    setIsLoading(true);

    if (startedInDemoRef.current || isDemoMode()) {
      const reply = DEMO_REPLIES[demoReplyIndexRef.current % DEMO_REPLIES.length];
      demoReplyIndexRef.current += 1;
      const tid = window.setTimeout(() => {
        setIsLoading(false);
        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-demo-${Date.now()}`,
            role: "assistant",
            content: reply,
            timestamp: new Date(),
          },
        ]);
      }, 300);
      abortTimeoutsRef.current.push(tid);
      return;
    }

    try {
      const token =
        typeof window !== "undefined"
          ? localStorage.getItem("fydry_token") ||
            localStorage.getItem("fydry_access_token")
          : null;

      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          messages: newHistory.map((m) => ({
            role: m.role,
            content: stripAsterisks(m.content),
          })),
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok || data?.error || (!data?.message && !data?.tool_call)) {
        setIsLoading(false);
        // 401/429/503 traen un mensaje claro desde el servidor
        const known = [401, 429, 503].includes(response.status) && typeof data?.message === "string";
        failWith(known ? data.message : "No pude responder en este momento. Toca Reintentar en unos segundos.");
        return;
      }

      const fullAssistantText = sanitizeAssistantText(data.message || "");
      const toolCall = data.tool_call;
      const chunks = splitAssistantResponse(fullAssistantText);

      setIsLoading(false);

      const isValidToolCall = Boolean(
        toolCall &&
          typeof toolCall.name === "string" &&
          ALLOWED_TOOLS.has(toolCall.name)
      );

      // Si la herramienta solicitada es request_missing_details
      if (isValidToolCall && toolCall.name === "request_missing_details") {
        const rawArgs = toolCall.arguments || {};
        const actionType = String(rawArgs.action_type || "expense");
        const formPrompt = stripAsterisks(
          rawArgs.message || data.message || "Por favor, completa los siguientes datos para continuar:"
        );
        const fieldsList: MissingDetailField[] = Array.isArray(rawArgs.fields)
          ? rawArgs.fields.map((f: any, idx: number) => ({
              id: String(f.id || `field_${idx}`),
              label: stripAsterisks(String(f.label || "Dato solicitado")),
              placeholder: f.placeholder ? stripAsterisks(String(f.placeholder)) : undefined,
              type: f.type || "text",
              value: f.value ? stripAsterisks(String(f.value)) : undefined,
              suggestions: Array.isArray(f.suggestions)
                ? f.suggestions.map((s: any) => stripAsterisks(String(s)))
                : undefined,
            }))
          : [];

        const generalSuggestions = Array.isArray(rawArgs.suggestions)
          ? rawArgs.suggestions.map((s: any) => stripAsterisks(String(s)))
          : undefined;

        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-missing-${Date.now()}`,
            role: "assistant",
            content: formPrompt,
            timestamp: new Date(),
            missingDetails: {
              action_type: actionType,
              message: formPrompt,
              fields: fieldsList,
              suggestions: generalSuggestions,
              isSubmitted: false,
            },
          },
        ]);
        return;
      }

      // Si no hay tool call o la herramienta no está permitida, mostrar como mensaje conversacional normal
      if (!isValidToolCall) {
        if (chunks.length <= 1) {
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-${Date.now()}`,
              role: "assistant",
              content: chunks[0] || "",
              timestamp: new Date(),
            },
          ]);
        } else {
          // Despliegue progresivo
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-${Date.now()}-0`,
              role: "assistant",
              content: chunks[0],
              timestamp: new Date(),
            },
          ]);

          let accumulatedDelay = 0;
          for (let i = 1; i < chunks.length; i++) {
            const chunk = chunks[i];
            const isLast = i === chunks.length - 1;

            accumulatedDelay += 500;
            const tid1 = window.setTimeout(() => {
              setIsTyping(true);
            }, accumulatedDelay - 350);
            abortTimeoutsRef.current.push(tid1);

            const tid2 = window.setTimeout(() => {
              setMessages((prev) => [
                ...prev,
                {
                  id: `assistant-${Date.now()}-${i}`,
                  role: "assistant",
                  content: chunk,
                  timestamp: new Date(),
                },
              ]);
              if (isLast) {
                setIsTyping(false);
              }
            }, accumulatedDelay);
            abortTimeoutsRef.current.push(tid2);
          }
        }
        return;
      }

      // Hay una o varias herramientas para ejecutar (una tarjeta por operación)
      const calls: typeof toolCall[] = (Array.isArray(data.tool_calls) && data.tool_calls.length > 0 ? data.tool_calls : [toolCall])
        .filter((c: { name?: unknown }) => typeof c?.name === "string" && ALLOWED_TOOLS.has(c.name as string) && c.name !== "request_missing_details");
      for (let i = 0; i < calls.length; i++) {
        await handleToolCall(calls[i], i === 0 ? fullAssistantText : "");
      }
    } catch (error) {
      console.error("[AiAssistantChat] Error al comunicarse con la IA:", error);
      setIsLoading(false);
      setIsTyping(false);
      failWith("No pude conectar con Camila. Revisa tu conexión y toca Reintentar.");
    }
  };

  const handleToolCall = async (toolCall: { name: string; arguments?: Record<string, unknown> }, fullAssistantText: string) => {
    {
      const toolArgs = { ...(toolCall.arguments || {}) };
      if (toolCall.name === "create_expense" || toolCall.name === "create_budget") {
        toolArgs.category = findClosestCategory(String(toolArgs.category || ""), "expense");
      } else if (toolCall.name === "create_income") {
        toolArgs.category = findClosestCategory(String(toolArgs.category || ""), "income");
      }

      // Validación y verificación de cuentas y métodos de pago registrados
      if (toolCall.name === "create_expense") {
        if (accountsList.length === 0) {
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-warn-${Date.now()}`,
              role: "assistant",
              content:
                "Aún no tienes cuentas registradas en FyDry. Para registrar este gasto, primero necesitas crear una cuenta. ¿Deseas que registremos una cuenta primero?",
              timestamp: new Date(),
            },
          ]);
          return;
        }

        const rawAccount = String(toolArgs.account || "").trim();
        const matchedAcc = findMatchingAccount(rawAccount, accountsList);

        if (!matchedAcc) {
          const methodStr = rawAccount || "ese método de pago";
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-missing-${Date.now()}`,
              role: "assistant",
              content: `Veo que mencionas pagar con "${methodStr}", pero no está registrado entre tus cuentas de FyDry. Selecciona a continuación a cuál de tus cuentas deseas asociar el gasto:`,
              timestamp: new Date(),
              missingDetails: {
                action_type: "expense",
                message: `Veo que mencionas pagar con "${methodStr}", pero no está registrado entre tus cuentas de FyDry. Selecciona la cuenta a debitar:`,
                fields: [
                  {
                    id: "account",
                    label: "Selecciona una de tus cuentas registradas",
                    type: "account_select",
                  },
                ],
                isSubmitted: false,
              },
            },
          ]);
          return;
        }

        toolArgs.account = matchedAcc.name;
      } else if (toolCall.name === "create_income") {
        if (accountsList.length === 0) {
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-warn-${Date.now()}`,
              role: "assistant",
              content:
                "Aún no tienes cuentas registradas en FyDry. Para registrar este ingreso, primero necesitas crear una cuenta. ¿Deseas que registremos una cuenta primero?",
              timestamp: new Date(),
            },
          ]);
          return;
        }

        const rawAccount = String(toolArgs.account || "").trim();
        const matchedAcc = findMatchingAccount(rawAccount, accountsList);

        if (!matchedAcc) {
          const methodStr = rawAccount || "esa cuenta";
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-missing-${Date.now()}`,
              role: "assistant",
              content: `Veo que mencionas recibir el ingreso en "${methodStr}", pero no está registrado entre tus cuentas de FyDry. Selecciona a continuación a cuál de tus cuentas deseas asociar el ingreso:`,
              timestamp: new Date(),
              missingDetails: {
                action_type: "income",
                message: `Veo que mencionas recibir el ingreso en "${methodStr}", pero no está registrado entre tus cuentas de FyDry. Selecciona la cuenta de destino:`,
                fields: [
                  {
                    id: "account",
                    label: "Selecciona una de tus cuentas registradas",
                    type: "account_select",
                  },
                ],
                isSubmitted: false,
              },
            },
          ]);
          return;
        }

        toolArgs.account = matchedAcc.name;
      } else if (toolCall.name === "create_transfer") {
        if (accountsList.length === 0) {
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-warn-${Date.now()}`,
              role: "assistant",
              content:
                "Aún no tienes cuentas registradas en FyDry. Para realizar una transferencia, primero necesitas crear cuentas. ¿Deseas que registremos una cuenta primero?",
              timestamp: new Date(),
            },
          ]);
          return;
        }

        const rawFrom = String(toolArgs.from_account || "").trim();
        const rawTo = String(toolArgs.to_account || "").trim();
        const matchedFrom = findMatchingAccount(rawFrom, accountsList);
        const matchedTo = findMatchingAccount(rawTo, accountsList);

        if (!matchedFrom || !matchedTo) {
          const missing = !matchedFrom
            ? rawFrom || "la cuenta de origen"
            : rawTo || "la cuenta de destino";
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-missing-${Date.now()}`,
              role: "assistant",
              content: `Veo que mencionas "${missing}", pero no está registrada entre tus cuentas de FyDry. Selecciona las cuentas para realizar la transferencia:`,
              timestamp: new Date(),
              missingDetails: {
                action_type: "transfer",
                message: `Selecciona las cuentas para realizar la transferencia:`,
                fields: [
                  {
                    id: "from_account",
                    label: "Cuenta de Origen",
                    type: "account_select",
                  },
                  {
                    id: "to_account",
                    label: "Cuenta de Destino",
                    type: "account_select",
                  },
                ],
                isSubmitted: false,
              },
            },
          ]);
          return;
        }

        toolArgs.from_account = matchedFrom.name;
        toolArgs.to_account = matchedTo.name;
      } else if (toolCall.name === "pay_debt") {
        if (accountsList.length > 0) {
          const rawFrom = String(toolArgs.from_account || "").trim();
          const matchedFrom = findMatchingAccount(rawFrom, accountsList);

          if (!matchedFrom) {
            const fromAccountName = toolArgs.from_account || rawFrom || "esa cuenta";
            setMessages((prev) => [
              ...prev,
              {
                id: `assistant-missing-${Date.now()}`,
                role: "assistant",
                content: `Veo que deseas abonar usando "${fromAccountName}", pero no está registrada entre tus cuentas de FyDry. Selecciona la cuenta desde la cual deseas abonar:`,
                timestamp: new Date(),
                missingDetails: {
                  action_type: "pay_debt",
                  message: `Selecciona la cuenta para realizar el abono a la deuda:`,
                  fields: [
                    {
                      id: "from_account",
                      label: "Cuenta a Debitar",
                      type: "account_select",
                    },
                  ],
                  isSubmitted: false,
                },
              },
            ]);
            return;
          }

          toolArgs.from_account = matchedFrom.name;
        }
      }

      const pendingAction: PendingAction = {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: toolCall.name,
        arguments: toolArgs,
        status: requireConfirmation ? "pending" : "executing",
      };

      if (requireConfirmation) {
        // Flujo con confirmación del usuario
        const msgContent =
          fullAssistantText.trim() || "He preparado los datos de la operación para tu confirmación:";

        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-action-${pendingAction.id}`,
            role: "assistant",
            content: msgContent,
            timestamp: new Date(),
            pendingAction,
          },
        ]);
      } else {
        // Flujo automático sin confirmación intermedia
        if (fullAssistantText.trim()) {
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-text-${Date.now()}`,
              role: "assistant",
              content: fullAssistantText,
              timestamp: new Date(),
            },
          ]);
        }
        // Ejecución inmediata
        await executeAction(pendingAction);
      }
    }
  };

  return (
    <>
      {/* 1. Botón Flotante con Icono de Robot */}
      <AnimatePresence>
        {!isOpen && (
          <motion.button
            key="floating-ai-button"
            type="button"
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: hidden ? 0 : 1, y: hidden ? 120 : 0 }}
            exit={{ scale: 0.8, opacity: 0 }}
            transition={{ duration: 0.3, ease: "easeInOut" }}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setIsOpen(true)}
            title="Camila · Asistente de Bienestar Financiero"
            aria-label="Abrir chat con Camila"
            style={hidden ? { pointerEvents: "none" } : undefined}
            className="fixed bottom-28 md:bottom-6 right-5 md:right-6 z-40 bg-[#080A0E] text-white border border-cyan-500/30 hover:border-cyan-400/60 shadow-xl rounded-2xl w-13 h-13 min-w-[52px] min-h-[52px] flex items-center justify-center transition-all cursor-pointer group overflow-visible"
          >
            <div className="w-full h-full rounded-2xl overflow-hidden flex items-center justify-center">
              <CamilaFace expression="happy" interactiveGaze={false} />
            </div>
            <span className="absolute -top-1 -right-1 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* 2. Ventana de Chat */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="ai-chat-window"
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            role="dialog"
            aria-label="Camila · Asistente FyDry"
            className={`fixed inset-0 sm:inset-auto sm:bottom-6 sm:right-6 z-50 bg-white sm:rounded-3xl sm:border border-zinc-200/90 shadow-2xl shadow-zinc-950/20 flex flex-col overflow-hidden transition-[width,height] duration-300 ${
              isExpanded
                ? "sm:w-[640px] sm:h-[720px] sm:max-h-[calc(100vh-3rem)]"
                : "sm:w-[400px] sm:h-[600px] sm:max-h-[calc(100vh-3rem)]"
            }`}
          >
            {/* Header del Chat */}
            <div className="px-4 py-3 border-b border-zinc-100 flex items-center justify-between bg-zinc-50/80 backdrop-blur-sm select-none relative shrink-0">
              {/* Lado Izquierdo: Menú de Tres Puntos */}
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 transition-colors cursor-pointer"
                  title="Opciones de chat"
                  aria-label="Opciones de chat"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                {/* Dropdown del Menú */}
                <AnimatePresence>
                  {menuOpen && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95, y: -4 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: -4 }}
                      transition={{ duration: 0.12 }}
                      className="absolute left-0 mt-1.5 w-48 bg-white rounded-xl shadow-lg border border-zinc-100 py-1 z-50 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setIsExpanded((prev) => !prev);
                          setMenuOpen(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 transition-colors cursor-pointer text-left"
                      >
                        {isExpanded ? (
                          <>
                            <Minimize2 className="w-3.5 h-3.5 text-zinc-500" />
                            <span>Restaurar tamaño</span>
                          </>
                        ) : (
                          <>
                            <Maximize2 className="w-3.5 h-3.5 text-zinc-500" />
                            <span>Agrandar chat</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setIsSettingsOpen(true);
                          setMenuOpen(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 transition-colors cursor-pointer text-left"
                      >
                        <Settings className="w-3.5 h-3.5 text-zinc-500" />
                        <span>Configuración</span>
                      </button>

                      <div className="h-px bg-zinc-100 my-1" />

                      <button
                        type="button"
                        onClick={handleClearChat}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-red-600 hover:bg-red-50/70 transition-colors cursor-pointer text-left"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-red-500" />
                        <span>Limpiar chat</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Centro: Identidad del Asistente */}
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-7 rounded-xl bg-[#080A0E] border border-cyan-500/30 flex items-center justify-center shadow-xs shrink-0 overflow-hidden">
                  <CamilaFace
                    expression={isLoading ? "thinking" : isTyping ? "happy" : "neutral"}
                    speaking={isTyping}
                    interactiveGaze={false}
                  />
                </div>
                <div className="flex flex-col">
                  <span className="text-xs font-semibold text-zinc-900 tracking-tight leading-tight">
                    Camila
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    <span className="text-[10px] text-zinc-500 font-medium">
                      Bienestar Financiero
                    </span>
                  </div>
                </div>
              </div>

              {/* Lado Derecho: Botón Cerrar (X) */}
              <button
                type="button"
                onClick={() => {
                  handleCancelRecording();
                  setIsOpen(false);
                  setMenuOpen(false);
                  setIsSettingsOpen(false);
                }}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-200/60 transition-colors cursor-pointer"
                title="Cerrar chat"
                aria-label="Cerrar chat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal de Configuración Accesible */}
            <AnimatePresence>
              {isSettingsOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 10 }}
                  transition={{ duration: 0.15 }}
                  className="absolute inset-0 z-30 bg-white/95 backdrop-blur-md flex flex-col p-5"
                >
                  <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-zinc-100 flex items-center justify-center text-zinc-900">
                        <Settings className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-xs font-semibold text-zinc-900 tracking-tight">
                          Configuración de Camila
                        </h3>
                        <p className="text-[10px] text-zinc-500 font-medium">
                          Preferencias de ejecución y seguridad
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsSettingsOpen(false)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex-1 py-4 space-y-4 overflow-y-auto">
                    <div className="p-3.5 bg-zinc-50/90 rounded-2xl border border-zinc-100 flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <label
                          htmlFor="confirm-actions-toggle"
                          className="text-xs font-semibold text-zinc-900 block cursor-pointer"
                        >
                          Pedir confirmación antes de registrar acciones
                        </label>
                        <p className="text-[11px] text-zinc-500 leading-relaxed">
                          Al estar activo, el asistente mostrará una tarjeta de confirmación antes de registrar gastos, ingresos, transferencias, presupuestos o deudas. Si lo desactivas, se registrarán de inmediato al tener todos los datos.
                        </p>
                      </div>

                      <button
                        id="confirm-actions-toggle"
                        type="button"
                        role="switch"
                        aria-checked={requireConfirmation}
                        onClick={() => handleToggleConfirmation(!requireConfirmation)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                          requireConfirmation ? "bg-emerald-700" : "bg-zinc-300"
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            requireConfirmation ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-zinc-100 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setIsSettingsOpen(false)}
                      className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-medium transition-colors cursor-pointer"
                    >
                      Guardar y volver
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Cuerpo de Mensajes */}
            <div
              className="flex-1 overflow-y-auto p-4 space-y-3 scroll-smooth bg-linear-to-b from-zinc-50/40 to-white"
              aria-live="polite"
              aria-relevant="additions"
            >
              {messages.map((msg) => {
                const isUser = msg.role === "user";

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      isUser ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`text-xs sm:text-[13px] leading-relaxed ${
                        msg.missingDetails ? "w-full max-w-[95%] sm:max-w-[90%]" : "max-w-[85%]"
                      } rounded-2xl px-3.5 py-2.5 shadow-2xs whitespace-pre-line ${
                        isUser
                          ? "bg-emerald-700 text-white rounded-br-xs"
                          : "bg-zinc-100 text-zinc-800 rounded-bl-xs border border-zinc-200/50"
                      }`}
                    >
                      {stripAsterisks(msg.content)}

                      {/* Fila de botones rápidos de cuentas si el asistente menciona cuentas o pide seleccionar cuenta */}
                      {!isUser &&
                        !msg.missingDetails &&
                        !msg.pendingAction &&
                        accountsList.length > 0 &&
                        shouldShowAccountPills(msg.content) && (
                          <div className="mt-3 pt-2.5 border-t border-zinc-200/70 space-y-1.5">
                            <span className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider block">
                              Cuentas disponibles (toca para seleccionar):
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {accountsList.map((acc) => (
                                <button
                                  key={acc.id || acc.name}
                                  type="button"
                                  onClick={() =>
                                    handleSendMessage(
                                      undefined,
                                      `Usar cuenta ${stripAsterisks(acc.name)}`
                                    )
                                  }
                                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-700 hover:text-white text-zinc-800 border border-zinc-200 shadow-2xs text-xs font-medium transition-all cursor-pointer group"
                                >
                                  <Wallet className="w-3.5 h-3.5 text-zinc-400 group-hover:text-emerald-400 shrink-0" />
                                  <span>{stripAsterisks(acc.name)}</span>
                                  <span className="text-[10px] text-zinc-400 group-hover:text-zinc-300">
                                    · {formatMoney(Number(acc.balance || 0), acc.currency)}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                      {/* Tarjeta interactiva con inputs para datos solicitados */}
                      {msg.missingDetails && (
                        <MissingDetailsForm
                          messageId={msg.id}
                          missingDetails={msg.missingDetails}
                          accountsList={accountsList}
                          onSubmit={handleMissingDetailsSubmit}
                        />
                      )}

                      {msg.retryText && (
                        <button
                          type="button"
                          onClick={() => {
                            setMessages((prev) => prev.filter((m) => m.id !== msg.id));
                            handleSendMessage(undefined, msg.retryText);
                          }}
                          disabled={isLoading || isTyping}
                          className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-zinc-200 text-[11px] font-semibold text-zinc-800 hover:bg-emerald-700 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          Reintentar
                        </button>
                      )}

                      {/* Tarjeta interactiva de acción si existe */}
                      {msg.pendingAction && (
                        <ActionCard
                          accounts={accountsList}
                          taxRate={taxRate}
                          action={msg.pendingAction}
                          onConfirm={() => executeAction(msg.pendingAction!, msg.id)}
                          onCancel={() => handleCancelAction(msg.id)}
                        />
                      )}
                    </div>
                  </div>
                );
              })}

              {messages.length === 1 && !isLoading && (
                <div className="flex flex-wrap gap-1.5 pt-1" aria-label="Sugerencias">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => handleSendMessage(undefined, prompt)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-zinc-200 text-xs text-zinc-700 hover:border-zinc-950 hover:text-zinc-950 shadow-2xs transition-colors cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                      {prompt}
                    </button>
                  ))}
                </div>
              )}

              {/* Indicador visual de carga y escritura unificado (Tres puntos en movimiento) */}
              {(isLoading || isTyping) && (
                <div role="status" aria-label="Camila está escribiendo" className="flex items-center gap-1.5 py-2 px-3 bg-zinc-100 border border-zinc-200/50 rounded-2xl w-fit rounded-bl-xs">
                  <span className="w-1.5 h-1.5 bg-zinc-400 rounded-full animate-bounce [animation-delay:-0.3s]"></span>
                  <span className="w-1.5 h-1.5 bg-zinc-400 rounded-full animate-bounce [animation-delay:-0.15s]"></span>
                  <span className="w-1.5 h-1.5 bg-zinc-400 rounded-full animate-bounce"></span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Aviso inline de micrófono / transcripción */}
            {voiceNotice && (
              <div
                role={voiceNotice.tone === "error" ? "alert" : "status"}
                className={`px-3 py-1.5 text-[11px] font-medium border-t flex items-center justify-between gap-2 shrink-0 ${
                  voiceNotice.tone === "error"
                    ? "bg-rose-50 text-rose-700 border-rose-200/70"
                    : "bg-amber-50 text-amber-900 border-amber-200/70"
                }`}
              >
                <span>{voiceNotice.text}</span>
                <button
                  type="button"
                  onClick={() => setVoiceNotice(null)}
                  aria-label="Cerrar aviso"
                  className="p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Input y Enviar */}
            <form
              onSubmit={handleSendMessage}
              className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-zinc-100 bg-white flex items-end gap-2 shrink-0"
            >
              {isRecording ? (
                <div className="flex-1 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200/80">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                    <span className="text-xs font-semibold text-rose-800 truncate">
                      Grabando · {formatRecordingTime(recordingSeconds)} / 1:00
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleCancelRecording}
                      title="Cancelar grabación"
                      aria-label="Cancelar grabación"
                      className="p-1.5 rounded-lg text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleStopRecording}
                      title="Detener y transcribir"
                      aria-label="Detener y transcribir"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Transcribir</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={inputMessage}
                    maxLength={1500}
                    aria-label="Mensaje para Camila"
                    onChange={(e) => {
                      setInputMessage(e.target.value);
                      if (voiceNotice) setVoiceNotice(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        handleSendMessage();
                      }
                    }}
                    placeholder={
                      isTranscribing
                        ? "Transcribiendo audio..."
                        : "Ej. Gasté 1,500 en la cena con la Visa"
                    }
                    disabled={isLoading || isTyping || isTranscribing}
                    className="flex-1 resize-none bg-zinc-50 hover:bg-zinc-100/70 focus:bg-white text-sm sm:text-[13px] leading-5 text-zinc-900 placeholder:text-zinc-400 border border-zinc-200 rounded-xl px-3 py-2 outline-none focus:border-zinc-950 focus:ring-1 focus:ring-zinc-950 transition-all disabled:opacity-60"
                  />
                  {micSupported && (
                    <button
                      type="button"
                      onClick={handleStartRecording}
                      disabled={isLoading || isTyping || isTranscribing}
                      title="Dictar con micrófono"
                      aria-label="Dictar con micrófono"
                      className="p-2.5 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-700 hover:text-zinc-950 active:scale-95 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
                    >
                      {isTranscribing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Mic className="w-4 h-4" />
                      )}
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={!inputMessage.trim() || isLoading || isTyping || isTranscribing}
                    title="Enviar mensaje"
                    aria-label="Enviar mensaje"
                    className="p-2.5 rounded-xl bg-emerald-700 text-white hover:bg-emerald-800 active:scale-95 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </>
              )}
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
