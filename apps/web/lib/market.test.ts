import { test } from "node:test";
import assert from "node:assert/strict";
import { bookLevels, priceText, type Level } from "./market.ts";

test("filters L2 notionals without rounding before comparing", () => {
  const rows: Level[] = ["49999.999999999999", "50000", "50000.01"].map((notional) => ({
    price: "10", quantity: "5000", notional,
  }));
  assert.deepEqual(bookLevels(rows, "50000", 6), rows.slice(1));
  assert.deepEqual(bookLevels(rows, "50000", 1), rows.slice(1, 2));
  assert.deepEqual(bookLevels(rows, "", 6), []);
});

test("keeps the observed prices of low-priced instruments readable", () => {
  assert.equal(priceText("0.00000256"), "0.00000256");
  assert.equal(priceText(null), "—");
});
