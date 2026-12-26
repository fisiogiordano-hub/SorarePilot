require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const SALES_TRACKER_FILE = process.env.SALES_TRACKER_FILE ? path.resolve(process.env.SALES_TRACKER_FILE) : path.join(__dirname, 'sales-tracker.json');
const DIST_DIR = path.join(__dirname, 'dist');
const SORARE_API = process.env.SORARE_API_URL || 'https://api.sorare.com/graphql';
const SORARE_TOKEN_URL = process.env.SORARE_TOKEN_URL || 'https://api.sorare.com/oauth/token';

// Credenziali e configurazione OAuth da variabili d'ambiente
const SORARE_CLIENT_ID = process.env.SORARE_CLIENT_ID || '';
const SORARE_CLIENT_SECRET = process.env.SORARE_CLIENT_SECRET || '';
const SORARE_REDIRECT_URI = process.env.SORARE_REDIRECT_URI || '';

// Parametri di scalabilità e cache configurabili via env
const SORARE_MAX_CONCURRENCY = Math.max(1, Number(process.env.SORARE_MAX_CONCURRENCY) || 3);
const SORARE_REQUEST_TIMEOUT_MS = Math.max(2000, Number(process.env.SORARE_REQUEST_TIMEOUT_MS) || 12000);
const USER_PROFILE_CACHE_TTL_MS = Math.max(5000, Number(process.env.USER_PROFILE_CACHE_TTL_MS) || 30000);
const USER_CARDS_CACHE_TTL_MS = Math.max(5000, Number(process.env.USER_CARDS_CACHE_TTL_MS) || 120000);
const MISSIONS_CACHE_TTL_MS = Math.max(5000, Number(process.env.MISSIONS_CACHE_TTL_MS) || 30000);
const API_RATE_LIMIT_WINDOW_MS = Math.max(1000, Number(process.env.API_RATE_LIMIT_WINDOW_MS) || 60000);
const API_RATE_LIMIT_MAX = Math.max(10, Number(process.env.API_RATE_LIMIT_MAX) || 120);
const MAX_CACHE_ENTRIES = Math.max(100, Number(process.env.MAX_CACHE_ENTRIES) || 1000);

app.set('trust proxy', 1);

// Configurazione CORS tramite ALLOWED_ORIGINS
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.length === 0) {
      return callback(null, true);
    }
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`Origine non consentita da CORS: ${origin}`));
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
};

app.disable('x-powered-by');
app.use(cors(corsOptions));
app.use(express.json({ limit: '10mb' }));

// -------------------------------------------------------------
// RATE LIMITER LEGGERO IN MEMORIA PER IP
// -------------------------------------------------------------

const ipRateBuckets = new Map();

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function apiRateLimiter(req, res, next) {
  if (req.path === '/health') {
    return next();
  }

  const now = Date.now();
  const ip = getClientIp(req);
  let bucket = ipRateBuckets.get(ip);

  if (!bucket || now - bucket.windowStart >= API_RATE_LIMIT_WINDOW_MS) {
    bucket = { count: 1, windowStart: now };
    ipRateBuckets.set(ip, bucket);
    return next();
  }

  bucket.count += 1;
  if (bucket.count > API_RATE_LIMIT_MAX) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.windowStart + API_RATE_LIMIT_WINDOW_MS - now) / 1000));
    res.set('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      error: 'Troppe richieste in poco tempo. Riprova tra qualche secondo.'
    });
  }

  return next();
}

app.use('/api', apiRateLimiter);

// -------------------------------------------------------------
// CACHE TTL + IN-FLIGHT DEDUPLICATION + SEMAFORO CONCORRENZA
// -------------------------------------------------------------

class MemoryCache {
  constructor(maxEntries = 1000) {
    this.maxEntries = maxEntries;
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    // Aggiorna ordine LRU
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs) {
    if (ttlMs <= 0) return;
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    while (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs
    });
  }

  deleteByPrefix(prefix) {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  prune() {
    const now = Date.now();
    for (const [key, entry] of this.store.entries()) {
      if (now > entry.expiresAt) {
        this.store.delete(key);
      }
    }
  }
}

class AsyncSemaphore {
  constructor(maxConcurrent) {
    this.maxConcurrent = maxConcurrent;
    this.active = 0;
    this.queue = [];
  }

