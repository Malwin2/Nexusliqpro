"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity, ArrowDown, ArrowDownUp, BarChart3, CandlestickChart, ChevronDown, ChevronRight, CircleHelp,
  Database, ExternalLink, Globe2, Layers3, LockKeyhole, LogOut, Maximize, Radio, Search, Settings2,
  ShieldCheck, Star, WalletCards, Waves, X,
} from "lucide-react";
import Decimal from "decimal.js";
import MarketChart, { type ChartLevel } from "./market-chart";
import RiskPanel from "./risk-panel";
import {
  APIError, bookLevels, clock, coins, compact, fmt, intervals, otherAssets, pct, priceText, request, tone,
  type Bar, type Coin, type Headlines, type Interval, type Level, type Market, type Preferences,
  type Snapshot, type Status,
} from "../lib/market";

const emptyBars: Bar[] = [];
const emptyPreferences: Preferences = { favorites: [], timezone: "UTC" };
const coinSymbols = Object.keys(coins) as Coin[];
const filters = ["Toate", "Crypto", "Metale", "Acțiuni", "Mărfuri", "Favorite"] as const;
type Filter = typeof filters[number];
const thresholds = [
  [50_000, "50K"], [100_000, "100K"], [500_000, "500K"], [1_000_000, "1M"],
  [5_000_000, "5M"], [10_000_000, "10M"],
] as const;
const coinSigns: Partial<Record<Coin, string>> = { BTC: "₿", ETH: "Ξ", SOL: "≋", HYPE: "⌁", DOGE: "Ð" };

function Brand() {
  return <div className="brand"><div className="brand-icon"><Activity size={23} strokeWidth={2.2} /></div>
    <div><strong>NEXUS<span>LIQPRO</span></strong><small>MARKET INTELLIGENCE</small></div>
  </div>;
}

function StatusPill({ state }: { state?: Status }) {
  const style = state === "LIVE" ? "good" : state === "STALE" || state === "API OFFLINE" || state === "DELAYED" ? "warn" : "";
  return <span className={`status ${style}`}><i />{state ?? "N/A"}</span>;
}

