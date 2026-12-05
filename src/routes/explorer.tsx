import { createFileRoute } from '@tanstack/react-router';
import { useState, useEffect } from 'react';
import {
  fetchPublicCompetitions,
  fetchPublicPlayer,
  fetchPublicMarketOffers,
  runSorareGraphQL,
  PUBLIC_QUERIES,
} from '../lib/sorare-public-graphql';
import { Database, Search, Trophy, ShoppingBag, Code2 } from 'lucide-react';

function SorarePublicExplorerPage() {
  const [apiKey, setApiKey] = useState('');
  const [fixtures, setFixtures] = useState<any[]>([]);
  const [loadingFixtures, setLoadingFixtures] = useState(false);

  const [playerSlug, setPlayerSlug] = useState('kylian-mbappe-lottin');
  const [playerData, setPlayerData] = useState<any>(null);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [loadingPlayer, setLoadingPlayer] = useState(false);

  const [offers, setOffers] = useState<any[]>([]);
  const [offersError, setOffersError] = useState<string | null>(null);
  const [loadingOffers, setLoadingOffers] = useState(false);

  const [customQuery, setCustomQuery] = useState(PUBLIC_QUERIES.competitionsAndLeaderboards.trim());
  const [customVariables, setCustomVariables] = useState('{}');
  const [rawOutput, setRawOutput] = useState<string>('');
  const [runningCustom, setRunningCustom] = useState(false);

  const loadCompetitions = async () => {
    setLoadingFixtures(true);
    try {
      const res = await fetchPublicCompetitions(apiKey);
      const nodes = res.data?.football?.so5Fixtures?.nodes || [];
      setFixtures(nodes);
      setRawOutput(JSON.stringify(res.raw, null, 2));
    } finally {
      setLoadingFixtures(false);
    }
  };

  const handleSearchPlayer = async () => {
    if (!playerSlug.trim()) return;
    setLoadingPlayer(true);
    setPlayerError(null);
    try {
      const res = await fetchPublicPlayer(playerSlug, apiKey);
      if (res.errors?.length) {
        setPlayerError(res.errors.map((e) => e.message).join(' | '));
      }
      setPlayerData(res.data?.football?.player || null);
      setRawOutput(JSON.stringify(res.raw, null, 2));
    } finally {
      setLoadingPlayer(false);
    }
  };

  const handleLoadOffers = async () => {
    setLoadingOffers(true);
    setOffersError(null);
    try {
      const res = await fetchPublicMarketOffers(20, apiKey);
      if (res.errors?.length) {
        setOffersError(res.errors.map((e) => e.message).join(' | '));
      }
      const list = res.data?.tokens?.liveSingleSaleOffers?.nodes || [];
      setOffers(list);
      setRawOutput(JSON.stringify(res.raw, null, 2));
    } finally {
      setLoadingOffers(false);
    }
  };

  const handleRunCustomQuery = async () => {
    setRunningCustom(true);
    try {
      let parsedVars: Record<string, any> = {};
      try {
        parsedVars = customVariables.trim() ? JSON.parse(customVariables) : {};
      } catch {
        setRawOutput('Errore JSON nel campo Variables');
        return;
      }
      const res = await runSorareGraphQL(customQuery, parsedVars, { apiKey });
      setRawOutput(JSON.stringify(res.raw, null, 2));
    } finally {
      setRunningCustom(false);
    }
  };

  useEffect(() => {
    void loadCompetitions();
  }, []);

  return (
    <div className="space-y-8 text-foreground">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="label-mono">GRAPHQL PUBBLICO SORARE</div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
            Esploratore Dati Sorare
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Competizioni SO5, schede giocatori, mercato e query GraphQL dirette tramite /api/graphql.
          </p>
        </div>

        <div className="w-full sm:w-72">
          <label className="text-[11px] font-mono uppercase text-muted-foreground block mb-1">
            API Key Sorare (Opzionale)
          </label>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="Opzionale per rate limit più alti"
            className="w-full rounded-xl border border-border bg-card px-3 py-2 text-xs outline-none focus:border-primary"
          />
        </div>
      </div>

      <section className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="size-4 text-primary" />
            <h2 className="font-semibold text-base">Competizioni & Tornei SO5</h2>
          </div>
          <button
            type="button"
            onClick={() => void loadCompetitions()}
            disabled={loadingFixtures}
            className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-mono hover:bg-accent cursor-pointer"
          >
            {loadingFixtures ? 'Caricamento...' : 'Aggiorna'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {fixtures.map((fx) => (
            <div key={fx.slug} className="rounded-lg border border-border bg-background/60 p-4 space-y-2">
              <div className="flex items-center justify-between font-mono text-xs">
                <span className="font-bold text-primary">GW #{fx.gameWeek}</span>
                <span className="rounded bg-accent px-2 py-0.5 text-[10px]">{fx.aasmState}</span>
              </div>
              <div className="text-xs text-muted-foreground font-mono">
                Tornei disponibili: {(fx.so5Leaderboards?.nodes || []).length}
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1 pt-1 border-t border-border">
                {(fx.so5Leaderboards?.nodes || []).map((lb: any) => (
                  <div key={lb.slug} className="flex items-center justify-between text-xs py-0.5">
                    <span className="truncate pr-2">{lb.displayName}</span>
                    <span className="font-mono text-[10px] text-muted-foreground shrink-0">
                      {lb.rarity} · {lb.NBTeams} team
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Search className="size-4 text-primary" />
          <h2 className="font-semibold text-base">Scheda Giocatore (Infortuni, Squalifiche, Ultimi Score)</h2>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={playerSlug}
            onChange={(e) => setPlayerSlug(e.target.value)}
            placeholder="Slug giocatore (es. kylian-mbappe-lottin)"
            className="flex-1 rounded-xl border border-border bg-background px-3.5 py-2 text-xs font-mono outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={() => void handleSearchPlayer()}
            disabled={loadingPlayer}
            className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 cursor-pointer"
          >
            {loadingPlayer ? 'Ricerca...' : 'Carica Giocatore'}
          </button>
        </div>

        {playerError && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300 font-mono">
            {playerError}
          </div>
        )}

        {playerData && (
          <div className="rounded-lg border border-border bg-background/60 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
              <div>
                <span className="text-sm font-bold">{playerData.displayName}</span>
                <span className="ml-2 font-mono text-muted-foreground">
                  ({playerData.position} · {playerData.age} anni · {playerData.country?.name || 'N/D'})
                </span>
              </div>
              <span className="font-mono text-primary">
                Club: {playerData.activeClub?.name || 'Svincolato'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono">
              <div>
                <span className="text-muted-foreground block">Infortuni attivi:</span>
                <span>{(playerData.activeInjuries || []).length}</span>
              </div>
              <div>
                <span className="text-muted-foreground block">Squalifiche attive:</span>
                <span>{(playerData.activeSuspensions || []).length}</span>
              </div>
              <div>
                <span className="text-muted-foreground block">Ultime 5 apparizioni SO5:</span>
                <span>
                  {(playerData.lastFiveSo5Appearances || [])
                    .map((a: any) => a?.so5Score?.score ?? '-')
                    .join(' · ') || 'N/D'}
                </span>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingBag className="size-4 text-primary" />
            <h2 className="font-semibold text-base">Offerte Attive Mercato (Single Sale Offers)</h2>
          </div>
          <button
            type="button"
            onClick={() => void handleLoadOffers()}
            disabled={loadingOffers}
            className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-mono hover:bg-accent cursor-pointer"
          >
            {loadingOffers ? 'Caricamento...' : 'Carica Offerte'}
          </button>
        </div>

        {offersError && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300 font-mono">
            {offersError}
          </div>
        )}

        {offers.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border font-mono text-muted-foreground">
                  <th className="py-2 pr-3">Carta</th>
                  <th className="py-2 pr-3">Scarsità</th>
                  <th className="py-2 pr-3">Seriale</th>
                  <th className="py-2 pr-3">Prezzo</th>
                  <th className="py-2">Scadenza</th>
                </tr>
              </thead>
              <tbody>
                {offers.map((o: any) => (
                  <tr key={o.id} className="border-b border-border/50">
                    <td className="py-2 pr-3 font-medium">{o.anyCard?.name || o.anyCard?.slug}</td>
                    <td className="py-2 pr-3 font-mono uppercase">{o.anyCard?.rarity}</td>
                    <td className="py-2 pr-3 font-mono">#{o.anyCard?.serialNumber}</td>
                    <td className="py-2 pr-3 font-mono text-primary">
                      {o.price} {o.currency}
                    </td>
                    <td className="py-2 font-mono text-muted-foreground">
                      {o.endAt ? new Date(o.endAt).toLocaleString('it-IT') : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Code2 className="size-4 text-primary" />
            <h2 className="font-semibold text-base">Query GraphQL Libera & Risposta JSON Grezza</h2>
          </div>
          <button
            type="button"
            onClick={() => void handleRunCustomQuery()}
            disabled={runningCustom}
            className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90 cursor-pointer"
          >
            {runningCustom ? 'Esecuzione...' : 'Esegui Query'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-[11px] font-mono uppercase text-muted-foreground block">
              GraphQL Query
            </label>
            <textarea
              rows={10}
              value={customQuery}
              onChange={(e) => setCustomQuery(e.target.value)}
              className="w-full rounded-xl border border-border bg-background p-3 font-mono text-xs outline-none focus:border-primary"
            />
            <label className="text-[11px] font-mono uppercase text-muted-foreground block">
              Variables (JSON)
            </label>
            <input
              type="text"
              value={customVariables}
              onChange={(e) => setCustomVariables(e.target.value)}
              className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs outline-none focus:border-primary"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase text-muted-foreground">
              <Database className="size-3.5" />
              <span>Output JSON Sorare</span>
            </div>
            <pre className="h-[310px] overflow-auto rounded-xl border border-border bg-background p-3 font-mono text-[11px] text-muted-foreground">
              {rawOutput || 'Esegui una query per visualizzare la risposta completa di Sorare.'}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}

export const Route = createFileRoute('/explorer')({
  component: SorarePublicExplorerPage,
});