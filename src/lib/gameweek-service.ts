export type GameWeekStatus = 'OPEN' | 'UPCOMING' | 'PAST';

export interface Fixture {
  id: string;
  homeTeam: string;
  awayTeam: string;
  date: string;
  competition: string;
}

export interface GameWeek {
  id: string;
  slug?: string;
  number: number | null;
  name: string;
  aasmState: string;
  status: GameWeekStatus;
  startDate: string;
  endDate: string;
  fixtures: Fixture[];
}

const STORAGE_KEY = 'sorarepilot_official_gameweeks';
const GRAPHQL_ENDPOINTS = ['/api/graphql', 'https://api.sorare.com/graphql'];

const OFFICIAL_GAMEWEEKS_QUERY = `
  query OfficialFootballGameWeeks {
    so5 {
      so5Fixtures(first: 10) {
        nodes {
          id
          slug
          gameWeek
          displayName
          aasmState
          startDate
          endDate
          cutOffDate
        }
      }
    }
  }
`;

const FIXTURE_GAMES_QUERY = `
  query FixtureGames($slug: String!) {
    so5 {
      so5Fixture(slug: $slug, sport: FOOTBALL) {
        slug
        games {
          id
          date
          competition {
            displayName
          }
          homeTeam {
            __typename
            ... on Club {
              name
            }
            ... on NationalTeam {
              name
            }
          }
          awayTeam {
            __typename
            ... on Club {
              name
            }
            ... on NationalTeam {
              name
            }
          }
        }
      }
    }
  }
`;

export const getLocalGameWeeks = (): GameWeek[] => {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    if (!data) return [];
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Errore nel parsing delle GameWeeks ufficiali in cache', e);
    return [];
  }
};

export const saveLocalGameWeeks = (gameWeeks: GameWeek[]): void => {
  try {
    if (Array.isArray(gameWeeks) && gameWeeks.length > 0) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(gameWeeks));
    }
  } catch (e) {
    console.error('Errore nel salvataggio delle GameWeeks ufficiali', e);
  }
};