  async run(fn) {
    if (this.active >= this.maxConcurrent) {
      await new Promise(resolve => this.queue.push(resolve));
    }
    this.active += 1;
    try {
      return await fn();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

const responseCache = new MemoryCache(MAX_CACHE_ENTRIES);
const inFlightRequests = new Map();
const sorareSemaphore = new AsyncSemaphore(SORARE_MAX_CONCURRENCY);

function dedupeInFlight(key, factoryFn) {
  if (inFlightRequests.has(key)) {
    return inFlightRequests.get(key);
  }
  const promise = Promise.resolve()
    .then(factoryFn)
    .finally(() => {
      if (inFlightRequests.get(key) === promise) {
        inFlightRequests.delete(key);
      }
    });
  inFlightRequests.set(key, promise);
  return promise;
}

// -------------------------------------------------------------
// SERIALIZZAZIONE ACCESSO AL TRACKER VENDITE SU DISCO
// -------------------------------------------------------------

let trackerMutex = Promise.resolve();
let cachedTrackerData = null;

function withTrackerLock(fn) {
  const next = trackerMutex.then(fn, fn);
  trackerMutex = next.catch(() => {});
  return next;
}

// -------------------------------------------------------------
// FUNZIONI COMUNI
// -------------------------------------------------------------

function sorareHeaders(token = null) {
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'User-Agent': 'SorarePilot/1.0'
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return headers;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = SORARE_REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/* SORARE_GRAPHQL_FILE_DUMP_HELPER */
const GRAPHQL_DUMP_DIR = path.join(__dirname, 'data', 'graphql');
function dumpSorareGraphQLData(source, query, variables, payload) {
  try {
    if (!payload) return;
    fs.mkdirSync(GRAPHQL_DUMP_DIR, { recursive: true });
    const opMatch = typeof query === 'string' ? query.match(/\b(?:query|mutation)\s+([A-Za-z0-9_]+)/) : null;
    const opName = (opMatch && opMatch[1]) ? opMatch[1] : source || 'graphql';
    const safeName = String(opName).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    const nowIso = new Date().toISOString();
    const stamp = nowIso.replace(/[:.]/g, '-');
    const entry = { savedAt: nowIso, source, operationName: opName, variables: variables || {}, payload };
    console.log('[GraphQL Dump]', { source, opName, dir: GRAPHQL_DUMP_DIR });
    fs.writeFileSync(path.join(GRAPHQL_DUMP_DIR, `${safeName}.latest.json`), JSON.stringify(entry, null, 2), "utf8");
    fs.writeFileSync(path.join(GRAPHQL_DUMP_DIR, `${safeName}_${stamp}.json`), JSON.stringify(entry, null, 2), "utf8");
    const masterPath = path.join(GRAPHQL_DUMP_DIR, 'all-graphql-data.json');
    let master = {};
    if (fs.existsSync(masterPath)) {
      try { master = JSON.parse(fs.readFileSync(masterPath, 'utf8')); } catch (_) { master = {}; }
    }
    master[safeName] = entry;
    fs.writeFileSync(masterPath, JSON.stringify(master, null, 2), "utf8");
  } catch (err) {
    console.error('[GraphQL Dump Error]:', err && err.message ? err.message : err);
  }
}
async function sorareGraphQL(query, variables = {}, token = null, options = {}) {
  const { cacheTtlMs = 0, cacheKey = null, retries = 1 } = options;

  if (cacheKey && cacheTtlMs > 0) {
    const cached = responseCache.get(cacheKey);
    if (cached !== null) {
      return cached;
    }
  }

  const execute = async () => {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const data = await sorareSemaphore.run(async () => {
          const response = await fetchWithTimeout(SORARE_API, {
            method: 'POST',
            headers: sorareHeaders(token),
            body: JSON.stringify({
  ...(query ? { query } : {}),
  ...(options.operationName ? { operationName: options.operationName } : {}),
  variables,
  ...(options.extensions ? { extensions: options.extensions } : {})
})
          });

          if (response.status === 429) {
            const retryAfterHeader = Number(response.headers.get('retry-after'));
            const backoffMs = Math.min(2500 * Math.pow(2, attempt), 30000);
            const waitMs = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
              ? Math.max(Math.min(retryAfterHeader * 1000, 30000), backoffMs)
              : backoffMs;
            const err = new Error('Sorare rate limit (429)');
            err.status = 429;
            err.retryAfterMs = waitMs;
            throw err;
          }

          const result = await response.json();

          dumpSorareGraphQLData('sorareGraphQL', query, variables, result);
if (!response.ok) {
            const err = new Error(
              result.errors?.[0]?.message ||
              `Errore HTTP Sorare: ${response.status}`
            );
            err.status = response.status;
            throw err;
          }

          if (result.errors?.length) {
            const err = new Error(result.errors[0].message);
            err.graphQLErrors = result.errors;
            throw err;
          }

          return result.data;
        });

        if (cacheKey && cacheTtlMs > 0) {
          responseCache.set(cacheKey, data, cacheTtlMs);
        }
        return data;
      } catch (err) {
        lastError = err;
        const canRetry = attempt < retries && (err.status === 429 || err.status >= 500 || err.name === 'AbortError');
        if (!canRetry) {
          throw err;
        }
        await sleep(err.retryAfterMs || 400 * (attempt + 1));
      }
    }
    throw lastError;
  };

  if (cacheKey) {
    return dedupeInFlight(`gql:${cacheKey}`, execute);
  }
  return execute();
}

function getUserScope(token) {
  // Identificatore corto e non reversibile per segmentare cache e tracker per token/utente
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

async function getCurrentUserCached(token, queryText, queryName = 'user') {
  const scope = getUserScope(token);
  const cacheKey = `me:${scope}:${queryName}`;
  return sorareGraphQL(queryText, {}, token, {
    cacheKey,
    cacheTtlMs: USER_PROFILE_CACHE_TTL_MS,
    retries: 1
  });
}

function buildOfficialGameWeekContext(fixtureNodes = [], nowMs = Date.now()) {
  const list = Array.isArray(fixtureNodes) ? fixtureNodes : [];
  const byRawGw = new Map();

  for (const f of list) {
    const displayMatch = String(f?.displayName || '').match(/(?:game\s*week|gw)\s*[-_:#]?\s*(\d+)/i);
    const rawGwNum = displayMatch && displayMatch[1] ? Number(displayMatch[1]) : Number(f?.gameWeek);
    const hasRawNum = Number.isFinite(rawGwNum);
    const startMs = f?.startDate ? Date.parse(f.startDate) : NaN;
    const endMs = f?.endDate ? Date.parse(f.endDate) : NaN;
    if (!hasRawNum && !Number.isFinite(startMs) && !Number.isFinite(endMs)) continue;

    const key = hasRawNum ? ("raw-" + rawGwNum) : (f?.slug || ("gw-" + startMs));
    const state = String(f?.aasmState || "").toLowerCase();
    const prev = byRawGw.get(key);

    if (!prev) {
      byRawGw.set(key, {
        rawNumber: hasRawNum ? rawGwNum : null,
        slug: f?.slug || key,
        state: f?.aasmState || "",
        status: (state === "started" || state === "opened") ? "OPEN" : (Number.isFinite(startMs) && startMs > nowMs ? "UPCOMING" : "PAST"),
        startDate: Number.isFinite(startMs) ? new Date(startMs).toISOString() : (f?.startDate || null),
        endDate: Number.isFinite(endMs) ? new Date(endMs).toISOString() : (f?.endDate || null),
        startMs,
        endMs
      });
    } else {
      const mergedStartMs = Number.isFinite(prev.startMs) && Number.isFinite(startMs)
        ? Math.min(prev.startMs, startMs)
        : (Number.isFinite(prev.startMs) ? prev.startMs : startMs);
      const mergedEndMs = Number.isFinite(prev.endMs) && Number.isFinite(endMs)
        ? Math.max(prev.endMs, endMs)
        : (Number.isFinite(prev.endMs) ? prev.endMs : endMs);
      const isOpen = prev.status === "OPEN" || state === "started" || state === "opened";
      prev.startMs = mergedStartMs;
      prev.endMs = mergedEndMs;
      prev.startDate = Number.isFinite(mergedStartMs) ? new Date(mergedStartMs).toISOString() : prev.startDate;
      prev.endDate = Number.isFinite(mergedEndMs) ? new Date(mergedEndMs).toISOString() : prev.endDate;
      if (isOpen) {
        prev.status = "OPEN";
        prev.state = f?.aasmState || prev.state;
      } else if (prev.status === "PAST" && Number.isFinite(mergedStartMs) && mergedStartMs > nowMs) {
        prev.status = "UPCOMING";
      }
    }
  }

  const orderedRaw = Array.from(byRawGw.values()).sort((a, b) => {
    if (Number.isFinite(a.startMs) && Number.isFinite(b.startMs) && a.startMs !== b.startMs) return a.startMs - b.startMs;
    if (a.rawNumber !== null && b.rawNumber !== null && a.rawNumber !== b.rawNumber) return a.rawNumber - b.rawNumber;
    return 0;
  });

  const anchorIdx = (() => {
    const openIdx = orderedRaw.findIndex((g) => g.status === "OPEN");
    if (openIdx >= 0) return openIdx;
    const activeWindowIdx = orderedRaw.findIndex((g) =>
      Number.isFinite(g.startMs) && Number.isFinite(g.endMs) && nowMs >= g.startMs && nowMs <= g.endMs
    );
    if (activeWindowIdx >= 0) return activeWindowIdx;
    const upcomingIdx = orderedRaw.findIndex((g) => g.status === "UPCOMING");
    return upcomingIdx >= 0 ? upcomingIdx : 0;
  })();

  const allNormalized = orderedRaw.map((g, idx) => {
    const officialNum = Number.isFinite(g.rawNumber) && g.rawNumber > 0 ? g.rawNumber : null;
    const gwNum = officialNum !== null ? officialNum : (idx + 1);
    return {
      id: g.slug ? `gw-${g.slug}` : ("gw-" + gwNum),
      number: officialNum,
      name: officialNum !== null ? `Gameweek ${officialNum}` : (g.slug || `Fixture ${idx + 1}`),
      slug: g.slug,
      state: g.state,
      status: g.status,
      startDate: g.startDate,
      endDate: g.endDate,
      startMs: g.startMs,
      endMs: g.endMs
    };
  });

  const relevant = allNormalized.filter((g) => g.status === "OPEN" || g.status === "UPCOMING" || (Number.isFinite(g.endMs) && g.endMs >= nowMs));
  const finalFixtures = relevant.length > 0 ? relevant : allNormalized;

  const activeOrNext =
    finalFixtures.find((g) => g.status === "OPEN") ||
    finalFixtures.find((g) => g.status === "UPCOMING") ||
    finalFixtures[0] ||
    null;

  return {
    current: activeOrNext,
    fixtures: finalFixtures
  };
}
function getNextGameWeekWindow(now = new Date()) {
  const current = new Date(now.getTime());
  const day = current.getUTCDay();
  const hourUtc = current.getUTCHours();

  const currentGwStartUtc = new Date(Date.UTC(
    current.getUTCFullYear(),
    current.getUTCMonth(),
    current.getUTCDate(),
    15, 0, 0, 0
  ));

  if (day === 2) {
    if (hourUtc < 15) {
      currentGwStartUtc.setUTCDate(currentGwStartUtc.getUTCDate() - 4);
    }
  } else if (day === 3 || day === 4) {
    currentGwStartUtc.setUTCDate(currentGwStartUtc.getUTCDate() - (day - 2));
  } else if (day === 5) {
    if (hourUtc < 15) {
      currentGwStartUtc.setUTCDate(currentGwStartUtc.getUTCDate() - 3);
    }
  } else if (day === 6) {
    currentGwStartUtc.setUTCDate(currentGwStartUtc.getUTCDate() - 1);
  } else if (day === 0) {
    currentGwStartUtc.setUTCDate(currentGwStartUtc.getUTCDate() - 2);
  } else if (day === 1) {
    currentGwStartUtc.setUTCDate(currentGwStartUtc.getUTCDate() - 3);
  }

  const currentStartDay = currentGwStartUtc.getUTCDay();
  const currentCycleDays = currentStartDay === 2 ? 3 : 4;

  const nextGwStartUtc = new Date(currentGwStartUtc.getTime());
  nextGwStartUtc.setUTCDate(nextGwStartUtc.getUTCDate() + currentCycleDays);
  nextGwStartUtc.setUTCHours(15, 0, 0, 0);

  const nextStartDay = nextGwStartUtc.getUTCDay();
  const nextCycleDays = nextStartDay === 2 ? 3 : 4;

  const nextGwEndUtc = new Date(nextGwStartUtc.getTime());
  nextGwEndUtc.setUTCDate(nextGwEndUtc.getUTCDate() + nextCycleDays);
  nextGwEndUtc.setUTCHours(23, 59, 59, 999);

  return {
    startMs: nextGwStartUtc.getTime(),
    endMs: nextGwEndUtc.getTime(),
    startIso: nextGwStartUtc.toISOString(),
    endIso: nextGwEndUtc.toISOString()
  };
}

function extractNextGameWeekInfo(activeClub, nextGwWindow) {
  const games = Array.isArray(activeClub?.upcomingGames) ? activeClub.upcomingGames : [];
  const clubSlug = String(activeClub?.slug || '').toLowerCase();
  const clubName = String(activeClub?.name || '').toLowerCase();

  const leagueObj = activeClub?.domesticLeague || null;
  const fallbackCompetition =
    leagueObj?.displayName ||
    leagueObj?.name ||
    leagueObj?.slug ||
    activeClub?.country?.name ||
    '';
  const fallbackLeagueSlug = leagueObj?.slug || '';

  const activeCompetitions = Array.isArray(activeClub?.activeCompetitions)
    ? activeClub.activeCompetitions
        .map(comp => ({
          slug: comp?.slug || '',
          name: comp?.name || '',
          displayName: comp?.displayName || ''
        }))
        .filter(c => c.slug || c.name || c.displayName)
    : [];

  const nowMs = Date.now();
  const validFutureGames = games
    .filter(game => game && game.date && Number.isFinite(Date.parse(game.date)))
    .map(game => ({ game, gameMs: Date.parse(game.date) }))
    .filter(item => item.gameMs >= (nowMs - 3 * 60 * 60 * 1000))
    .sort((a, b) => a.gameMs - b.gameMs);

  const selectedItem =
    validFutureGames.find(item => item.gameMs >= nextGwWindow.startMs && item.gameMs <= nextGwWindow.endMs) ||
    validFutureGames[0] ||
    null;

  if (selectedItem) {
    const { game } = selectedItem;
    const homeSlug = String(game.homeTeam?.slug || '').toLowerCase();
    const homeName = String(game.homeTeam?.name || '').toLowerCase();

    const isHome =
      (clubSlug && homeSlug && clubSlug === homeSlug) ||
      (clubName && homeName && clubName === homeName);

    const opponent = isHome
      ? (game.awayTeam?.name || game.awayTeam?.slug || 'Avversario')
      : (game.homeTeam?.name || game.homeTeam?.slug || 'Avversario');

    const competition =
      game.competition?.displayName ||
      game.competition?.name ||
      game.competition?.slug ||
      fallbackCompetition;

    const competitionSlug = game.competition?.slug || fallbackLeagueSlug;

    return {
      hasUpcomingGame: true,
      opponent,
      isHome,
      nextGameDate: game.date,
      competition,
      competitionSlug,
      leagueSlug: fallbackLeagueSlug,
      activeCompetitions,
      gameWeekWindow: `Next GW (${nextGwWindow.startIso.slice(0, 10)}..${nextGwWindow.endIso.slice(0, 10)})`
    };
  }

  return {
    hasUpcomingGame: false,
    opponent: null,
    isHome: false,
    nextGameDate: null,
    competition: fallbackCompetition,
    competitionSlug: fallbackLeagueSlug,
    leagueSlug: fallbackLeagueSlug,
    activeCompetitions,
    gameWeekWindow: `Next GW (${nextGwWindow.startIso.slice(0, 10)}..${nextGwWindow.endIso.slice(0, 10)})`
  };
}

async function loadSalesTrackerAsync() {
  if (cachedTrackerData) {
    return cachedTrackerData;
  }
  try {
    await fsp.access(SALES_TRACKER_FILE);
    const raw = await fsp.readFile(SALES_TRACKER_FILE, 'utf8');
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
    cachedTrackerData = parsed && typeof parsed === 'object' && parsed.users
      ? parsed
      : { users: {} };
    return cachedTrackerData;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('Errore lettura sales-tracker.json:', error);
    }
    cachedTrackerData = { users: {} };
    return cachedTrackerData;
  }
}

async function saveSalesTrackerAsync(trackerData) {
  cachedTrackerData = trackerData;
  const tmpFile = `${SALES_TRACKER_FILE}.${process.pid}.tmp`;
  try {
    await fsp.writeFile(tmpFile, JSON.stringify(trackerData, null, 2), 'utf8');
    await fsp.rename(tmpFile, SALES_TRACKER_FILE);
  } catch (error) {
    console.error('Errore salvataggio sales-tracker.json:', error);
    try {
      await fsp.unlink(tmpFile);
    } catch {
      // ignora eventuale file temporaneo residuo
    }
  }
}

function getUserTracker(trackerData, userKey) {
  if (!trackerData.users[userKey]) {
    trackerData.users[userKey] = {
      initialized: false,
      cards: {}
    };
  }
  return trackerData.users[userKey];
}

// -------------------------------------------------------------
// HEALTH CHECK
// -------------------------------------------------------------

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString()
  });
});
app.post('/api/floor-prices', async (req, res) => {
  try {
    const rawSlugs = Array.isArray(req.body?.slugs) ? req.body.slugs : [];
    const slugs = Array.from(
      new Set(rawSlugs.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean))
    ).slice(0, 40);
    if (slugs.length === 0) return res.json({ prices: {} });

    const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
    const apiKey = process.env.SORARE_API_KEY || req.headers['x-sorare-api-key'] || '';
    if (String(apiKey).trim()) headers['API-KEY'] = String(apiKey).trim();
    const authHeader = req.headers['authorization'] || process.env.SORARE_AUTHORIZATION || '';
    if (String(authHeader).trim()) headers['Authorization'] = String(authHeader).trim();

    const toEur = (v) => {
      const n = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(n) && n > 0 ? Number((n / 100).toFixed(2)) : null;
    };

    const prices = {};
    const dumpBundle = { marketCards: [], fallbackAcquisitions: {} };

    const marketQuery = `
      query FloorPricesBySlugs($slugs: [String!]) {
        anyCards(slugs: $slugs) {
          slug
          rarityTyped
          liveSingleSaleOffer {
            receiverSide {
              amounts {
                eurCents
                usdCents
              }
            }
          }
          publicMinPrices {
            eurCents
            usdCents
          }
          privateMinPrices {
            eurCents
            usdCents
          }
        }
      }
    `;

    const chunkSize = 20;
    for (let i = 0; i < slugs.length; i += chunkSize) {
      const batch = slugs.slice(i, i + chunkSize);
      try {
        const resp = await fetch('https://api.sorare.com/graphql', {
          method: 'POST',
          headers,
          body: JSON.stringify({ query: marketQuery, variables: { slugs: batch } })
        });
        if (!resp.ok) continue;
        const json = await resp.json().catch(() => null);
        const cards = json?.data?.anyCards;
        if (Array.isArray(cards)) {
          dumpBundle.marketCards.push(...cards);
          for (const c of cards) {
            const slug = c?.slug;
            if (!slug) continue;
            const liveEur =
              toEur(c?.liveSingleSaleOffer?.receiverSide?.amounts?.eurCents) ??
              toEur(c?.liveSingleSaleOffer?.receiverSide?.amounts?.usdCents);
            const minEur =
              toEur(c?.publicMinPrices?.eurCents) ??
              toEur(c?.privateMinPrices?.eurCents) ??
              toEur(c?.publicMinPrices?.usdCents) ??
              toEur(c?.privateMinPrices?.usdCents);
            const chosen = liveEur ?? minEur;
            if (chosen !== null && chosen > 0) {
              prices[slug] = chosen;
            }
          }
        }
      } catch {}
    }

    const missingSlugs = slugs.filter((s) => !(typeof prices[s] === 'number' && prices[s] > 0));
    if (missingSlugs.length > 0) {
      const acqQuery = `
        query FloorFallbackAcquisitions($slugs: [String!]) {
          anyCards(slugs: $slugs) {
            slug
            ownershipHistory {
              from
              transferType
              amounts {
                eurCents
                usdCents
              }
            }
          }
        }
      `;

      for (let i = 0; i < missingSlugs.length; i += 10) {
        const batch = missingSlugs.slice(i, i + 10);
        try {
          const resp = await fetch('https://api.sorare.com/graphql', {
            method: 'POST',
            headers,
            body: JSON.stringify({ query: acqQuery, variables: { slugs: batch } })
          });
          if (!resp.ok) continue;
          const json = await resp.json().catch(() => null);
          const cards = json?.data?.anyCards;
          if (!Array.isArray(cards)) continue;
          for (const c of cards) {
            const slug = c?.slug;
            if (!slug) continue;
            const hist = Array.isArray(c?.ownershipHistory) ? c.ownershipHistory : [];
            let bestHistEur = null;
            for (const h of hist) {
              const cand =
                toEur(h?.amounts?.eurCents) ??
                toEur(h?.amounts?.usdCents) ??
                toEur(h?.deal?.senderSide?.amounts?.eurCents) ??
                toEur(h?.deal?.senderSide?.amounts?.usdCents) ??
                toEur(h?.deal?.receiverSide?.amounts?.eurCents) ??
                toEur(h?.deal?.receiverSide?.amounts?.usdCents);
              if (cand !== null && cand > 0) {
                bestHistEur = cand;
              }
            }
            dumpBundle.fallbackAcquisitions[slug] = bestHistEur;
            if (bestHistEur !== null && bestHistEur > 0) {
              prices[slug] = bestHistEur;
            }
          }
        } catch {}
      }
    }

    dumpSorareGraphQLData('floorPrices', 'FloorPricesBySlugs', { slugs }, dumpBundle);
    return res.json({ prices });
  } catch (err) {
    return res.json({ prices: {}, warning: err?.message || 'floor_error' });
  }
});

const ACQUISITION_BATCH_SIZE = 15;

function toEurFromAmountObj(amounts, usdRate = Number(process.env.USD_TO_EUR) || 0.92) {
  if (!amounts || typeof amounts !== 'object') return null;
  const eurCents = Number(amounts.eurCents);
  if (Number.isFinite(eurCents) && eurCents > 0) {
    return Number((eurCents / 100).toFixed(2));
  }
  const usdCents = Number(amounts.usdCents);
  if (Number.isFinite(usdCents) && usdCents > 0) {
    return Number(((usdCents / 100) * usdRate).toFixed(2));
  }
  return null;
}

function classifyAcquisitionKind(transferType, dealType, trade) {
  const t = String(transferType || '').toLowerCase();
  const d = String(dealType || '').toLowerCase();
  if (trade || t.includes('trade') || d.includes('trade')) return 'trade';
  if (t.includes('auction') || d.includes('auction')) return 'auction';
  if (t.includes('direct') || t.includes('purchase') || t.includes('sale') || d.includes('single_sale')) {
    return 'direct_purchase';
  }
  return 'other';
}

