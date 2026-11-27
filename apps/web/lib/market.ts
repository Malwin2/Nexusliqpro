import Decimal from "decimal.js";

export const coins = {
  BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana", HYPE: "Hyperliquid", PYTH: "Pyth Network",
  MON: "Monad", LINK: "Chainlink", PONS: "Pons", DOGE: "Dogecoin", ZEC: "Zcash", WLD: "Worldcoin", XRP: "XRP",
};
export const otherAssets = {
  Metale: { "XAU/USD": "Aur", "XAG/USD": "Argint", HG: "Cupru" },
  Acțiuni: { SNDK: "Sandisk", NVDA: "NVIDIA", INTC: "Intel", MU: "Micron Technology", GOOGL: "Alphabet A", GOOG: "Alphabet C" },
  Mărfuri: { CL: "WTI Crude Oil", BZ: "Brent Crude Oil" },
};
export const intervals = ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w", "1M"] as const;
export type Coin = keyof typeof coins;
export type Interval = typeof intervals[number];
export type Market = "spot" | "linear";
export type Status = "LIVE" | "DELAYED" | "STALE" | "ESTIMATED" | "MARKET CLOSED" | "API OFFLINE" | "N/A" | "API KEY REQUIRED";
export type Observation<T> = {
  data: T | null;
  source: string;
  state: Status;
  connection: string;
  sourceTime: number | null;
  receivedAt: number | null;
};
export type Quote = {
  price: string | null; change: string | null; volume: string | null; high: string | null; low: string | null;
  mark: string | null; openInterest: string | null; funding: string | null; nextFunding: number | null;
};
export type Bar = { time: number; open: string; high: string; low: string; close: string; volume: string };
export type Level = { price: string; quantity: string; notional: string };
export type Snapshot = {
  symbol: Coin; market: Market; interval: Interval;
  quotes: Observation<Record<string, Quote>>;
  candles: Observation<Bar[]>;
  book: Observation<{ bids: Level[]; asks: Level[]; depth: number }>;
};
export type Headlines = {
  btc: Observation<Quote>;
  global: Observation<{ marketCap: string; marketChange: string; dominance: string; btcCap: string }>;
  fearGreed: Observation<{ score: number; label: string }>;
};
export type Preferences = { favorites: Coin[]; timezone: string };
export const fmt = (value: string | number | null | undefined, digits = 2) =>
  value == null ? "—" : Number(value).toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const compact = (value: string | number | null | undefined) =>
  value == null ? "—" : Number(value).toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 });
export const pct = (value: string | null | undefined, scale = 100, digits = 2) =>
  value == null ? "—" : `${Number(value) > 0 ? "+" : ""}${fmt(Number(value) * scale, digits)}%`;
export const tone = (value: string | null | undefined) =>
  value == null || Number(value) === 0 ? "" : Number(value) > 0 ? "up" : "down";
export const clock = (value: number | null | undefined, timeZone: string) =>
  value ? new Intl.DateTimeFormat("ro-RO", { timeStyle: "medium", timeZone }).format(value) : "—";

export function pricePrecision(value: string) {
  return Math.min(12, Math.max(2, new Decimal(value).decimalPlaces()));
}

export const priceText = (value: string | null | undefined) =>
  value == null ? "—" : fmt(value, pricePrecision(value));

export function bookLevels(rows: Level[], threshold: string, maxRows: number) {
  if (!/^\d{1,12}$/.test(threshold)) return [];
  return rows.filter((level) => new Decimal(level.notional).gte(threshold)).slice(0, maxRows);
}

export class APIError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    ...options,
    cache: "no-store",
    headers: { ...(options.method ? { "X-Nexus-Request": "1", "Content-Type": "application/json" } : {}), ...options.headers },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new APIError(response.status, typeof error.detail === "string" ? error.detail : "Serviciul este indisponibil.");
  }
  return response.json();
}
