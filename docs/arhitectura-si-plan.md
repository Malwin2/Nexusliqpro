# NEXUSLIQPRO — Arhitectură și plan de implementare

Document de proiectare înainte de implementare. Destinație: terminal privat de analiză și monitorizare, fără căi de transmitere a ordinelor. Registrul surselor, verificările efectuate și bugetul estimativ se află în [Matricea furnizorilor](furnizori-de-date.md).

## 1. Interfața și cele patru referințe

| Captură | Ce preluăm ca cerință de interacțiune | Decizia pentru NEXUSLIQPRO |
|---|---|---|
| Terminalul în trei coloane | Scanare rapidă între clustere, grafic și registrul L2. Controale de straturi deasupra panourilor și lichidări sub DOM. | Header global pe două rânduri, coloană stângă pentru straturi și navigarea la niveluri, centru cu grafic și distribuție cumulată, coloană dreaptă cu registrul L2 și fluxul observat. |
| Heatmap | Straturi ancorate la timp și preț, control al intensității, profil de preț și detalii la cursor. | Controale lângă grafic și listă laterală sincronizată. Culoarea indică intensitatea în unitatea sursei. Direcția are etichetă proprie. Afișăm intervalele, modelele și filtrele de levier confirmate pentru sursa activă. |
| Whale Tracker | Alerte scurte, matrice de expunere și flux cronologic în aceeași vedere. | Vedere separată, cu rezumat în dashboard, mărimea eșantionului, acoperirea pe activ și selecție după direcție și noțional. Alertele descriu schimbări observate și condițiile pragului. |
| Calculator | Panou lateral cu direcție, presetări, validare vizibilă și acțiune de desenare. | Panou cu rezultate brute și nete, unități pe fiecare câmp și o singură stare comună cu desenul de pe grafic. Valorile din referință servesc doar compoziției vizuale. |

Interfață proprie cu fundal `#080C14`, module `#101522`, chenare `#202938`, accent cyan, Inter și JetBrains Mono. Folosim text, pictograme și poziție alături de semnificația culorilor. Bara superioară păstrează cotația BTC, schimbarea la 24 h, BTC.D, capitalizarea BTC și totală, variația totală și Fear & Greed la fiecare schimbare de activ. OI, funding și timpul până la următorul funding sunt contextualizate la instrument. Panoul de stare afișează ultima actualizare și sănătatea pe sursă.

Pe desktop panourile au dimensiuni minime, reordonare și ascundere cu tastatura și prin tragere. Tabletă și mobil folosesc file pentru panourile laterale și un grafic cu lățimea disponibilă. Preferințele de lucru, inclusiv layout și desene, se salvează pe cont. Limbile sunt RO/EN/RU. Moneda de afișare se aplică doar când există conversie verificabilă, cu moneda originală păstrată în detalii.

## 2. Arhitectură

Un frontend Next.js și un backend FastAPI, cu un singur proces de colectare la început. Colectarea poate rula din același pachet backend, într-un proces separat atunci când workerii API trebuie scalați. PostgreSQL + TimescaleDB păstrează starea conturilor și seriile pentru care există drepturi de stocare. Redis partajează cache-ul, coordonează abonamentele și distribuie actualizările între procese. Docker Compose rulează local și pe VPS. În producție, Caddy termină TLS și trimite traficul HTTP și WebSocket către serviciile interne pe aceeași origine.

```mermaid
flowchart LR
    S[Furnizori REST și WebSocket] --> A[Adaptoare FastAPI / colector]
    A --> N[Validare și normalizare]
    N --> P[(PostgreSQL / TimescaleDB)]
    N --> R[(Redis / snapshot și distribuție)]
    P --> API[FastAPI / REST și gateway WS]
    R --> API
    API <--> X[Reverse proxy HTTPS]
    X <--> UI[Next.js / dashboard privat]
```