async function fetchAcquisitionBatch(slugs, token, userSlug) {
  const result = {};
  for (const slug of slugs) {
    result[slug] = {
      slug,
      name: null,
      latestAcquisition: null,
      history: []
    };
  }
  if (!Array.isArray(slugs) || slugs.length === 0) return result;

  const query = `
    query CardsAcquisitionBySlugs($slugs: [String!]) {
      anyCards(slugs: $slugs) {
        slug
        name
        ownershipHistory {
          from
          amounts {
            eurCents
            usdCents
          }
        }
      }
    }
  `;

  try {
    const data = await sorareGraphQL(query, { slugs }, token || undefined, {
      cacheKey: `acq:${String(userSlug || 'anon')}:${slugs.join(',')}`,
      cacheTtlMs: 60000
    });

    const cards = Array.isArray(data?.anyCards) ? data.anyCards : [];
    const targetUser = String(userSlug || '').trim().toLowerCase();

    for (const card of cards) {
      const slug = String(card?.slug || '').trim();
      if (!slug || !result[slug]) continue;
      result[slug].name = card?.name || null;

      const rawHist = card?.ownershipHistory;

      const nodes = Array.isArray(rawHist) ? rawHist : (Array.isArray(rawHist?.nodes) ? rawHist.nodes : []);
      const history = [];

      for (const node of nodes) {
        const toSlug = String(node?.to?.slug || '').trim().toLowerCase();
        const isAcquiredByUser = targetUser ? toSlug === targetUser : null;

        const senderDeal = node?.deal?.senderSide || null;
        const receiverDeal = node?.deal?.receiverSide || null;
        const senderCards = Array.isArray(senderDeal?.cards)
          ? senderDeal.cards.map((c) => String(c?.slug || '').trim()).filter(Boolean)
          : [];
        const receiverCards = Array.isArray(receiverDeal?.cards)
          ? receiverDeal.cards.map((c) => String(c?.slug || '').trim()).filter(Boolean)
          : [];

        const hasTradeDetails = Boolean(senderDeal || receiverDeal);
        const kind = classifyAcquisitionKind(null, null, hasTradeDetails);

        const directEur = toEurFromAmountObj(node?.amounts);
        const senderEur = toEurFromAmountObj(senderDeal?.amounts);
        const receiverEur = toEurFromAmountObj(receiverDeal?.amounts);

        let costEur = directEur;
        if (costEur === null) {
          if (isAcquiredByUser === true && receiverEur !== null) {
            costEur = receiverEur;
          } else if (senderEur !== null) {
            costEur = senderEur;
          } else if (receiverEur !== null) {
            costEur = receiverEur;
          }
        }

        const entry = {
          kind,
          transferType: hasTradeDetails ? 'trade' : 'transfer',
          dealType: hasTradeDetails ? 'deal' : null,
          from: node?.from || null,
          toUserSlug: node?.to?.slug || null,
          isAcquiredByUser,
          costEur,
          costUsd: null,
          acceptedAt: null,
          dealStatus: node?.deal?.status || null,
          trade: hasTradeDetails
            ? {
                dealId: node?.deal?.id || null,
                senderCards,
                receiverCards,
                senderEur,
                receiverEur
              }
            : null
        };

        history.push(entry);
      }

      const preferred =
        targetUser
          ? history.find((item) => item.isAcquiredByUser === true && item.costEur !== null) ||
            history.find((item) => item.isAcquiredByUser === true) ||
            history.find((item) => item.costEur !== null) ||
            history[0] ||
            null
          : history.find((item) => item.costEur !== null) || history[0] || null;

      result[slug].history = history;
      result[slug].latestAcquisition = preferred;
    }
  } catch (err) {
    console.warn('[cards-acquisition] errore batch:', err?.message || err);
  }

  return result;
}

app.post('/api/cards-acquisition', async (req, res) => {
  try {
    const rawSlugs = Array.isArray(req.body?.slugs) ? req.body.slugs : [];
    const userSlug = typeof req.body?.userSlug === 'string' ? req.body.userSlug.trim() : '';
    const authHeader = req.headers['authorization'] || '';
    const bearerFromHeader = String(authHeader).replace(/^Bearer\s+/i, '').trim();
    const token =
      (typeof req.body?.token === 'string' && req.body.token.trim()) ||
      bearerFromHeader ||
      (process.env.SORARE_TOKEN ? String(process.env.SORARE_TOKEN).trim() : '');

    const cleanSlugs = Array.from(
      new Set(
        rawSlugs
          .map((s) => (typeof s === 'string' ? s.trim() : ''))
          .filter(Boolean)
      )
    );

    if (cleanSlugs.length === 0) {
      return res.json({ acquisitions: {} });
    }

    const acquisitions = {};
    for (let i = 0; i < cleanSlugs.length; i += ACQUISITION_BATCH_SIZE) {
      const batch = cleanSlugs.slice(i, i + ACQUISITION_BATCH_SIZE);
      const batchResult = await fetchAcquisitionBatch(batch, token, userSlug);
      Object.assign(acquisitions, batchResult);
    }

    return res.json({ acquisitions });
  } catch (err) {
    return res.status(502).json({
      acquisitions: {},
      error: err?.message || 'cards_acquisition_error'
    });
  }
});
app.post('/api/auth/sorare/callback', async (req, res) => {
  const { code, redirectUri } = req.body || {};

  if (!code) {
    return res.status(400).json({
      error: 'Codice di autorizzazione mancante.'
    });
  }

  const effectiveRedirectUri = redirectUri || SORARE_REDIRECT_URI;

  if (!SORARE_CLIENT_ID || !SORARE_CLIENT_SECRET || !effectiveRedirectUri) {
    return res.status(500).json({
      error: 'Configurazione OAuth Sorare incompleta sul server (SORARE_CLIENT_ID, SORARE_CLIENT_SECRET, SORARE_REDIRECT_URI).'
    });
  }

  try {
    const params = new URLSearchParams({
      client_id: SORARE_CLIENT_ID,
      client_secret: SORARE_CLIENT_SECRET,
      code: String(code),
      grant_type: 'authorization_code',
      redirect_uri: effectiveRedirectUri
    });

    const tokenResponse = await sorareSemaphore.run(() =>
      fetchWithTimeout(SORARE_TOKEN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept': 'application/json',
          'User-Agent': 'SorarePilot/1.0'
        },
        body: params.toString()
      })
    );

    const rawText = await tokenResponse.text();
    let tokenData = null;

    try {
      tokenData = JSON.parse(rawText);
      console.log('OAuth fields:', Object.keys(tokenData || {}), 'hasRefresh:', Boolean(tokenData?.refresh_token), 'expiresIn:', tokenData?.expires_in ?? null);
    } catch {
      console.error(
        `Risposta non-JSON da Sorare (${SORARE_TOKEN_URL}) [HTTP ${tokenResponse.status}]:`,
        rawText.slice(0, 500)
      );
      return res.status(502).json({
        error: `Sorare ha risposto con formato non valido (HTTP ${tokenResponse.status}) invece di JSON.`
      });
    }

    if (!tokenResponse.ok || !tokenData.access_token) {
      return res.status(400).json({
        error:
          tokenData.error_description ||
          tokenData.error ||
          'Impossibile ottenere il token OAuth da Sorare.'
      });
    }

    const oauthRefreshSessions = new Map();
function storeOAuthSession(t,d){
 if(!t||!d||!d.refresh_token)return;
 oauthRefreshSessions.set(t,{refreshToken:String(d.refresh_token),expiresAt:Date.now()+(Number(d.expires_in)||86400)*1000});
}
async function refreshSorareAccessToken(t){
 const e=oauthRefreshSessions.get(t);
 if(!e||!e.refreshToken||!SORARE_TOKEN_URL||!SORARE_CLIENT_ID||!SORARE_CLIENT_SECRET)return null;
 const p=new URLSearchParams({client_id:SORARE_CLIENT_ID,client_secret:SORARE_CLIENT_SECRET,refresh_token:e.refreshToken,grant_type:'refresh_token'});
 const r=await sorareSemaphore.run(()=>fetchWithTimeout(SORARE_TOKEN_URL,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json','User-Agent':'SorarePilot/1.0'},body:p.toString()}));
 const d=await r.json().catch(()=>null);
 if(!r.ok||!d||!d.access_token)return null;
 oauthRefreshSessions.delete(t);
 oauthRefreshSessions.set(d.access_token,{refreshToken:d.refresh_token?String(d.refresh_token):e.refreshToken,expiresAt:Date.now()+(Number(d.expires_in)||86400)*1000});
 console.log('Token Sorare rinnovato automaticamente tramite refresh_token.');
 return d.access_token;
}
    const accessToken = tokenData.access_token;
    storeOAuthSession(accessToken, tokenData);

    const oauthStart = Date.now();
    const avatarQueries = [
      'query GetOAuthUser { currentUser { id nickname slug avatarUrl activeClub { pictureUrl } } }',
      'query GetOAuthUser { currentUser { id nickname slug pictureUrl } }',
      'query GetOAuthUser { currentUser { id nickname slug } }'
    ];
    let userData = null;
    for (const q of avatarQueries) {
      try {
        const d = await Promise.race([
          sorareGraphQL(q, {}, accessToken, { cacheKey: `me:${getUserScope(accessToken)}:oauth`, cacheTtlMs: USER_PROFILE_CACHE_TTL_MS }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('oauth_me_timeout')), 2500))
        ]);
        if (d && d.currentUser) { userData = d; break; }
      } catch (err) {}
    }
    const cu = (userData && userData.currentUser) ? userData.currentUser : {};
    const nickname = cu.nickname || 'SorareUser';
    const avatarUrl = cu.avatarUrl || cu.pictureUrl || (cu.activeClub && cu.activeClub.pictureUrl) || '';
    console.log('OAuth callback completed in', Date.now() - oauthStart, 'ms');
    return res.json({ success: true, token: accessToken, access_token: accessToken, nickname, avatarUrl, pictureUrl: avatarUrl });
  } catch (error) {
    console.error('Errore callback OAuth Sorare:', error);
    return res.status(500).json({
      error: 'Errore durante l\'autenticazione Sorare: ' + error.message
    });
  }
});

// -------------------------------------------------------------
// LOGIN SORARE + 2FA (LEGACY)
// -------------------------------------------------------------

app.post('/api/login', async (req, res) => {
  const {
    username,
    password,
    otpCode,
    otpSessionChallenge
  } = req.body || {};

  try {
    if (otpCode && otpSessionChallenge) {
      const otpMutation = `
        mutation SignInOtpMutation($input: signInInput!) {
          signIn(input: $input) {
            currentUser {
              nickname
              slug
              email
            }
            jwtToken(aud: "sorare-pilot") {
              token
              expiredAt
            }
            errors {
              message
              code
            }
          }
        }
      `;

      const data = await sorareGraphQL(
        otpMutation,
        {
          input: {
            otpSessionChallenge,
            otpAttempt: String(otpCode).trim()
          }
        }
      );

      const signIn = data?.signIn;

      if (signIn?.errors?.length) {
        return res.status(401).json({
          error: signIn.errors[0].message
        });
      }

      if (!signIn?.currentUser || !signIn?.jwtToken?.token) {
        return res.status(401).json({
          error: 'Verifica 2FA fallita.'
        });
      }

      return res.json({
        success: true,
        nickname: signIn.currentUser.nickname,
        token: signIn.jwtToken.token
      });
    }

    if (!username || !password) {
      return res.status(400).json({
        error: 'Inserisci username/email e password.'
      });
    }

    const cleanUsername = String(username).trim();

    const saltResponse = await sorareSemaphore.run(() =>
      fetchWithTimeout(
        `https://api.sorare.com/api/v1/users/${encodeURIComponent(cleanUsername)}`,
        {
          headers: {
            'User-Agent': 'SorarePilot/1.0',
            'Accept': 'application/json'
          }
        }
      )
    );

    if (!saltResponse.ok) {
      return res.status(401).json({
        error: 'Utente non trovato su Sorare.'
      });
    }

    const saltData = await saltResponse.json();

    if (!saltData.salt) {
      return res.status(401).json({
        error: 'Impossibile recuperare il sale di sicurezza.'
      });
    }

    const hashedPassword = bcrypt.hashSync(
      String(password),
      saltData.salt
    );

    const loginMutation = `
      mutation SignInMutation($input: signInInput!) {
        signIn(input: $input) {
          currentUser {
            nickname
            slug
            email
          }
          jwtToken(aud: "sorare-pilot") {
            token
            expiredAt
          }
          otpSessionChallenge
          errors {
            message
            code
          }
        }
      }
    `;

    const data = await sorareGraphQL(
      loginMutation,
      {
        input: {
          email: cleanUsername,
          password: hashedPassword
        }
      }
    );

    const signIn = data?.signIn;

    if (signIn?.otpSessionChallenge) {
      return res.json({
        requires2FA: true,
        otpSessionChallenge: signIn.otpSessionChallenge
      });
    }

    if (signIn?.errors?.length) {
      return res.status(401).json({
        error: signIn.errors[0].message
      });
    }

    if (!signIn?.currentUser || !signIn?.jwtToken?.token) {
      return res.status(401).json({
        error: 'Autenticazione fallita.'
      });
    }

    return res.json({
      success: true,
      nickname: signIn.currentUser.nickname,
      token: signIn.jwtToken.token
    });
  } catch (error) {
    console.error('Errore login:', error);

    return res.status(500).json({
      error: 'Errore durante il login: ' + error.message
    });
  }
});

// -------------------------------------------------------------
// LETTURA DELLE MISSIONI GIORNALIERE DAL JSON (CON CACHE)
// -------------------------------------------------------------

const DAILY_MISSIONS_GRAPHQL_QUERY = `
query DailyMissionsLiveContext {
  so5 {
    so5Fixtures(sport: FOOTBALL, first: 10) {
      nodes {
        id
        slug
        gameWeek
          displayName
        displayName
        aasmState
        startDate
        endDate
      }
    }
  }
}
`;

const DAILY_MISSIONS_AUTH_QUERY = `
query DailyMissionsAuthContext {
  so5 {
    so5Fixtures(sport: FOOTBALL, first: 10) {
      nodes {
        id
        slug
        gameWeek
          displayName
        displayName
        aasmState
        startDate
        endDate
        mySo5Lineups {
          id
          draft
        }
      }
    }
  }
}
`;

function classifyMissionType(title = '', description = '') {
  const text = (`${title} ${description}`).toLowerCase();
  if (text.includes('intercett')) return 'INTERCEPTIONS';
  if (text.includes('assist')) return 'ASSISTS';
  if (text.includes('gol') || text.includes('goal')) return 'GOALS';
  if (text.includes('passaggi') || text.includes('pass')) return 'PASSES';
  return 'DECISIVE';
}

function mapRawMissionEntries(rawEntries = []) {
  return rawEntries
    .map((entry, index) => {
      const title = String((entry && (entry.title || entry.titolo || entry.name)) || '').trim();
      const description = String((entry && (entry.description || entry.descrizione || entry.subtitle)) || '').trim();
      if (!title && !description) return null;
      const safeTitle = title || (`Missione ${index + 1}`);
      const safeDescription = description || 'Missione giornaliera Sorare';
      return {
        id: String((entry && entry.id) || (`mission-${index + 1}`)),
        title: safeTitle,
        type: classifyMissionType(safeTitle, safeDescription),
        description: safeDescription,
        reward: String((entry && entry.reward) || 'Premio Giornaliero Sorare'),
        requiredCount: Number((entry && entry.requiredCount) || 3),
        selectedCards: [null, null, null],
        completed: Boolean(entry && entry.completed),
        rawText: `${safeTitle}\n${safeDescription}`
      };
    })
    .filter(Boolean);
}

