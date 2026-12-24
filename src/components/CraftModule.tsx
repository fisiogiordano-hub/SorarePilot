import React, { useMemo, useState } from 'react';

export interface CraftModuleProps {
  cards?: any[];
  audioActive?: boolean;
  notifications?: any[];
  onClearNotifications?: () => void;
  currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
  translations?: Record<string, Record<string, string>>;
  CapsuleIcon?: React.ComponentType<{ className?: string }>;
}

type CardStatus = 'CANDIDATE' | 'EXCLUDED' | 'CONFIRMED';

interface CraftPoolCard {
  id: string;
  name: string;
  rarity?: string;
  nationality?: string;
  league?: string;
  position?: string;
  bestFive?: string;
  priceEur?: number;
  imageUrl?: string;
  rawText?: string;
}

const LEAGUE_PRESETS = ['ALL', 'EPL', 'LALIGA', 'SERIEA', 'BUNDESLIGA', 'LIGUE1', 'OTHER'];
const FAN_LAYOUT = [
  { angle: -34, x: -252, y: 54,  z: 10, scale: 0.92 },
  { angle: -25, x: -192, y: 34,  z: 12, scale: 0.94 },
  { angle: -17, x: -132, y: 19,  z: 14, scale: 0.96 },
  { angle: -8,  x: -68,  y: 8,   z: 16, scale: 0.98 },
  { angle: 0,   x: 0,    y: -14, z: 32, scale: 1.04 },
  { angle: 8,   x: 68,   y: 8,   z: 16, scale: 0.98 },
  { angle: 17,  x: 132,  y: 19,  z: 14, scale: 0.96 },
  { angle: 25,  x: 192,  y: 34,  z: 12, scale: 0.94 },
  { angle: 34,  x: 252,  y: 54,  z: 10, scale: 0.92 },
];

