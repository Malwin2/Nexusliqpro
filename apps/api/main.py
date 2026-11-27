import asyncio
import json
import os
from contextlib import asynccontextmanager
from typing import Literal

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from pydantic import BaseModel, Field

import auth
from market import COINS, INTERVALS, MarketData


@asynccontextmanager
async def lifespan(app):
    auth.initialize()
    async with httpx.AsyncClient(timeout=5.0, follow_redirects=False) as client:
        app.state.market = MarketData(client)
        yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def private_cache(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


def user(request: Request):
    account = auth.session_user(request.cookies.get(auth.COOKIE_NAME))
    if not account:
        raise HTTPException(401, "Sesiune necesară.")
    return account


def mutation(request: Request):
    # Cross-origin browsers cannot send this header without a successful preflight.
    if request.headers.get("X-Nexus-Request") != "1" or request.headers.get("Sec-Fetch-Site") == "cross-site":
        raise HTTPException(403, "Origine nepermisă.")


class Credentials(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=256)


class Preferences(BaseModel):
    favorites: list[str] = Field(default_factory=list, max_length=len(COINS))
    timezone: Literal["Europe/Bucharest", "Europe/Chisinau", "UTC", "America/New_York"] = "UTC"


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/session")
def session(account=Depends(user)):
    return {"username": account["username"]}


@app.post("/api/session", dependencies=[Depends(mutation)])
def login(request: Request, response: Response, credentials: Credentials):
    # Bound attempts across clients without relying on untrusted forwarded headers.
    status, token = auth.authenticate(credentials.username.strip(), credentials.password,
                                      "login", request.cookies.get(auth.COOKIE_NAME))
    if status == "limited":
        raise HTTPException(429, "Prea multe încercări. Încearcă din nou mai târziu.", headers={"Retry-After": "900"})
    if not token:
        raise HTTPException(401, "Date de autentificare incorecte.")
    response.set_cookie(auth.COOKIE_NAME, token, max_age=auth.SESSION_AGE, httponly=True,
                        secure=os.getenv("NEXUS_SECURE_COOKIES", "1") == "1", samesite="lax", path="/")
    return {"username": credentials.username.strip()}


@app.delete("/api/session", dependencies=[Depends(mutation)])
def logout(request: Request, response: Response):
    auth.revoke(request.cookies.get(auth.COOKIE_NAME))
    response.delete_cookie(auth.COOKIE_NAME, path="/")
    return {"ok": True}


@app.get("/api/preferences")
def preferences(account=Depends(user)):
    with auth.database() as db:
        row = db.execute("SELECT preferences FROM users WHERE id = ?", (account["id"],)).fetchone()
    return Preferences.model_validate_json(row["preferences"])


@app.put("/api/preferences", dependencies=[Depends(mutation)])
def save_preferences(body: Preferences, account=Depends(user)):
    body.favorites = list(dict.fromkeys(coin for coin in body.favorites if coin in COINS))
    with auth.database() as db:
        db.execute("UPDATE users SET preferences = ? WHERE id = ?", (json.dumps(body.model_dump()), account["id"]))
    return body


@app.get("/api/headlines", dependencies=[Depends(user)])
async def headlines(request: Request):
    market = request.app.state.market
    btc, global_market, fear_greed = await asyncio.gather(market.quotes("spot"), market.global_market(), market.fear_greed())
    return {"btc": {**btc, "data": btc["data"].get("BTCUSDT") if btc["data"] is not None else None},
            "global": global_market, "fearGreed": fear_greed}


@app.get("/api/market", dependencies=[Depends(user)])
async def snapshot(request: Request, market: Literal["spot", "linear"], symbol: str, interval: str):
    if symbol not in COINS or interval not in INTERVALS:
        raise HTTPException(422, "Instrument sau interval necunoscut.")
    service = request.app.state.market
    quotes = await service.quotes(market)
    ticker = f"{symbol}USDT"
    candles, book = await asyncio.gather(service.chart(market, ticker, interval, quotes), service.book(market, ticker, quotes))
    return {"symbol": symbol, "market": market, "interval": interval, "quotes": quotes, "candles": candles, "book": book}