function mapFixturesToMissionEntries(fixtureNodes = []) {
  const activeFixtures = fixtureNodes.filter((f) =>
    f && ['started', 'opened'].includes(String(f.aasmState || '').toLowerCase())
  );
  const pool = activeFixtures.length > 0 ? activeFixtures : fixtureNodes.slice(0, 3);

  return pool.map((fixture, idx) => {
    const label = fixture.displayName || fixture.slug || `Fixture ${idx + 1}`;
    const gwPart = fixture.gameWeek ? ` (GW ${fixture.gameWeek})` : '';
    const lineupsCount = Array.isArray(fixture.mySo5Lineups) ? fixture.mySo5Lineups.length : 0;
    const hasSubmittedLineup = Array.isArray(fixture.mySo5Lineups)
      ? fixture.mySo5Lineups.some((l) => l && l.draft === false)
      : false;

    return {
      id: String(fixture.id || fixture.slug || `fixture-${idx + 1}`),
      title: `${label}${gwPart}`,
      type: 'DECISIVE',
      description: `Stato: ${fixture.aasmState || 'n/d'} • Formazioni utente: ${lineupsCount}`,
      reward: 'Premio Competizione Sorare',
      requiredCount: 3,
      selectedCards: [null, null, null],
      completed: hasSubmittedLineup,
      fixtureSlug: fixture.slug || null,
      gameWeek: fixture.gameWeek || null,
      aasmState: fixture.aasmState || null,
      endDate: fixture.endDate || null
    };
  });
}

const PLAY_MISSIONS_LAYOUT_OPERATION_ID = 'React/2677cb2cdeb194d2646a065ae70803021114ecbe2e2fa5589c178b9cbd680b48';

function extractMissionsFromLayoutData(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) extractMissionsFromLayoutData(item, out);
    return out;
  }
  const titleCandidate = node.title || node.name || node.label || node.displayName;
  const descCandidate = node.description || node.subtitle || node.rules || node.objective || '';
  const looksLikeMission = typeof titleCandidate === 'string' && titleCandidate.trim().length > 0 && (
    'description' in node || 'subtitle' in node || 'reward' in node || 'rewards' in node ||
    'progress' in node || 'completed' in node || 'rarity' in node || 'taskType' in node || 'missionType' in node
  );
  const statusNorm = String(node.status || node.state || '').toLowerCase();
  const isCompletedNode = Boolean(
    node.completed ||
    node.isCompleted ||
    node.submitted ||
    node.claimed ||
    ['completed', 'complete', 'submitted', 'claimed', 'done', 'finished'].includes(statusNorm)
  );
  if (looksLikeMission) {
    out.push({
      id: node.id || node.slug || `mission-${out.length + 1}`,
      title: titleCandidate.trim(),
      description: typeof descCandidate === 'string' ? descCandidate.trim() : '',
      type: node.type || node.missionType || node.taskType || 'LIMITED',
      completed: isCompletedNode,
      progress: node.progress
    });
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') extractMissionsFromLayoutData(val, out);
  }
  return out;
}

async function loadFormattedMissionsCached(token = null) {
  const effectiveToken = String(token || process.env.SORARE_TOKEN || '').trim() || null;
  const tokenScope = effectiveToken
    ? (typeof getUserScope === 'function'
      ? getUserScope(effectiveToken)
      : require('crypto').createHash('sha256').update(effectiveToken).digest('hex').slice(0, 12))
    : 'public';
  const cacheKey = `missions:daily:${tokenScope}`;
  const cached = responseCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  return dedupeInFlight(cacheKey, async () => {
    const again = responseCache.get(cacheKey);
    if (again) return again;

    const diskMissions = typeof readExtensionMissionsFromDisk === 'function' ? readExtensionMissionsFromDisk() : [];

    let gqlData = null;
    let usedAuth = false;
    let layoutError = null;

    try {
      gqlData = await sorareGraphQL(
        null,
        { taskGroupSlug: 'play', sport: 'FOOTBALL' },
        effectiveToken,
        {
          operationName: 'PlayMissionsCategoryRarityLayoutQuery',
          extensions: {
            clientLibrary: { name: '@apollo/client', version: '4.2.11' },
            operationId: PLAY_MISSIONS_LAYOUT_OPERATION_ID
          },
          cacheKey: `graphql:missions:layout:${tokenScope}`,
          cacheTtlMs: MISSIONS_CACHE_TTL_MS,
          retries: 0
        }
      );
      usedAuth = Boolean(effectiveToken && gqlData && gqlData.currentUser);
    } catch (err) {
      layoutError = err.message;
      gqlData = null;
    }

    const extractedEntries = Array.isArray(gqlData && gqlData.dailyMissions) ? gqlData.dailyMissions : [];
    const layoutMissions = gqlData ? extractMissionsFromLayoutData(gqlData) : [];
    const gqlMissions = [];
    const seenGql = new Set();
    for (const m of [...mapRawMissionEntries(extractedEntries), ...layoutMissions]) {
      const key = `${m.id || ''}|${m.title || ''}`.toLowerCase();
      if (!seenGql.has(key)) {
        seenGql.add(key);
        gqlMissions.push(m);
      }
    }

    const gqlByTitle = new Map();
    for (const gm of gqlMissions) {
      const tKey = String(gm.title || gm.label || '').trim().toLowerCase();
      if (tKey) gqlByTitle.set(tKey, gm);
    }

    let uniqueMissions = gqlMissions;
    let source = usedAuth ? 'graphql-layout-auth' : 'graphql-layout';

    if (diskMissions.length > 0) {
      uniqueMissions = diskMissions.map((dm) => {
        const tKey = String(dm.title || dm.label || dm.titolo || '').trim().toLowerCase();
        const gm = tKey ? gqlByTitle.get(tKey) : null;
        return {
          ...dm,
          completed: Boolean(dm.completed || (gm && gm.completed)),
          progress: dm.progress ?? (gm ? gm.progress : undefined)
        };
      });
      source = gqlMissions.length > 0 ? 'extension-sync+graphql' : 'extension-sync';
      const gqlCompletedCount = gqlMissions.filter(x => Boolean(x && x.completed)).length;
      const sampleGql = gqlMissions.slice(0, 3).map(x => ({ id: x.id, title: x.title, completed: Boolean(x.completed) }));
    }

    const payload = {
      success: true,
      source,
      missions: uniqueMissions,
      total: uniqueMissions.length,
      date: new Date().toISOString(),
      gqlCount: gqlMissions.length,
      gqlCompletedCount: typeof gqlCompletedCount === 'number' ? gqlCompletedCount : 0,
      sampleGql: typeof sampleGql !== 'undefined' ? sampleGql : [],
      ...(layoutError ? { warning: layoutError } : {})
    };

        if (Array.isArray(payload.missions) && payload.missions.length > 0) {
      responseCache.set(cacheKey, payload, MISSIONS_CACHE_TTL_MS);
    }
    return payload;
  });
}
async function syncDailyMissionsFromSorare(forceRefresh = false, token = null) {
if (forceRefresh) {
responseCache.deleteByPrefix('missions:');
  responseCache.deleteByPrefix('graphql:missions:');
}
const formatted = await loadFormattedMissionsCached(token);
const missioni = (formatted.missions || []).map(m => ({
id: m.id,
titolo: m.title,
descrizione: m.description,
tipo: m.type
}));
return {
data: formatted.date || new Date().toISOString(),
totale: missioni.length,
missioni
};
}
const pathMod = require('path');
const EXTENSION_MISSIONS_DIR = process.env.EXTENSION_MISSIONS_DIR || pathMod.join(__dirname, 'data');
const EXTENSION_MISSIONS_FILE = process.env.EXTENSION_MISSIONS_FILE || pathMod.join(EXTENSION_MISSIONS_DIR, 'missions-extension.json');
let cachedExtensionMissions = null;

function getDefaultExtensionSeedMissions() {
  return [
    { id: 'ext-mission-1', title: 'Decisive Picker', description: "Earn 200 XP for each player you select who gets a positive decisive action in today's matches.", type: 'LIMITED' },
    { id: 'ext-mission-2', title: 'Gol - Tutte le partite', description: 'Classic: scegli un giocatore che segni almeno 1 gol in qualsiasi partita.', type: 'LIMITED' },
    { id: 'ext-mission-3', title: 'Passaggio - Tutte le partite', description: 'Missione giornaliera: passaggi completati in tutte le partite.', type: 'LIMITED' },
    { id: 'ext-mission-4', title: 'Duelli - Tutte le partite', description: 'Missione giornaliera: duelli vinti in tutte le partite.', type: 'LIMITED' }
  ];
}

function isExtensionMissionButtonNoise(value) {
  const s = String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!s) return false;
  return /^(applica\s+una\s+skin(\s+alla\s+carta)?|aggiungi\s+una\s+skin|apply\s+(a\s+)?skin|add\s+(a\s+)?skin|sostituisci\s+slot\s*\d*|replace\s+slot\s*\d*|riscatta|claim|apri|open|gioca|play)$/.test(s);
}

function sanitizeDailyMissionDescription(rawDesc) {
  let d = String(rawDesc || '').replace(/\s+/g, ' ').trim();
  if (!d) return '';
  d = d
    .replace(/\s+(?:Totalizza\s+\d+.*|Competizione\s+Speciale\s+.*|Special\s+Competition\s+.*|Missioni\s+di\s+Collezione\s+.*|Collection\s+Missions?\s+.*|FR\s+RICHIESTO\b.*|\bESDE\b.*)$/i, '')
    .trim();
  d = d.replace(/(?:\s+\b[A-Z]{2,6}\b){2,}$/, '').trim();
  return d;
}

function normalizeExtensionMissionsList(list) {
  const safe = Array.isArray(list) ? list : [];
  const dedup = new Map();
  safe.forEach((m, idx) => {
    if (!m || typeof m !== 'object') return;
    const title = String(m.titolo || m.title || '').trim();
    const desc = sanitizeDailyMissionDescription(m.descrizione || m.description || '');
    if (!title || isExtensionMissionButtonNoise(title)) return;
    if (m.completed === true || m.aasmState === 'started' || m.status === 'completed' || m.status === 'expired') return;
    const key = title.toLowerCase();
    if (!dedup.has(key)) {
      dedup.set(key, {
        id: m.id || `ext-mission-${idx + 1}`,
        title,
        description: desc,
        type: m.tipo || m.type || 'LIMITED'
      });
    }
  });
  return Array.from(dedup.values());
}