export const CraftModule: React.FC<CraftModuleProps> = ({
  cards = [],
  currentLang = 'IT',
  translations,
  CapsuleIcon,
}) => {
  const t = (key: string) =>
    translations?.[currentLang]?.[key] || translations?.['IT']?.[key] || key;

  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState('');
  const [importError, setImportError] = useState('');
  const [scarcity, setScarcity] = useState('LIMITED');
  const [leagueFilter, setLeagueFilter] = useState('ALL');
  const [poolCards, setPoolCards] = useState<CraftPoolCard[]>([]);
  const [cardStatuses, setCardStatuses] = useState<Record<string, CardStatus>>({});
  const [focusedIdx, setFocusedIdx] = useState(4);
  const [hasImportedCraft, setHasImportedCraft] = useState(false);
  const [showRules, setShowRules] = useState(false);

  const [clueNationality, setClueNationality] = useState('');
  const [clueLeague, setClueLeague] = useState('');
  const [cluePosition, setCluePosition] = useState('');
  const [clueBestFive, setClueBestFive] = useState('');
  const [extraClue, setExtraClue] = useState('');

  const [showManualImport, setShowManualImport] = useState(false);
  const [manualText, setManualText] = useState('');

  const norm = (v: any) => String(v ?? '').toLowerCase().trim();

  const rosterIndex = useMemo(() => {
    const byKey = new Map<string, any>();
    for (const c of Array.isArray(cards) ? cards : []) {
      const nameKey = norm(c?.name || c?.playerName || c?.player?.displayName || '');
      const slugKey = norm(c?.playerSlug || c?.player?.slug || c?.slug || '');
      if (nameKey && !byKey.has(nameKey)) byKey.set(nameKey, c);
      if (slugKey && !byKey.has(slugKey)) byKey.set(slugKey, c);
    }
    return byKey;
  }, [cards]);

  const applyImportedCraft = (craft: any) => {
    const rawPool = Array.isArray(craft?.poolCards) ? craft.poolCards : [];
    const normalizedPool: CraftPoolCard[] = rawPool.slice(0, 10).map((item: any, idx: number) => {
      const name = String(item?.name || item?.playerName || `Carta ${idx + 1}`).trim();
      const matched = rosterIndex.get(norm(item?.slug || item?.playerSlug || name));
      return {
        id: String(item?.id || item?.href || `craft_${idx + 1}`),
        name,
        rarity: String(item?.rarity || craft?.scarcity || matched?.rarity || 'LIMITED').toUpperCase(),
        nationality: String(item?.nationality || matched?.nationality || matched?.country || '').trim(),
        league: String(item?.league || matched?.league || matched?.competition || '').trim(),
        position: String(item?.position || matched?.position || '').trim(),
        bestFive: String(item?.bestFive || matched?.bestFive || '').trim(),
        priceEur: Number(item?.priceEur ?? matched?.priceEur ?? 0) || 0,
        imageUrl: String(item?.imageUrl || matched?.imageUrl || ''),
        rawText: String(item?.rawText || ''),
      };
    });

    setPoolCards(normalizedPool);
    setHasImportedCraft(normalizedPool.length > 0);
    if (craft?.scarcity) setScarcity(String(craft.scarcity).toUpperCase());

    const clues = craft?.clues || {};
    if (clues.nationality) setClueNationality(String(clues.nationality));
    if (clues.league) setClueLeague(String(clues.league));
    if (clues.position) setCluePosition(String(clues.position));
    if (clues.bestFive) setClueBestFive(String(clues.bestFive));

    const nextStatuses: Record<string, CardStatus> = {};
    normalizedPool.forEach((c) => {
      nextStatuses[c.id] = 'CANDIDATE';
    });
    setCardStatuses(nextStatuses);
  };

  const handleImportCraft = () => {
    setImporting(true);
    setImportError('');
    setImportStatus('Sincronizzazione pool Essence...');

    const requestId = `craft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    let settled = false;

    const onMessage = (ev: MessageEvent) => {
      if (ev.source !== window || !ev.data) return;
      const d = ev.data;
      if (
        d.source !== 'sorarepilot-ext' ||
        d.type !== 'SORAREPILOT_EXT_ACK' ||
        d.requestId !== requestId
      ) {
        return;
      }
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      setImporting(false);

      const resp = d.response;
      if (!resp || resp.ok === false) {
        setImportError(
          resp?.error || "Nessun pool Essence rilevato. Usa l'import manuale o ricarica l'estensione."
        );
        setImportStatus('');
        return;
      }

      const craft = resp.craft || resp;
      applyImportedCraft(craft);
      const count = Array.isArray(craft?.poolCards) ? craft.poolCards.length : 0;
      setImportStatus(
        count > 0
          ? `Pool importato: ${count} carte.`
          : "Connessione OK, 0 carte nel DOM: puoi usare l'import manuale."
      );
    };

    window.addEventListener('message', onMessage);
    window.postMessage(
      {
        source: 'sorarepilot-app',
        type: 'SORAREPILOT_EXT_COMMAND',
        requestId,
        payload: { type: 'IMPORT_CRAFT_NOW' },
      },
      '*'
    );

    window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      setImporting(false);
      setImportStatus('');
      setImportError('Timeout estensione (8s). Puoi caricare il pool manualmente.');
    }, 8000);
  };

  const handleManualApply = () => {
    setImportError('');
    const trimmed = manualText.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed);
      applyImportedCraft(Array.isArray(parsed) ? { poolCards: parsed } : parsed);
      setImportStatus('Pool caricato da JSON.');
      setShowManualImport(false);
    } catch {
      const names = trimmed
        .split(/\r?\n|,/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10)
        .map((name, idx) => ({ id: `manual_${idx + 1}`, name }));
      applyImportedCraft({ poolCards: names });
      setImportStatus(`Caricate ${names.length} carte.`);
      setShowManualImport(false);
    }
  };

  const displaySlots = useMemo(() => {
    return Array.from({ length: 9 }, (_, idx) => {
      const real = poolCards[idx];
      const id = real?.id || `slot_${idx + 1}`;
      return {
        slotIndex: idx,
        id,
        name: real?.name || '',
        rarity: real?.rarity || scarcity,
        nationality: real?.nationality || '',
        league: real?.league || '',
        position: real?.position || '',
        bestFive: real?.bestFive || '',
        priceEur: real?.priceEur || 0,
        rawText: real?.rawText || '',
        isPlaceholder: !real,
        status: (cardStatuses[id] || 'CANDIDATE') as CardStatus,
      };
    });
  }, [poolCards, cardStatuses, scarcity]);

  const cycleCardStatus = (id: string, idx: number) => {
    if (!hasImportedCraft) return;
    setFocusedIdx(idx);
    setCardStatuses((prev) => {
      const cur: CardStatus = prev[id] || 'CANDIDATE';
      const next: CardStatus =
        cur === 'CANDIDATE' ? 'CONFIRMED' : cur === 'CONFIRMED' ? 'EXCLUDED' : 'CANDIDATE';
      return { ...prev, [id]: next };
    });
  };

  const solver = useMemo(() => {
    const cNat = norm(clueNationality);
    const cLeague = norm(clueLeague || (leagueFilter !== 'ALL' ? leagueFilter : ''));
    const cPos = norm(cluePosition);
    const cBest = norm(clueBestFive);
    const cExtra = norm(extraClue);

    const activeCluesCount = [cNat, cLeague, cPos, cBest, cExtra].filter(Boolean).length;

    const scored = displaySlots.map((slot) => {
      const hay = [slot.name, slot.nationality, slot.league, slot.position, slot.bestFive, slot.rawText]
        .map(norm)
        .join(' | ');

      let matches = 0;
      let checks = 0;
      const checkClue = (val: string) => {
        if (!val) return;
        checks += 1;
        if (hay.includes(val)) matches += 1;
      };

      checkClue(cNat);
      checkClue(cLeague);
      checkClue(cPos);
      checkClue(cBest);
      checkClue(cExtra);

      const compatible = slot.status !== 'EXCLUDED' && (checks === 0 || matches === checks);
      const score =
        slot.status === 'EXCLUDED'
          ? -100
          : (slot.status === 'CONFIRMED' ? 100 : 0) + matches * 25 - (checks - matches) * 15;

      return { slot, matches, checks, compatible, score };
    });

    const compatibleCount = scored.filter((x) => x.compatible).length;
    const ranked = [...scored]
      .filter((x) => x.slot.status !== 'EXCLUDED' && !x.slot.isPlaceholder)
      .sort((a, b) => b.score - a.score);

    const clueBuckets = [
      { label: 'Nazionalità', value: clueNationality, count: cNat ? scored.filter((x) => norm(x.slot.nationality).includes(cNat)).length : 0 },
      { label: 'Lega', value: clueLeague || leagueFilter, count: cLeague ? scored.filter((x) => norm(x.slot.league).includes(cLeague)).length : 0 },
      { label: 'Posizione', value: cluePosition, count: cPos ? scored.filter((x) => norm(x.slot.position).includes(cPos)).length : 0 },
      { label: 'Best 5', value: clueBestFive, count: cBest ? scored.filter((x) => norm(x.slot.bestFive).includes(cBest)).length : 0 },
      { label: 'Extra', value: extraClue, count: cExtra ? compatibleCount : 0 },
    ];

    let nextClueSuggestion =
      'Importa il pool o inserisci Nazionalità, Lega e Best Five per restringere il ventaglio.';
    if (poolCards.length > 0) {
      if (!cNat) nextClueSuggestion = 'Suggerimento: aggiungi la Nazionalità per separare subito i blocchi.';
      else if (!cLeague) nextClueSuggestion = 'Suggerimento: incrocia con la Lega/Competizione.';
      else if (!cBest) nextClueSuggestion = 'Suggerimento: verifica il vincolo Best Five / fascia.';
      else nextClueSuggestion = `${compatibleCount} carte ancora compatibili con gli indizi attivi.`;
    }

    return { scored, compatibleCount, ranked, activeCluesCount, clueBuckets, nextClueSuggestion };
  }, [displaySlots, poolCards.length, clueNationality, clueLeague, leagueFilter, cluePosition, clueBestFive, extraClue]);

  return (
    <div className="space-y-5 w-full text-white">
      <div className="relative overflow-hidden rounded-3xl border border-amber-500/20 bg-[radial-gradient(ellipse_at_50%_72%,rgba(218,154,20,0.24)_0%,rgba(21,19,16,0.96)_52%,#09090b_100%)] p-5 sm:p-7 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center">
              {CapsuleIcon ? <CapsuleIcon className="h-5 w-5" /> : <span className="text-amber-300 font-black">E</span>}
            </div>
            <div>
              <h2 className="text-lg font-black tracking-tight">
                {t('craftingManager') || 'Essence Craft Solver'}
              </h2>
              <p className="text-[11px] text-amber-200/70">
                Ventaglio Essence · deduzione locale senza dati account
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={scarcity}
              onChange={(e) => setScarcity(e.target.value)}
              className="bg-black/55 border border-amber-500/30 rounded-xl px-3 py-1.5 text-xs font-bold text-amber-200"
            >
              <option value="LIMITED">LIMITED</option>
              <option value="RARE">RARE</option>
              <option value="SUPER_RARE">SUPER_RARE</option>
            </select>
            <button
              type="button"
              onClick={() => setShowRules((v) => !v)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-black/55 border border-white/15 text-zinc-200 hover:bg-white/10"
            >
              ? Regole
            </button>
          </div>
        </div>

        <div className="flex items-center justify-center gap-1.5 sm:gap-2 flex-wrap mb-4">
          {LEAGUE_PRESETS.map((lg) => {
            const active = leagueFilter === lg;
            return (
              <button
                key={lg}
                type="button"
                onClick={() => setLeagueFilter(lg)}
                className={`px-2.5 py-1 rounded-full text-[10px] font-black tracking-wider border transition ${
                  active
                    ? 'bg-amber-400/20 border-amber-300 text-amber-200'
                    : 'bg-black/45 border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                {lg === 'ALL' ? 'TUTTE' : lg}
              </button>
            );
          })}
        </div>

        {showRules && (
          <div className="mb-4 rounded-2xl bg-black/65 border border-amber-400/25 p-3.5 text-xs text-zinc-300">
            Clicca su una carta del ventaglio per ruotare lo stato: <strong>CANDIDATA</strong> →{' '}
            <strong>CONFERMATA</strong> → <strong>ESCLUSA</strong>. Usa <strong>IMPORT CRAFT</strong> per
            caricare il pool attivo senza salvare dati personali dell&apos;account.
          </div>
        )}

        <div className="relative h-[310px] sm:h-[355px] flex items-end justify-center select-none overflow-hidden">
          {solver.scored.map(({ slot, compatible }) => {
            const isCenter = slot.slotIndex === focusedIdx;
            const layout = FAN_LAYOUT[slot.slotIndex] ?? { angle: 0, x: 0, y: 0, z: 10, scale: 1 };
            const isHero = slot.slotIndex === 4 || isCenter;
            const gradId = `essence_grad_${slot.slotIndex}`;
            const clipId = `essence_clip_${slot.slotIndex}`;

            const strokeColor =
              slot.status === 'CONFIRMED'
                ? 'rgba(52,211,153,0.9)'
                : isCenter
                  ? 'rgba(251,191,36,0.92)'
                  : slot.slotIndex === 4
                    ? 'rgba(245,158,11,0.65)'
                    : 'rgba(255,255,255,0.12)';

            const stopColor =
              slot.status === 'CONFIRMED'
                ? '#10b981'
                : isHero || compatible
                  ? '#eab308'
                  : '#27272a';

            return (
              <button
                key={slot.id}
                type="button"
                title={slot.name ? `${slot.name} (${slot.status})` : `Carta #${slot.slotIndex + 1} (${slot.status})`}
                disabled={!hasImportedCraft}
                aria-disabled={!hasImportedCraft}
                onClick={() => cycleCardStatus(slot.id, slot.slotIndex)}
                style={{
                  transform: `translateX(${layout.x}px) translateY(${isCenter ? layout.y - 8 : layout.y}px) rotate(${layout.angle}deg) scale(${layout.scale})`,
                  zIndex: isCenter ? 35 : layout.z,
                }}
                className={`absolute bottom-3 w-[124px] sm:w-[156px] h-[204px] sm:h-[256px] rounded-[18px] transition-all duration-200 overflow-hidden bg-transparent ${!hasImportedCraft ? 'cursor-default pointer-events-none' : 'cursor-pointer'} ${
                  slot.status === 'EXCLUDED'
                    ? 'opacity-20 grayscale'
                    : isCenter
                      ? 'drop-shadow-[0_0_28px_rgba(245,158,11,0.42)]'
                      : slot.status === 'CONFIRMED'
                        ? 'drop-shadow-[0_0_24px_rgba(16,185,129,0.45)]'
                        : 'drop-shadow-[0_10px_22px_rgba(0,0,0,0.75)]'
                }`}
              >
                <svg viewBox="0 0 180 296" className="w-full h-full block" aria-hidden="true">
                  <defs>
                    <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor="#121215" stopOpacity="0.96" />
                      <stop offset="56%" stopColor="#171511" stopOpacity="0.98" />
                      <stop offset="100%" stopColor={stopColor} stopOpacity={isHero || slot.status === 'CONFIRMED' ? '0.46' : '0.14'} />
                    </linearGradient>
                    <clipPath id={clipId}>
                      <rect x="4" y="4" width="172" height="288" rx="18" />
                    </clipPath>
                  </defs>

                  <g clipPath={`url(#${clipId})`}>
                    <rect x="4" y="4" width="172" height="288" fill={`url(#${gradId})`} />

                    {/* Sagoma profilo giocatore in controluce */}
                    <path
                      d="M90 66 C113 66 128 84 128 110 C128 126 122 139 114 147 C139 156 156 177 162 214 L168 296 L12 296 L18 214 C24 177 41 156 66 147 C58 139 52 126 52 110 C52 84 67 66 90 66 Z"
                      fill={
                        slot.status === 'CONFIRMED'
                          ? 'rgba(6,78,59,0.78)'
                          : isHero || compatible
                            ? 'rgba(18,15,10,0.86)'
                            : 'rgba(9,9,11,0.88)'
                      }
                    />

                    {/* Punto interrogativo centrale */}
                    <text
                      x="90"
                      y="174"
                      textAnchor="middle"
                      fontSize="74"
                      fontWeight="900"
                      fontFamily="system-ui, -apple-system, sans-serif"
                      fill={
                        slot.status === 'CONFIRMED'
                          ? 'rgba(110,231,183,0.42)'
                          : isHero || compatible
                            ? 'rgba(245,158,11,0.34)'
                            : 'rgba(255,255,255,0.12)'
                      }
                    >
                      ?
                    </text>
                  </g>

                  <rect
                    x="4"
                    y="4"
                    width="172"
                    height="288"
                    rx="18"
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={isCenter || slot.status === 'CONFIRMED' ? '2.2' : '1.4'}
                  />
                </svg>
              </button>
            );
          })}
        </div>

        <div className="mt-2 flex justify-center">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-950/70 border border-emerald-500/35 text-xs font-bold text-emerald-300">
            <span>Essence</span>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-4 bg-black/60 border border-white/10 rounded-2xl px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="text-xs font-black text-amber-300">{poolCards.length}/10</span>
            <span className="text-[11px] text-zinc-400">Compatibili: {solver.compatibleCount}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleImportCraft}
              disabled={importing}
              className="px-5 py-2 rounded-xl text-xs font-black bg-amber-400 text-black hover:bg-amber-300 disabled:opacity-50 transition"
            >
              {importing ? 'IMPORTAZIONE...' : 'IMPORT CRAFT'}
            </button>
            <button
              type="button"
              onClick={() => setShowManualImport((v) => !v)}
              className="px-3 py-2 rounded-xl text-xs font-bold bg-zinc-900 border border-white/15 text-zinc-200 hover:bg-zinc-800"
            >
              Manuale
            </button>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {solver.clueBuckets.map((b) => (
              <span
                key={b.label}
                className="px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-[10px] font-bold text-zinc-200"
                title={b.label}
              >
                {b.label.slice(0, 3).toUpperCase()} {b.value ? b.count : '—'}
              </span>
            ))}
          </div>
        </div>
      </div>

      {(importStatus || importError) && (
        <div
          className={`px-4 py-2.5 rounded-2xl border text-xs font-semibold ${
            importError
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
          }`}
        >
          {importError || importStatus}
        </div>
      )}

      {showManualImport && (
        <div className="bg-[#16161a] border border-[#2a2a32] p-4 rounded-2xl space-y-3">
          <div className="text-xs text-zinc-300 font-semibold">
            Incolla JSON (`poolCards`, `clues`) o fino a 10 nomi:
          </div>
          <textarea
            rows={4}
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            className="w-full bg-[#0e0e12] border border-[#2a2a32] rounded-xl p-3 text-xs text-white"
          />
          <button
            type="button"
            onClick={handleManualApply}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-400 text-black"
          >
            Applica al ventaglio
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-[#16161a] border border-[#2a2a32] p-4 rounded-2xl space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-zinc-300">
            Indizi attivi ({solver.activeCluesCount})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <input
              value={clueNationality}
              onChange={(e) => setClueNationality(e.target.value)}
              placeholder="Nazionalità"
              className="bg-[#0e0e12] border border-[#2a2a32] rounded-xl px-3 py-2 text-xs text-white"
            />
            <input
              value={clueLeague}
              onChange={(e) => setClueLeague(e.target.value)}
              placeholder="Lega"
              className="bg-[#0e0e12] border border-[#2a2a32] rounded-xl px-3 py-2 text-xs text-white"
            />
            <input
              value={cluePosition}
              onChange={(e) => setCluePosition(e.target.value)}
              placeholder="Posizione"
              className="bg-[#0e0e12] border border-[#2a2a32] rounded-xl px-3 py-2 text-xs text-white"
            />
            <input
              value={clueBestFive}
              onChange={(e) => setClueBestFive(e.target.value)}
              placeholder="Best Five"
              className="bg-[#0e0e12] border border-[#2a2a32] rounded-xl px-3 py-2 text-xs text-white"
            />
            <input
              value={extraClue}
              onChange={(e) => setExtraClue(e.target.value)}
              placeholder="Indizio extra"
              className="bg-[#0e0e12] border border-[#2a2a32] rounded-xl px-3 py-2 text-xs text-white"
            />
          </div>
          <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
            {solver.nextClueSuggestion}
          </div>
        </div>

        <div className="bg-[#16161a] border border-[#2a2a32] p-4 rounded-2xl space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-zinc-300">
            Suggerimenti nascoste
          </div>
          {solver.ranked.length === 0 ? (
            <div className="text-xs text-zinc-400 py-5 text-center">
              Importa un pool per vedere il ranking.
            </div>
          ) : (
            solver.ranked.slice(0, 5).map(({ slot, compatible }, i) => (
              <div
                key={slot.id}
                className="p-2.5 rounded-xl bg-[#0e0e12] border border-[#2a2a32] flex items-center justify-between text-xs"
              >
                <span className="font-bold truncate">
                  #{i + 1} {slot.name || `Slot ${slot.slotIndex + 1}`}
                </span>
                <span className="text-amber-300 font-semibold shrink-0">
                  {compatible ? 'Match' : 'Parziale'}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

