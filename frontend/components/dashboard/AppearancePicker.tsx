"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { APPEARANCE_EVENT, getAppearance, resolvesDark, setAppearance, type Appearance } from "@/lib/appearance";

/** Teléfono en miniatura (colores fijos: se ve igual en claro y en oscuro). */
function PhonePreview({ dark }: { dark: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`relative w-16 h-28 rounded-[14px] overflow-hidden border shadow-sm ${
        dark ? "bg-[#000000] border-[#38383a]" : "bg-[#f2f2f7] border-[#d1d1d6]"
      }`}
    >
      <div className="absolute -top-3 -left-3 w-10 h-10 rounded-full bg-[#9a3850] blur-md opacity-80" />
      <div className="absolute bottom-0 inset-x-0 h-10 bg-gradient-to-t from-[#6e2234] to-transparent opacity-80" />
      <div className={`relative mt-3 text-center text-[10px] font-semibold ${dark ? "text-[#ffffff]" : "text-[#1c1c1e]"}`}>
        9:41
      </div>
      {[0, 1].map((i) => (
        <div key={i} className={`relative mx-1.5 mt-1.5 h-4 rounded-md ${dark ? "bg-[#2c2c2e]" : "bg-[#ffffff]"}`} />
      ))}
    </div>
  );
}

export default function AppearancePicker() {
  const { language } = useLanguage();
  const isEn = language === "en";
  const [appearance, setLocal] = useState<Appearance>("auto");
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      setLocal(getAppearance());
      setSystemDark(mql.matches);
    };
    const first = window.setTimeout(sync, 0);
    mql.addEventListener("change", sync);
    window.addEventListener(APPEARANCE_EVENT, sync);
    return () => {
      window.clearTimeout(first);
      mql.removeEventListener("change", sync);
      window.removeEventListener(APPEARANCE_EVENT, sync);
    };
  }, []);

  const isAuto = appearance === "auto";
  const showingDark = isAuto ? systemDark : resolvesDarkSafe(appearance);

  const options: { value: "light" | "dark"; label: string }[] = [
    { value: "light", label: isEn ? "Light" : "Claro" },
    { value: "dark", label: isEn ? "Dark" : "Oscuro" },
  ];

  return (
    <div className="space-y-2">
      <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
        {isEn ? "Appearance" : "Aspecto"}
      </div>
      <div className="rounded-2xl border border-zinc-200 bg-white overflow-hidden">
        <div role="radiogroup" aria-label={isEn ? "Appearance" : "Aspecto"} className="grid grid-cols-2 py-4">
          {options.map((opt) => {
            const selected = (opt.value === "dark") === showingDark;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setAppearance(opt.value)}
                className="flex flex-col items-center gap-2 cursor-pointer"
              >
                <PhonePreview dark={opt.value === "dark"} />
                <span className="text-sm text-zinc-950">{opt.label}</span>
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${
                    selected ? "bg-emerald-700 text-white" : "border-2 border-zinc-300"
                  }`}
                >
                  {selected && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-4 px-4 py-3 border-t border-zinc-200">
          <div>
            <div className="text-sm text-zinc-950">{isEn ? "Automatic" : "Automático"}</div>
            <div className="text-[11px] text-zinc-400">
              {isEn ? "Follows your phone or computer" : "Sigue el modo de tu teléfono o computadora"}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={isAuto}
            aria-label={isEn ? "Automatic" : "Automático"}
            // Al apagar Automático se queda fijo el modo que se está viendo, como en el iPhone
            onClick={() => setAppearance(isAuto ? (showingDark ? "dark" : "light") : "auto")}
            className={`relative shrink-0 w-[51px] h-[31px] rounded-full transition-colors duration-200 cursor-pointer ${
              isAuto ? "bg-[#34c759]" : "bg-zinc-300"
            }`}
          >
            <span
              className={`absolute top-[2px] left-[2px] w-[27px] h-[27px] rounded-full bg-[#ffffff] shadow-md transition-transform duration-200 ${
                isAuto ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>
    </div>
  );
}

const resolvesDarkSafe = (value: Appearance) => (typeof window === "undefined" ? false : resolvesDark(value));