function saveExtensionMissionsToDisk(missions, sourceUrl = '') {
  const normalized = normalizeExtensionMissionsList(missions);
  const payload = {
    updatedAt: new Date().toISOString(),
    sourceUrl,
    missions: normalized
  };
  try { cachedExtensionMissions = { ...payload }; } catch (_) {}
  try {
    const dir = require('path').dirname(EXTENSION_MISSIONS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(EXTENSION_MISSIONS_FILE, JSON.stringify(payload, null, 2), 'utf8');
  } catch (_) {}
  return payload;
}

function readExtensionMissionsFromDisk() {
  const cachedList = (cachedExtensionMissions && Array.isArray(cachedExtensionMissions.missions))
    ? normalizeExtensionMissionsList(cachedExtensionMissions.missions)
    : [];
  try {
    if (!fs.existsSync(EXTENSION_MISSIONS_FILE)) return cachedList;
    const parsed = JSON.parse(fs.readFileSync(EXTENSION_MISSIONS_FILE, 'utf8'));
    const diskList = normalizeExtensionMissionsList(parsed && parsed.missions);
    return diskList.length > 0 ? diskList : cachedList;
  } catch (_) {
    return cachedList;
  }
}

app.post('/api/extension/missions', async (req, res) => {
  const incomingList = Array.isArray(req.body?.missions) ? req.body.missions : [];
  if (incomingList.length === 0) {
    const diskMissions = (typeof readExtensionMissionsFromDisk === 'function') ? readExtensionMissionsFromDisk() : null;
    const existing =
      (Array.isArray(cachedExtensionMissions) && cachedExtensionMissions.length > 0) ? cachedExtensionMissions :
      (Array.isArray(diskMissions) && diskMissions.length > 0) ? diskMissions :
      getDefaultExtensionSeedMissions();
    cachedExtensionMissions = existing;
    return res.json({
      success: true,
      ignoredEmpty: true,
      total: existing.length,
      source: 'extension-cache-preserved',
      missions: existing,
      date: new Date().toISOString()
    });
  }
try {
const body = req.body || {};
const rawList = Array.isArray(body.missioni) ? body.missioni : (Array.isArray(body.missions) ? body.missions : []);
const isJunkMission = (t, d) => {
  const s = `${t} ${d}`.trim();
  if (!t || t.length < 3 || t.length > 90) return true;
  if (/^[0-9.,]+$/.test(t.trim())) return true;
  if (/^\d+([.,]\d+)?\s*(ETH|EUR|USD|\$|\u20AC|%|XP|giorni(\s+rimasti)?|ore|min(uti)?)$/i.test(t.trim())) return true;
  if (/^(premio|crea\s+formazione)$/i.test(t.trim())) return true;
  if (/^mancata\b/i.test(d.trim())) return true;
  if (!/[a-zA-Z0-9]{2,}/.test(d.trim())) return true;
  if (/\b(eth|eur|usd|giorni\s+rimasti|sostituisci\s+slot|incompleta|completata|formazioni|scouting|vendite|crafting|il mio club)\b/i.test(s)) return true;
  return false;
};
const normalized = rawList
  .map(m => ({
    titolo: String((m && (m.titolo || m.title)) || '').trim(),
    descrizione: sanitizeDailyMissionDescription(String((m && (m.descrizione || m.description)) || '').trim()),
    completed: Boolean(m && (m.completed || m.isCompleted || m.submitted || m.claimed))
  }))
  .filter(m => {
    if (isJunkMission(m.titolo, m.descrizione) || isExtensionMissionButtonNoise(m.titolo)) return false;
    if (/^[A-Z0-9_-]{2,8}$/.test(m.titolo)) return false;
    if (/^(premio|crea\s+formazione|richiesto|incompleta|completata|mancata)$/i.test(m.titolo)) return false;
    if (/^(mancata|richiesto|incompleta|completata)\b/i.test(m.descrizione)) return false;
    return /\b(classic|scegli\s+un\s+giocatore|select|pick|earn|vinci|essence|shard|esp|xp|clues|punti|points|partite|matches|intercett\w*|assist\w*|tackle\w*|dribbling\w*|decisive|missione\s+giornaliera|passaggi\w*|duell\w*|gol\b|goal\b)\b/i.test(`${m.titolo} ${m.descrizione}`);
  });
if (normalized.length === 0) {
  return res.status(400).json({ success: false, error: 'Nessuna missione valida ricevuta dall estensione.' });
}
const authHeader = String((req.headers && (req.headers.authorization || req.headers['x-sorare-token'])) || '').trim();
const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim() || String(body.token || '').trim() || null;
responseCache.deleteByPrefix('missions:');
const savedExt = saveExtensionMissionsToDisk(normalized, String(body.sourceUrl || '').trim());
const formatted = await loadFormattedMissionsCached(bearerToken);
return res.json({ success: true, total: normalized.length, ...formatted });
} catch (err) {
return res.status(500).json({ success: false, error: err.message });
}
});
app.post('/api/fetch-missions', async (req, res) => {
try {
const body = req.body || {};
const forceRefresh = Boolean(body.forceRefresh || body.refresh);
const authHeader = String((req.headers && (req.headers.authorization || req.headers['x-sorare-token'])) || '').trim();
const token = authHeader.replace(/^Bearer\s+/i, '').trim() || String(body.token || '').trim() || null;
await syncDailyMissionsFromSorare(forceRefresh, token);
const payload = await loadFormattedMissionsCached(token);
const currentMissions = Array.isArray(payload?.missions) ? payload.missions : (Array.isArray(payload?.missioni) ? payload.missioni : []);
if (currentMissions.length === 0) {
  const diskMissions = (typeof readExtensionMissionsFromDisk === 'function') ? readExtensionMissionsFromDisk() : null;
  const fallbackList =
    (Array.isArray(cachedExtensionMissions) && cachedExtensionMissions.length > 0) ? cachedExtensionMissions :
    (Array.isArray(diskMissions) && diskMissions.length > 0) ? diskMissions :
    (typeof getDefaultExtensionSeedMissions === 'function' ? getDefaultExtensionSeedMissions() : []);
  if (fallbackList.length > 0) {
    const safePayload = (payload && typeof payload === 'object') ? payload : {};
    safePayload.missions = fallbackList.map((m, idx) => ({
      ...(m && typeof m === 'object' ? m : {}),
      id: String((m && (m.id || m.slug)) || `ext-mission-${idx + 1}`),
      title: String((m && (m.title || m.titolo || m.label || m.name)) || `Missione ${idx + 1}`).trim(),
      completed: Boolean(m && (m.completed || m.isCompleted || m.submitted || m.claimed))
    }));
    safePayload.total = safePayload.missions.length;
    safePayload.source = 'extension-fetch-fallback';
    safePayload.fallbackReason = safePayload.warning || (token ? 'graphql-empty-with-token' : 'graphql-empty-no-token');
    return res.json(safePayload);
  }
}
return res.json(payload);
} catch (error) {
if (error.statusCode === 400) return res.status(400).json({ success: false, error: error.message });
console.error('Errore recupero missioni:', error);
return res.status(500).json({ success: false, error: `Errore durante il recupero delle missioni: ${error.message}` });
}
});
// -------------------------------------------------------------
// SINCRONIZZAZIONE CARTE UTENTE (CACHE + DEDUPLICA + TRACKER)
// -------------------------------------------------------------

const CARDS_QUERY_FULL = `
  query GetCurrentUserData($after: String) {
    currentUser {
      id
      nickname
      slug
      cards(after: $after, first: 50) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          id
          slug
          rarityTyped
          serialNumber
          pictureUrl
          name
          sealed
          liveSingleSaleOffer {
            id
            startDate
            endDate
            status
            dealStatus
            receiverSide {
              amounts {
                eurCents
                usdCents
                wei
              }
            }
            marketFeeAmounts {
              eurCents
              usdCents
            }
          }
          ... on Card {
            seasonYear
            season {
              startYear
              name
            }
            publicMinPrices {
              eurCents
              usdCents
            }
            privateMinPrices {
              eurCents
              usdCents
            }
            cardL5: averageScore(type: LAST_FIVE_SO5_AVERAGE_SCORE)
            cardL10: averageScore(type: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE)
            power
            player {
              id
              slug
              displayName
              position
              age
              u23Eligible
              activeClub {
                slug
                name
                pictureUrl
                country {
                  name
                }
                domesticLeague {
                  slug
                  name
                  displayName
                }
                activeCompetitions {
                  slug
                  name
                  displayName
                }
                upcomingGames(first: 5) {
                  id
                  date
                  competition {
                    slug
                    name
                    displayName
                  }
                  homeTeam {
                    ... on Club {
                      slug
                      name
                    }
                  }
                  awayTeam {
                    ... on Club {
                      slug
                      name
                    }
                  }
                }
              }
              l5: averageScore(type: LAST_FIVE_SO5_AVERAGE_SCORE)
              l10: averageScore(type: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE)
              so5Scores(last: 20) {
                score
                scoreStatus
                positionTyped
                scoringVersion
                decisiveScore {
                  totalScore
                }
                game {
                  id
                  date
                  homeGoals
                  awayGoals
                  homeTeam {
                    ... on Club {
                      slug
                      name
                    }
                  }
                  awayTeam {
                    ... on Club {
                      slug
                      name
                    }
                  }
                  competition {
                    slug
                    name
                    displayName
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`;

const CARDS_QUERY_WITH_GAMES = `
  query GetCurrentUserDataWithGames($after: String) {
    currentUser {
      id
      nickname
      slug
      cards(after: $after, first: 50) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          id
          slug
          rarityTyped
          serialNumber
          pictureUrl
          name
          sealed
          liveSingleSaleOffer {
            id
            startDate
            endDate
            status
            dealStatus
            receiverSide {
              amounts {
                eurCents
                usdCents
                wei
              }
            }
            marketFeeAmounts {
              eurCents
              usdCents
            }
          }
          ... on Card {
            cardL5: averageScore(type: LAST_FIVE_SO5_AVERAGE_SCORE)
            cardL10: averageScore(type: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE)
            power
            player {
              id
              slug
              displayName
              position
              age
              u23Eligible
              activeClub {
                slug
                name
                pictureUrl
                upcomingGames(first: 5) {
                  id
                  date
                  homeTeam {
                    ... on Club {
                      slug
                      name
                    }
                  }
                  awayTeam {
                    ... on Club {
                      slug
                      name
                    }
                  }
                }
              }
              l5: averageScore(type: LAST_FIVE_SO5_AVERAGE_SCORE)
              l10: averageScore(type: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE)
              so5Scores(last: 20) {
                score
              }
            }
          }
        }
      }
    }
  }
`;

const CARDS_QUERY_FALLBACK = `
  query GetCurrentUserDataFallback($after: String) {
    currentUser {
      id
      nickname
      slug
      cards(after: $after, first: 50) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          id
          slug
          rarityTyped
          serialNumber
          pictureUrl
          name
          sealed
          liveSingleSaleOffer {
            id
            startDate
            endDate
            status
            dealStatus
            receiverSide {
              amounts {
                eurCents
                usdCents
                wei
              }
            }
            marketFeeAmounts {
              eurCents
              usdCents
            }
          }
          ... on Card {
            cardL5: averageScore(type: LAST_FIVE_SO5_AVERAGE_SCORE)
            cardL10: averageScore(type: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE)
            power
            player {
              id
              slug
              displayName
              position
              activeClub {
                slug
                name
                pictureUrl
              }
              l5: averageScore(type: LAST_FIVE_SO5_AVERAGE_SCORE)
              l10: averageScore(type: LAST_TEN_PLAYED_SO5_AVERAGE_SCORE)
              so5Scores(last: 20) {
                score
              }
            }
          }
        }
      }
    }
  }
`;

let preferredCardsQueryMode = 'full';
let lastFallbackModeAt = 0;
const FALLBACK_RECOVERY_MS = 120000;

// Deroga temporanea (solo anno / stagione 2026) per cambio calendario J League
function isTemporaryJLeagueExclusionActive(nowDate = new Date()) {
  return nowDate.getUTCFullYear() === 2026;
}

function isExcludedJLeagueCard(card, nowDate = new Date()) {
  if (!isTemporaryJLeagueExclusionActive(nowDate)) return false;
  const club = card?.player?.activeClub || card?.player?.club || null;
  const comps = [
    ...(Array.isArray(card?.activeCompetitions) ? card.activeCompetitions : []),
    ...(Array.isArray(club?.activeCompetitions) ? club.activeCompetitions : [])
  ].map((x) => `${x?.slug || ''} ${x?.name || ''} ${x?.displayName || ''}`);
  const parts = [
    card?.leagueSlug,
    card?.competitionSlug,
    card?.competition,
    card?.league,
    card?.clubSlug,
    card?.teamSlug,
    card?.team,
    card?.clubName,
    card?.slug,
    club?.domesticLeague?.slug,
    club?.domesticLeague?.name,
    club?.domesticLeague?.displayName,
    club?.league,
    club?.competition,
    club?.slug,
    club?.name,
    ...comps
  ].filter(Boolean).map((v) => String(v).toLowerCase());
  const hay = parts.join(' ');
  return /\bj[-_.\s]?1?\s*league\b|\bj1[-_\s]league\b|\bj-league\b|\bmeiji\s+yasuda\s+j1\b/.test(hay);
}
function resolveSorareInSeason(card, nowDate = new Date()) {
  if (isExcludedJLeagueCard(card, nowDate)) return false;
  if (typeof card?.inSeason === "boolean") return card.inSeason;
  if (typeof card?.isInSeason === "boolean") return card.isInSeason;

  const rawStart =
    card?.season?.startYear ??
    card?.seasonYear ??
    card?.season?.year ??
    null;

  let startYear = Number(rawStart);
  if (!Number.isFinite(startYear) || startYear <= 0) {
    const seasonStr = String(card?.season?.name || card?.season || "");
    const match = seasonStr.match(/\b(20\d{2})\b/);
    if (match) startYear = Number(match[1]);
  }

  if (!Number.isFinite(startYear) || startYear <= 0) {
    return false;
  }

  const currentYear = nowDate.getUTCFullYear();
  const activeSeasonYear = currentYear >= 2026 ? 2026 : currentYear;

  const nextSeasonStart = new Date(Date.UTC(startYear + 1, 6, 1));
  const elevenDaysMs = 11 * 24 * 60 * 60 * 1000;
  const expiredByElevenDayRule = nowDate.getTime() >= (nextSeasonStart.getTime() - elevenDaysMs);

  if (expiredByElevenDayRule) {
    return false;
  }

  return startYear >= activeSeasonYear;
}

async function fetchUserCardsGraphQL(token, afterCursor) {
  if (
    preferredCardsQueryMode !== 'full' &&
    lastFallbackModeAt > 0 &&
    Date.now() - lastFallbackModeAt >= FALLBACK_RECOVERY_MS
  ) {
    preferredCardsQueryMode = 'full';
    lastFallbackModeAt = 0;
  }
  const scope = getUserScope(token);
  const cursorKey = afterCursor || 'first';
  const cacheKey = `cards:${scope}:${cursorKey}`;

  const cached = responseCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  return dedupeInFlight(cacheKey, async () => {
    const again = responseCache.get(cacheKey);
    if (again) return again;

    const runQuery = (queryStr) =>
      sorareGraphQL(queryStr, { after: afterCursor }, token, { retries: 1 });

    let data;
    if (preferredCardsQueryMode === 'full') {
      try {
        data = await runQuery(CARDS_QUERY_FULL);
      } catch (err) { console.error('[SorarePilot] CARDS_QUERY_FULL fallita:', err?.message || err);
        preferredCardsQueryMode = 'games';
        lastFallbackModeAt = Date.now();
        try {
          data = await runQuery(CARDS_QUERY_WITH_GAMES);
        } catch (err2) { console.error('[SorarePilot] CARDS_QUERY_WITH_GAMES fallita:', err2?.message || err2);
          preferredCardsQueryMode = 'fallback';
          lastFallbackModeAt = Date.now();
          data = await runQuery(CARDS_QUERY_FALLBACK);
        }
      }
    } else if (preferredCardsQueryMode === 'games') {
      try {
        data = await runQuery(CARDS_QUERY_WITH_GAMES);
      } catch (err2) { console.error('[SorarePilot] CARDS_QUERY_WITH_GAMES fallita:', err2?.message || err2);
        preferredCardsQueryMode = 'fallback';
          lastFallbackModeAt = Date.now();
        data = await runQuery(CARDS_QUERY_FALLBACK);
      }
    } else {
      data = await runQuery(CARDS_QUERY_FALLBACK);
    }

    responseCache.set(cacheKey, data, USER_CARDS_CACHE_TTL_MS);
    return data;
  });
}

const activeLineupCache = new Map();
const ACTIVE_LINEUP_CACHE_TTL_MS = 60 * 1000;

const ACTIVE_FIXTURES_LINEUPS_QUERY = `
  query GetActiveFixtureLineups {
    so5 {
      so5Fixtures(first: 20) {
        nodes {
          slug
          gameWeek
          displayName
          aasmState
          startDate
          endDate
          mySo5Lineups {
            id
            draft
            so5Appearances {
              id
              anyCard {
                id
                slug
              }
            }
          }
        }
      }
    }
  }
`;

function collectLineupCardRefs(node, cardIds, cardSlugs, insideCardsContainer = false) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectLineupCardRefs(item, cardIds, cardSlugs, insideCardsContainer);
    }
    return;
  }
  const looksLikeCard =
    insideCardsContainer ||
    (typeof node.slug === 'string' && node.slug.includes('-')) ||
    (node.player && typeof node.player === 'object');
  if (looksLikeCard) {
    if (typeof node.id === 'string' && node.id.trim()) {
      cardIds.add(node.id.trim());
    }
    if (typeof node.slug === 'string' && node.slug.trim()) {
      cardSlugs.add(node.slug.trim());
    }
  }
  for (const [key, val] of Object.entries(node)) {
    const nextInsideCards = insideCardsContainer || /cards?|lineupCards?|slots?|anyCard|so5Appearances?/i.test(key);
    collectLineupCardRefs(val, cardIds, cardSlugs, nextInsideCards);
  }
}

