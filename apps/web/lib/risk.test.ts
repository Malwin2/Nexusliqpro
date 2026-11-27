import { test } from "node:test";
import assert from "node:assert/strict";
import { calculateRisk, type RiskInput } from "./risk.ts";

const input: RiskInput = {
  direction: "long", unit: "percent", risk: "1", balance: "10000", entry: "100",
  stop: "98,5", target: "103", leverage: "10", entryFee: "0,055", exitFee: "0,055",
  slippage: "0.1", step: "0.01", minimum: "0.01",
};
test("rounds down and respects the risk budget with fees and slippage", () => {
  const result = calculateRisk(input);
  assert.equal(result.budget.toString(), "100");
  assert.ok(result.netLoss.lte(result.budget));
  assert.ok(result.quantity.mod("0.01").eq(0));
  assert.ok(result.netProfit.gt(0));
});
test("supports short positions and fixed currency risk", () => {
  const result = calculateRisk({ ...input, direction: "short", unit: "currency", risk: "50", stop: "103", target: "94" });
  assert.ok(result.netLoss.lte(50));
  assert.ok(result.breakEven.lt(100));
});
test("rejects invalid direction, risk, and venue size", () => {
  assert.throws(() => calculateRisk({ ...input, direction: "short" }));
  assert.throws(() => calculateRisk({ ...input, risk: "101" }));
  assert.throws(() => calculateRisk({ ...input, minimum: "1000" }));
});