```text
apps/
  web/                       Next.js, TypeScript, Tailwind, i18n, Playwright
    src/features/             chart, markets, heatmap, orderbook, whales, risk, alerts
    src/state/                Zustand pentru selecție și stare de interfață
    src/api/                  TanStack Query și client tipizat generat din OpenAPI
  api/
    app/
      adapters/              transport, autentificare upstream, parsere pe furnizor
      domain/                instrumente, observații, risc, reguli de alerte
      services/              ingestie, cache, agregări, registru, autentificare
      routes/                REST, WebSocket, health
    migrations/              Alembic, PostgreSQL, TimescaleDB
    tests/                   unitare, contract, integrare, verificări cu furnizori
infra/                       Dockerfile-uri, Compose, Caddy, backup și restore
docs/                        arhitectură, furnizori, operare și proveniență
.env.example                 nume de variabile și valori locale neconfidențiale
```

### Contractele interne

- **Identitatea instrumentului** include furnizor, bursă, simbol nativ, tip, bază, cotație, decontare, multiplicator, tick/lot și, când este cazul, scadență. Selecția aplicației include instrumentul, timeframe-ul și identificatorul generației de abonament. Cheile de cache și de interogare includ această identitate. La schimbarea ei, gateway-ul eliberează abonamentele vechi când nu mai au consumatori, iar clientul respinge răspunsurile și mesajele întârziate pentru selecția anterioară.
- **Contractul observației** păstrează furnizor, bursă, instrument, tip, unitate, timestamp de sursă cu semantică explicită, timestamp de recepție, versiunea metodei, starea și explicația degradării. Un timestamp de sursă absent este nul. Prețul last, mark, index, de faliment și de execuție au câmpuri distincte. Păstrăm precizia în zecimale pentru noționale, praguri și risc, cu serializare ca șir decimal. Conversia către numere în grafic se face doar la randare.
- **Stări**. Modelul păstrează separat disponibilitatea, prospețimea și natura observată sau estimată. Afișează `LIVE` conform cadenței sursei, `DELAYED` conform dreptului de date sau întârzierii confirmate, `STALE` cu valoarea reală și timestamp, `ESTIMATED` cu metodă și unitate, `MARKET CLOSED` numai din calendarul instrumentului, `API OFFLINE` la eșec de conexiune, `API KEY REQUIRED` la lipsa cheii și `N/A` cu motiv pentru date nesuportate sau absente. Exemplu: valoare `STALE` și conexiune `API OFFLINE`. O fereastră observată complet, fără evenimente, poate raporta zero. O fereastră neacoperită rămâne necunoscută.
- **REST intern**. Sub prefixul `/api/v1` propunem `/instruments`, `/market/global`, `/alerts` și `/me/preferences`. Endpointurile de date folosesc `/instruments/{id}/` urmat de `candles`, `derivatives`, `orderbook`, `liquidations`, `heatmap` sau `whales`. Rutele capabilităților explică suportul instrumentului, planului, intervalului și starea sursei. WebSocket-ul autentificat livrează snapshot inițial și actualizări cu versiune pe canal. La versiune lipsă clientul solicită un snapshot nou.
- **Stocare**. Tabele relaționale pentru utilizatori, roluri, invitații, sesiuni, preferințe, watchlist, desene, alerte și instrumente. Hypertables pentru observații autorizate, cu chei idempotente care includ timestamp-ul de partiționare. Pentru lichidări și evenimente Whale folosim identificatorul furnizorului unde există. Redis păstrează ultima stare per canal, bugetele upstream, ferestrele de deduplicare și cooldown. Adâncimea integrală L2 rămâne efemeră implicit.

### Securitate și operare

Adminul inițial este creat prin comandă locală. Invitațiile individuale expiră, sunt consumabile o singură dată și sunt stocate sub formă de hash. Parolele folosesc Argon2id. Sesiunile opace se rotesc la login și se revocă la logout, cu cookie `Secure`, `HttpOnly`, `SameSite` și expirare. Backend-ul aplică roluri Admin/Viewer pe fiecare resursă și verifică sesiunea și originea la negocierea WebSocket și pe durata sesiunii. Mutațiile au token CSRF și verificarea originii. CSP, validare strictă, interogări parametrizate și rate limiting acoperă suprafața web. Conturile Viewer își pot gestiona doar propriile preferințe, desene și alerte.

