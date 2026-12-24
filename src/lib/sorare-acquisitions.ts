export type AcquisitionKind = 'auction' | 'direct_purchase' | 'trade' | 'other';

export interface TradeDetails {
  dealId: string | null;
  senderCards: string[];
  receiverCards: string[];
  senderEur: number | null;
  receiverEur: number | null;
}

export interface AcquisitionEntry {
  kind: AcquisitionKind;
  transferType: string;
  dealType: string | null;
  from: string | null;
  toUserSlug: string | null;
  isAcquiredByUser: boolean | null;
  costEur: number | null;
  costUsd: number | null;
  acceptedAt: string | null;
  dealStatus: string | null;
  trade: TradeDetails | null;
}

export interface CardAcquisitionSummary {
  slug: string;
  name: string | null;
  latestAcquisition: AcquisitionEntry | null;
  history: AcquisitionEntry[];
}

export interface CapitalGainResult {
  slug: string;
  kind: AcquisitionKind | 'unknown';
  costEur: number | null;
  currentValueEur: number | null;
  gainEur: number | null;
  gainPct: number | null;
  isTrade: boolean;
  tradeSummary: string | null;
  trade: TradeDetails | null;
  acceptedAt: string | null;
}

const ACQ_CACHE_KEY = 'sorare_pilot_acquisitions_v1';
const ACQ_TTL_MS = 30 * 60 * 1000;
const memoryAcqCache: Record<string, { data: CardAcquisitionSummary; updatedAt: number }> = {};
const inFlightAcq: Record<string, Promise<Record<string, CardAcquisitionSummary>>> = {};

function loadAcqCache(): Record<string, { data: CardAcquisitionSummary; updatedAt: number }> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(ACQ_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveAcqCache(cache: Record<string, { data: CardAcquisitionSummary; updatedAt: number }>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const now = Date.now();
    const pruned: Record<string, { data: CardAcquisitionSummary; updatedAt: number }> = {};
    for (const [k, v] of Object.entries(cache)) {
      if (v && typeof v.updatedAt === 'number' && now - v.updatedAt <= ACQ_TTL_MS * 2) {
        pruned[k] = v;
      }
    }
    window.localStorage.setItem(ACQ_CACHE_KEY, JSON.stringify(pruned));
  } catch {}
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function fetchCardsAcquisitionBySlugs(
  apiBaseUrl: string,
  slugs: string[],
  options?: { token?: string | null; userSlug?: string | null; batchSize?: number; forceRefresh?: boolean }
): Promise<Record<string, CardAcquisitionSummary>> {
  const uniqueSlugs = Array.from(
    new Set(
      (Array.isArray(slugs) ? slugs : [])
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean)
    )
  );
  if (uniqueSlugs.length === 0) return {};

  const now = Date.now();
  const persisted = loadAcqCache();
  const result: Record<string, CardAcquisitionSummary> = {};
  const missing: string[] = [];

  for (const slug of uniqueSlugs) {
    const mem = memoryAcqCache[slug];
    if (!options?.forceRefresh && mem && now - mem.updatedAt <= ACQ_TTL_MS) {
      result[slug] = mem.data;
      continue;
    }
    const ls = persisted[slug];
    if (!options?.forceRefresh && ls && ls.data && now - ls.updatedAt <= ACQ_TTL_MS) {
      memoryAcqCache[slug] = ls;
      result[slug] = ls.data;
      continue;
    }
    missing.push(slug);
  }

  if (missing.length === 0) return result;

  const batchSize = Math.max(1, Math.min(20, options?.batchSize ?? 20));
  const base = String(apiBaseUrl || '').replace(/\/+$/, '');
  let persistedDirty = false;

  for (let i = 0; i < missing.length; i += batchSize) {
    if (i > 0) await sleep(50);
    const batch = missing.slice(i, i + batchSize);
    const batchKey = batch.slice().sort().join('|');

    if (!inFlightAcq[batchKey]) {
      inFlightAcq[batchKey] = (async () => {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (options?.token) headers['Authorization'] = `Bearer ${options.token}`;

        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const ac = new AbortController();
            const tId = setTimeout(() => ac.abort(), 8000);
            let resp: Response;
            try {
              resp = await fetch(`${base}/api/cards-acquisition`, {
                method: 'POST',
                headers,
                signal: ac.signal,
                body: JSON.stringify({
                slugs: batch,
                userSlug: options?.userSlug || undefined,
                token: options?.token || undefined
              })
              });
            } finally {
              clearTimeout(tId);
            }
            if (resp.status === 429) {
              const retryAfter = Number(resp.headers.get('retry-after')) || 0;
              await sleep(Math.max(retryAfter * 1000, 400 * (attempt + 1)));
              continue;
            }
            if (!resp.ok) return {};
            const json = await resp.json().catch(() => null);
            return json?.acquisitions && typeof json.acquisitions === 'object' ? json.acquisitions : {};
          } catch {
            await sleep(250 * (attempt + 1));
          }
        }
        return {};
      })().finally(() => {
        delete inFlightAcq[batchKey];
      });
    }

    const fetched = await inFlightAcq[batchKey];
    const ts = Date.now();
    for (const [k, v] of Object.entries(fetched)) {
      if (v && typeof v === 'object') {
        result[k] = v;
        memoryAcqCache[k] = { data: v, updatedAt: ts };
        persisted[k] = { data: v, updatedAt: ts };
        persistedDirty = true;
      }
    }
  }

  if (persistedDirty) saveAcqCache(persisted);
  return result;
}

