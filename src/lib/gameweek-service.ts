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
  number: number | null;
  name: string;
  status: GameWeekStatus;
  startDate: string;
  endDate: string;
  fixtures: Fixture[];
}

const STORAGE_KEY = 'sorarepilot_official_gameweeks';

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

export const getCurrentGameWeek = (): GameWeek | null => {
  const gws = getLocalGameWeeks();
  if (!Array.isArray(gws) || gws.length === 0) return null;
  return gws.find((gw) => gw.status === 'OPEN') || gws[0] || null;
};