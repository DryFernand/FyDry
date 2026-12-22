// node lib/dates.check.mjs
import assert from "node:assert/strict";
import { formatDay } from "./dates.ts";
const now = new Date(2026, 11, 22);
assert.equal(formatDay("2026-12-01", "es", now), "1 dic");
assert.equal(formatDay("2027-01-05T00:00:00", "es", now), "5 ene 2027");
assert.equal(formatDay("2026-12-01", "en", now), "Dec 1");
assert.equal(formatDay("Fin de mes", "es", now), "Fin de mes");
assert.equal(formatDay(null, "es", now), "");
console.log("dates ok");
