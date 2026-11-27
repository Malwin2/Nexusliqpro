import Decimal from "decimal.js";

const RiskDecimal = Decimal.clone({ precision: 70, rounding: Decimal.ROUND_DOWN });

export type RiskInput = {
  direction: "long" | "short";
  unit: "percent" | "currency";
  balance: string;
  risk: string;
  entry: string;
  stop: string;
  target: string;
  leverage: string;
  entryFee: string;
  exitFee: string;
  slippage: string;
  step: string;
  minimum: string;
};

function amount(value: string, fallback?: string) {
  const input = value.trim().replace(",", ".") || fallback || "";
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(input) || input.length > 28) {
    throw Error("Introdu valori numerice valide.");
  }
  return new RiskDecimal(input);
}

export function calculateRisk(input: RiskInput) {
  const balance = amount(input.balance);
  const risk = amount(input.risk);
  const entry = amount(input.entry);
  const stop = amount(input.stop);
  const target = amount(input.target);
  const leverage = amount(input.leverage);
  const entryFee = amount(input.entryFee, "0").div(100);
  const exitFee = amount(input.exitFee, "0").div(100);
  const slippage = amount(input.slippage, "0").div(100);
  const step = amount(input.step, "0");
  const minimum = amount(input.minimum, "0");
  const side = input.direction === "long" ? 1 : -1;
  if ([balance, risk, entry, stop, target].some((value) => value.lte(0)) || leverage.lt(1)) {
    throw Error("Soldul, riscul și prețurile trebuie să fie pozitive, iar levierul cel puțin 1×.");
  }
  if (entry.minus(stop).times(side).lte(0) || target.minus(entry).times(side).lte(0)) {
    throw Error(input.direction === "long" ? "Pentru Long, stop < intrare < țintă." : "Pentru Short, țintă < intrare < stop.");
  }
  if ([entryFee, exitFee, slippage].some((value) => value.gte(1))) {
    throw Error("Costurile procentuale trebuie să fie mai mici de 100%.");
  }
  const budget = input.unit === "percent" ? balance.times(risk).div(100) : risk;
  if (budget.gt(balance)) throw Error("Riscul depășește soldul.");
  const effectiveEntry = entry.times(slippage.times(side).plus(1));
  const effectiveStop = stop.times(slippage.times(-side).plus(1));
  const effectiveTarget = target.times(slippage.times(-side).plus(1));
  const grossLoss = effectiveEntry.minus(effectiveStop).times(side);
  const grossProfit = effectiveTarget.minus(effectiveEntry).times(side);
  const stopFee = effectiveEntry.times(entryFee).plus(effectiveStop.times(exitFee));
  const targetFee = effectiveEntry.times(entryFee).plus(effectiveTarget.times(exitFee));
  const unitLoss = grossLoss.plus(stopFee);
  const rawQuantity = budget.div(unitLoss);
  const quantity = step.gt(0) ? rawQuantity.div(step).floor().times(step) : rawQuantity.toDecimalPlaces(16, Decimal.ROUND_DOWN);
  if (quantity.lte(0) || quantity.lt(minimum)) throw Error("Cantitatea calculată este sub minimul tranzacționabil.");
  const notional = effectiveEntry.times(quantity);
  const margin = notional.div(leverage);
  const breakEven = effectiveEntry.times(entryFee.plus(side)).div(new RiskDecimal(side).minus(exitFee));
  return {
    budget, quantity, notional, margin, marginPercent: margin.div(balance).times(100), feasible: margin.lte(balance),
    stopDistance: entry.minus(stop).abs().div(entry).times(100),
    grossLoss: grossLoss.times(quantity), grossProfit: grossProfit.times(quantity), grossRatio: grossProfit.div(grossLoss),
    netLoss: unitLoss.times(quantity), netProfit: grossProfit.minus(targetFee).times(quantity),
    ratio: grossProfit.minus(targetFee).div(unitLoss), stopFee: stopFee.times(quantity), targetFee: targetFee.times(quantity), breakEven,
  };
}
