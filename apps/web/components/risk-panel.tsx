"use client";

import { useId, useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, Crosshair, X } from "lucide-react";
import { calculateRisk, type RiskInput } from "../lib/risk";
import type { ChartLevel } from "./market-chart";

const fields: { name: keyof RiskInput; label: string; unit: string }[] = [
  { name: "balance", label: "Soldul contului", unit: "USDT" },
  { name: "risk", label: "Risc acceptat", unit: "%" },
  { name: "entry", label: "Preț intrare", unit: "USDT" },
  { name: "stop", label: "Stop Loss", unit: "USDT" },
  { name: "target", label: "Take Profit", unit: "USDT" },
  { name: "leverage", label: "Levier", unit: "×" },
  { name: "entryFee", label: "Comision intrare", unit: "%" },
  { name: "exitFee", label: "Comision ieșire", unit: "%" },
  { name: "slippage", label: "Slippage / sens", unit: "%" },
  { name: "step", label: "Pas cantitate", unit: "" },
  { name: "minimum", label: "Cantitate minimă", unit: "" },
];

export default function RiskPanel({ initialPrice, symbol, onClose, onDraw }: {
  initialPrice?: string | null;
  symbol: string;
  onClose: () => void;
  onDraw: (levels: ChartLevel[]) => void;
}) {
  const id = useId();
  const [values, setValues] = useState<RiskInput>({
    direction: "long", unit: "percent", balance: "", risk: "1", entry: initialPrice ?? "", stop: "", target: "",
    leverage: "1", entryFee: "", exitFee: "", slippage: "", step: "", minimum: "",
  });
  let result: ReturnType<typeof calculateRisk> | undefined;
  let error = "";
  if (values.balance && values.entry && values.stop && values.target) {
    try { result = calculateRisk(values); } catch (issue) { error = (issue as Error).message; }
  }

  function draw(event: FormEvent) {
    event.preventDefault();
    if (!result?.feasible) return;
    const price = (value: string) => Number(value.trim().replace(",", "."));
    onDraw([
      { title: "Entry", price: price(values.entry), color: "#28daf1" },
      { title: "Stop", price: price(values.stop), color: "#f26e7f" },
      { title: `Target · ${result.ratio.toFixed(2)} R`, price: price(values.target), color: "#2fdbad" },
    ]);
  }

  return <div className="scrim" onClick={onClose}>
    <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby={id} onClick={(event) => event.stopPropagation()}>
      <div className="drawer-head">
        <div><div className="eyebrow">{symbol} / USDT · Contract liniar</div><h2 id={id}>Calculator de risc</h2></div>
        <button aria-label="Închide" className="icon-button" onClick={onClose}><X size={19} /></button>
      </div>
      <form onSubmit={draw} className="risk-form">
        <div className="risk-directions">
          <button type="button" className={values.direction === "long" ? "selected up" : ""} onClick={() => setValues({ ...values, direction: "long" })}><ArrowUpRight size={16} /> Long</button>
          <button type="button" className={values.direction === "short" ? "selected down" : ""} onClick={() => setValues({ ...values, direction: "short" })}><ArrowDownLeft size={16} /> Short</button>
        </div>
        <div className="risk-presets">
          {["0.25", "0.5", "1", "2"].map((risk) => <button type="button" key={risk}
            className={values.unit === "percent" && values.risk === risk ? "selected" : ""}
            onClick={() => setValues({ ...values, risk, unit: "percent" })}>{risk}%</button>)}
          <button type="button" className={values.unit === "currency" ? "selected" : ""}
            onClick={() => setValues({ ...values, unit: "currency", risk: "" })}>USDT</button>
        </div>
        <div className="risk-fields">{fields.map(({ label, name, unit }) => <label key={name}>
          {label}<span><input inputMode="decimal" value={values[name]} onChange={(event) => setValues({ ...values, [name]: event.target.value })} placeholder="—" />
          <small>{name === "risk" && values.unit === "currency" ? "USDT" : unit}</small></span>
        </label>)}</div>
        {error && <p role="alert" className="down">{error}</p>}
        {result && !result.feasible && <p role="alert" className="down">Marja necesară depășește soldul.</p>}
        <dl className="risk-results">
          {[
            ["Buget risc / Distanță SL", result ? `${result.budget.toFixed(2)} / ${result.stopDistance.toFixed(2)}%` : "—"],
            ["Cantitate", result?.quantity.toFixed(8)],
            ["Noțional", result?.notional.toFixed(2)],
            ["Marjă inițială / Sold utilizat", result ? `${result.margin.toFixed(2)} / ${result.marginPercent.toFixed(2)}%` : "—"],
            ["Comisioane stop / țintă", result ? `${result.stopFee.toFixed(2)} / ${result.targetFee.toFixed(2)}` : "—"],
            ["Pierdere brută / netă", result ? `${result.grossLoss.toFixed(2)} / ${result.netLoss.toFixed(2)}` : "—"],
            ["Profit brut / net", result ? `${result.grossProfit.toFixed(2)} / ${result.netProfit.toFixed(2)}` : "—"],
            ["R/R brut / net", result ? `${result.grossRatio.toFixed(2)} / ${result.ratio.toFixed(2)} R` : "—"],
            ["Break-even (preț de execuție)", result?.breakEven.toFixed(4)],
            ["Lichidare", "N/A"],
          ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? "—"}</dd></div>)}
        </dl>
        <p className="muted">Rezultatele folosesc prețurile de execuție modelate. Completează comisioanele și slippage-ul dacă se aplică.</p>
        <div className="risk-actions"><button type="button" className="quiet-button" onClick={() => onDraw([])}>Șterge liniile</button>
          <button className="primary-button" disabled={!result?.feasible}><Crosshair size={16} /> Trasează pe grafic</button></div>
      </form>
    </aside>
  </div>;
}