async function fetchActiveLineupCardSets(token, userKey = 'default') {
  if (!token) {
    return { cardIds: new Set(), cardSlugs: new Set(), fixtureNodes: [] };
  }

  const cacheKey = String(userKey || 'default');
  const cached = activeLineupCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      cardIds: new Set(cached.cardIds),
      cardSlugs: new Set(cached.cardSlugs),
      fixtureNodes: Array.isArray(cached.fixtureNodes) ? cached.fixtureNodes : []
    };
  }

  const cardIds = new Set();
  const cardSlugs = new Set();
  let fixtureNodes = [];

  try {
    const data = await sorareGraphQL(ACTIVE_FIXTURES_LINEUPS_QUERY, {}, token, { retries: 1 });
    fixtureNodes = data?.so5?.so5Fixtures?.nodes || [];
    const now = Date.now();

    for (const fixture of fixtureNodes) {
      const state = String(fixture?.aasmState || '').toLowerCase();
      const endMs = fixture?.endDate ? Date.parse(fixture.endDate) : NaN;
      const isClosedByState = state === 'closed' || state === 'ended' || state === 'cancelled';
      const isClosedByDate = Number.isFinite(endMs) && endMs < now && state !== 'started' && state !== 'opened';
      if (isClosedByState || isClosedByDate) {
        continue;
      }

      const lineups = Array.isArray(fixture?.mySo5Lineups) ? fixture.mySo5Lineups : [];
      const activeLineups = lineups.filter(l => l && l.draft !== true);
      if (activeLineups.length > 0) {
        console.log('[LINEUPS] fixture:', fixture?.slug, 'gw:', fixture?.gameWeek, 'state:', fixture?.aasmState, 'activeLineups:', activeLineups.length);
      }
      for (const lineup of activeLineups) {
        collectLineupCardRefs(lineup, cardIds, cardSlugs, false);
      }
    }

    console.log('[LINEUPS] fixtureNodes:', fixtureNodes.length, 'states:', fixtureNodes.map(f => f?.aasmState), 'ids:', cardIds.size, 'slugs:', cardSlugs.size);
    activeLineupCache.set(cacheKey, {
      cardIds: Array.from(cardIds),
      cardSlugs: Array.from(cardSlugs),
      fixtureNodes,
      expiresAt: Date.now() + ACTIVE_LINEUP_CACHE_TTL_MS
    });
  } catch (err) {
    console.warn('[LINEUPS] Errore recupero formazioni attive:', err?.message || err);
    if (cached) {
      return {
        cardIds: new Set(cached.cardIds),
        cardSlugs: new Set(cached.cardSlugs),
        fixtureNodes: Array.isArray(cached.fixtureNodes) ? cached.fixtureNodes : []
      };
    }
  }

  return { cardIds, cardSlugs, fixtureNodes };
}
app.post('/api/admin/sales-tracker/import', async (req, res) => {
  try {
    const expected = process.env.ADMIN_IMPORT_TOKEN;
    const authHeader = req.get('authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const provided = req.get('x-admin-token') || bearer;
    if (!expected || provided !== expected) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }
    const incoming = req.body;
    if (!incoming || typeof incoming !== 'object' || !incoming.users || typeof incoming.users !== 'object') {
      return res.status(400).json({ ok: false, error: 'Invalid payload' });
    }
    const current = await loadSalesTrackerAsync();
    const mergedUsers = { ...(current.users || {}) };
    for (const [userKey, userObj] of Object.entries(incoming.users)) {
      if (!userObj || typeof userObj !== 'object') continue;
      const prev = mergedUsers[userKey] || { initialized: false, cards: {} };
      mergedUsers[userKey] = {
        ...prev,
        ...userObj,
        initialized: Boolean(prev.initialized || userObj.initialized),
        cards: { ...(prev.cards || {}), ...(userObj.cards || {}) }
      };
    }
    await saveSalesTrackerAsync({ ...current, users: mergedUsers });
    return res.json({ ok: true, usersCount: Object.keys(mergedUsers).length, file: SALES_TRACKER_FILE });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/user-cards', async (req, res) => {
  const { token, after = null } = req.body || {};

  if (!token) {
    return res.status(400).json({
      error: 'Token di autenticazione mancante.'
    });
  }

  try {
    let data = null;
    try { data = await fetchUserCardsGraphQL(token, after); } catch (err) { const m = String((err && err.message) || '').toLowerCase(); if (m.includes('invalid token') || m.includes('unauthorized') || m.includes('expired')) { const nt = await refreshSorareAccessToken(token); if (!nt) throw err; data = await fetchUserCardsGraphQL(nt, after); } else { throw err; } }
    const currentUser = data?.currentUser;

    if (!currentUser) {
      return res.status(404).json({
        error: 'Profilo Sorare non trovato.'
      });
    }

    const cardsData = currentUser.cards;
    const cardNodes = cardsData?.nodes || [];
    if (cardNodes.length > 0 && !globalThis.__loggedSampleCardSeason) {
      globalThis.__loggedSampleCardSeason = true;
      const sample = cardNodes[0];
      console.log('[SEASON_DEBUG] keys:', Object.keys(sample || {}));
      console.log('[SEASON_DEBUG] sample:', { id: sample?.id, slug: sample?.slug, name: sample?.name, rarityTyped: sample?.rarityTyped, inSeason: sample?.inSeason, season: sample?.season });
    }
    const candidateKeys = [currentUser.id, currentUser.slug, currentUser.nickname, 'default'].filter(Boolean);
    const userKey = currentUser.id || currentUser.slug || currentUser.nickname || 'default';
    const lineupFetchResult = await fetchActiveLineupCardSets(token, userKey);
    const activeLineupCardIds = lineupFetchResult.cardIds;
    const activeLineupCardSlugs = lineupFetchResult.cardSlugs;
    const activeLineupFixtureNodes = lineupFetchResult.fixtureNodes || [];

    const fallbackGwWindow = getNextGameWeekWindow();
    const officialGwCtx = buildOfficialGameWeekContext(
      activeLineupFixtureNodes,
      Date.now()
    );
    const officialCurrentGw = officialGwCtx && officialGwCtx.current ? officialGwCtx.current : null;
    const nextGwWindow = {
      startMs: officialCurrentGw && Number.isFinite(officialCurrentGw.startMs) ? officialCurrentGw.startMs : fallbackGwWindow.startMs,
      endMs: officialCurrentGw && Number.isFinite(officialCurrentGw.endMs) ? officialCurrentGw.endMs : fallbackGwWindow.endMs,
      startIso: officialCurrentGw && officialCurrentGw.startDate ? officialCurrentGw.startDate : fallbackGwWindow.startIso,
      endIso: officialCurrentGw && officialCurrentGw.endDate ? officialCurrentGw.endDate : fallbackGwWindow.endIso,
      officialGwNumber: officialCurrentGw && officialCurrentGw.number ? officialCurrentGw.number : null,
      officialGwSlug: officialCurrentGw && officialCurrentGw.slug ? officialCurrentGw.slug : null,
      officialGwState: officialCurrentGw && officialCurrentGw.state ? officialCurrentGw.state : null
    };

    const formattedCards = await withTrackerLock(async () => {
      const trackerData = await loadSalesTrackerAsync();
      const userTracker = getUserTracker(trackerData, userKey);
      const isInitialBaseline = !userTracker.initialized;
      let trackerChanged = false;

      const mapped = cardNodes.map(card => {
        let position = 'Forward';
        const rawPosition = (card.player?.position || '').toLowerCase();

        if (rawPosition.includes('goal')) {
          position = 'Goalkeeper';
        } else if (rawPosition.includes('def')) {
          position = 'Defender';
        } else if (rawPosition.includes('mid')) {
          position = 'Midfielder';
        }

        const isSealed = Boolean(card.sealed);
        const currentOfferId = card.liveSingleSaleOffer?.id || null;
        const isListed = Boolean(currentOfferId);
        const isInVault = Boolean(isSealed || card.locked || card.inVault);
        const isOnSale = Boolean(isListed || card.onSale || card.isOnSale);
        const isInActiveLineupSet = Boolean(
          (card.id && activeLineupCardIds.has(card.id)) ||
          (card.slug && activeLineupCardSlugs.has(card.slug))
        );
        const isInOtherLineup = Boolean(
          isInActiveLineupSet ||
          card.inLineup ||
          card.isInLineup ||
          card.usedInLineup ||
          (Array.isArray(card.lineups) && card.lineups.length > 0)
        );
        const canPlayLineup = !isInVault && !isOnSale && !isInOtherLineup;

        let computedDurationDays = 7;
        if (card.liveSingleSaleOffer?.startDate && card.liveSingleSaleOffer?.endDate) {
          const startMs = Date.parse(card.liveSingleSaleOffer.startDate);
          const endMs = Date.parse(card.liveSingleSaleOffer.endDate);
          if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
            computedDurationDays = Math.max(1, Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)));
          }
        }

        const cardKey = card.id || card.slug;
        let existingFromAltKey = null;
        if (!userTracker.cards[cardKey] && Array.isArray(trackerData?.users)) {
          // no-op
        }
        if (!userTracker.cards[cardKey] && trackerData?.users && typeof trackerData.users === 'object') {
          for (const [k, uObj] of Object.entries(trackerData.users)) {
            if (k !== userKey && uObj?.cards?.[cardKey]) {
              existingFromAltKey = uObj.cards[cardKey];
              break;
            }
          }
        }
        const prevRecord = userTracker.cards[cardKey] || existingFromAltKey || {
          activeOfferId: null,
          returnedFromSale: false,
          returnedAt: null,
          autoRelisted: false,
          lastPriceEur: 0,
          lastDurationDays: 7
        };

        let returnedFromSale = prevRecord.returnedFromSale;
        let returnedAt = prevRecord.returnedAt;
        let autoRelisted = Boolean(prevRecord.autoRelisted);

        if (isInitialBaseline) {
          returnedFromSale = false;
          returnedAt = null;
          autoRelisted = false;
        } else if (isListed) {
          returnedFromSale = false;
          returnedAt = null;
          autoRelisted = false;
        } else if (!isListed && prevRecord.activeOfferId) {
          returnedFromSale = true;
          returnedAt = prevRecord.returnedAt || new Date().toISOString();
          autoRelisted = false;
        }

        const lastPriceEur = Number(prevRecord.lastPriceEur || 0) || 0;
        const lastDurationDays = isListed
          ? computedDurationDays
          : (Number(prevRecord.lastDurationDays || computedDurationDays || 7) || 7);

        const nextRecord = {
          activeOfferId: currentOfferId,
          returnedFromSale,
          returnedAt,
          autoRelisted,
          lastPriceEur,
          lastDurationDays
        };

        if (
          prevRecord.activeOfferId !== nextRecord.activeOfferId ||
          prevRecord.returnedFromSale !== nextRecord.returnedFromSale ||
          prevRecord.returnedAt !== nextRecord.returnedAt ||
          prevRecord.autoRelisted !== nextRecord.autoRelisted ||
          prevRecord.lastPriceEur !== nextRecord.lastPriceEur ||
          prevRecord.lastDurationDays !== nextRecord.lastDurationDays
        ) {
          trackerChanged = true;
        }

        userTracker.cards[cardKey] = nextRecord;

        let listingStatus = 'NONE';
        if (isListed) {
          listingStatus = 'ACTIVE';
        } else if (returnedFromSale) {
          listingStatus = 'RETURNED';
        }

        const rawScores = Array.isArray(card.player?.so5Scores) ? [...card.player.so5Scores] : [];
        if (rawScores.some(s => s && typeof s === 'object' && s.game?.date)) {
          rawScores.sort((x, y) => Date.parse(y?.game?.date || 0) - Date.parse(x?.game?.date || 0));
        }
        const playedScores = rawScores.filter(s => {
          if (s === null || s === undefined) return false;
          if (typeof s === 'object') {
            if (s.status && String(s.status).toUpperCase().includes('DID_NOT_PLAY')) return false;
            return typeof s.score === 'number' && !isNaN(s.score) && (s.status ? true : s.score > 0);
          }
          return typeof s === 'number' && !isNaN(s) && s > 0;
        }).map(s => (typeof s === 'object' ? s.score : s));
        const rawL5 = typeof card.cardL5 === 'number' && !isNaN(card.cardL5) ? card.cardL5 : card.player?.l5;
        const rawL10 = typeof card.cardL10 === 'number' && !isNaN(card.cardL10) ? card.cardL10 : card.player?.l10;
        const l5Average = typeof rawL5 === 'number' && !isNaN(rawL5) ? Math.round(rawL5) : 0;
        const l10Average = typeof rawL10 === 'number' && !isNaN(rawL10) ? Math.round(rawL10) : 0;

        const gameInfo = extractNextGameWeekInfo(card.player?.activeClub, nextGwWindow);
        const officialScores = rawScores
          .filter(s => s && typeof s === 'object')
          .slice(0, 10)
          .map(s => ({
            score: typeof s.score === 'number' && !isNaN(s.score) ? s.score : null,
            scoreStatus: s.scoreStatus || (s.status ? String(s.status).toUpperCase() : null),
            position: s.positionTyped || s.position || null,
            scoringVersion: typeof s.scoringVersion === 'number' ? s.scoringVersion : null,
            decisiveScore: typeof s.decisiveScore?.totalScore === 'number' ? s.decisiveScore.totalScore : null,
            game: s.game ? {
              id: s.game.id || null,
              date: s.game.date || null,
              homeGoals: typeof s.game.homeGoals === 'number' ? s.game.homeGoals : null,
              awayGoals: typeof s.game.awayGoals === 'number' ? s.game.awayGoals : null,
              homeTeam: s.game.homeTeam?.name || null,
              awayTeam: s.game.awayTeam?.name || null,
              competition: s.game.competition?.displayName || s.game.competition?.name || null
            } : null
          }));

        const officialU23 =
          typeof card.player?.u23Eligible === 'boolean' ? card.player.u23Eligible : undefined;

        return {
          id: card.id,
          name:
            card.player?.displayName ||
            card.name ||
            card.slug ||
            'Giocatore',
          position,
          rarity: card.rarityTyped || 'LIMITED',
          team: card.player?.activeClub?.name || 'Squadra',
          l10Average,
          l5Average,
          officialScores,
          ...(() => {
            const usdToEurRate = Number(process.env.USD_TO_EUR) || 0.92;
            const toAmountFromCents = (cents, mult = 1) => {
              const n = typeof cents === 'number' ? cents : Number(cents);
              return Number.isFinite(n) && n > 0 ? Number(((n / 100) * mult).toFixed(2)) : null;
            };
            const toEthFromWei = (weiStr) => {
              if (typeof weiStr !== 'string' || !weiStr.trim()) return 0;
              try {
                const ethNum = Number(BigInt(weiStr.trim())) / 1e18;
                return Number.isFinite(ethNum) && ethNum > 0 ? Number(ethNum.toFixed(4)) : 0;
              } catch {
                return 0;
              }
            };
            const offerAmounts = card.liveSingleSaleOffer?.receiverSide?.amounts || null;
            const offerEurDirect = toAmountFromCents(offerAmounts?.eurCents, 1);
            const offerUsdDirect = toAmountFromCents(offerAmounts?.usdCents, 1);
            const liveOfferEur =
              offerEurDirect ??
              toAmountFromCents(offerAmounts?.usdCents, usdToEurRate);

            const pubMin = card.publicMinPrices || null;
            const privMin = card.privateMinPrices || null;
            const floorEurDirect =
              toAmountFromCents(pubMin?.eurCents, 1) ??
              toAmountFromCents(privMin?.eurCents, 1);
            const floorUsdDirect =
              toAmountFromCents(pubMin?.usdCents, 1) ??
              toAmountFromCents(privMin?.usdCents, 1);
            const floorEur =
              floorEurDirect ??
              toAmountFromCents(pubMin?.usdCents, usdToEurRate) ??
              toAmountFromCents(privMin?.usdCents, usdToEurRate);

            const officialEth = toEthFromWei(offerAmounts?.wei);
            const effectiveLastPriceEur =
              (typeof liveOfferEur === 'number' && liveOfferEur > 0)
                ? liveOfferEur
                : (lastPriceEur > 0 ? lastPriceEur : (typeof floorEur === 'number' && floorEur > 0 ? floorEur : 0));
            const effectivePriceEur =
              (typeof floorEur === 'number' && floorEur > 0)
                ? floorEur
                : effectiveLastPriceEur;
            const effectiveAskingPrice =
              (typeof liveOfferEur === 'number' && liveOfferEur > 0)
                ? liveOfferEur
                : effectiveLastPriceEur;
            const priceUsd =
              offerUsdDirect ??
              floorUsdDirect ??
              (effectivePriceEur > 0 ? Number((effectivePriceEur / usdToEurRate).toFixed(2)) : 0);
            const priceEth =
              officialEth > 0
                ? officialEth
                : (effectivePriceEur > 0 ? Number((effectivePriceEur / 2800).toFixed(4)) : 0);

            return {
              floorPriceEur: floorEur || 0,
              floorPriceUsd: floorUsdDirect || (floorEur ? Number((floorEur / usdToEurRate).toFixed(2)) : 0),
              marketValueEur: floorEur || effectiveLastPriceEur || 0,
              lastPriceEur: effectiveLastPriceEur,
              priceEur: effectivePriceEur,
              priceUsd,
              askingPrice: effectiveAskingPrice,
              priceEth,
              liveOfferStatus: card.liveSingleSaleOffer?.status || null,
              liveOfferDealStatus: card.liveSingleSaleOffer?.dealStatus || null,
              liveOfferEndDate: card.liveSingleSaleOffer?.endDate || null
            };
          })(),
          xpBonus: (() => {
            const parsePct = (v) => {
              if (v === null || v === undefined) return 0;
              const n = Number(String(v).replace('%', '').replace(',', '.').trim());
              return Number.isFinite(n) ? n : 0;
            };
            const pVal = parsePct(card.power);
            if (pVal > 1) return Math.round(pVal);
            const bd = card.powerBreakdown;
            if (bd && typeof bd === 'object') {
              const sum = parsePct(bd.collection) + parsePct(bd.fidelity) + parsePct(bd.lineup) + parsePct(bd.captain) + parsePct(bd.boost);
              if (sum !== 0) return Math.round(sum);
            }
            return 0;
          })(),
          isAvailable: canPlayLineup,
          canPlayLineup,
          isInVault,
          isOnSale,
          ...(() => {
            const val = resolveSorareInSeason(card);
            if (typeof globalThis.__seasonTraceCount !== 'number') globalThis.__seasonTraceCount = 0;
            if (globalThis.__seasonTraceCount < 10) {
              globalThis.__seasonTraceCount++;
              console.log('[SEASON_TRACE]', JSON.stringify({
                name: card.player?.displayName || card.name || card.slug,
                slug: card.slug,
                league: card.player?.activeClub?.domesticLeague?.slug || card.player?.activeClub?.domesticLeague?.name || null,
                seasonYear: card.seasonYear,
                season: card.season,
                resolvedInSeason: val
              }));
            }
            return { inSeason: val };
          })(),
          isInLineup: Boolean(isInActiveLineupSet || card.isInLineup || isInOtherLineup),
          isInOtherLineup,
          hasUpcomingGame: gameInfo.hasUpcomingGame,
          gameWeek: gameInfo.gameWeekWindow,
          nextGameDate: gameInfo.nextGameDate,
          competition: gameInfo.competition,
          competitionSlug: gameInfo.competitionSlug,
          leagueSlug: gameInfo.leagueSlug,
          activeCompetitions: gameInfo.activeCompetitions,
          ...(() => {
            const pStatus = String(card.player?.playingStatus || '').toUpperCase();
            const club = card.player?.activeClub || null;
            const hasClubSlug = Boolean(club && String(club.slug || club.name || '').trim());
            const domLeagueSlug = String(club?.domesticLeague?.slug || '').trim().toLowerCase();
            const domLeagueName = String(club?.domesticLeague?.displayName || club?.domesticLeague?.name || '').trim().toLowerCase();

            const rawActiveComps = Array.isArray(club?.activeCompetitions) ? club.activeCompetitions : [];
            const upcomingComps = Array.isArray(club?.upcomingGames)
              ? club.upcomingGames.map(g => g?.competition).filter(Boolean)
              : [];

            const combinedComps = [...rawActiveComps, ...upcomingComps];

            const domInActiveComps = domLeagueSlug
              ? combinedComps.some(c => String(c?.slug || '').trim().toLowerCase() === domLeagueSlug)
              : false;

            const intlKeywords = [
              'afc', 'champions-league-elite', 'afc-champions',
              'conmebol', 'libertadores', 'copa-libertadores',
              'concacaf', 'champions-cup', 'leagues-cup', 'campeones',
              'sudamericana', 'copa-sudamericana', 'recopa',
              'fifa', 'club-world-cup', 'world-cup', 'intercontinental',
              'uefa', 'champions-league', 'uefa-champions', 'ucl',
              'europa-league', 'uefa-europa', 'uel',
              'conference-league', 'uefa-conference', 'uecl',
              'caf', 'ofc', 'international', 'continental', 'super-cup', 'supercup'
            ];
            const excludedKeywords = ['friendly', 'friendlies', 'amichevol', 'preseason', 'pre-season'];

            const hasCoveredIntlComp = combinedComps.some(c => {
              const slug = String(c?.slug || '').trim().toLowerCase();
              const name = String(c?.displayName || c?.name || '').trim().toLowerCase();
              const combined = `${slug} ${name}`.trim();
              if (!combined) return false;
              if (excludedKeywords.some(k => combined.includes(k))) return false;
              if (domLeagueSlug && slug === domLeagueSlug) return false;
              if (domLeagueName && name === domLeagueName) return false;
              return intlKeywords.some(k => combined.includes(k));
            });

            const hasAnyDomesticLeague = Boolean(domLeagueSlug || domLeagueName);
            const hasAnyCompOrGame = combinedComps.length > 0;
            const hasNonDomesticComp = combinedComps.some(c => {
              const slug = String(c?.slug || '').trim().toLowerCase();
              const name = String(c?.displayName || c?.name || '').trim().toLowerCase();
              if (!slug && !name) return false;
              if (domLeagueSlug && slug === domLeagueSlug) return false;
              if (domLeagueName && name === domLeagueName) return false;
              return true;
            });
            let xBadgeType = null;
            if (pStatus === 'RETIRED' || !hasClubSlug) {
              xBadgeType = 'red';
            } else if (!domInActiveComps && (hasCoveredIntlComp || hasNonDomesticComp)) {
              xBadgeType = 'blue';
            } else if (!hasAnyDomesticLeague || (!domInActiveComps && !hasAnyCompOrGame)) {
              xBadgeType = 'red';
            }
            return {
              xBadgeType,
              hasX: Boolean(xBadgeType),
              playingStatus: pStatus || undefined
            };
          })(),
          u23Eligible: officialU23,
          opponent: gameInfo.opponent,
          isHome: gameInfo.isHome,
          pictureUrl:
            card.pictureUrl ||
            card.player?.activeClub?.pictureUrl ||
            'https://images.sorare.com/cards/default.png',
          slug: card.slug,
          serialNumber: card.serialNumber,
          listingStatus,
          returnedFromSale,
          returnedAt,
          autoRelisted,
          sealed: isSealed,
          isInVault,
          lastDurationDays,
          cardSubtitle: isListed ? 'In vendita' : (returnedFromSale && returnedAt ? 'Rientrata il ' + new Date(returnedAt).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' }) : (card.inSeason ? 'In-Season' : 'Galleria')),
          player: card.player ? {
            id: card.player.id,
            slug: card.player.slug,
            displayName: card.player.displayName,
            position: card.player.position,
            age: card.player.age,
            birthDate: (card.player.birthDate ?? null),
            ...(() => {
            const pStatus = String(card.player?.playingStatus || '').toUpperCase();
            const club = card.player?.activeClub || null;
            const hasClubSlug = Boolean(club && String(club.slug || club.name || '').trim());
            const domLeagueSlug = String(club?.domesticLeague?.slug || '').trim().toLowerCase();
            const domLeagueName = String(club?.domesticLeague?.displayName || club?.domesticLeague?.name || '').trim().toLowerCase();

            const rawActiveComps = Array.isArray(club?.activeCompetitions) ? club.activeCompetitions : [];
            const upcomingComps = Array.isArray(club?.upcomingGames)
              ? club.upcomingGames.map(g => g?.competition).filter(Boolean)
              : [];

            const combinedComps = [...rawActiveComps, ...upcomingComps];

            const domInActiveComps = domLeagueSlug
              ? combinedComps.some(c => String(c?.slug || '').trim().toLowerCase() === domLeagueSlug)
              : false;

            const intlKeywords = [
              'afc', 'champions-league-elite', 'afc-champions',
              'conmebol', 'libertadores', 'copa-libertadores',
              'concacaf', 'champions-cup', 'leagues-cup', 'campeones',
              'sudamericana', 'copa-sudamericana', 'recopa',
              'fifa', 'club-world-cup', 'world-cup', 'intercontinental',
              'uefa', 'champions-league', 'uefa-champions', 'ucl',
              'europa-league', 'uefa-europa', 'uel',
              'conference-league', 'uefa-conference', 'uecl',
              'caf', 'ofc', 'international', 'continental', 'super-cup', 'supercup'
            ];
            const excludedKeywords = ['friendly', 'friendlies', 'amichevol', 'preseason', 'pre-season'];

            const hasCoveredIntlComp = combinedComps.some(c => {
              const slug = String(c?.slug || '').trim().toLowerCase();
              const name = String(c?.displayName || c?.name || '').trim().toLowerCase();
              const combined = `${slug} ${name}`.trim();
              if (!combined) return false;
              if (excludedKeywords.some(k => combined.includes(k))) return false;
              if (domLeagueSlug && slug === domLeagueSlug) return false;
              if (domLeagueName && name === domLeagueName) return false;
              return intlKeywords.some(k => combined.includes(k));
            });

            const hasAnyDomesticLeague = Boolean(domLeagueSlug || domLeagueName);
            const hasAnyCompOrGame = combinedComps.length > 0;
            const hasNonDomesticComp = combinedComps.some(c => {
              const slug = String(c?.slug || '').trim().toLowerCase();
              const name = String(c?.displayName || c?.name || '').trim().toLowerCase();
              if (!slug && !name) return false;
              if (domLeagueSlug && slug === domLeagueSlug) return false;
              if (domLeagueName && name === domLeagueName) return false;
              return true;
            });
            let xBadgeType = null;
            if (pStatus === 'RETIRED' || !hasClubSlug) {
              xBadgeType = 'red';
            } else if (!domInActiveComps && (hasCoveredIntlComp || hasNonDomesticComp)) {
              xBadgeType = 'blue';
            } else if (!hasAnyDomesticLeague || (!domInActiveComps && !hasAnyCompOrGame)) {
              xBadgeType = 'red';
            }
            return {
              xBadgeType,
              hasX: Boolean(xBadgeType),
              playingStatus: pStatus || undefined
            };
          })(),
          u23Eligible: officialU23,
            activeClub: card.player.activeClub ? {
              slug: card.player.activeClub.slug,
              name: card.player.activeClub.name,
              pictureUrl: card.player.activeClub.pictureUrl,
              country: card.player.activeClub.country?.name,
              league:
                card.player.activeClub.domesticLeague?.displayName ||
                card.player.activeClub.domesticLeague?.name,
              competition: gameInfo.competition,
              activeCompetitions: gameInfo.activeCompetitions
            } : undefined
          } : undefined
        };
      });

      if (isInitialBaseline) {
        userTracker.initialized = true;
        trackerChanged = true;
      }

      if (trackerChanged) {
        await saveSalesTrackerAsync(trackerData);
      }

      const isNonFootballCard = (item) => {
        if (!item) return true;
        const rawPlayerPos = String(item.player?.position || '').trim().toLowerCase();
        const rawPos = String(item.position || '').trim().toLowerCase();
        const nbaPositions = new Set(['pg', 'sg', 'sf', 'pf', 'c', 'point guard', 'shooting guard', 'small forward', 'power forward', 'center']);
        if (nbaPositions.has(rawPlayerPos) || nbaPositions.has(rawPos)) return true;
        const hasExplicitFootballPos = /\b(goalkeeper|defender|midfielder|forward|gk|def|mid|fwd|attaccante|centrocampista|difensore|portiere)\b/i.test(rawPlayerPos);
        const text = [
          item.sport,
          item.player?.sport,
          item.competition,
          item.competitionSlug,
          item.leagueSlug,
          item.team,
          item.club,
          item.player?.activeClub?.name,
          item.player?.activeClub?.slug,
          item.player?.activeClub?.league,
          item.player?.activeClub?.domesticLeague?.slug,
          item.player?.activeClub?.domesticLeague?.name,
          item.slug,
          item.player?.slug,
          item.pictureUrl
        ].filter(Boolean).join(' ').toLowerCase();
        if (/\b(nba|basketball|basket|wnba|mlb|baseball|nfl|american[\s_-]*football|nhl|hockey|point\s*guard|shooting\s*guard|small\s*forward|power\s*forward|center)\b|\/nba\/|nba-card|basketball-card/i.test(text)) return true;
        if (!hasExplicitFootballPos && !/\b(football|soccer|calcio|ligue|bundesliga|serie|laliga|premier|eredivisie|primeira|championship)\b/i.test(text)) return true;
        return false;
      };
      const footballOnlyMapped = mapped.filter((item) => !isNonFootballCard(item));
      return footballOnlyMapped;
    });

    return res.json({
      nickname: currentUser.nickname,
      nextGameWeekWindow: {
        start: nextGwWindow.startIso,
        end: nextGwWindow.endIso,
        gameWeekNumber: nextGwWindow.officialGwNumber || null,
        slug: nextGwWindow.officialGwSlug || null,
        state: nextGwWindow.officialGwState || null
      },
      officialGameWeeks: (() => {
        const baseList = (typeof officialGwCtx !== 'undefined' && officialGwCtx && Array.isArray(officialGwCtx.fixtures))
          ? officialGwCtx.fixtures.map((gw) => ({ ...gw, fixtures: [] }))
          : [];
        const matchMap = new Map();
        for (const c of (formattedCards || [])) {
          const club = c?.club || c?.team || '';
          const opp = c?.opponent || '';
          const dateVal = c?.nextGameDate || null;
          const compVal = c?.competition || 'Match';
          if (club && opp && dateVal) {
            const key = [String(club).toLowerCase(), String(opp).toLowerCase(), String(dateVal)].sort().join('|');
            if (!matchMap.has(key)) {
              const isHome = Boolean(c?.isHome);
              matchMap.set(key, {
                id: 'fx-' + key.replace(/[^a-z0-9]/g, '').slice(0, 24),
                homeTeam: isHome ? club : opp,
                awayTeam: isHome ? opp : club,
                date: dateVal,
                competition: compVal
              });
            }
          }
        }
        const realFixtures = Array.from(matchMap.values()).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
        if (baseList.length > 0) {
          const fallbackIdx = (() => {
            const openIdx = baseList.findIndex((g) => g.status === 'OPEN');
            if (openIdx >= 0) return openIdx;
            const upcomingIdx = baseList.findIndex((g) => g.status === 'UPCOMING');
            return upcomingIdx >= 0 ? upcomingIdx : 0;
          })();

          for (const fx of realFixtures) {
            const fxMs = Date.parse(fx.date);
            let matchedIdx = -1;
            if (Number.isFinite(fxMs)) {
              matchedIdx = baseList.findIndex((gw) =>
                Number.isFinite(gw.startMs) &&
                Number.isFinite(gw.endMs) &&
                fxMs >= gw.startMs &&
                fxMs <= gw.endMs
              );
            }
            const targetGw = baseList[matchedIdx >= 0 ? matchedIdx : fallbackIdx];
            if (targetGw) {
              targetGw.fixtures.push(fx);
            }
          }
          for (const gw of baseList) { if (Array.isArray(gw.fixtures)) gw.fixtures.sort((a, b) => (Date.parse(a?.date || 0) || 0) - (Date.parse(b?.date || 0) || 0)); }
          return baseList;
        }
        return [];
      })(),
      activeLineups: (() => {
        const out = [];
        const fNodes = Array.isArray(lineupFetchResult?.fixtureNodes) ? lineupFetchResult.fixtureNodes : [];
        for (const fx of fNodes) {
          const lineups = Array.isArray(fx?.mySo5Lineups) ? fx.mySo5Lineups : [];
          for (const lu of lineups) {
            const apps = Array.isArray(lu?.so5Appearances) ? lu.so5Appearances : [];
            const cardIds = [];
            const cardSlugs = [];
            for (const app of apps) {
              const cid = app?.anyCard?.id;
              const cslug = app?.anyCard?.slug;
              if (typeof cid === 'string' && cid.trim()) cardIds.push(cid.trim());
              if (typeof cslug === 'string' && cslug.trim()) cardSlugs.push(cslug.trim());
            }
            out.push({
              lineupId: lu?.id || null,
              draft: Boolean(lu?.draft),
              fixtureSlug: fx?.slug || null,
              gameWeek: fx?.gameWeek ?? null,
              aasmState: fx?.aasmState || null,
              startDate: fx?.startDate || null,
              endDate: fx?.endDate || null,
              cardIds,
              cardSlugs
            });
          }
        }
        return out;
      })(),
      cards: formattedCards,
      pageInfo: {
        hasNextPage: cardsData?.pageInfo?.hasNextPage || false,
        endCursor: cardsData?.pageInfo?.endCursor || null
      }
    });
  } catch (error) {
    console.error('Errore user-cards:', error);

    return res.status(500).json({
      error: 'Errore sincronizzazione carte: ' + error.message
    });
  }
});