Cheile furnizorilor sunt read-only și se montează doar în backend. Browserul primește starea capabilităților, iar configurarea în interfață se limitează la selecția conexiunilor aprobate. Gazdele upstream sunt prestabilite. Jurnalele redactează chei, antete, cookie-uri și date de autentificare. Baza de date și Redis sunt în rețea privată. Operarea include backup criptat, verificarea restaurării, rotație chei, migrații cu procedură de revenire, monitorizarea întârzierii și alertarea la epuizarea bugetului upstream. 2FA și Telegram rămân extensii.

### Performanță și fluxuri

Snapshot REST pentru istoric, WebSocket pentru actualizare unde este disponibil. Aplicăm un singur abonament upstream per canal și identitate, cache pentru poll-uri și bugete separate pe furnizor, IP și cheie, conform regulilor lor. Reconnect-ul folosește exponential backoff cu jitter, heartbeat și resubscriere. Colectorul aplică L2 în ordinea cerută de bursă, publică snapshot-uri compacte și urmărește pereții la frecvența sursei. UI redă actualizările grupat, cu virtualizare pentru istorice și DOM. În cazul presiunii pe gateway, snapshot-urile de stare pot fi comasate, iar evenimentele au cursor și marcarea explicită a intervalelor cu acoperire incompletă.

Obiective propuse pentru Faza 5, măsurate cu 10 sesiuni concurente și 3 instrumente active: p95 sub 300 ms pentru citirile din cache și sub 500 ms de la recepția unui mesaj upstream la afișarea ultimei stări L2. Măsurăm separat întârzierile upstream și timpul de încărcare inițială. Retenția se decide pe tip de date și drepturi înainte de activarea scrierii.

## 3. Reguli funcționale

### Catalog, preț și grafic

Catalogul păstrează toate activele cerute: BTC, ETH, SOL, HYPE, PYTH, MON, LINK, PONS, DOGE, ZEC, WLD, XRP, XAU/USD, XAG/USD, HG, SNDK, NVDA, INTC, MU, GOOGL, GOOG, CL și BZ. Simbolul PONS, asocierile Brent și disponibilitatea fiecărei piețe cer verificare în catalogul furnizorului. Clasificarea separă acțiunile, indicii, referințele OTC, spot, perpetual și futures cu scadență. Separăm GOOGL și GOOG, contractele futures datate și seriile continue cu regulă de roll declarată. Cotațiile listelor sunt obținute în loturi sau din tickerul cache-uit. Search, filtrele de categorie și watchlist rămân disponibile și pentru instrumentele fără preț confirmat.

Lightweight Charts livrează lumânări, volum, OHLC la crosshair, zoom/pan și fullscreen. Istoricul paginat și actualizările live folosesc aceeași piață. Ultima tranzacție și prețul mark se etichetează distinct. Timeframe-uri: 1m, 5m, 15m, 30m, 1H, 4H, 1D, 1W, 1M în funcție de adaptor. Agregarea folosește doar bare complete și aliniate la sesiunea sursei, cu golurile explicit marcate. EMA, RSI, MACD și ATR au perioadă de inițializare și formule documentate. VWAP de sesiune și Volume Profile folosesc tranzacții cu volum la preț, cu acoperire și sesiune vizibile. Folosim price lines și primitive ale graficului pentru linii, zone, pereți, clustere, poziții Whale și planuri de risc. Desenele se leagă de instrument, în unități de preț și timp.

### Derivate, DOM și lichidări efective

