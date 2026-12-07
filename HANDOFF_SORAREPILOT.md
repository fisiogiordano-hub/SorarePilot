# HANDOFF SORAREPILOT — Stato Progetto e Contesto Operativo

## 1. Regole Operative e Ambiente
- **Sistema Operativo & Terminale**: Windows, lavoriamo **esclusivamente con comandi PowerShell**.
- **Regola anti-escape PowerShell**: Per script inline Node.js usare sempre `@' ... '@ | node -` per evitare problemi di quoting/escaping.
- **Directory di lavoro**: `C:\Users\fisio\OneDrive\Desktop\SORARE BOT\SorarePilot`
- **Repository GitHub**: `https://github.com/fisiogiordano-hub/SorarePilot.git` (branch `main`, ultimo commit pushato: `c17786c` — `"chore: integrate GraphQL dump helper and saved-data endpoint"`).

## 2. Architettura dell'Applicazione (SorarePilot)
- **Backend (`server.cjs`)**: Server Express Node.js in ascolto su `http://localhost:3000` (gestione OAuth Sorare, carte utente, missioni giornaliere, tracker vendite, floor prices, storico acquisizioni e proxy/dump GraphQL).
- **Frontend (`src/`)**: App React + TypeScript + Vite in esecuzione su `http://localhost:5173` (con sezioni Home/Carte, Missioni, Scouting, Formazioni, Vendite, Crafting ed Explorer).
- **Estensione Browser (`extension/`)**: Estensione Chrome/Edge (`background.js`, content script) che intercetta/esegue scraping delle missioni da `sorare.com` e le invia a `POST http://localhost:3000/api/extension/missions`.
- **File dati locali**:
  - `missioni-oggi.json`: stato missioni giornaliere.
  - `sales-tracker.json`: storico e tracking delle vendite.
  - `data/graphql/`: directory di persistenza automatica delle risposte GraphQL Sorare.

## 3. Implementazione Attuale del Dump GraphQL (Completata e Verificata)
- **Helper `dumpSorareGraphQLData(source, query, variables, payload)`** in `server.cjs` (righe 249–273):
  - Salva ogni risposta in `.\data\graphql\` in tre formati:
    1. `<OperationName>.latest.json` (ultimo snapshot dell'operazione)
    2. `<OperationName>_<timestamp>.json` (snapshot storico)
    3. `all-graphql-data.json` (file master indicizzato per nome operazione)
  - Include log di debug `[GraphQL Dump]` ad ogni scrittura.
- **Punti strumentati in `server.cjs`**:
  - `sorareGraphQL` (riga ~308)
  - `floorPrices` (riga ~673)
  - `cardsAcquisition` (riga ~884)
- **Endpoint di lettura**: `GET http://localhost:3000/api/graphql/saved-data` (righe 2871–2896 di `server.cjs`).
- **Stato verificato**:
  - Risponde `HTTP 200` con `{ ok: true, count: 3, keys: ['GetCurrentUserData', 'GetActiveFixtureLineups', 'SubmitMission'], snapshots: 179 }`.

## 4. Prossimi Passi / Cosa Dobbiamo Fare Ora
1. **Isolare `data/` in `.gitignore`**: Aggiungere `data/` (o `data/graphql/`) a `.gitignore` e fare commit/push così i centinaia di file JSON di dump non sporcano `git status`.
2. **Estendere la copertura GraphQL (se necessario)**: Verificare se altre rotte o chiamate (es. `syncDailyMissionsFromSorare`, `floorPrices`, `cardsAcquisition`, o chiamate dirette nel frontend come `src/lib/gameweek-service.ts`) devono essere instrumentate o se mancano operazioni specifiche nei JSON salvati.
3. **Analisi e utilizzo dei payload JSON salvati in `.\data\graphql\`**: Ispezionare la struttura reale delle risposte Sorare (`GetCurrentUserData`, `GetActiveFixtureLineups`, `SubmitMission`, ecc.) per estrarre campi utili per l'app (stagioni, floor prices, formazioni, stato missioni, vendite).
4. **Mantenere la chat veloce**: Non incollare output JSON enormi o log non filtrati; leggere/filtrare i file localmente via PowerShell + Node.js.