// -------------------------------------------------------------
// RIMESSA IN VENDITA AUTOMATICA (AUTO-SELL)
// -------------------------------------------------------------

app.post('/api/autosell-relist', async (req, res) => {
  const { token, relists = [] } = req.body || {};

  if (!token) {
    return res.status(401).json({
      error: 'Token di autenticazione mancante.'
    });
  }

  try {
    const userData = await getCurrentUserCached(
      token,
      `
        query GetCurrentUserForRelist {
          currentUser {
            id
            slug
            nickname
          }
        }
      `,
      'relist'
    );

    const currentUser = userData?.currentUser;
    if (!currentUser) {
      return res.status(404).json({
        error: 'Profilo Sorare non trovato.'
      });
    }

    const userKey = currentUser.slug || currentUser.id || currentUser.nickname || 'default';

    const processedIds = await withTrackerLock(async () => {
      const trackerData = await loadSalesTrackerAsync();
      const userTracker = getUserTracker(trackerData, userKey);
      const ids = [];

      for (const item of relists) {
        const cardId = String(item.cardId || '');
        if (!cardId) continue;

        const tracked = userTracker.cards[cardId] || {};
        const priceEur = Number(item.priceEur ?? tracked.lastPriceEur ?? 0) || 0;
        const durationDays = Number(item.durationDays ?? tracked.lastDurationDays ?? 7) || 7;

        if (userTracker.cards[cardId]) {
          userTracker.cards[cardId].autoRelisted = true;
          userTracker.cards[cardId].returnedFromSale = false;
          userTracker.cards[cardId].lastPriceEur = priceEur;
          userTracker.cards[cardId].lastDurationDays = durationDays;
        }

        ids.push(cardId);
      }

      if (ids.length > 0) {
        await saveSalesTrackerAsync(trackerData);
      }
      return ids;
    });

    responseCache.deleteByPrefix(`cards:${getUserScope(token)}:`);

    return res.json({
      success: true,
      processedIds,
      count: processedIds.length
    });
  } catch (error) {
    console.error('Errore autosell-relist:', error);
    return res.status(500).json({
      error: 'Errore rimessa in vendita automatica: ' + error.message
    });
  }
});

