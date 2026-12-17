import { Mail } from "lucide-react";

const COMPATIBLE_BANKS = [
  { name: "Banco Popular", accent: "tracking-tight font-semibold" },
  { name: "BHD", accent: "tracking-widest font-bold" },
  { name: "Banreservas", accent: "tracking-tight font-semibold" },
  { name: "Qik", accent: "tracking-normal font-bold" },
];

export default function CompatibleBanks() {
  return (
    <section
      aria-label="Bancos compatibles en República Dominicana"
      className="py-10 sm:py-12 bg-white border-b border-zinc-200/80"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 text-center">
        <div className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-zinc-500 mb-6">
          <Mail className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
          <span>Pensado para tus bancos en República Dominicana</span>
        </div>

        <ul className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
          {COMPATIBLE_BANKS.map((bank) => (
            <li
              key={bank.name}
              className="px-5 py-2.5 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-zinc-800 text-sm sm:text-base select-none"
            >
              <span className={bank.accent}>{bank.name}</span>
            </li>
          ))}
        </ul>

        <p className="mt-5 text-[11px] sm:text-xs text-zinc-500 max-w-xl mx-auto">
          Compatible mediante alertas de correo bancario. Las marcas pertenecen a sus respectivos dueños.
        </p>
      </div>
    </section>
  );
}
