import asyncio
import logging
import os
import time
from dataclasses import dataclass
from decimal import Decimal
from typing import Awaitable, Callable

import httpx

logger = logging.getLogger("nexus.market")
BYBIT = "https://api.bybit.com"
COINGECKO = "https://api.coingecko.com/api/v3"
FEAR_GREED = "https://api.alternative.me/fng/"
COINS = ("BTC", "ETH", "SOL", "HYPE", "PYTH", "MON", "LINK", "PONS", "DOGE", "ZEC", "WLD", "XRP")
INTERVALS = {"1m": "1", "5m": "5", "15m": "15", "30m": "30", "1h": "60", "4h": "240", "1d": "D", "1w": "W", "1M": "M"}
MARKETS = ("spot", "linear")


def now_ms():
    return int(time.time() * 1000)


def number(raw, *, positive=False):
    if raw in (None, ""):
        return None
    value = Decimal(str(raw))
    if not value.is_finite() or (positive and value <= 0):
        raise ValueError("invalid market number")
    return str(value)


def timestamp(raw):
    value = int(raw)
    if value <= 0:
        raise ValueError("invalid source timestamp")
    return value


@dataclass
class Cached:
    observation: dict
    retry_at: float


class MarketData:
    def __init__(self, client: httpx.AsyncClient):
        self.client = client
        self.entries: dict[tuple, Cached] = {}
        self.inflight: dict[tuple, asyncio.Task] = {}

    async def json(self, url, params=None, headers=None):
        response = await self.client.get(url, params=params, headers=headers)
        response.raise_for_status()
        return response.json(parse_float=Decimal)

    async def bybit(self, path, **params):
        payload = await self.json(f"{BYBIT}/v5/market/{path}", params)
        if payload["retCode"] != 0:
            raise ValueError("provider returned an unsuccessful response")
        return payload["result"], timestamp(payload["time"])

    async def observe(self, key, source, ttl, load: Callable[[], Awaitable[tuple]], stale_limit=3600):
        entry = self.entries.get(key)
        if entry and entry.retry_at > time.monotonic():
            return entry.observation
        if key not in self.inflight:
            self.inflight[key] = asyncio.create_task(self.refresh(key, source, ttl, load, stale_limit))
        return await asyncio.shield(self.inflight[key])

    async def refresh(self, key, source, ttl, load, stale_limit):
        try:
            data, source_time, issue = await load()
            result = dict(source=source, state=issue or "LIVE", data=data, sourceTime=source_time,
                          receivedAt=now_ms(), connection="OK")
            retry = ttl
        except (httpx.HTTPError, KeyError, ValueError, TypeError, ArithmeticError, IndexError) as error:
            logger.info("Market source %s unavailable: %s", source, type(error).__name__)
            previous = self.entries.get(key)
            last = previous.observation if previous else None
            keep = last and last["data"] is not None and now_ms() - last["receivedAt"] <= stale_limit * 1000
            result = {**last, "state": "STALE", "connection": "API OFFLINE"} if keep else dict(
                source=source, state="API OFFLINE", connection="API OFFLINE", data=None,
                sourceTime=None, receivedAt=None,
            )
            retry = min(ttl, 25)
        finally:
            self.inflight.pop(key, None)
        self.entries[key] = Cached(result, time.monotonic() + retry)
        return result

    async def quotes(self, market):
        async def load():
            result, clock = await self.bybit("tickers", category=market)
            listed = {f"{coin}USDT" for coin in COINS}
            quotes = {}
            for row in result["list"]:
                if row["symbol"] not in listed or row["lastPrice"] in (None, "", "0"):
                    continue
                quotes[row["symbol"]] = {
                    "price": number(row["lastPrice"], positive=True),
                    "change": number(row.get("price24hPcnt")),
                    "volume": number(row.get("turnover24h")),
                    "high": number(row.get("highPrice24h"), positive=True),
                    "low": number(row.get("lowPrice24h"), positive=True),
                    "mark": number(row.get("markPrice"), positive=True),
                    "openInterest": number(row.get("openInterestValue")),
                    "funding": number(row.get("fundingRate")),
                    "nextFunding": int(row["nextFundingTime"]) if row.get("nextFundingTime") else None,
                }
            return quotes, clock, None
        return await self.observe(("quotes", market), "Bybit", 12, load)

    async def chart(self, market, symbol, interval, quote_observation):
        async def load():
            result, clock = await self.bybit("kline", category=market, symbol=symbol, interval=INTERVALS[interval], limit=300)
            rows = {}
            for start, open_, high, low, close, volume, *_ in result["list"]:
                point = timestamp(start) // 1000
                rows[point] = {"time": point, "open": number(open_, positive=True), "high": number(high, positive=True),
                               "low": number(low, positive=True), "close": number(close, positive=True), "volume": number(volume)}
            return [rows[key] for key in sorted(rows)], clock, None if rows else "N/A"
        if quote_observation["data"] is not None and symbol not in quote_observation["data"]:
            return {"source": "Bybit", "state": "N/A", "data": None, "sourceTime": quote_observation["sourceTime"],
                    "connection": quote_observation["connection"], "receivedAt": quote_observation["receivedAt"]}
        return await self.observe(("chart", market, symbol, interval), "Bybit", 20, load)

    async def book(self, market, symbol, quote_observation):
        async def load():
            depth = 50
            result, clock = await self.bybit("orderbook", category=market, symbol=symbol, limit=depth)
            def levels(rows):
                return [{"price": number(price, positive=True), "quantity": number(size, positive=True),
                         "notional": str(Decimal(price) * Decimal(size))} for price, size in rows]
            data = {"bids": levels(result["b"]), "asks": levels(result["a"]), "depth": depth}
            return data, timestamp(result["ts"]) if result.get("ts") else clock, None
        if quote_observation["data"] is not None and symbol not in quote_observation["data"]:
            return {"source": "Bybit", "state": "N/A", "data": None, "sourceTime": quote_observation["sourceTime"],
                    "connection": quote_observation["connection"], "receivedAt": quote_observation["receivedAt"]}
        return await self.observe(("book", market, symbol), "Bybit", 4, load, stale_limit=120)

    async def fear_greed(self):
        async def load():
            row = (await self.json(FEAR_GREED, {"limit": 1}))["data"][0]
            score = int(row["value"])
            if not 0 <= score <= 100:
                raise ValueError("invalid index value")
            clock = timestamp(row["timestamp"]) * 1000
            delayed = now_ms() - clock > 36 * 60 * 60 * 1000
            return {"score": score, "label": row["value_classification"]}, clock, "STALE" if delayed else None
        return await self.observe(("headline", "fng"), "Alternative.me", 1800, load, stale_limit=172800)

    async def global_market(self):
        async def load():
            key = os.getenv("NEXUS_COINGECKO_DEMO_KEY")
            headers = {"x-cg-demo-api-key": key} if key else None
            try:
                payload = (await self.json(f"{COINGECKO}/global", headers=headers))["data"]
            except httpx.HTTPStatusError as error:
                if not key and error.response.status_code == 401:
                    return None, None, "API KEY REQUIRED"
                raise
            clock = timestamp(payload["updated_at"]) * 1000
            total = number(payload["total_market_cap"]["usd"])
            dominance = number(payload["market_cap_percentage"]["btc"])
            btc_cap = str(Decimal(total) * Decimal(dominance) / 100) if total and dominance else None
            data = {"marketCap": total, "marketChange": number(payload["market_cap_change_percentage_24h_usd"]),
                    "dominance": dominance, "btcCap": btc_cap}
            return data, clock, "STALE" if now_ms() - clock > 30 * 60 * 1000 else None
        return await self.observe(("headline", "global"), "CoinGecko", 300, load, stale_limit=86400)
