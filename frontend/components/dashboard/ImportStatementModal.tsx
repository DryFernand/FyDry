"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import {
  commitImportApi,
  fetchAccountsApi,
  parseImportPdfApi,
  previewImportDedupeApi,
  type CommitImportResponse,
  type ImportRowInput,
} from "@/lib/api";
import {
  guessColumnMapping,
  mapCsvRowsToImport,
  parseCsv,
  type CsvColumnMapping,
} from "@/lib/csvParser";
import { formatMoney } from "@/lib/money";
import { useCategories } from "@/lib/useCategories";
import { useLanguage } from "@/context/LanguageContext";
import type { AccountItem } from "./types";
import { useEscapeKey } from "./ConfirmDialog";

const MAX_PDF_BYTES = 4 * 1024 * 1024;
const MAX_CSV_BYTES = 5 * 1024 * 1024;

interface EditablePreviewRow {
  index: number;
  date: string;
  description: string;
  amount: number;
  kind: "expense" | "income";
  category: string;
  isDuplicate: boolean;
  error: string | null;
  selected: boolean;
}

interface ImportStatementModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts?: AccountItem[];
}

export default function ImportStatementModal({
  isOpen,
  onClose,
  accounts: externalAccounts,
}: ImportStatementModalProps) {
  const { language } = useLanguage();
  const isEn = language === "en";
  const tr = (es: string, en: string) => (isEn ? en : es);
  const { expense: expenseCategories, income: incomeCategories } = useCategories();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [accounts, setAccounts] = useState<AccountItem[]>(externalAccounts ?? []);
  const [accountId, setAccountId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<CsvColumnMapping>({
    date: -1,
    description: -1,
    amount: -1,
    debit: -1,
    credit: -1,
  });
  const [previewRows, setPreviewRows] = useState<EditablePreviewRow[]>([]);
  const [pdfMeta, setPdfMeta] = useState<{ pages: number; source: "regex" | "ai" } | null>(null);
  const [commitResult, setCommitResult] = useState<CommitImportResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const committingRef = useRef(false);

  const resetState = () => {
    setStep(1);
    setFile(null);
    setCsvHeaders([]);
    setCsvRows([]);
    setPreviewRows([]);
    setPdfMeta(null);
    setCommitResult(null);
    setBusy(false);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleClose = () => {
    if (busy) return;
    resetState();
    onClose();
  };

  useEscapeKey(isOpen, handleClose);

  useEffect(() => {
    if (!isOpen) return;
    let alive = true;
    const syncAccounts = async () => {
      const list =
        externalAccounts && externalAccounts.length > 0
          ? externalAccounts
          : await fetchAccountsApi().catch(() => [] as AccountItem[]);
      if (!alive) return;
      setAccounts(list);
      if (list.length > 0) {
        setAccountId((prev) => prev || list[0].id);
      }
    };
    const tid = window.setTimeout(() => void syncAccounts(), 0);
    return () => {
      alive = false;
      window.clearTimeout(tid);
    };
  }, [isOpen, externalAccounts]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId) ?? accounts[0] ?? null,
    [accounts, accountId]
  );

  const selectedCount = useMemo(
    () => previewRows.filter((r) => r.selected && !r.error).length,
    [previewRows]
  );

  const runPreviewDedupe = async (rows: ImportRowInput[]) => {
    if (!accountId) {
      setError(tr("Selecciona una cuenta destino.", "Select a destination account."));
      return;
    }
    if (rows.length === 0) {
      setError(
        tr(
          "No se encontraron filas válidas para importar.",
          "No valid rows were found to import."
        )
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await previewImportDedupeApi(accountId, rows);
      const mapped: EditablePreviewRow[] = res.rows.map((r) => {
        const cats = r.kind === "income" ? incomeCategories : expenseCategories;
        const fallbackCat = cats[0] || "";
        const category =
          r.suggested_category && cats.includes(r.suggested_category)
            ? r.suggested_category
            : r.suggested_category || fallbackCat;
        return {
          index: r.index,
          date: r.date,
          description: r.description,
          amount: r.amount,
          kind: r.kind,
          category,
          isDuplicate: Boolean(r.is_duplicate),
          error: r.error ?? null,
          selected: !r.is_duplicate && !r.error,
        };
      });
      setPreviewRows(mapped);
      setStep(3);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr("No se pudo generar la vista previa.", "Could not generate preview.")
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const picked = e.target.files?.[0] ?? null;
    if (!picked) {
      setFile(null);
      return;
    }
    const nameLower = picked.name.toLowerCase();
    const isCsv = nameLower.endsWith(".csv") || picked.type === "text/csv";
    const isPdf = nameLower.endsWith(".pdf") || picked.type === "application/pdf";
    if (!isCsv && !isPdf) {
      setError(tr("Solo se permiten archivos .csv o .pdf.", "Only .csv or .pdf files are allowed."));
      setFile(null);
      return;
    }
    if (isPdf && picked.size > MAX_PDF_BYTES) {
      setError(tr("El PDF no puede superar los 4 MB.", "PDF files cannot exceed 4 MB."));
      setFile(null);
      return;
    }
    if (isCsv && picked.size > MAX_CSV_BYTES) {
      setError(tr("El CSV no puede superar los 5 MB.", "CSV files cannot exceed 5 MB."));
      setFile(null);
      return;
    }
    setFile(picked);
  };

  const handleStep1Next = async () => {
    if (!file || !accountId) {
      setError(tr("Elige una cuenta y un archivo CSV o PDF.", "Choose an account and a CSV or PDF file."));
      return;
    }
    setError(null);
    const isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";
    if (isPdf) {
      setBusy(true);
      try {
        const parsed = await parseImportPdfApi(file);
        setPdfMeta({ pages: parsed.pages, source: parsed.source });
        const rows: ImportRowInput[] = parsed.rows.map((r) => ({
          date: r.date,
          description: r.description,
          amount: r.amount,
          kind: r.kind,
        }));
        await runPreviewDedupe(rows);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : tr("No se pudo leer el archivo PDF.", "Could not parse the PDF file.")
        );
        setBusy(false);
      }
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseCsv(text);
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setError(tr("El archivo CSV está vacío.", "The CSV file is empty."));
        return;
      }
      setPdfMeta(null);
      setCsvHeaders(parsed.headers);
      setCsvRows(parsed.rows);
      setMapping(guessColumnMapping(parsed.headers));
      setStep(2);
    } catch {
      setError(tr("No se pudo leer el archivo CSV.", "Could not read the CSV file."));
    }
  };

  const handleStep2Next = async () => {
    const hasAmount = mapping.amount >= 0 || mapping.debit >= 0 || mapping.credit >= 0;
    if (mapping.date < 0 || mapping.description < 0 || !hasAmount) {
      setError(
        tr(
          "Asigna al menos fecha, descripción y monto (o Débito/Crédito).",
          "Assign at least Date, Description, and Amount (or Debit/Credit)."
        )
      );
      return;
    }
    const mapped = mapCsvRowsToImport(csvRows, mapping);
    await runPreviewDedupe(mapped);
  };

  const updateRow = (index: number, patch: Partial<EditablePreviewRow>) => {
    setPreviewRows((prev) => prev.map((r) => (r.index === index ? { ...r, ...patch } : r)));
  };

  const handleCommit = async () => {
    if (committingRef.current || !accountId || selectedCount === 0 || busy) return;
    committingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const payload: ImportRowInput[] = previewRows
        .filter((r) => r.selected && !r.error)
        .map((r) => ({
          date: r.date,
          description: r.description,
          amount: r.amount,
          kind: r.kind,
          category: r.category,
        }));
      const res = await commitImportApi(accountId, payload);
      setCommitResult(res);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("fydry_refresh_data"));
        window.dispatchEvent(new Event("fydry_storage_updated"));
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr("No se pudieron importar los movimientos.", "Could not import transactions.")
      );
    } finally {
      committingRef.current = false;
      setBusy(false);
    }
  };

  const selectClass =
    "w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white text-xs text-zinc-900 focus:outline-none focus:border-zinc-900 cursor-pointer";

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
          onClick={handleClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-statement-title"
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            className={`sheet-panel w-full ${
              step === 3 ? "max-w-4xl" : "max-w-xl"
            } bg-white rounded-3xl border border-zinc-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]`}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/70 flex items-center justify-center">
                  <Upload className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="import-statement-title" className="text-sm font-bold text-zinc-950">
                    {tr("Importar estado de cuenta", "Import bank statement")}
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    {tr(`Paso ${step} de 3`, `Step ${step} of 3`)} · CSV / PDF
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClose}
                disabled={busy}
                aria-label={tr("Cerrar", "Close")}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 transition-colors cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {commitResult ? (
                <div className="py-6 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h4 className="text-base font-bold text-zinc-950">
                    {tr("Importación completada", "Import completed")}
                  </h4>
                  <p className="text-xs text-zinc-600">
                    {tr(
                      `${commitResult.imported} importados · ${commitResult.skipped} omitidos · ${commitResult.errors.length} errores`,
                      `${commitResult.imported} imported · ${commitResult.skipped} skipped · ${commitResult.errors.length} errors`
                    )}
                  </p>
                  {commitResult.errors.length > 0 && (
                    <ul className="text-left max-w-md mx-auto rounded-xl bg-rose-50/70 border border-rose-200/70 p-3 space-y-1 text-[11px] text-rose-700 max-h-40 overflow-y-auto">
                      {commitResult.errors.map((e) => (
                        <li key={`${e.index}-${e.reason}`}>
                          #{e.index + 1}: {e.reason}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : step === 1 ? (
                <div className="space-y-4">
                  <div>
                    <label htmlFor="import-account" className="block text-xs font-semibold text-zinc-800 mb-1.5">
                      {tr("Cuenta destino", "Destination account")}
                    </label>
                    <select
                      id="import-account"
                      value={accountId}
                      onChange={(e) => setAccountId(e.target.value)}
                      className={selectClass}
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.currency})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="import-file" className="block text-xs font-semibold text-zinc-800 mb-1.5">
                      {tr("Archivo CSV o PDF", "CSV or PDF file")}
                    </label>
                    <input
                      ref={fileInputRef}
                      id="import-file"
                      type="file"
                      accept=".csv,.pdf,text/csv,application/pdf"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full p-6 rounded-2xl border-2 border-dashed border-zinc-200 hover:border-emerald-600 bg-zinc-50/60 hover:bg-emerald-50/30 transition-colors flex flex-col items-center gap-2 cursor-pointer"
                    >
                      {file ? (
                        file.name.toLowerCase().endsWith(".pdf") ? (
                          <FileText className="w-7 h-7 text-emerald-700" />
                        ) : (
                          <FileSpreadsheet className="w-7 h-7 text-emerald-700" />
                        )
                      ) : (
                        <Upload className="w-7 h-7 text-zinc-400" />
                      )}
                      <span className="text-xs font-semibold text-zinc-900">
                        {file ? file.name : tr("Haz clic para seleccionar un archivo", "Click to select a file")}
                      </span>
                      <span className="text-[11px] text-zinc-500">
                        {tr("CSV (hasta 5 MB) o PDF bancario (hasta 4 MB)", "CSV (up to 5 MB) or bank PDF (up to 4 MB)")}
                      </span>
                    </button>
                  </div>
                </div>
              ) : step === 2 ? (
                <div className="space-y-4">
                  <p className="text-xs text-zinc-600">
                    {tr(
                      "Confirma qué columna corresponde a cada campo. Puedes usar una sola columna de Monto (con signo) o separar Débito y Crédito.",
                      "Confirm which column matches each field. You can use a single signed Amount column or separate Debit and Credit."
                    )}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        { key: "date", label: tr("Fecha *", "Date *") },
                        { key: "description", label: tr("Descripción *", "Description *") },
                        { key: "amount", label: tr("Monto (único)", "Amount (single)") },
                        { key: "debit", label: tr("Débito (gasto)", "Debit (expense)") },
                        { key: "credit", label: tr("Crédito (ingreso)", "Credit (income)") },
                      ] as const
                    ).map((field) => (
                      <label key={field.key} className="space-y-1 text-xs">
                        <span className="font-semibold text-zinc-800 block">{field.label}</span>
                        <select
                          value={mapping[field.key]}
                          onChange={(e) =>
                            setMapping((prev) => ({ ...prev, [field.key]: Number(e.target.value) }))
                          }
                          className={selectClass}
                        >
                          <option value={-1}>{tr("— Ninguna —", "— None —")}</option>
                          {csvHeaders.map((h, idx) => (
                            <option key={`${h}-${idx}`} value={idx}>
                              {h || `${tr("Columna", "Column")} ${idx + 1}`}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600">
                    <span>
                      {tr(
                        `Revisa las filas antes de importar a ${selectedAccount?.name || "la cuenta"}.`,
                        `Review rows before importing into ${selectedAccount?.name || "the account"}.`
                      )}
                      {pdfMeta ? ` (${pdfMeta.pages} ${tr("pág.", "pp.")})` : ""}
                    </span>
                    <span className="font-semibold text-zinc-900">
                      {selectedCount} / {previewRows.length} {tr("seleccionados", "selected")}
                    </span>
                  </div>

                  <div className="border border-zinc-200 rounded-2xl overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-zinc-50 border-b border-zinc-200 text-[11px] uppercase tracking-wider text-zinc-500">
                        <tr>
                          <th className="p-2.5 w-8">
                            <input
                              type="checkbox"
                              aria-label={tr("Seleccionar todos", "Select all")}
                              checked={
                                previewRows.filter((r) => !r.error).length > 0 &&
                                previewRows.filter((r) => !r.error).every((r) => r.selected)
                              }
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setPreviewRows((prev) =>
                                  prev.map((r) => (r.error ? r : { ...r, selected: checked }))
                                );
                              }}
                              className="cursor-pointer accent-emerald-700"
                            />
                          </th>
                          <th className="p-2.5">{tr("Fecha", "Date")}</th>
                          <th className="p-2.5">{tr("Descripción", "Description")}</th>
                          <th className="p-2.5">{tr("Tipo", "Type")}</th>
                          <th className="p-2.5">{tr("Categoría", "Category")}</th>
                          <th className="p-2.5 text-right">{tr("Monto", "Amount")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {previewRows.map((row) => {
                          const cats = row.kind === "income" ? incomeCategories : expenseCategories;
                          return (
                            <tr key={row.index} className={row.selected ? "bg-white" : "bg-zinc-50/70 opacity-75"}>
                              <td className="p-2.5 align-middle">
                                <input
                                  type="checkbox"
                                  disabled={Boolean(row.error)}
                                  checked={row.selected}
                                  onChange={(e) => updateRow(row.index, { selected: e.target.checked })}
                                  aria-label={row.description}
                                  className="cursor-pointer accent-emerald-700 disabled:opacity-40"
                                />
                              </td>
                              <td className="p-2.5 whitespace-nowrap text-zinc-600">{row.date}</td>
                              <td className="p-2.5 max-w-[220px]">
                                <div className="truncate font-medium text-zinc-900" title={row.description}>
                                  {row.description}
                                </div>
                                {row.isDuplicate && (
                                  <span className="inline-block mt-0.5 text-[11px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200/70">
                                    {tr("Posible duplicado", "Possible duplicate")}
                                  </span>
                                )}
                                {row.error && (
                                  <span className="inline-block mt-0.5 text-[11px] font-medium text-rose-600">
                                    {row.error}
                                  </span>
                                )}
                              </td>
                              <td className="p-2.5">
                                <select
                                  value={row.kind}
                                  disabled={Boolean(row.error)}
                                  onChange={(e) => {
                                    const nextKind = e.target.value as "expense" | "income";
                                    const nextCats = nextKind === "income" ? incomeCategories : expenseCategories;
                                    updateRow(row.index, { kind: nextKind, category: nextCats[0] || "" });
                                  }}
                                  className="px-2 py-1 rounded-lg border border-zinc-200 bg-white text-[11px] text-zinc-800 cursor-pointer"
                                >
                                  <option value="expense">{tr("Gasto", "Expense")}</option>
                                  <option value="income">{tr("Ingreso", "Income")}</option>
                                </select>
                              </td>
                              <td className="p-2.5">
                                <select
                                  value={row.category}
                                  disabled={Boolean(row.error)}
                                  onChange={(e) => updateRow(row.index, { category: e.target.value })}
                                  className="px-2 py-1 rounded-lg border border-zinc-200 bg-white text-[11px] text-zinc-800 max-w-[160px] cursor-pointer"
                                >
                                  {cats.map((c) => (
                                    <option key={c} value={c}>
                                      {c}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td
                                className={`p-2.5 text-right whitespace-nowrap font-bold ${
                                  row.kind === "income" ? "text-emerald-700" : "text-zinc-950"
                                }`}
                              >
                                {row.kind === "income" ? "+" : "-"}
                                {formatMoney(row.amount, selectedAccount?.currency || "DOP")}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-zinc-100 flex items-center justify-between gap-2 shrink-0 bg-zinc-50/50">
              {commitResult ? (
                <button
                  type="button"
                  onClick={handleClose}
                  className="ml-auto px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                >
                  {tr("Listo", "Done")}
                </button>
              ) : (
                <>
                  {step > 1 ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setError(null);
                        setStep(step === 3 && csvHeaders.length > 0 ? 2 : 1);
                      }}
                      className="px-3.5 py-2 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer disabled:opacity-50"
                    >
                      {tr("Atrás", "Back")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleClose}
                      className="px-3.5 py-2 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer disabled:opacity-50"
                    >
                      {tr("Cancelar", "Cancel")}
                    </button>
                  )}

                  {step === 1 && (
                    <button
                      type="button"
                      disabled={busy || !file || !accountId}
                      onClick={handleStep1Next}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{tr("Continuar", "Continue")}</span>
                    </button>
                  )}
                  {step === 2 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleStep2Next}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{tr("Previsualizar", "Preview")}</span>
                    </button>
                  )}
                  {step === 3 && (
                    <button
                      type="button"
                      disabled={busy || selectedCount === 0}
                      onClick={handleCommit}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {tr(
                          `Importar ${selectedCount} movimientos`,
                          `Import ${selectedCount} transactions`
                        )}
                      </span>
                    </button>
                  )}
                </>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