- **Long/Short**. Tipurile Global Account, Top Trader Account, Top Trader Position, Whale Exposure și Taker Buy/Sell au serii distincte, cu populație, unitate, interval și sursă. Tabelul are procente, raport și bară comparativă, cu raportul nedefinit când numitorul este zero. Selectoarele oferă 5m, 15m, 30m, 1h, 4h și 24h acolo unde sunt suportate. Agregatele cer aceeași metodă și fereastră, ponderi verificabile și universuri compatibile. Hyperliquid expune separat expunerea noțională Long și Short a adreselor monitorizate.
- **Funding și OI**. Păstrăm cadența și unitățile bursei. Normalizarea noțională folosește multiplicatorul și prețul de referință declarat. Rata următoare estimată și ultima rată decontată sunt observații distincte. Countdown-ul folosește timestamp-ul explicit al următoarei finanțări, când există.
- **DOM**. Nivelurile L2 au preț, cantitate, noțional și unitate, Bid/Ask, bursă, distanță, prima detectare și durată observată. Pornim cu un flux Bybit de 50 niveluri pe fiecare parte, dacă produsul îl confirmă. În timpul deconectării, intervalul de observare se întrerupe. Calculele spread și imbalance folosesc adâncimea declarată, iar totalurile Buy/Sell Walls respectă pragul selectat. Prag implicit 50K USD, presetări 100K, 500K, 1M, 5M, 10M și prag personalizat. USDT sau USDC se convertește în USD doar cu o referință reală compatibilă temporal. Dacă lipsește, UI arată moneda nativă și indisponibilitatea filtrului USD. Comparația multi-exchange păstrează profunzimea și originea fiecărui registru. Pachetele vechi, resetările și snapshot-urile urmează contractul bursei. Dispariția unui nivel produce un eveniment observat.
- **Lichidări efective**. Afișăm direcția poziției lichidate, timestamp exact, prețul etichetat după tip, cantitatea, valuta și valoarea ori baza estimării. Un preț de faliment poate da doar un noțional estimat la acel preț când contractul și conversia permit. Prag implicit 100K USD, apoi 250K, 500K, 1M, 5M și 10M. Marcăm valorile peste 1M. Statisticile pentru 5m/1h/4h/24h includ Long, Short, maxim și raport, cu acoperire și eventualele întreruperi. Deduplificăm replay-ul pe ID sau pe amprenta lotului și a elementului în lot pentru fluxuri fără ID. Când două evenimente sunt indistincte semantic, afișăm limita de precizie și păstrăm multiplicitatea din lot.

### Heatmap, niveluri și hartă cumulată

Cele trei module folosesc același snapshot de model, bursă, instrument și fereastră. Adaptorul păstrează unitatea intensității, grila preț/timp, valorile și semantica modelului. Filtrele 12H, 24H, 48H, 3D, 7D, 14D, 30D și 10×, 25×, 50×, 100×, All sunt capabilități, nu presupuneri despre răspunsul abonamentului. Selectarea unei zone navighează la nivelul și timpul sursei. Tooltip-ul include preț, intensitate, direcție și distanță, dată, sursă, bursă, levier și sumă USD când există. Dacă direcția este derivată doar din poziția față de prețul de referință, eticheta indică explicit inferența.

Profilul pe preț și listele folosesc ultimul snapshot coerent, cu sortare după câmpurile disponibile. Curba Long crește pe măsură ce traversăm nivelurile sub preț dinspre preț către valori mai mici, iar Short crește spre valori mai mari. Histograma și dezechilibrul păstrează unitatea de măsură. Suma și dezechilibrul sunt afișate doar pentru valori aditive comparabile. Coloanele istorice succesive pot conține aceleași clustere. Istoricul le prezintă ca evoluție în timp, iar totalurile provin dintr-o singură secțiune temporală. Scorul opțional de concentrare este ponderea intensității din zona selectată în totalul aceluiași snapshot, dacă intensitatea este aditivă. O sursă alternativă poate furniza o hartă **observată pentru adrese monitorizate** bazată pe prețurile de lichidare raportate. Acea hartă are legendă și acoperire proprii.

### Whale Tracker și alerte

Cohorta inițială este o listă aprobată de adrese Hyperliquid, cu acces de citire. Matricea agregă noționalul Long/Short pe activ, cu numărul de adrese urmărite, numărul de răspunsuri valide și fereastra. Snapshots anterioare și curente permit clasificarea deschiderii, închiderii, creșterii, reducerii și inversării direcției. Comparația după o întrerupere marchează intervalul incert. Disponibilitatea datelor despre adrese, valoare, entry, mark, liquidation, leverage, PnL și distanță este verificată pe schemă. Dacă sursa oferă doar momentul observării modificării, îl etichetăm astfel. Feed, matrice și avertismente au filtre 100K, 500K, 1M, 5M și 10M și afișează acoperirea efectivă a cohortei.