function FundingCountdown({ at, timezone }: { at: number; timezone: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const left = Math.floor((at - now) / 1_000);
  if (left <= 0) return null;
  const parts = [Math.floor(left / 3_600), Math.floor(left / 60) % 60, left % 60];
  return <small title={`Următorul funding la ${clock(at, timezone)} · ${timezone}`}>
    {parts.map((part) => String(part).padStart(2, "0")).join(":")}
  </small>;
}

function SymbolBadge({ symbol, large = false }: { symbol: string; large?: boolean }) {
  const sign = coinSigns[symbol as Coin] ?? symbol.charAt(0);
  return <span aria-hidden className={`symbol-badge coin-${symbol.toLowerCase()} ${large ? "large" : ""}`}>{sign}</span>;
}

function PanelTitle({ icon, children, end }: { icon: ReactNode; children: ReactNode; end?: ReactNode }) {
  return <div className="panel-title"><h2>{icon}{children}</h2>{end}</div>;
}

function Login({ onLogin, loading }: { onLogin: (username: string) => void; loading: boolean }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const account = await request<{ username: string }>("session", { method: "POST", body: JSON.stringify({ username: name, password }) });
      onLogin(account.username);
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <main className="access-shell">
    <section className="access-hero">
      <Brand />
      <div className="access-copy">
        <div className="access-label"><span /> TERMINAL PRIVAT</div>
        <h1>Analiza pieței,<br /><em>într-un singur loc.</em></h1>
        <p>Grafic, lichiditate și risc, cu date identificabile la sursă.</p>
        <div className="access-tags"><span><CandlestickChart size={15} /> Grafice OHLCV</span><span><Layers3 size={15} /> Registru L2</span><span><ShieldCheck size={15} /> Calculator de risc</span></div>
      </div>
      <div className="access-caption">NEXUSLIQPRO <span> / </span> MARKET INTELLIGENCE TERMINAL</div>
    </section>
    <section className="access-form">
      <form onSubmit={submit}>
        <div className="access-lock"><LockKeyhole size={22} /></div>
        <h2>Conectează-te</h2>
        <p>Introdu datele contului aprobat.</p>
        <label>Utilizator<input value={name} autoComplete="username" required maxLength={64} onChange={(event) => setName(event.target.value)} /></label>
        <label>Parolă<input type="password" value={password} autoComplete="current-password" required maxLength={256} onChange={(event) => setPassword(event.target.value)} /></label>
        {error && <p role="alert" className="down">{error}</p>}
        <button className="primary-button" disabled={busy || loading}>{busy ? "Se conectează…" : "Intră în terminal"}<ChevronRight size={17} /></button>
      </form>
    </section>
  </main>;
}

function Layers({ volume, setVolume, walls, setWalls }: {
  volume: boolean; setVolume: (value: boolean) => void;
  walls: boolean; setWalls: (value: boolean) => void;
}) {
  return <section className="panel layers-panel">
    <PanelTitle icon={<Layers3 size={15} />}>Straturi</PanelTitle>
    <div className="layer-list">
      <label><span><i className="legend-dot cyan" /> Volum tranzacționat</span><input type="checkbox" checked={volume} onChange={(e) => setVolume(e.target.checked)} /></label>
      <label><span><i className="legend-dot green" /> Pereți L2</span><input type="checkbox" checked={walls} onChange={(e) => setWalls(e.target.checked)} /></label>
      <div><span><i className="legend-dot violet" /> Heatmap predictiv</span><span className="micro">N/A</span></div>
      <div><span><i className="legend-dot amber" /> Plan de risc</span><ShieldCheck size={14} className="muted" /></div>
    </div>
  </section>;
}

function OrderBook({ snapshot, threshold, setThreshold, price, timezone }: {
  snapshot?: Snapshot; threshold: string; setThreshold: (value: string) => void; price?: string | null; timezone: string;
}) {
  const observation = snapshot?.book;
  const data = observation?.data;
  const asks = data ? bookLevels(data.asks, threshold, 6).reverse() : [];
  const bids = data ? bookLevels(data.bids, threshold, 6) : [];
  const max = Math.max(1, ...asks.concat(bids).map((level) => Number(level.notional)));
  const ask = data?.asks[0]?.price;
  const bid = data?.bids[0]?.price;
  const spread = ask && bid ? new Decimal(ask).minus(bid).toString() : null;
  const levels = (rows: Level[], side: "ask" | "bid") => rows.map((level) =>
    <div className={`book-row ${side}`} key={level.price} title={`${level.notional} USDT · ${side === "ask" ? "Ask" : "Bid"}`}>
      <i style={{ width: `${Number(level.notional) / max * 100}%` }} /><span>{priceText(level.price)}</span><span>{priceText(level.quantity)}</span><span>{compact(level.notional)}</span>
    </div>);

  return <section className="panel book">
    <PanelTitle icon={<ArrowDownUp size={15} />} end={<StatusPill state={observation?.state} />}>Order Book</PanelTitle>
    <div className="panel-subtitle">Bybit · L2 · 50 niveluri / parte <span>REST</span></div>
    <div className="book-controls">
      <select aria-label="Prag ordine mari" value={thresholds.some(([value]) => String(value) === threshold) ? threshold : "custom"}
        onChange={(event) => setThreshold(event.target.value === "custom" ? "" : event.target.value)}>
        {thresholds.map(([value, text]) => <option key={value} value={value}>≥ {text} USDT</option>)}
        <option value="custom">Prag personalizat</option>
      </select>
      {!thresholds.some(([value]) => String(value) === threshold) && <input aria-label="Prag personalizat în USDT" inputMode="numeric"
        placeholder="USDT" value={threshold} onChange={(event) => { if (/^\d{0,12}$/.test(event.target.value)) setThreshold(event.target.value); }} />}
    </div>
    <div className="book-columns"><span>Preț</span><span>Cantitate</span><span>Noțional</span></div>
    {data ? <div className="book-data">
      <div>{asks.length ? levels(asks, "ask") : <p className="empty-book-side">Niciun Ask peste prag</p>}</div>
      <div className="book-mid"><strong>{priceText(price)}</strong><span>Spread {priceText(spread)}</span></div>
      <div>{bids.length ? levels(bids, "bid") : <p className="empty-book-side">Niciun Bid peste prag</p>}</div>
    </div> : <div className="panel-empty book-empty"><div className="empty-icon"><Layers3 size={21} /></div>
      <strong>{observation?.state === "API OFFLINE" ? "Sursă indisponibilă" : "Date L2 indisponibile"}</strong>
      <span>{observation?.state === "API OFFLINE" ? "Bybit nu a răspuns la cererea de date." : "Nu s-a primit un snapshot pentru această piață."}</span>
    </div>}
    <div className="book-footer"><span><i className="legend-dot green" /> Bid</span><span><i className="legend-dot red" /> Ask</span><span title="Timestamp-ul sursei">{clock(observation?.sourceTime, timezone)}</span></div>
  </section>;
}

export default function Terminal() {
  const [account, setAccount] = useState<string>();
  const [checking, setChecking] = useState(true);
  const [preferences, setPreferences] = useState<Preferences>(emptyPreferences);
  const [preferenceError, setPreferenceError] = useState("");
  const [symbol, setSymbol] = useState<Coin>("BTC");
  const [market, setMarket] = useState<Market>("linear");
  const [interval, setInterval] = useState<Interval>("15m");
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [headlines, setHeadlines] = useState<Headlines>();
  const [marketError, setMarketError] = useState("");
  const [filter, setFilter] = useState<Filter>("Toate");
  const [query, setQuery] = useState("");
  const [volume, setVolume] = useState(true);
  const [walls, setWalls] = useState(false);
  const [threshold, setThreshold] = useState("50000");
  const [dialog, setDialog] = useState<"risk" | "settings" | "sources">();
  const [drawing, setDrawing] = useState<{ key: string; levels: ChartLevel[] }>();
  const [crosshair, setCrosshair] = useState<Bar>();
  const chartPanel = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const seriesKey = `${market}:${symbol}:${interval}`;
  const instrumentKey = `${market}:${symbol}`;
  const data = snapshot?.symbol === symbol && snapshot.market === market && snapshot.interval === interval ? snapshot : undefined;
  const quote = data?.quotes.data?.[`${symbol}USDT`];
  const bars = data?.candles.data ?? emptyBars;
  const candle = crosshair ?? bars.at(-1);
  const timeZone = preferences.timezone;

  function leave() {
    setAccount(undefined);
    setSnapshot(undefined);
    setHeadlines(undefined);
    setPreferences(emptyPreferences);
    setDrawing(undefined);
    setDialog(undefined);
  }

  useEffect(() => {
    const controller = new AbortController();
    request<{ username: string }>("session", { signal: controller.signal }).then((row) => setAccount(row.username))
      .catch(() => undefined).finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDialog(undefined);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && account) {
        event.preventDefault();
        search.current?.focus();
      }
    };
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  }, [account]);

  useEffect(() => {
    if (!account) return;
    const controller = new AbortController();
    request<Preferences>("preferences", { signal: controller.signal }).then((value) => {
      if (!controller.signal.aborted) setPreferences(value);
    }).catch(() => undefined);
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const value = await request<Headlines>("headlines", { signal: controller.signal });
        if (!controller.signal.aborted) setHeadlines(value);
      } catch (error) {
        if (!controller.signal.aborted && error instanceof APIError && error.status === 401) leave();
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 30_000);
      }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [account]);

  useEffect(() => {
    if (!account) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const params = new URLSearchParams({ market, symbol, interval });
        const value = await request<Snapshot>(`market?${params}`, { signal: controller.signal });
        if (!controller.signal.aborted) { setSnapshot(value); setMarketError(""); }
      } catch (error) {
        if (!controller.signal.aborted) {
          if (error instanceof APIError && error.status === 401) leave();
          else { setMarketError("Conexiunea cu serverul a fost întreruptă."); setSnapshot(undefined); }
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 5_000);
      }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [account, market, symbol, interval]);

  const chartLevels = useMemo(() => {
    const lines = drawing?.key === instrumentKey ? [...drawing.levels] : [];
    const book = data?.book.state === "LIVE" ? data.book.data : null;
    if (walls && book && /^\d{1,12}$/.test(threshold)) {
      for (const [side, color, levels] of [["Bid", "#2fdbad", book.bids], ["Ask", "#f06a79", book.asks]] as const) {
        for (const level of bookLevels(levels, threshold, 3)) {
          lines.push({ price: Number(level.price), color, title: `${side} · ${compact(level.notional)} USDT` });
        }
      }
    }
    return lines;
  }, [drawing, instrumentKey, walls, data?.book, threshold]);

  async function persist(value: Preferences) {
    setPreferenceError("");
    try {
      setPreferences(await request<Preferences>("preferences", { method: "PUT", body: JSON.stringify(value) }));
    } catch (issue) {
      setPreferenceError((issue as Error).message);
    }
  }

  async function signOut() {
    try { await request("session", { method: "DELETE" }); leave(); }
    catch (issue) { setPreferenceError((issue as Error).message); }
  }

  function select(nextSymbol: Coin) {
    setSymbol(nextSymbol);
    setCrosshair(undefined);
    setMarketError("");
  }

  function favorite(coin: Coin) {
    const current = preferences.favorites;
    void persist({ ...preferences, favorites: current.includes(coin) ? current.filter((item) => item !== coin) : [...current, coin] });
  }

  if (!account) return <Login loading={checking} onLogin={setAccount} />;
  const term = query.trim().toLowerCase();
  const matches = (key: string, name: string) => !term || `${key} ${name}`.toLowerCase().includes(term);
  const visible = (filter === "Favorite" ? preferences.favorites : filter === "Toate" || filter === "Crypto" ? coinSymbols : [])
    .filter((coin) => matches(coin, coins[coin]));
  const other = Object.entries(otherAssets).flatMap(([group, rows]) => (filter === group || (filter === "Toate" && term))
    ? Object.entries(rows).filter(([key, name]) => matches(key, name)) : []);
  const global = headlines?.global.data;
  const btc = headlines?.btc.data;
  const fng = headlines?.fearGreed.data;
  const updated = Math.max(0, data?.candles.receivedAt ?? 0, data?.book.receivedAt ?? 0, data?.quotes.receivedAt ?? 0);
  const metrics = [
    { label: "BTC / USDT", value: priceText(btc?.price), secondary: pct(btc?.change), className: tone(btc?.change), source: headlines?.btc },
    { label: "Dominanță BTC", value: global?.dominance == null ? "—" : `${fmt(global.dominance)}%`, source: headlines?.global },
    { label: "Capitalizare BTC*", value: global?.btcCap == null ? "—" : `$${compact(global.btcCap)}`, source: headlines?.global },
    { label: "Capitalizare Crypto", value: global?.marketCap == null ? "—" : `$${compact(global.marketCap)}`, secondary: pct(global?.marketChange, 1), className: tone(global?.marketChange), source: headlines?.global },
    { label: "Fear & Greed", value: fng ? `${fng.score} / 100` : "—", secondary: fng?.label, source: headlines?.fearGreed },
    { label: "Open Interest", value: quote?.openInterest == null || market === "spot" ? "—" : `${compact(quote.openInterest)} USDT`, source: data?.quotes },
    { label: "Funding Rate", value: market === "linear" ? pct(quote?.funding, 100, 4) : "—", source: data?.quotes },
  ];

  return <div className="terminal">
    <header className="topbar">
      <Brand />
      <nav aria-label="Navigație principală"><span className="nav-active"><CandlestickChart size={15} /> Terminal</span>
        <button onClick={() => setDialog("sources")}><Database size={15} /> Surse de date</button></nav>
      <div className="top-actions">
        <button className="quiet-button" aria-label="Calculator risc" onClick={() => setDialog("risk")}><ShieldCheck size={16} /><span>Calculator risc</span></button>
        <button className="icon-button" aria-label="Setări" title="Setări" onClick={() => setDialog("settings")}><Settings2 size={17} /></button>
        <button className="avatar" aria-label="Deconectare" title={`Deconectare · ${account}`} onClick={() => void signOut()}>{account.at(0)?.toUpperCase()}<LogOut size={15} /></button>
      </div>
    </header>

    <div className="market-strip">
      {metrics.map(({ label, value, secondary, className, source }) => <div className="metric" key={label}
        title={source ? `${source.source} · ${source.state} · ${clock(source.sourceTime, timeZone)}` : undefined}>
        <span>{label}</span><div><strong>{value}</strong>{secondary && secondary !== "—" && <small className={className}>{secondary}</small>}
          {source?.state === "STALE" && <small className="stale-mark">STALE</small>}
          {label === "Funding Rate" && market === "linear" && source?.state === "LIVE" && !!quote?.nextFunding && <FundingCountdown at={quote.nextFunding} timezone={timeZone} />}</div>
      </div>)}
      <button className="connection" onClick={() => setDialog("sources")}><Radio size={15} /><div>
        <strong>{data?.quotes.state === "LIVE" ? "Bybit conectat" : data?.quotes.state === "API OFFLINE" || marketError ? "Bybit offline" : "Stare conexiuni"}</strong>
        <small>{updated ? `Recepție ${clock(updated, timeZone)}` : "Fără actualizare"}</small></div>
      </button>
    </div>

    <main className="workspace">
      <div className="workspace-heading">
        <div><div className="eyebrow"><span /> SPAȚIU DE LUCRU</div><h1>Terminal de piață</h1></div>
        <div className="workspace-context"><span><Globe2 size={14} /> {timeZone}</span>
          <button className="quiet-button" onClick={() => { void chartPanel.current?.requestFullscreen().catch(() => undefined); }}><Maximize size={14} /> Extinde graficul</button></div>
      </div>

      <div className="dashboard">
        <aside className="left-column">
          <section className="panel watchlist">
            <PanelTitle icon={<WalletCards size={15} />} end={<span className="micro">BYBIT</span>}>Instrumente</PanelTitle>
            <div className="search"><Search size={15} /><input ref={search} aria-label="Caută activ" placeholder="Caută activ…" value={query} onChange={(e) => setQuery(e.target.value)} />
              {query ? <button aria-label="Șterge căutarea" onClick={() => setQuery("")}><X size={13} /></button> : <kbd>Ctrl K</kbd>}</div>
            <div className="categories" aria-label="Categorii">
              {filters.map((item) => <button key={item} className={filter === item ? "selected" : ""} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item}</button>)}
            </div>
            <div className="watch-head"><span>ACTIV</span><span>PREȚ / 24H</span></div>
            <div className="watch-rows">
              {visible.map((coin) => {
                const entry = data?.quotes.data?.[`${coin}USDT`];
                const pinned = preferences.favorites.includes(coin);
                return <div className={`watch-row ${coin === symbol ? "active" : ""}`} key={coin}>
                  <button className="watch-select" aria-pressed={coin === symbol} onClick={() => select(coin)}>
                    <SymbolBadge symbol={coin} /><span className="watch-name"><strong>{coin}</strong><small>{coins[coin]}</small></span>
                    <span className="watch-value"><strong>{priceText(entry?.price)}</strong><small className={tone(entry?.change)}>{entry ? (data?.quotes.state === "STALE" ? "STALE" : pct(entry.change)) : "N/A"}</small></span>
                  </button>
                  <button className={`star ${pinned ? "is-pinned" : ""}`} aria-label={`${pinned ? "Elimină" : "Adaugă"} ${coin} ${pinned ? "din" : "la"} favorite`} onClick={() => favorite(coin)}><Star size={14} fill={pinned ? "currentColor" : "none"} /></button>
                </div>;
              })}
              {other.map(([key, name]) => <div className="watch-row unavailable" key={key}><div className="watch-select">
                <SymbolBadge symbol={key} /><span className="watch-name"><strong>{key}</strong><small>{name}</small></span><span className="watch-value"><strong>—</strong><small>N/A</small></span></div></div>)}
              {!visible.length && !other.length && <p className="watch-empty">{filter === "Favorite" && !term ? "Adaugă un activ cu steaua din listă." : "Niciun instrument găsit."}</p>}
            </div>
            {preferenceError && <p className="inline-error" role="alert">{preferenceError}</p>}
          </section>
          <Layers volume={volume} setVolume={setVolume} walls={walls} setWalls={setWalls} />
        </aside>

        <div className="center-column">
          <section className="panel chart-panel" ref={chartPanel}>
            <div className="instrument-head">
              <SymbolBadge symbol={symbol} large />
              <div className="instrument-name"><h2>{symbol}<span> / USDT</span></h2><p>{coins[symbol]} <i /> Bybit</p></div>
              <div className="instrument-quote"><strong>{priceText(quote?.price)}</strong>{quote?.change != null && <span className={tone(quote.change)}>{pct(quote.change)}</span>}</div>
              <label className="market-select"><select aria-label="Tipul pieței" value={market} onChange={(e) => { setMarket(e.target.value as Market); setCrosshair(undefined); }}>
                <option value="linear">Perpetual</option><option value="spot">Spot</option>
              </select><ChevronDown size={13} /></label>
            </div>
            <div className="chart-tools"><div className="intervals">{intervals.map((item) => <button key={item}
              aria-pressed={item === interval} className={item === interval ? "selected" : ""} onClick={() => { setInterval(item); setCrosshair(undefined); }}>{item}</button>)}</div>
              <div className="chart-actions"><button className={`icon-button ${volume ? "enabled" : ""}`} title="Volum" aria-label="Comută volumul"
                onClick={() => setVolume(!volume)}><BarChart3 size={15} /></button>
                <button className="icon-button" title="Ecran complet" aria-label="Ecran complet" onClick={() => {
                  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
                  else void chartPanel.current?.requestFullscreen().catch(() => undefined);
                }}><Maximize size={15} /></button></div>
            </div>
            <div className="plot">
              <div className="ohlc">{(["open", "high", "low", "close"] as const).map((key) => <span key={key}>{key[0].toUpperCase()} <b>{priceText(candle?.[key])}</b></span>)}</div>
              <MarketChart bars={bars} seriesKey={seriesKey} timeZone={timeZone} volume={volume} levels={chartLevels} onCrosshair={setCrosshair} />
              {!bars.length && <div className="chart-empty">
                <div className="chart-empty-inner"><div className="empty-icon chart-icon"><CandlestickChart size={25} /></div>
                  <strong>Grafic indisponibil</strong>
                  <span>{marketError || (data?.candles.state === "API OFFLINE" ? "Conexiunea cu Bybit nu este disponibilă." : data?.candles.state === "N/A"
                    ? "Bybit nu a furnizat lumânări pentru acest instrument." : "Se solicită istoricul de la Bybit…")}</span>
                </div>
              </div>}
            </div>
            <div className="chart-footer"><span><CandlestickChart size={13} /> Bybit {market === "spot" ? "Spot" : "Perpetual USDT"} <i /> {interval}</span>
              <span><a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView <ExternalLink size={10} /></a><StatusPill state={data?.candles.state} /></span></div>
          </section>
          <section className="panel liquidity">
            <PanelTitle icon={<Waves size={16} />} end={<StatusPill />}>Lichiditate predictivă</PanelTitle>
            <div className="panel-subtitle">Heatmap · Niveluri · Distribuție cumulată</div>
            <div className="panel-empty compact-empty"><div className="empty-icon"><Waves size={20} /></div>
              <div><strong>Date predictive indisponibile</strong><span>Nu există o sursă gratuită verificată pentru aceste estimări.</span></div>
            </div>
          </section>
        </div>

        <aside className="right-column">
          <OrderBook snapshot={data} threshold={threshold} setThreshold={setThreshold} price={quote?.price} timezone={timeZone} />
          <section className="panel activity-panel">
            <PanelTitle icon={<Activity size={15} />} end={<StatusPill />}>Lichidări raportate</PanelTitle>
            <div className="panel-subtitle">Evenimente observate · Derivate</div>
            <div className="panel-empty small-empty"><div className="empty-icon"><ArrowDown size={18} /></div>
              <strong>{market === "spot" ? "Disponibil pentru derivate" : "Flux neconectat"}</strong>
              <span>{market === "spot" ? "Piața selectată este Spot." : "Fluxul de evenimente urmează în etapa Market Data."}</span>
            </div>
          </section>
        </aside>
      </div>
      <footer className="workspace-footer"><span>NEXUS<span className="accent">LIQPRO</span> <i /> Terminal privat de analiză</span>
        <button onClick={() => setDialog("sources")}><CircleHelp size={14} /> Proveniența datelor</button></footer>
    </main>

    {dialog === "risk" && <RiskPanel key={instrumentKey} initialPrice={quote?.price} symbol={symbol} onClose={() => setDialog(undefined)}
      onDraw={(levels) => { setDrawing({ key: instrumentKey, levels }); setDialog(undefined); }} />}
    {dialog && dialog !== "risk" && <div className="scrim" onClick={() => setDialog(undefined)}><aside className="drawer" role="dialog" aria-modal="true"
      aria-label={dialog === "settings" ? "Setări" : "Surse de date"} onClick={(event) => event.stopPropagation()}>
      <div className="drawer-head"><div className="eyebrow">{dialog === "settings" ? "CONT ȘI PREFERINȚE" : "PROVENIENȚĂ"}</div>
        <button className="icon-button" aria-label="Închide" onClick={() => setDialog(undefined)}><X size={19} /></button></div>
      {dialog === "settings" ? <div className="settings-body"><h2>Setări</h2><label>Fus orar
        <select value={timeZone} onChange={(event) => void persist({ ...preferences, timezone: event.target.value })}>
          {["UTC", "Europe/Bucharest", "Europe/Chisinau", "America/New_York"].map((zone) => <option key={zone}>{zone}</option>)}
        </select></label><p className="muted">Preferințele și favoritele se salvează cu contul.</p>
        {preferenceError && <p role="alert" className="down">{preferenceError}</p>}
        <button className="quiet-button" onClick={() => void signOut()}><LogOut size={16} /> Deconectare</button></div> :
        <div className="settings-body"><h2>Surse de date</h2>
          <div className="source-list">{[
            { name: "Bybit", detail: "Cotații, lumânări, derivate și snapshot-uri L2", state: data?.quotes },
            { name: "CoinGecko", detail: "Capitalizare totală și dominanță BTC", state: headlines?.global },
            { name: "Alternative.me", detail: "Crypto Fear & Greed Index", state: headlines?.fearGreed },
          ].map(({ name, detail, state }) => <div key={name}><strong>{name}</strong><StatusPill state={state?.state} /><span>{detail}</span>
            <small>Sursă {clock(state?.sourceTime, timeZone)} · Recepție {clock(state?.receivedAt, timeZone)}</small></div>)}</div>
          <p className="muted">* Capitalizarea BTC este calculată din capitalizarea totală × dominanța BTC, la același timestamp CoinGecko.</p>
          <a className="source-link" href="https://alternative.me/crypto/fear-and-greed-index/" target="_blank" rel="noreferrer">Alternative.me <ExternalLink size={13} /></a>
          <p className="muted">Filtrele L2 și calculatorul folosesc USDT. Cotațiile și noționalul păstrează unitatea instrumentului.</p>
          <p className="muted">TradingView Lightweight Charts™ © 2025 TradingView, Inc. <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">tradingview.com</a></p>
        </div>}
    </aside></div>}
  </div>;
}
