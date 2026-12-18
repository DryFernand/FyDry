// Self-check (Node 22.6+): node lib/csvParser.check.mjs
import assert from "node:assert/strict";
import {
  detectDelimiter,
  parseCsv,
  guessColumnMapping,
  mapCsvRowsToImport,
} from "./csvParser.ts";

// 1. Delimitador coma vs punto y coma (ignorando dentro de comillas)
assert.equal(detectDelimiter('Fecha,Descripción,Monto\n2026-12-01,"Café; pan",-250.50'), ",");
assert.equal(detectDelimiter('Fecha;Descripción;Débito;Crédito\n01/12/2026;"Bravo, S.A.";1.250,50;'), ";");

// 2. BOM UTF-8, comillas escapadas "" y \r\n
const csvWithBom =
  '\uFEFFFecha,Descripción,Monto\r\n2026-12-01,"Restaurante ""El Sol""",-1,450.00\r\n2026-12-02,"Pago, nómina","42,000.00"\r\n';
const parsedBom = parseCsv(csvWithBom);
assert.equal(parsedBom.delimiter, ",");
assert.deepEqual(parsedBom.headers, ["Fecha", "Descripción", "Monto"]);
assert.equal(parsedBom.rows.length, 2);
assert.equal(parsedBom.rows[0][1], 'Restaurante "El Sol"');
assert.equal(parsedBom.rows[1][1], "Pago, nómina");
assert.equal(parsedBom.rows[1][2], "42,000.00");

// 3. Mapeo automático ES (débito/crédito)
const esHeaders = ["Fecha", "Concepto", "Débito", "Crédito", "Balance"];
const esMap = guessColumnMapping(esHeaders);
assert.deepEqual(esMap, { date: 0, description: 1, amount: -1, debit: 2, credit: 3 });

// 4. Mapeo automático EN (monto único con signo)
const enHeaders = ["Date", "Description", "Amount"];
const enMap = guessColumnMapping(enHeaders);
assert.deepEqual(enMap, { date: 0, description: 1, amount: 2, debit: -1, credit: -1 });

// 5. Normalización de filas con débito/crédito y coma decimal europea
const splitRows = mapCsvRowsToImport(
  [
    ["05/12/2026", "Supermercado Bravo", "2.450,75", ""],
    ["10/12/2026", "Depósito quincena", "", "35.000,00"],
    ["fecha-mala", "Ignorar", "100", ""],
    ["12/12/2026", "Monto cero", "0", "0"],
  ],
  esMap
);
assert.deepEqual(splitRows, [
  { date: "2026-12-05", description: "Supermercado Bravo", amount: 2450.75, kind: "expense" },
  { date: "2026-12-10", description: "Depósito quincena", amount: 35000, kind: "income" },
]);

// 6. Normalización de filas con monto único (negativo, paréntesis y positivo)
const signedRows = mapCsvRowsToImport(
  [
    ["2026-12-03", "Uber", "-350.00"],
    ["2026-12-04", "Farmacia Carol", "(1,290.50)"],
    ["2026-12-05", "Reembolso", "RD$ 500.25"],
  ],
  enMap
);
assert.deepEqual(signedRows, [
  { date: "2026-12-03", description: "Uber", amount: 350, kind: "expense" },
  { date: "2026-12-04", description: "Farmacia Carol", amount: 1290.5, kind: "expense" },
  { date: "2026-12-05", description: "Reembolso", amount: 500.25, kind: "income" },
]);

// 7. Límite de 500 filas
const manyRows = Array.from({ length: 600 }, (_, i) => ["2026-12-01", `Item ${i}`, "-10"]);
assert.equal(mapCsvRowsToImport(manyRows, enMap).length, 500);

// 8. Rechazo de montos extremos / overflow (1e308 y > 1e12)
const overflowRows = mapCsvRowsToImport(
  [
    ["2026-12-01", "Científica", "1e308"],
    ["2026-12-01", "Científica negativa", "-1e+308"],
    ["2026-12-01", "Overflow 309 dígitos", `1${"0".repeat(308)}`],
    ["2026-12-01", "Sobre tope", "1000000000000.01"],
    ["2026-12-01", "En el tope", "1000000000000"],
  ],
  enMap
);
assert.deepEqual(overflowRows, [
  { date: "2026-12-01", description: "En el tope", amount: 1_000_000_000_000, kind: "income" },
]);

console.log("OK: csvParser");