const extractOfficialGwNumber = (rawDisplayName?: string, rawSlug?: string, rawGw?: unknown): number | null => {
  const fromDisplay = String(rawDisplayName || '').match(/(?:game\s*week|gw)\s*[-_:#]?\s*(\d+)/i);
  if (fromDisplay && fromDisplay[1]) {
    const parsed = Number(fromDisplay[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  const fromSlug = String(rawSlug || '').match(/(?:game[-_]?week|gw)\s*[-_:#]?\s*(\d+)/i);
  if (fromSlug && fromSlug[1]) {
    const parsed = Number(fromSlug[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  const direct = Number(rawGw);
  if (Number.isFinite(direct) && direct > 0) return direct;
  return null;
};

const resolveGwStatus = (aasmState: string, startIso: string, endIso: string): GameWeekStatus => {
  const normalized = (aasmState || '').toLowerCase();
  if (normalized === 'opened' || normalized === 'started' || normalized === 'live') {
    return 'OPEN';
  }
  if (normalized === 'closed' || normalized === 'ended' || normalized === 'past') {
    return 'PAST';
  }

  const now = Date.now();
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isNaN(start) && !Number.isNaN(end)) {
    if (now >= start && now <= end) return 'OPEN';
    if (now > end) return 'PAST';
  }
  return 'UPCOMING';
};

const filterRelevantOfficialGameWeeks = (list: GameWeek[]): GameWeek[] => {
  const now = Date.now();
  const activeOrUpcoming = list.filter((gw) => {
    const end = Date.parse(gw.endDate);
    if (gw.status === 'OPEN') return true;
    if (!Number.isNaN(end) && end >= now) return true;
    return gw.status === 'UPCOMING';
  });

  const pool = activeOrUpcoming.length > 0 ? activeOrUpcoming : list.slice(0, 5);
  return pool.slice(0, 5);
};

export const fetchOfficialGameWeeksFromGraphQL = async (apiKey?: string): Promise<GameWeek[]> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'SorarePilot/1.0',
  };
  if (apiKey && apiKey.trim() !== '') {
    headers['API-KEY'] = apiKey.trim();
  }

  const existingBySlug = new Map<string, Fixture[]>();
  for (const gw of getLocalGameWeeks()) {
    if (gw.slug && Array.isArray(gw.fixtures) && gw.fixtures.length > 0) {
      existingBySlug.set(gw.slug, gw.fixtures);
    }
  }

  for (const endpoint of GRAPHQL_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ query: OFFICIAL_GAMEWEEKS_QUERY }),
      });
      if (!response.ok) continue;

      const json = await response.json();
      if (json?.errors?.length) continue;

      const rawNodes = json?.data?.so5?.so5Fixtures?.nodes;
      if (!Array.isArray(rawNodes) || rawNodes.length === 0) continue;

      const mapped: GameWeek[] = rawNodes.map((node: any, idx: number) => {
        const slug = node?.slug ? String(node.slug) : undefined;
        const displayName = node?.displayName ? String(node.displayName) : '';
        const gwNum = extractOfficialGwNumber(displayName, slug, node?.gameWeek);
        const startDate = node?.startDate || node?.cutOffDate || node?.endDate || new Date().toISOString();
        const endDate = node?.endDate || startDate;
        const aasmState = String(node?.aasmState || '');
        const status = resolveGwStatus(aasmState, startDate, endDate);

        return {
          id: String(node?.id || slug || `gw-${gwNum ?? idx + 1}`),
          slug,
          number: gwNum,
          name: displayName || (gwNum ? `Game Week ${gwNum}` : `Fixture ${idx + 1}`),
          aasmState,
          status,
          startDate,
          endDate,
          fixtures: slug ? existingBySlug.get(slug) ?? [] : [],
        };
      });

      mapped.sort((a, b) => {
        if (a.number !== null && b.number !== null) return a.number - b.number;
        const dateDiff = Date.parse(a.startDate) - Date.parse(b.startDate);
        return Number.isNaN(dateDiff) ? 0 : dateDiff;
      });

      const relevant = filterRelevantOfficialGameWeeks(mapped);
      saveLocalGameWeeks(relevant);
      return relevant;
    } catch {
      // Prova l'endpoint successivo
    }
  }

  return getLocalGameWeeks();
};

export const fetchFixtureGamesFromGraphQL = async (
  slug: string,
  apiKey?: string
): Promise<Fixture[]> => {
  const cleanSlug = (slug || '').trim();
  if (!cleanSlug) return [];

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'SorarePilot/1.0',
  };
  if (apiKey && apiKey.trim() !== '') {
    headers['API-KEY'] = apiKey.trim();
  }

  for (const endpoint of GRAPHQL_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          query: FIXTURE_GAMES_QUERY,
          variables: { slug: cleanSlug },
        }),
      });
      if (!response.ok) continue;

      const json = await response.json();
      if (json?.errors?.length) continue;

      const rawGames = json?.data?.so5?.so5Fixture?.games;
      if (!Array.isArray(rawGames)) continue;

      const fixtures: Fixture[] = rawGames.map((g: any, gIdx: number) => ({
        id: String(g?.id || `${cleanSlug}-game-${gIdx}`),
        homeTeam: g?.homeTeam?.name || 'Squadra Casa',
        awayTeam: g?.awayTeam?.name || 'Squadra Trasferta',
        date: g?.date || new Date().toISOString(),
        competition: g?.competition?.displayName || 'Competizione',
      }));

      const cached = getLocalGameWeeks();
      if (cached.length > 0) {
        const updated = cached.map((gw) =>
          gw.slug === cleanSlug ? { ...gw, fixtures } : gw
        );
        saveLocalGameWeeks(updated);
      }

      return fixtures;
    } catch {
      // Prova l'endpoint successivo
    }
  }

  const cachedGw = getLocalGameWeeks().find((gw) => gw.slug === cleanSlug);
  return cachedGw?.fixtures ?? [];
};

export const resolveLiveGameWeek = (list: GameWeek[] | null | undefined): GameWeek | null => {
  if (!Array.isArray(list) || list.length === 0) return null;
  const nowTs = Date.now();
  const isExplicitLive = (gw: GameWeek) => {
    const st = String(gw?.status || '').toUpperCase();
    const aasm = String(gw?.aasmState || '').toLowerCase();
    return st === 'OPEN' || aasm === 'started' || aasm === 'opened' || aasm === 'live';
  };
  const rankByTime = (gw: GameWeek) => {
    const startTs = Date.parse(gw?.startDate || '');
    const endTs = Date.parse(gw?.endDate || '');
    const hasStart = !Number.isNaN(startTs);
    const hasEnd = !Number.isNaN(endTs);
    const inWindow = hasStart && hasEnd && nowTs >= startTs && nowTs <= endTs ? 1 : 0;
    const dist = hasStart && hasEnd
      ? (nowTs < startTs ? startTs - nowTs : (nowTs > endTs ? nowTs - endTs : 0))
      : (hasStart ? Math.abs(nowTs - startTs) : Number.MAX_SAFE_INTEGER);
    const num = Number(gw?.number) || 0;
    return { inWindow, dist, num };
  };

  const candidates = list.filter(isExplicitLive);
  const pool = candidates.length > 0 ? candidates : list;
  const sorted = [...pool].sort((a, b) => {
    const ra = rankByTime(a);
    const rb = rankByTime(b);
    if (rb.inWindow !== ra.inWindow) return rb.inWindow - ra.inWindow;
    if (ra.dist !== rb.dist) return ra.dist - rb.dist;
    return (ra.num || 999999) - (rb.num || 999999);
  });
  return sorted[0] || null;
};

export const getCurrentGameWeek = (): GameWeek | null => {
  const gws = getLocalGameWeeks();
  return resolveLiveGameWeek(gws);
};
