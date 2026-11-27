# NEXUSLIQPRO

Terminal privat de monitorizare a piețelor. Prima livrare folosește Next.js, FastAPI, SQLite și TradingView Lightweight Charts. Nu trimite ordine.

## Ce poți folosi

- Login cu cont inițial privat, sesiuni revocabile, favorite și fus orar salvate pe cont.
- Catalog cu căutare și categorii. Lumânări OHLCV, cotații, OI și funding din Bybit, cu piețe Spot și Perpetual separate.
- Indicatori globali BTC, capitalizare și dominanță din sursele indicate în interfață. Indexul Fear & Greed este furnizat de Alternative.me.
- Snapshot L2 Bybit cu prag în USDT, spread și linii de pereți pe grafic. Calculul noționalului păstrează unitatea nativă a pieței.
- Calculator Long/Short pentru contracte liniare, cu comisioane, slippage, pașii cantității și linii Entry/Stop/Target.
- Datele lipsă au stare explicită. Metalele, acțiunile și mărfurile apar în catalog fără cotații până la calificarea unei surse. Heatmap-ul predictiv, istoricul lichidărilor raportate și Whale Tracker nu sunt alimentate în această etapă.

## Pornire locală cu Docker Compose

Cerințe: Docker și pluginul Docker Compose.

```sh
cp .env.example .env
```

În `.env`, setează `NEXUS_ADMIN_PASSWORD` la o parolă unică de cel puțin 12 caractere. Utilizatorul inițial este `admin`, configurabil cu `NEXUS_ADMIN_USERNAME`. Fișierul `.env` este ignorat de Git. Configurația cu `NEXUS_SECURE_COOKIES=0` din exemplu este pentru HTTP local.

```sh
docker compose up --build -d
docker compose ps
```

Deschide `http://127.0.0.1:3000` pe calculatorul unde rulează Docker și autentifică-te. Datele locale persistă în volumul `nexus-data`. Parola de bootstrap se aplică la crearea bazei.

## Pornire fără Docker

Cerințe: Python 3.12 și Node.js 24. Din rădăcina repository-ului, într-un terminal:

```sh
python3 -m venv .venv
.venv/bin/pip install -r apps/api/requirements.txt
read -rsp 'Parolă inițială pentru admin: ' NEXUS_ADMIN_PASSWORD
printf '\n'
export NEXUS_ADMIN_PASSWORD
export NEXUS_SECURE_COOKIES=0
.venv/bin/python -m uvicorn main:app --app-dir apps/api --host 127.0.0.1 --port 8020
```

În al doilea terminal:

```sh
cd apps/web
npm ci
npm run dev -- --hostname 127.0.0.1
```

SQLite folosește implicit `data/nexus.sqlite3`, relativ la directorul curent la pornire. Rulează cu aceeași cale la restart sau setează `NEXUS_DB_PATH` explicit.

## Surse și configurare

| Sursă | Acces gratuit | Variabilă |
|---|---|---|
| Bybit public REST | Dacă regiunea și politica rețelei permit | — |
| Alternative.me | Endpoint public, cu atribuire în terminal | — |
| CoinGecko Demo | Plan gratuit cu limite, în funcție de accesul endpointului | `NEXUS_COINGECKO_DEMO_KEY` pe backend, dacă API-ul cere cheie |

Gazdele API folosite sunt `api.bybit.com`, `api.alternative.me` și `api.coingecko.com`. Dacă un furnizor eșuează, UI arată ultima observație reală încă în fereastra de retenție locală a cache-ului, marcată `STALE`. Fără o observație, apare `API OFFLINE`, `N/A` sau `API KEY REQUIRED`, după caz. Timpul afișat poate fi cel al observației sau cel al recepției, conform etichetei. Ratele și disponibilitatea pot varia per regiune și plan. Folosește doar chei de citire și păstrează-le în variabilele backendului.

## Teste și operare

```sh
(cd apps/api && ../../.venv/bin/python -m unittest discover -s tests -v)
(cd apps/web && npm test && npm run build)
docker compose config --quiet
```

Pentru acces în rețea, pune un reverse proxy HTTPS în fața frontendului, configurează `NEXUS_SECURE_COOKIES=1` și păstrează FastAPI în rețeaua internă. Rutele API trebuie să rămână sub aceeași origine ca frontendul. Oprește backendul înainte de un backup offline al SQLite sau folosește utilitarul SQLite `.backup` pentru copie consistentă în timpul funcționării. Verifică periodic restaurarea. Pentru detalii și etapele următoare, consultă [arhitectura](docs/arhitectura-si-plan.md) și [matricea furnizorilor](docs/furnizori-de-date.md).