Alertele rulează pe server pentru praguri și traversări de preț, pereți L2, lichidări, clustere, evenimente Whale și proximitate la lichidare, variație OI, funding și nivelurile planului de risc. Persistăm cheia de deduplicare, starea anterioară și cooldown-ul per regulă. După o întrerupere, calculăm o nouă bază din date proaspete. Livrarea începe în dashboard, urmată de Web Push cu consimțământ și sunet configurabil, apoi Telegram opțional.

### Calculator de risc

Pentru contractele liniare, folosim soldul și riscul în USD sau procente, intrare, stop, TP, levier, comisioane pe fiecare sens, slippage, pas și cantitate minimă. La Long trebuie `SL < Entry < TP`, iar la Short `TP < Entry < SL`. Modelul folosește prețuri efective pentru slippage advers la intrare și la fiecare ieșire, cu comision aplicat noționalului acelei execuții. Notăm cu `d` direcția (+1 Long, −1 Short), `E` intrarea efectivă, `S` ieșirea efectivă la stop, `T` ieșirea efectivă la TP și cu `fₑ`, `fₓ` ratele de comision convertite din procente.

```text
buget = sold × procent / 100 sau suma USD
pierdere_netă_unitară = d × (E − S) + fₑ × E + fₓ × S
cantitate_brută = buget / pierdere_netă_unitară
cantitate = rotunjire_în_jos_la_pas(cantitate_brută)
noțional = cantitate × E
marjă_inițială_aprox = noțional / levier
profit_net_unitar = d × (T − E) − fₑ × E − fₓ × T
R/R_net = profit_net_unitar / pierdere_netă_unitară
break_even_execuție = E × (d + fₑ) / (d − fₓ)
```

Rezultatele arată distanța SL, bugetul și pierderea efectivă modelată, cantitatea, marja și % din sold, comisioanele și PnL brut/net pentru fiecare scenariu, R/R și break-even cu convenția de slippage declarată. O dimensiune sub minim sau o marjă peste sold produce o stare explicită de nefezabilitate. Pentru un contract invers cu valoare nominală fixă, formula brută în activul de decontare este `d × număr_contracte × multiplicator × (1/E − 1/X)`, unde `X` este prețul ieșirii. Se califică separat comisioanele, conversia în USD la scenariul de ieșire și metodologia marjei. Pentru futures tradiționale, PnL brut pe contract se calculează din mișcarea în ticks înmulțită cu valoarea tick-ului și direcția. Dimensiunea finală se rotunjește în jos la contracte întregi și folosește marja instrumentului din sursă. Capabilitățile de calcul se activează separat, cu testele lor. Prețul de lichidare este N/A până sunt cunoscute metodologia bursei, tipul de marjă, tier-ul și datele de cont necesare. Limita calculatorului privește pierderea modelată la stop. Execuția reală depinde de prețul realizat.

„Draw on Chart” partajează Entry, SL, TP, benzile PnL, R/R și dimensiunea vizibilă cu panoul lateral. Drag-ul validează și recalculează pe loc, cu acces echivalent din câmpurile calculatorului și persistarea explicită pe instrument.

### Date opționale

OI history și delta folosesc același instrument, unitate și ferestre comparabile. Funding history păstrează rate decontate. Taker Buy/Sell și CVD folosesc tranzacții cu latura agresorului și acoperire continuă. Comparația Spot/Futures indică piețele și normalizează noționalul în aceeași fereastră. BTC.D chart, fluxuri ETF BTC/ETH, calendar și știri cer surse cu drepturi și semantici confirmate. Sesiunile Asia, London, New York folosesc calendare și timezone-uri IANA cu DST, adaptate clasei de instrument. Corelația folosește randamente pe timestamp-uri aliniate, o fereastră explicită, număr de observații și regulă de excludere a golurilor.

## 4. Etape, teste și praguri de trecere