export function computeCardCapitalGain(
  slug: string,
  acquisition: CardAcquisitionSummary | undefined,
  currentValueEur: number | null | undefined
): CapitalGainResult {
  const entry = acquisition?.latestAcquisition || null;
  const kind: AcquisitionKind | 'unknown' = entry?.kind || 'unknown';
  const costEur =
    typeof entry?.costEur === 'number' && Number.isFinite(entry.costEur)
      ? entry.costEur
      : null;
  const currentEur =
    typeof currentValueEur === 'number' && Number.isFinite(currentValueEur) && currentValueEur >= 0
      ? Number(currentValueEur.toFixed(2))
      : null;

  const isTrade = kind === 'trade';
  const trade = entry?.trade || null;

  let tradeSummary: string | null = null;
  if (isTrade && trade) {
    const sentCardsLabel = trade.senderCards.length ? trade.senderCards.join(', ') : 'nessuna carta';
    const recvCardsLabel = trade.receiverCards.length ? trade.receiverCards.join(', ') : 'nessuna carta';
    const sentCash = trade.senderEur != null ? ` + ${trade.senderEur.toFixed(2)} EUR` : '';
    const recvCash = trade.receiverEur != null ? ` + ${trade.receiverEur.toFixed(2)} EUR` : '';
    tradeSummary = `Scambio (${entry?.dealStatus || 'N/D'}): lato A [${sentCardsLabel}${sentCash}] ? lato B [${recvCardsLabel}${recvCash}]`;
  }

  let gainEur: number | null = null;
  let gainPct: number | null = null;

  if (costEur !== null && costEur > 0 && currentEur !== null) {
    gainEur = Number((currentEur - costEur).toFixed(2));
    gainPct = Number((((currentEur - costEur) / costEur) * 100).toFixed(2));
  }

  return {
    slug,
    kind,
    costEur,
    currentValueEur: currentEur,
    gainEur,
    gainPct,
    isTrade,
    tradeSummary,
    trade,
    acceptedAt: entry?.acceptedAt || null
  };
}


export interface CardAcquisitionMeta {
  badge: string;
  detail: string;
  kind: AcquisitionKind | 'unknown';
  costEur: number | null;
  isTrade: boolean;
  counterparty: string | null;
  acceptedAt: string | null;
  historyCount: number;
}

export function formatCardAcquisitionMeta(
  acquisition?: CardAcquisitionSummary | null
): CardAcquisitionMeta {
  const entry = acquisition?.latestAcquisition || null;
  const history = Array.isArray(acquisition?.history) ? acquisition.history : [];
  const kind: AcquisitionKind | 'unknown' = entry?.kind || 'unknown';
  const costEur =
    typeof entry?.costEur === 'number' && Number.isFinite(entry.costEur) ? entry.costEur : null;
  const costUsd =
    typeof entry?.costUsd === 'number' && Number.isFinite(entry.costUsd) ? entry.costUsd : null;
  const counterparty = entry?.from || entry?.toUserSlug || null;
  const acceptedAt = entry?.acceptedAt || null;

  if (!entry) {
    return {
      badge: 'Origine N/D',
      detail: 'Storico acquisizione non disponibile',
      kind: 'unknown',
      costEur: null,
      isTrade: false,
      counterparty: null,
      acceptedAt: null,
      historyCount: history.length,
    };
  }

  if (kind === 'trade') {
    const t = entry.trade;
    const sentCount = t?.senderCards?.length || 0;
    const recvCount = t?.receiverCards?.length || 0;
    const cashPart =
      costEur != null && costEur > 0
        ? ` + €${costEur.toFixed(2)}`
        : t?.senderEur
          ? ` + €${t.senderEur.toFixed(2)}`
          : t?.receiverEur
            ? ` + €${t.receiverEur.toFixed(2)}`
            : '';
    const badge = sentCount > 0 ? `Scambio (${sentCount} carte${cashPart})` : `Scambio${cashPart}`;
    const parts = [
      sentCount ? `Cedute: ${t!.senderCards.join(', ')}` : null,
      recvCount ? `Ricevute: ${t!.receiverCards.join(', ')}` : null,
      counterparty ? `Con: ${counterparty}` : null,
      acceptedAt ? new Date(acceptedAt).toLocaleDateString('it-IT') : null,
    ].filter(Boolean);
    return {
      badge,
      detail: parts.join(' · ') || 'Scambio carte',
      kind: 'trade',
      costEur,
      isTrade: true,
      counterparty,
      acceptedAt,
      historyCount: history.length,
    };
  }

  const methodLabel =
    kind === 'auction'
      ? 'Asta'
      : kind === 'direct_purchase'
        ? 'Acquisto'
        : entry.dealType || entry.transferType || 'Altro';

  const priceLabel =
    costEur != null && costEur > 0
      ? `€${costEur.toFixed(2)}`
      : costUsd != null && costUsd > 0
        ? `$${costUsd.toFixed(2)}`
        : null;

  const badge = priceLabel ? `${methodLabel} · ${priceLabel}` : methodLabel;
  const detailParts = [
    priceLabel ? `Prezzo: ${priceLabel}` : null,
    counterparty ? `Da: ${counterparty}` : null,
    acceptedAt ? new Date(acceptedAt).toLocaleDateString('it-IT') : null,
  ].filter(Boolean);

  return {
    badge,
    detail: detailParts.join(' · ') || methodLabel,
    kind,
    costEur,
    isTrade: false,
    counterparty,
    acceptedAt,
    historyCount: history.length,
  };
}