// -------------------------------------------------------------
// PULIZIA CARTE TORNATE DALLA VENDITA (OPZIONALE PER UI VENDITE)
// -------------------------------------------------------------

app.post('/api/sales/clear-returned', async (req, res) => {
  const { token, cardIds = null } = req.body || {};

  if (!token) {
    return res.status(400).json({
      error: 'Token di autenticazione mancante.'
    });
  }

  try {
    const userData = await getCurrentUserCached(
      token,
      `
        query GetCurrentUserSlug {
          currentUser {
            id
            slug
            nickname
          }
        }
      `,
      'slug'
    );

    const currentUser = userData?.currentUser;
    if (!currentUser) {
      return res.status(404).json({
        error: 'Profilo Sorare non trovato.'
      });
    }

    const userKey = currentUser.slug || currentUser.id || currentUser.nickname || 'default';

    await withTrackerLock(async () => {
      const trackerData = await loadSalesTrackerAsync();
      const userTracker = getUserTracker(trackerData, userKey);

      const targetIds = Array.isArray(cardIds) && cardIds.length > 0
        ? new Set(cardIds.map(String))
        : null;

      Object.keys(userTracker.cards).forEach(cardKey => {
        if (!targetIds || targetIds.has(String(cardKey))) {
          userTracker.cards[cardKey].returnedFromSale = false;
          userTracker.cards[cardKey].returnedAt = null;
          userTracker.cards[cardKey].autoRelisted = false;
        }
      });

      await saveSalesTrackerAsync(trackerData);
    });

    responseCache.deleteByPrefix(`cards:${getUserScope(token)}:`);

    return res.json({
      success: true,
      message: 'Elenco carte tornate aggiornato.'
    });
  } catch (error) {
    console.error('Errore clear-returned:', error);
    return res.status(500).json({
      error: 'Errore pulizia carte tornate: ' + error.message
    });
  }
});

// -------------------------------------------------------------
// INVIO FORMAZIONI / MISSIONI
// -------------------------------------------------------------

app.post('/api/submit-missions', async (req, res) => {
  const { token, submissions } = req.body || {};

  if (!token) {
    return res.status(401).json({
      error: 'Token di autenticazione mancante.'
    });
  }

  if (!Array.isArray(submissions) || submissions.length === 0) {
    return res.status(400).json({
      error: 'Nessuna missione da inviare.'
    });
  }

  const invalidSubmission = submissions.some(sub => {
    const missionId = sub.missionId || sub.taskId;
    const cards = sub.selectedCards || sub.cardIds;

    return (
      !missionId ||
      !Array.isArray(cards) ||
      cards.filter(Boolean).length === 0
    );
  });

  if (invalidSubmission) {
    return res.status(400).json({
      error: 'Una o più missioni contengono dati non validi.'
    });
  }

  try {
    const submitMutation = `
      mutation SubmitMission($input: createLineUpInput!) {
        createLineUp(input: $input) {
          lineUp {
            id
          }
          errors {
            message
            code
          }
        }
      }
    `;

    // Esecuzione limitata in parallelo tramite il semaforo condiviso verso Sorare
    const results = await Promise.all(
      submissions.map(async sub => {
        const missionId = sub.missionId || sub.taskId;
        const selectedCardIds = (sub.selectedCards || sub.cardIds).filter(Boolean);
        if (String(sub.aasmState || '').toLowerCase() === 'started') {
          return {
            missionId,
            fixtureSlug: sub.fixtureSlug || null,
            gameWeek: sub.gameWeek ?? null,
            status: 'ERROR',
            message: 'Fixture già avviata (stato: started); invio formazione bloccato.'
          };
        }

        try {
          const data = await sorareGraphQL(
            submitMutation,
            {
              input: {
                cardIds: selectedCardIds,
                gameId: missionId
              }
            },
            token,
            { retries: 0 }
          );

          const result = data?.createLineUp;

          if (result?.errors?.length) {
            return {
              missionId,
              status: 'ERROR',
              message: result.errors[0].message
            };
          }
          if (result?.lineUp?.id) {
            return {
              missionId,
              status: 'SUCCESS',
              message: 'Formazione inviata.'
            };
          }
          return {
            missionId,
            status: 'ERROR',
            message: 'Risposta Sorare non valida.'
          };
        } catch (error) {
          return {
            missionId,
            status: 'ERROR',
            message: error.message
          };
        }
      })
    );

    responseCache.deleteByPrefix(`cards:${getUserScope(token)}:`);

    const allSuccess = results.every(result => result.status === 'SUCCESS');

    return res.json({
      success: allSuccess,
      message: allSuccess ? 'Missioni inviate con successo!' : 'Elaborazione completata con errori.',
      results
    });
  } catch (error) {
    console.error('Errore invio missioni:', error);

    return res.status(500).json({
      error: 'Errore invio missioni: ' + error.message
    });
  }
});

// -------------------------------------------------------------
// SERVIZIO FRONTEND STATICO (BUILD VITE / DIST)
// -------------------------------------------------------------

if (fs.existsSync(DIST_DIR)) {
  app.use(
    express.static(DIST_DIR, {
      etag: true,
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith(`${path.sep}index.html`) || filePath.endsWith('/index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      }
    })
  );

  app.get(/^(?!\/api).*/, (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// Pulizia periodica cache e rate bucket
const maintenanceTimer = setInterval(() => {
  responseCache.prune();
  const now = Date.now();
  for (const [ip, bucket] of ipRateBuckets.entries()) {
    if (now - bucket.windowStart >= API_RATE_LIMIT_WINDOW_MS) {
      ipRateBuckets.delete(ip);
    }
  }
}, 60000);
maintenanceTimer.unref();

// -------------------------------------------------------------
// AVVIO SERVER E SHUTDOWN PULITO
// -------------------------------------------------------------

console.log('[LISTEN_CHECK] avvio listen su porta:', PORT);
app.get('/api/graphql/saved-data', (req, res) => {
  try {
    const dumpDir = typeof GRAPHQL_DUMP_DIR !== 'undefined' ? GRAPHQL_DUMP_DIR : path.join(__dirname, 'data', 'graphql');
    if (!fs.existsSync(dumpDir)) {
      return res.json({ ok: true, count: 0, operations: {}, files: [] });
    }
    const files = fs.readdirSync(dumpDir).filter((f) => f.endsWith('.json'));
    const masterPath = path.join(dumpDir, 'all-graphql-data.json');
    let operations = {};
    if (fs.existsSync(masterPath)) {
      try { operations = JSON.parse(fs.readFileSync(masterPath, 'utf8')); } catch (_) { operations = {}; }
    }
    const snapshots = files
      .filter((f) => f !== 'all-graphql-data.json')
      .map((f) => {
        try {
          return { file: f, content: JSON.parse(fs.readFileSync(path.join(dumpDir, f), 'utf8')) };
        } catch (_) {
          return { file: f, content: null };
        }
      });
    return res.json({ ok: true, count: Object.keys(operations).length, operations, snapshots });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err && err.message ? err.message : String(err) });
  }
});

let cachedGameWeekPayload = null;
let cachedGameWeekExpiresAt = 0;
const GAMEWEEK_CACHE_TTL_MS = 60000;

if (typeof app !== 'undefined' && typeof app.get === 'function') {
  app.get('/api/gameweek', (req, res) => {
    const now = Date.now();
    if (cachedGameWeekPayload && now < cachedGameWeekExpiresAt) {
      return res.json(cachedGameWeekPayload);
    }
    const fallbackWindow = typeof getNextGameWeekWindow === 'function'
      ? getNextGameWeekWindow(new Date(now))
      : { officialGwSlug: null, officialGwNumber: null, officialGwState: 'UPCOMING', startIso: null, endIso: null };
    const payload = {
      liveGameWeek: null,
      upcomingGameWeek: {
        id: fallbackWindow.officialGwSlug || 'next-gw',
        slug: fallbackWindow.officialGwSlug || null,
        gameWeek: fallbackWindow.officialGwNumber || null,
        status: fallbackWindow.officialGwState || 'UPCOMING',
        startDate: fallbackWindow.startIso,
        endDate: fallbackWindow.endIso
      },
      cachedAt: new Date(now).toISOString()
    };
    cachedGameWeekPayload = payload;
    cachedGameWeekExpiresAt = now + GAMEWEEK_CACHE_TTL_MS;
    return res.json(payload);
  });
}
const server = app.listen(PORT, () => {
  console.log('======================================');
  console.log('🚀 SERVER SORAREPILOT ATTIVO');
  console.log(`🌐 Porta: ${PORT}`);
  console.log(`📂 Tracker vendite: ${SALES_TRACKER_FILE}`);
  console.log(`📦 Frontend dist: ${DIST_DIR}`);
  console.log(`⚡ Max concorrenza Sorare: ${SORARE_MAX_CONCURRENCY}`);
  console.log('======================================');
});

function gracefulShutdown(signal) {
  console.log(`Ricevuto ${signal}, chiusura ordinata del server...`);
  clearInterval(maintenanceTimer);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));


















