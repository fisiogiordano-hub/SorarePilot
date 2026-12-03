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

export async function fetchCardsAcquisitionBySlugs(
  apiBaseUrl: string,
  slugs: string[],
  options?: { token?: string | null; userSlug?: string | null; batchSize?: number }
): Promise<Record<string, CardAcquisitionSummary>> {
  const uniqueSlugs = Array.from(
    new Set(
      (Array.isArray(slugs) ? slugs : [])
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean)
    )
  );
  if (uniqueSlugs.length === 0) return {};

  const batchSize = Math.max(1, Math.min(25, options?.batchSize ?? 15));
  const base = String(apiBaseUrl || '').replace(/\/+$/, '');
  const result: Record<string, CardAcquisitionSummary> = {};

  for (let i = 0; i < uniqueSlugs.length; i += batchSize) {
    const batch = uniqueSlugs.slice(i, i + batchSize);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (options?.token) {
      headers['Authorization'] = `Bearer ${options.token}`;
    }

    const resp = await fetch(`${base}/api/cards-acquisition`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        slugs: batch,
        userSlug: options?.userSlug || undefined,
        token: options?.token || undefined
      })
    });

    if (!resp.ok) continue;
    const json = await resp.json().catch(() => null);
    if (json?.acquisitions && typeof json.acquisitions === 'object') {
      Object.assign(result, json.acquisitions);
    }
  }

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
    tradeSummary = `Scambio (${entry?.dealStatus || 'N/D'}): lato A [${sentCardsLabel}${sentCash}] ↔ lato B [${recvCardsLabel}${recvCash}]`;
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
