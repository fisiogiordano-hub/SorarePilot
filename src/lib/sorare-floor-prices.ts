const SORARE_GRAPHQL_ENDPOINT = 'https://api.sorare.com/graphql';
const CACHE_STORAGE_KEY = 'sorare_pilot_floor_prices_v1';
const CACHE_TTL_MS = 15 * 60 * 1000;
const BATCH_SIZE = 25;
const BATCH_DELAY_MS = 100;

interface CachedFloorEntry {
  floorPriceEur: number | null;
  updatedAt: number;
}

const memoryCache: Record<string, CachedFloorEntry> = {};
const inFlightBatches: Record<string, any> = {};

const FLOOR_PRICES_QUERY = [
  'query FetchOfficialFloorPrices($slugs: [String!]!) {',
  '  anyCards(slugs: $slugs) {',
  '    slug',
  '    publicMinPrices { eurCents }',
  '    privateMinPrices { eurCents }',
  '  }',
  '}'
].join('\n');

function loadPersistedCache(): Record<string, CachedFloorEntry> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function savePersistedCache(cacheObj: Record<string, CachedFloorEntry>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const now = Date.now();
    const pruned: Record<string, CachedFloorEntry> = {};
    for (const [k, v] of Object.entries(cacheObj)) {
      if (v && typeof v.updatedAt === 'number' && now - v.updatedAt <= CACHE_TTL_MS * 4) {
        pruned[k] = v;
      }
    }
    window.localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(pruned));
  } catch {}
}

function centsToEur(cents: unknown): number | null {
  const num = typeof cents === 'number' ? cents : Number(cents);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Number((num / 100).toFixed(2));
}

function extractOfficialFloorEur(node: any): number | null {
  if (!node || typeof node !== 'object') return null;
  const candidates = [
    node?.publicMinPrices?.eurCents,
    node?.privateMinPrices?.eurCents,
  ];
  for (const rawCents of candidates) {
    const eur = centsToEur(rawCents);
    if (eur !== null) return eur;
  }
  return null;
}

function getOptionalApiKey(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const fromLs =
      window.localStorage.getItem('sorare_api_key') ||
      window.localStorage.getItem('SORARE_API_KEY') ||
      '';
    if (fromLs.trim()) return fromLs.trim();
  } catch {}
  const envKey = (import.meta as any)?.env?.VITE_SORARE_API_KEY;
  return typeof envKey === 'string' && envKey.trim() ? envKey.trim() : undefined;
}

