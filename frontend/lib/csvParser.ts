export type CsvDelimiter = "," | ";";

export interface ParsedCsv {
  headers: string[];
  rows: string[][];
  delimiter: CsvDelimiter;
}

export interface CsvColumnMapping {
  date: number;
  description: number;
  amount: number;
  debit: number;
  credit: number;
}

export interface ParsedImportRow {
  date: string;
  description: string;
  amount: number;
  kind: "expense" | "income";
}

const MAX_IMPORT_ROWS = 500;
const MAX_AMOUNT = 1_000_000_000_000;

function stripBom(text: string): string {
  return text.startsWith("\uFEFF") ? text.slice(1) : text;
}

function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Detecta si el separador predominante es "," o ";" contando fuera de comillas en las primeras líneas. */
export function detectDelimiter(text: string): CsvDelimiter {
  const clean = stripBom(text);
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 10);
  let commas = 0;
  let semicolons = 0;

  for (const line of lines) {
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes) {
        if (ch === ",") commas += 1;
        else if (ch === ";") semicolons += 1;
      }
    }
  }

  return semicolons > commas ? ";" : ",";
}

/** Parsea texto CSV con soporte de comillas, comillas escapadas "", \r\n/\n y BOM UTF-8. */
export function parseCsv(text: string): ParsedCsv {
  const clean = stripBom(text);
  const delimiter = detectDelimiter(clean);
  const allRows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") {
        i += 1;
      }
      row.push(field.trim());
      field = "";
      if (row.some((cell) => cell.length > 0)) {
        allRows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) {
      allRows.push(row);
    }
  }

  if (allRows.length === 0) {
    return { headers: [], rows: [], delimiter };
  }

  const [headers, ...rows] = allRows;
  return { headers, rows, delimiter };
}

function findMatchingIndex(headers: string[], keywords: string[], used: Set<number>): number {
  const normalized = headers.map(normalizeHeader);
  for (const kw of keywords) {
    const exact = normalized.findIndex((h, idx) => !used.has(idx) && h === kw);
    if (exact !== -1) return exact;
  }
  for (const kw of keywords) {
    const partial = normalized.findIndex((h, idx) => !used.has(idx) && h.includes(kw));
    if (partial !== -1) return partial;
  }
  return -1;
}

/** Detecta heurísticamente las columnas de fecha, descripción, monto, débito y crédito en ES/EN. */
export function guessColumnMapping(headers: string[]): CsvColumnMapping {
  const used = new Set<number>();

  const date = findMatchingIndex(
    headers,
    ["fecha", "date", "fecha transaccion", "fecha valor", "f valor", "dia", "transaction date", "posting date"],
    used
  );
  if (date !== -1) used.add(date);

  const description = findMatchingIndex(
    headers,
    ["descripcion", "description", "concepto", "detalle", "memo", "comercio", "merchant", "referencia", "movimiento", "narrative"],
    used
  );
  if (description !== -1) used.add(description);

  const debit = findMatchingIndex(
    headers,
    ["debito", "debit", "cargo", "cargos", "retiro", "retiros", "egreso", "salida", "withdrawal", "charge"],
    used
  );
  if (debit !== -1) used.add(debit);

  const credit = findMatchingIndex(
    headers,
    ["credito", "credit", "abono", "abonos", "deposito", "depositos", "ingreso", "entrada", "deposit"],
    used
  );
  if (credit !== -1) used.add(credit);

  const amount = findMatchingIndex(
    headers,
    ["monto", "amount", "importe", "valor", "total", "value"],
    used
  );

  return { date, description, amount, debit, credit };
}

function parseSignedAmount(raw: string | undefined): number {
  if (!raw) return 0;
  let s = raw.trim();
  if (!s) return 0;

  let negative = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith("-") || s.endsWith("-")) {
    negative = true;
    s = s.replace(/-/g, "").trim();
  }

  // Rechaza notación científica (p. ej. 1e308) antes de limpiar símbolos de moneda
  if (/\d[eE][+-]?\d/.test(s)) return 0;

  // Quita símbolos de moneda y espacios
  s = s.replace(/[^0-9.,]/g, "");
  if (!s) return 0;

  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let normalized = s;

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // Formato europeo/latino: 1.250,50
      normalized = s.replace(/\./g, "").replace(",", ".");
    } else {
      // Formato US/RD: 1,250.50
      normalized = s.replace(/,/g, "");
    }
  } else if (lastComma !== -1) {
    const decimals = s.length - lastComma - 1;
    if (decimals === 1 || decimals === 2) {
      normalized = s.replace(",", ".");
    } else {
      normalized = s.replace(/,/g, "");
    }
  } else if (lastDot !== -1) {
    const dots = (s.match(/\./g) || []).length;
    if (dots > 1) {
      normalized = s.replace(/\./g, "");
    }
  }

  const num = Number(normalized);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num * 100) / 100;
  if (!Number.isFinite(rounded) || rounded > MAX_AMOUNT) return 0;
  return negative ? -rounded : rounded;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function normalizeDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().split(/[T\s]/)[0] || "";

  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    let y = Number(dmyMatch[3]);
    if (y < 100) y += 2000;

    let d = first;
    let m = second;
    if (second > 12 && first <= 12) {
      m = first;
      d = second;
    }
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  return null;
}

/** Convierte filas CSV al formato de importación normalizado (máximo 500 filas). */
export function mapCsvRowsToImport(rows: string[][], mapping: CsvColumnMapping): ParsedImportRow[] {
  const result: ParsedImportRow[] = [];
  const useSplitColumns = mapping.debit >= 0 || mapping.credit >= 0;

  for (const row of rows) {
    if (result.length >= MAX_IMPORT_ROWS) break;

    const date = mapping.date >= 0 ? normalizeDate(row[mapping.date]) : null;
    if (!date) continue;

    const description =
      mapping.description >= 0 ? (row[mapping.description] || "").trim().slice(0, 255) : "";
    if (!description) continue;

    let amount = 0;
    let kind: "expense" | "income" = "expense";

    if (useSplitColumns) {
      const debitVal = mapping.debit >= 0 ? Math.abs(parseSignedAmount(row[mapping.debit])) : 0;
      const creditVal = mapping.credit >= 0 ? Math.abs(parseSignedAmount(row[mapping.credit])) : 0;
      if (debitVal > 0 && creditVal === 0) {
        amount = debitVal;
        kind = "expense";
      } else if (creditVal > 0 && debitVal === 0) {
        amount = creditVal;
        kind = "income";
      } else if (debitVal > 0 && creditVal > 0) {
        amount = Math.round(Math.abs(creditVal - debitVal) * 100) / 100;
        kind = creditVal >= debitVal ? "income" : "expense";
      }
    } else if (mapping.amount >= 0) {
      const signed = parseSignedAmount(row[mapping.amount]);
      amount = Math.abs(signed);
      kind = signed < 0 ? "expense" : "income";
    }

    if (amount <= 0) continue;

    result.push({ date, description, amount, kind });
  }

  return result;
}