| Etapă | Ordine de implementare | Prag de trecere |
|---|---|---|
| 0. Calificarea datelor | Confirmare jurisdicție/VPS și acces HTTPS/WSS. Citirea documentației curente, catalogului și contractelor. Verificare minimă read-only pentru fiecare rută, canal, unitate, limită și permisiune. Depozitare permisă doar după verificarea termenilor. | Manifestul capabilităților are dovadă pe rută și instrument, rotația secretelor este definită, iar un smoke test determină disponibilitatea reală a REST și abonamentului live. |
| 1. Foundation | Monorepo, Compose, migrații, Admin/Viewer, invitații, selector și preferințe. Prima piață calificată, grafic spot și perpetual unde există, global crypto separat, catalog și stări de date. | Playwright verifică login și acces refuzat după revocare, schimbarea rapidă BTC/ETH și spot/perpetual, persistența setărilor și reconcilierea prețului/OHLC cu exact aceeași sursă și perioadă. Verificăm și pierderea sursei fără blocarea dashboardului. |
| 2. Market Data | Rapoarte L/S pe metodă, funding și OI, registru L2, flux de lichidări și ferestre temporale. | Mesaje reale redabile, cu drept de utilizare, verifică reset, ordonare, reconnect și replay. Verificăm praguri la limită, adâncime, unități, spread, evenimente fără ID, sensul lichidării și ferestre incomplete. |
| 3. Advanced Intelligence | Activare Heatmap după calificarea planului, niveluri și hartă cumulată. Whale pe cohorta autorizată. Extindere multi-exchange după validarea identităților și ponderilor. | Celulele și histograma reproduc snapshot-ul sursei în unitățile lui. Testăm zoom, pan și schimbare de instrument, absența datelor, direcție, selecție de cluster și diferențele de poziție fără dublare după restart. |
| 4. Risk Management | Motor decimal, presetări, editor de chart, watchlist sincronizat și evaluare server-side a alertelor. | Cazuri Long/Short și teste de proprietate confirmă capul de risc modelat după pas, comisioane și slippage. Verificăm marja insuficientă, suportul pe contract, sincronizarea bidirecțională cu graficul, deduplicarea alertelor și respingerea surselor stale. |
| 5. Production | Funcțiile opționale aprobate, audit defensiv, soak test, TLS, backup/restore, documentație de chei și mentenanță. | Repetăm testele de acceptare, executăm restaurarea pe o bază nouă, verificăm izolarea conturilor, absența secretelor din artefactele frontend și jurnale și măsurăm latența, reconnect-ul și consumul upstream. |

La finalul fiecărei etape rulăm verificări unitare, contractuale, de integrare și E2E relevante, înregistrăm rezultatul și sursa dovezii, corectăm defectele și reluăm scenariile afectate. CI standard folosește mostre autorizate și versionate când există, într-un mediu de test. Testele financiare pot folosi intrări deterministe declarate ca teste. Smoke-urile live sunt separate și marchează explicit accesul lipsă sau furnizorul indisponibil. Pipeline-ul de producție nu include provideri demonstrativi.

| Criteriu final | Dovada de acceptare |
|---|---|
| 1–2. Sincronizare și fidelitate | Mesaje întârziate din selecția anterioară nu apar în niciun modul. Comparăm bara și tickerul cu răspunsul oficial pentru exact aceeași piață. |
| 3. Heatmap real sau documentat | Comparăm valori și coordonate pe un răspuns licențiat, verificăm legenda și proveniența. Fără acces, modulul semnalează cauza, iar funcția rămâne nevalidată live. |
| 4–5. L2 și deduplicare | Verificăm fiecare prag, reset de carte, replay și efectul întreruperii asupra acoperirii. Măsurăm poziții și evenimente Whale după reluare. |
| 6. Limită de risc | Cu stop executat la prețul modelat, pierderea netă calculată rămâne în buget, inclusiv după comisioane, slippage și rotunjire. |
| 7. Întreruperi | Simulăm timeout și deconectare în test, verificăm stările distincte și continuarea modulelor independente. |
| 8–9. Secrete și acces | Verificăm răspunsurile HTTP/WS, artefactele build, accesul direct, rolurile și izolarea fiecărui cont. |
| 10. Proveniență | Validăm proveniența și unitatea fiecărei valori randate în mod de producție. Absența datelor determină starea specifică, fără valori de completare. |