function getOptionalAuthToken(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw =
      window.localStorage.getItem('sorare_token') ||
      window.localStorage.getItem('sorare_auth_token') ||
      '';
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    return trimmed.toLowerCase().startsWith('bearer ') ? trimmed : ('Bearer ' + trimmed);
  } catch {
    return undefined;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchBatchFromBackend(slugs: string[]): Promise<Record<string, number> | null> {
  if (typeof fetch === 'undefined') return null;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const apiKey = getOptionalApiKey();
    if (apiKey) headers['x-sorare-api-key'] = apiKey;
    const authToken = getOptionalAuthToken();
    if (authToken) headers['Authorization'] = authToken;
    const resp = await fetch('/api/floor-prices', {
      method: 'POST',
      headers,
      body: JSON.stringify({ slugs }),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (!data || typeof data.prices !== 'object' || !data.prices) return null;
    const map: Record<string, number> = {};
    for (const [k, v] of Object.entries(data.prices)) {
      const n = typeof v === 'number' ? v : Number(v);
      if (k && Number.isFinite(n) && n > 0) map[k] = Number(n.toFixed(2));
    }
    return map;
  } catch {
    return null;
  }
}

async function fetchBatchFromSorare(slugs: string[]): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  if (slugs.length === 0) return result;
  const batchKey = [...slugs].sort().join('|');
  if (inFlightBatches[batchKey]) return inFlightBatches[batchKey];
  const promise = (async () => {
    try {
      const viaBackend = await fetchBatchFromBackend(slugs);
      if (viaBackend && Object.keys(viaBackend).length > 0) {
        return viaBackend;
      }
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const apiKey = getOptionalApiKey();
      if (apiKey) headers['API-KEY'] = apiKey;
      const response = await fetch(SORARE_GRAPHQL_ENDPOINT, {
        method: 'POST',
        headers,
        body: JSON.stringify({ query: FLOOR_PRICES_QUERY, variables: { slugs } }),
      });
      if (!response.ok) return result;
      const json = await response.json();
      const cards = Array.isArray(json?.data?.anyCards) ? json.data.anyCards : [];
      for (const card of cards) {
        const slug = typeof card?.slug === 'string' ? card.slug.trim() : '';
        if (!slug) continue;
        const floorEur = extractOfficialFloorEur(card);
        if (floorEur !== null && floorEur > 0) result[slug] = floorEur;
      }
    } catch {} finally {
      delete inFlightBatches[batchKey];
    }
    return result;
  })();
  inFlightBatches[batchKey] = promise;
  return promise;
}

export async function fetchOfficialFloorPricesBySlugs(
  rawSlugs: string[],
  forceRefresh = false
): Promise<Record<string, number>> {
  const now = Date.now();
  const seen: Record<string, boolean> = {};
  const uniqueSlugs: string[] = [];
  for (const raw of rawSlugs || []) {
    const s = typeof raw === 'string' ? raw.trim() : '';
    if (s && !seen[s]) {
      seen[s] = true;
      uniqueSlugs.push(s);
    }
  }
  const output: Record<string, number> = {};
  if (uniqueSlugs.length === 0) return output;
  const persisted = loadPersistedCache();
  let persistedDirty = false;
  const missingSlugs: string[] = [];
  for (const slug of uniqueSlugs) {
    const memEntry = memoryCache[slug];
    if (!forceRefresh && memEntry && now - memEntry.updatedAt <= CACHE_TTL_MS) {
      if (typeof memEntry.floorPriceEur === 'number' && memEntry.floorPriceEur > 0) {
        output[slug] = memEntry.floorPriceEur;
      }
      continue;
    }
    const lsEntry = persisted[slug];
    if (!forceRefresh && lsEntry && now - lsEntry.updatedAt <= CACHE_TTL_MS) {
      memoryCache[slug] = lsEntry;
      if (typeof lsEntry.floorPriceEur === 'number' && lsEntry.floorPriceEur > 0) {
        output[slug] = lsEntry.floorPriceEur;
      }
      continue;
    }
    missingSlugs.push(slug);
  }
  for (let i = 0; i < missingSlugs.length; i += BATCH_SIZE) {
    const chunk = missingSlugs.slice(i, i + BATCH_SIZE);
    const fetched = await fetchBatchFromSorare(chunk);
    for (const slug of chunk) {
      const val = Object.prototype.hasOwnProperty.call(fetched, slug) ? fetched[slug] : null;
      const entry: CachedFloorEntry = { floorPriceEur: val, updatedAt: Date.now() };
      memoryCache[slug] = entry;
      persisted[slug] = entry;
      persistedDirty = true;
      if (val !== null && val > 0) output[slug] = val;
    }
    if (i + BATCH_SIZE < missingSlugs.length) await sleep(BATCH_DELAY_MS);
  }
  if (persistedDirty) savePersistedCache(persisted);
  return output;
}

export function applyFloorPricesToCards(
  cardsList: any[],
  floorMap: Record<string, number>
): any[] {
  if (!Array.isArray(cardsList) || cardsList.length === 0 || !floorMap) {
    return cardsList;
  }
  return cardsList.map((card) => {
    const slug = (typeof card?.slug === 'string' && card.slug.trim()) ? card.slug.trim() : (typeof card?.player?.slug === 'string' ? card.player.slug.trim() : '');
    const officialFloor = slug && typeof floorMap[slug] === 'number' ? floorMap[slug] : undefined;
    if (typeof officialFloor !== 'number' || officialFloor <= 0) return card;
    const nextPriceEur = (typeof card?.priceEur === 'number' && card.priceEur > 0) ? card.priceEur : officialFloor;
    return { ...card, floorPriceEur: officialFloor, priceEur: nextPriceEur };
  });
}
