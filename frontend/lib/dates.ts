const MONTHS = {
  es: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

/** "2026-12-01" → "1 dic"; con año si no es el actual. Lo que no sea fecha ISO se devuelve igual. */
export function formatDay(date: string | null | undefined, lang: string = "es", now: Date = new Date()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date || "");
  if (!m) return date || "";
  const month = MONTHS[lang === "en" ? "en" : "es"][Number(m[2]) - 1];
  if (!month) return date || "";
  const day = Number(m[3]);
  const base = lang === "en" ? `${month} ${day}` : `${day} ${month}`;
  return Number(m[1]) === now.getFullYear() ? base : lang === "en" ? `${base}, ${m[1]}` : `${base} ${m[1]}`;
}
