import { CraftModule as CraftModuleView } from './components/CraftModule';

const SORARE_DB_NAME = 'sorare_pilot_cards_db';
const SORARE_STORE_NAME = 'cards_store';
const SORARE_CARDS_KEY = 'synced_cards_v1';

const openSorareCardsDb = (): Promise<IDBDatabase | null> => {
 return new Promise((resolve) => {
 try {
 if (typeof indexedDB === 'undefined') return resolve(null);
 const req = indexedDB.open(SORARE_DB_NAME, 1);
 req.onupgradeneeded = () => {
 const db = req.result;
 if (!db.objectStoreNames.contains(SORARE_STORE_NAME)) {
 db.createObjectStore(SORARE_STORE_NAME);
 }
 };
 req.onsuccess = () => resolve(req.result);
 req.onerror = () => resolve(null);
 } catch {
 resolve(null);
 }
 });
};

const isFootballOnlyCard = (card: any): boolean => {
  const nonFootball = /\b(nba|basketball|basket|wnba|mlb|baseball|nfl|american[\s_-]*football|nhl|hockey|point\s*guard|shooting\s*guard|small\s*forward|power\s*forward|center)\b|\/nba\/|nba-card|basketball-card/i;
  const nbaPos = new Set(['pg', 'sg', 'sf', 'pf', 'c', 'point guard', 'shooting guard', 'small forward', 'power forward', 'center']);
  const pos = String(card?.position || card?.player?.position || '').trim().toLowerCase();
  const sportField = String(card?.sport || card?.player?.sport || card?.league?.sport || '').trim().toLowerCase();
  const text = [sportField, card?.competition, card?.league, card?.so5League?.displayName, card?.team, card?.club, card?.player?.club?.name, card?.player?.activeClub?.name, card?.slug, card?.pictureUrl, card?.imageUrl].filter(Boolean).join(' ').toLowerCase();
  if (nonFootball.test(text) || nonFootball.test(pos) || nbaPos.has(pos)) return false;
  if (sportField && !/football|soccer|calcio/.test(sportField)) return false;
  return true;
};
const isBasketballOrOtherSportCard = (c: any): boolean => {
  if (!c) return true;
  const pos = String(c?.position || c?.player?.position || '').trim().toLowerCase();
  const nbaPos = new Set(['pg', 'sg', 'sf', 'pf', 'c', 'point guard', 'shooting guard', 'small forward', 'power forward', 'center']);
  if (nbaPos.has(pos)) return true;
  const sportVal = String(c?.sport || c?.player?.sport || c?.league?.sport || '').trim().toLowerCase();
  if (sportVal && !/football|soccer|calcio/.test(sportVal)) return true;
  const blob = [
    sportVal,
    c?.competition,
    c?.league,
    c?.so5League?.displayName,
    c?.team,
    c?.club,
    c?.player?.club?.name,
    c?.player?.activeClub?.name,
    c?.slug,
    c?.pictureUrl,
    c?.imageUrl
  ].filter(Boolean).join(' ').toLowerCase();
  if (/\b(nba|basketball|basket|wnba|mlb|baseball|nfl|american[\s_-]*football|nhl|hockey|point\s*guard|shooting\s*guard|small\s*forward|power\s*forward|center)\b|\/nba\/|nba-card|basketball-card/i.test(blob)) return true;
  return false;
};

const enforceFootballOnlyCards = <T = any>(items: T[] | null | undefined): T[] => {
  if (!Array.isArray(items)) return [];
  return items.filter((item) => !isBasketballOrOtherSportCard(item));
};

const loadPersistedCards = async (): Promise<SorareCard[]> => {
 try {
 const db = await openSorareCardsDb();
 if (db) {
 const idbCards = await new Promise<SorareCard[] | null>((resolve) => {
 try {
 const tx = db.transaction(SORARE_STORE_NAME, 'readonly');
 const store = tx.objectStore(SORARE_STORE_NAME);
 const getReq = store.get(SORARE_CARDS_KEY);
  getReq.onsuccess = () => resolve(Array.isArray(getReq.result) ? getReq.result.filter(isFootballOnlyCard) : null);
 getReq.onerror = () => resolve(null);
 } catch {
 resolve(null);
 }
 });
 if (Array.isArray(idbCards) && idbCards.length > 0) return idbCards;
 }
 } catch {}

 try {
 const raw = localStorage.getItem('sorare_cards');
 if (raw) {
 const parsed = JSON.parse(raw);
 if (Array.isArray(parsed)) return parsed;
 }
 } catch {}

 return [];
};

let saveQueue: Promise<void> = Promise.resolve();

const savePersistedCards = (rawNextCards: SorareCard[]): Promise<void> => {
  const nextCards = enforceFootballOnlyCards(rawNextCards);
 saveQueue = saveQueue.then(async () => {
 let resolvedCards = nextCards;
 try {
 const db = await openSorareCardsDb();
 if (db) {
 resolvedCards = await new Promise<SorareCard[]>((resolve) => {
 try {
 const tx = db.transaction(SORARE_STORE_NAME, 'readwrite');
 const store = tx.objectStore(SORARE_STORE_NAME);
 const existingReq = store.get(SORARE_CARDS_KEY);
 let candidate = nextCards;
 existingReq.onsuccess = () => {
  candidate = nextCards;
 store.put(candidate, SORARE_CARDS_KEY);
 };
 existingReq.onerror = () => {
 store.put(nextCards, SORARE_CARDS_KEY);
 };
 tx.oncomplete = () => resolve(candidate);
 tx.onerror = () => resolve(candidate);
 } catch {
 resolve(nextCards);
 }
 });
 }
 } catch {}

 try {
 localStorage.setItem('sorare_cards', JSON.stringify(resolvedCards));
 } catch {}
 });
 return saveQueue;
};

const sortFixturesByDate = (list: any[]) => [...(list || [])].sort((a: any, b: any) => (Date.parse(a?.date || 0) || 0) - (Date.parse(b?.date || 0) || 0));
import { PilotSelect } from './components/PilotSelect';
import { playInsertCoinReady, formatInsertCoinReady } from './retroCue';
import React, {useMemo, useState, useEffect, useRef} from 'react';
import { fetchOfficialFloorPricesBySlugs, applyFloorPricesToCards } from './lib/sorare-floor-prices';
import { fetchCardsAcquisitionBySlugs, formatCardAcquisitionMeta, type CardAcquisitionSummary, type CardAcquisitionMeta } from './lib/sorare-acquisitions';

function applyAcquisitionsToCards(
  cardsList: any[],
  acquisitionsMap: Record<string, CardAcquisitionSummary>
): any[] {
  if (!Array.isArray(cardsList) || cardsList.length === 0 || !acquisitionsMap) {
    return cardsList;
  }
  return cardsList.map((card) => {
    const slug =
      typeof card?.slug === 'string' && card.slug.trim()
        ? card.slug.trim()
        : typeof card?.player?.slug === 'string'
        ? card.player.slug.trim()
        : '';
    const summary: CardAcquisitionSummary | undefined = slug ? acquisitionsMap[slug] : undefined;
    if (!summary) return card;

    const meta: CardAcquisitionMeta = formatCardAcquisitionMeta(summary);
    const rawCost = Number(summary?.latestAcquisition?.costEur);
    const hasPositiveCost = Number.isFinite(rawCost) && rawCost > 0;
    const costEur = hasPositiveCost ? Number(rawCost.toFixed(2)) : undefined;

    const existingBuy = Number(
      card?.buyPriceEur ?? card?.buyPrice ?? card?.purchasePriceEur ?? card?.purchasePrice ?? card?.boughtPriceEur ?? 0
    );
    const nextBuyPriceEur =
      Number.isFinite(existingBuy) && existingBuy > 0
        ? existingBuy
        : costEur ?? card?.buyPriceEur;

    const existingCost = Number(card?.costEur ?? 0);
    const nextCostEur =
      Number.isFinite(existingCost) && existingCost > 0
        ? existingCost
        : costEur ?? card?.costEur;

    return {
      ...card,
      ...(nextBuyPriceEur !== undefined ? { buyPriceEur: nextBuyPriceEur } : {}),
      ...(nextCostEur !== undefined ? { costEur: nextCostEur } : {}),
      acquisitionSummary: summary,
      acquisitionMeta: meta,
      acquisitionHistory: Array.isArray(summary.history) ? summary.history : [],
    };
  });
}
import { TelegramLogo, XLogo, DiscordLogo, YouTubeLogo } from "./components/SocialIcons";
import { 
 Users, 
 RefreshCw, 
 DollarSign, 
 Target, 
 Search, 
 X, 
 AlertCircle,
 CheckCircle2,
 Zap,
 ShieldCheck,
 Home as HomeIcon,
 Plane,
 Lock,
 Edit3,
 Calendar,
 LogOut,
 BookOpen,
 MessageCircle,
 HelpCircle,
 Settings,
 Volume2,
 VolumeX,
 ExternalLink,
 Globe,
 Music,
 Bell,
 Download,
 Trash2,
 ChevronDown,
 Hourglass
} from 'lucide-react';
import { getLocalGameWeeks, getCurrentGameWeek, saveLocalGameWeeks, fetchOfficialGameWeeksFromGraphQL, fetchFixtureGamesFromGraphQL, resolveLiveGameWeek } from './lib/gameweek-service';

import LineupBuilder from './LineupBuilder';
import ExtensionBar from './ExtensionBar';
import { startMissionsFlow } from './extension-client';
import { sounds } from './soundEffects';
import { markLoginSoundPending, playHomeLoginChimeOnce, playLogoutChime } from './login-chime';
import { translations } from './translations';
import './vg-transitions.css';
import { YouTubeJukebox } from './components/YouTubeJukebox';

export interface SorareCard {
 id: string;
 name: string;
 position: 'Goalkeeper' | 'Defender' | 'Midfielder' | 'Forward';
 rarity: 'SET' | 'LIMITED' | 'RARE' | 'SUPER_RARE' | 'UNIQUE' | 'COMMON';
 team: string;
 l10Average: number;
 l5Average: number;
 officialScores?: Array<{ score: number | null; scoreStatus: string | null; position?: string | null; scoringVersion?: number | null; decisiveScore?: number | null; game?: { id?: string | null; date?: string | null; homeGoals?: number | null; awayGoals?: number | null; homeTeam?: string | null; awayTeam?: string | null; competition?: string | null } | null }>;
 priceEur: number;
 priceEth?: number;
 cardSubtitle?: string;
 xpBonus: number;
 isAvailable: boolean;
 hasUpcomingGame: boolean;
 upcomingGameDate?: string | null;
 opponent: string;
 isHome: boolean;
 isListedForSale?: boolean;
 isInOffer?: boolean;
 imageUrl?: string;
 slug?: string;
 serialNumber?: number;
 pictureUrl?: string;
 listingStatus?: 'ACTIVE' | 'EXPIRED' | 'NOT_LISTED';
 askingPrice?: number;
 sealed?: boolean;
 inSeason?: boolean;
 isInLineup?: boolean;
}

export type PilotTab = 'HOME' | 'SET' | 'MY_CLUB' | 'MISSIONS' | 'SCOUTING' | 'ARENA' | 'CALENDAR' | 'SELLING' | 'CRAFT' | 'LIVE' | 'COMMUNITY' | 'ASSISTENZA' | 'SETTING';
export type MissionType = 'DECISIVE' | 'GOALS' | 'PASSES' | 'ATTACK_PASSES' | 'TACKLES';

interface DailyMission {
 id: string;
 title: string;
 type: MissionType;
 description: string;
 reward: string;
 requiredCount: number;
 selectedCards: (SorareCard | null)[];
 completed: boolean;
}

interface AppNotification {
 id: string;
 title: string;
 message: string;
}

const CraftingCapsuleIcon: React.FC<{ className?: string }> = ({ className = "h-6 w-6" }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    style={{ filter: 'drop-shadow(0 0 12px rgba(208, 0, 255, 0.95)) drop-shadow(0 0 22px rgba(208, 0, 255, 0.65))' }}
  >
    <g transform="rotate(15 12 12)">
      <path d="M9.5 0.5H14.5V2H9.5V0.5Z" fill="#d000ff" />
      <path d="M5.5 2H18.5V5.5H5.5V2Z" fill="#16161a" stroke="#d000ff" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M6.5 5.5H17.5V19.5H6.5V5.5Z" fill="#d000ff" fillOpacity="0.35" stroke="#d000ff" strokeWidth="1.5" />
      <path d="M8 9C10 11 14 10 16 12" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" opacity="0.85" />
      <path d="M8 13C11 12 13 15 16 14" stroke="#d000ff" strokeWidth="1" strokeLinecap="round" opacity="0.95" />
      <path d="M8 17C10 16 14 18 16 17" stroke="#ffffff" strokeWidth="1" strokeLinecap="round" opacity="0.8" />
      <path d="M5.5 19.5H18.5V23H5.5V19.5Z" fill="#16161a" stroke="#d000ff" strokeWidth="1.5" strokeLinejoin="round" />
    </g>
  </svg>
);

const NotificationBell: React.FC<{
  className?: string;
 audioActive: boolean;
 notifications: AppNotification[];
 onClearNotifications: () => void;
 currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}> = ({ className = '', audioActive, notifications, onClearNotifications, currentLang = 'IT' }) => {
 const t = (key: string): string => { const lang = (typeof currentLang !== 'undefined' && currentLang) ? currentLang : 'IT'; const dict: any = (translations as any)?.[lang] || (translations as any)?.IT || {}; return dict[key] ?? ''; };
 void audioActive; void notifications; void onClearNotifications;
 void audioActive; void notifications; void onClearNotifications;
 const [isOpen, setIsOpen] = useState(false);
 const count = notifications.length;
 const hasNotifications = count > 0;

 useEffect(() => {
 void notifications;
 if (!hasNotifications && isOpen) {
 setIsOpen(false);
 }
 }, [hasNotifications, isOpen]);

 useEffect(() => {
 const timers = new WeakMap<HTMLElement, number>();
 const triggerRetroTap = (e: Event) => {
 const rawTarget = e.target as HTMLElement | null;
 const el = rawTarget?.closest('button, [role="button"], a, summary, [type="button"], [type="submit"], [type="reset"], [class*="btn"], .cursor-pointer, [tabindex]');
 if (!el || !(el instanceof HTMLElement)) return;
 if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return;

 const isExcludedLogoOrCenterControl = (): boolean => {
 if (
 el.closest('[data-no-retro-tap="true"]') ||
 el.querySelector('img[src*="/logo.png"], img[src*="/title.png"], img[alt*="Sorare" i], img[src*="sorare" i]') ||
 el.closest('img[src*="/logo.png"], img[src*="/title.png"], img[alt*="Sorare" i], img[src*="sorare" i]')
 ) {
 return true;
 }

 const centerBlock = el.closest('.translate-y-32, .sm\\:translate-y-40');
 if (centerBlock && centerBlock.querySelector('img[src*="/logo.png"], img[src*="/title.png"]')) {
 return true;
 }

 const sidebarLogoBlock = el.closest('aside');
 if (
 sidebarLogoBlock &&
 !el.closest('nav') &&
 el.querySelector('img[src*="/logo.png"], img[src*="/title.png"]')
 ) {
 return true;
 }

 return false;
 };

 if (isExcludedLogoOrCenterControl()) return;

 if (e.type === 'click' && timers.has(el)) return;

 const prevTimer = timers.get(el);
 if (prevTimer) window.clearTimeout(prevTimer);

 el.classList.remove('retro-tap');
 void el.offsetWidth;
 el.classList.add('retro-tap');
 const t = window.setTimeout(() => {
 el.classList.remove('retro-tap');
 timers.delete(el);
 }, 310);
 timers.set(el, t);
 };

 document.addEventListener('pointerdown', triggerRetroTap, { capture: true });
 document.addEventListener('click', triggerRetroTap, { capture: true });
 return () => {
 document.removeEventListener('pointerdown', triggerRetroTap, { capture: true });
 document.removeEventListener('click', triggerRetroTap, { capture: true });
 };
 }, []);

 return (
 <div className="relative">
 <button
 type="button"
 onClick={() => {
 if (audioActive) sounds.playClick();
 if (hasNotifications) setIsOpen(!isOpen);
 }}
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-sm relative group bg-[#16161a] hover:bg-[#202028] border-2 border-zinc-700 hover:border-amber-500/50 cursor-pointer ${className}`}
 title={hasNotifications ? `${count} ${t('notificationsToRead') || 'notifiche da leggere'}` : (t('notificationCenterTitle') || 'Centro Notifiche (Nessuna nuova notifica)')}
 >
 <Bell className="h-5 w-5 text-zinc-300 group-hover:text-amber-400 transition-transform group-hover:scale-110" />
 {hasNotifications && (
 <span className="absolute -bottom-1.5 -right-1.5 min-w-[22px] h-[22px] px-1 rounded-full bg-red-600 text-white text-[11px] font-black flex items-center justify-center border-2 border-[#0e0e12] shadow-[0_0_3px_rgba(220,38,38,0.55)]">
 {count}
 </span>
 )}
 </button>

 {isOpen && hasNotifications && (
 <div className="absolute right-0 mt-3 w-80 bg-[#16161a] border border-[#2a2a32] rounded-2xl p-4 shadow-2xl z-50 space-y-3">
 <div className="flex justify-between items-center border-b border-[#2a2a32] pb-2">
 <h4 className="text-xs font-black text-white uppercase tracking-wider">'Notifiche' ({count})</h4>
 <div className="flex items-center space-x-2">
 <button
 type="button"
 onClick={() => {
 if (audioActive) sounds.playClick();
 onClearNotifications();
 setIsOpen(false);
 }}
 className="text-[10px] font-bold text-indigo-400 hover:text-indigo-300 uppercase cursor-pointer"
 >
 'Segna come lette'
 </button>
 <button 
 type="button" 
 onClick={() => setIsOpen(false)} 
 className="text-zinc-400 hover:text-white cursor-pointer"
 >
 <X className="h-4 w-4" />
 </button>
 </div>
 </div>
 <div className="space-y-2 max-h-64 overflow-y-auto custom-scrollbar">
 {notifications.map((notif) => (
 <div key={notif.id} className="bg-[#0e0e12] p-3 rounded-xl border border-[#282834]">
 <p className="text-xs font-bold text-white">{notif.title}</p>
 <p className="text-[10px] text-zinc-400 mt-0.5">{notif.message}</p>
 </div>
 ))}
 </div>
 </div>
 )}
 </div>
 );
};

export const AssistenzaModule: React.FC<{ 
 audioActive: boolean;
 notifications: AppNotification[];
 onClearNotifications: () => void;
 currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}> = ({ audioActive, notifications, onClearNotifications, currentLang = 'IT' }) => {
 void audioActive; void notifications; void onClearNotifications;
 const t = (key: string): string => {
 const dict: any = (translations as any)?.[currentLang] || (translations as any)?.IT || {};
 const val = dict?.[key];
 return typeof val === 'string' ? val : '';
 };

 const supportLinks = [
 {
 title: "GRUPPO BOT AVATAR",
 url: "https://t.me/SorareAvatarBot",
 displayUrl: "t.me/SorareAvatarBot",
 icon: "🤖",
 bgBadge: "bg-sky-500/20 text-sky-400 border-sky-500/30"
 },
 {
 title: "TELEGRAM",
 url: "https://t.me/SorareAvatar",
 displayUrl: "t.me/SorareAvatar",
 icon: <TelegramLogo className="w-6 h-6" />,
 bgBadge: "bg-blue-500/20 text-blue-400 border-blue-500/30"
 },
 {
 title: "X - TWITTER",
 url: "https://x.com/SorareAvatar",
 displayUrl: "x.com/SorareAvatar",
 icon: <XLogo className="w-5 h-5" />,
 bgBadge: "bg-zinc-700/40 text-zinc-200 border-zinc-600"
 },
 {
 title: "DISCORD",
 url: "https://discord.gg/Drnfmejc",
 displayUrl: "discord.gg/Drnfmejc",
 icon: <DiscordLogo className="w-6 h-6" />,
 bgBadge: "bg-indigo-500/20 text-indigo-400 border-indigo-500/30"
 }
 ];

 return (
 <div className="space-y-6 max-w-4xl mx-auto w-full">
 <div className="flex justify-end items-center mb-2">
 </div>
 <div className="bg-[#16161a] border border-[#2a2a32] p-8 rounded-2xl flex items-center space-x-4 text-white shadow-md">
 <div className="w-14 h-14 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-xl shrink-0">
 <HelpCircle strokeWidth={2.8} className="h-7 w-7 text-indigo-400" style={{ filter: 'drop-shadow(0 0 14px rgba(99,102,241,0.8))' }} />
 </div>
 <div>
 <h2 className="text-2xl font-bold">{t('support') || 'Assistenza & Link Utili'}</h2>
 <p className="text-xs text-zinc-400 mt-0.5">{t('supportSubtitle') || 'Contattami sulla piattaforma che preferisci per ricevere supporto.'}</p>
 </div>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 {supportLinks.map((item, index) => (
 <a
 key={index}
 href={`https://${item.url.replace(/https?:\/\//, '')}`}
 target="_blank"
 rel="noopener noreferrer"
 className="bg-[#16161a] hover:bg-[#1f1f26] border border-[#2a2a32] hover:border-indigo-500/50 p-5 rounded-2xl flex items-center justify-between transition-all group shadow-md cursor-pointer"
 >
 <div className="flex items-center space-x-4 overflow-hidden">
 <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-xl shrink-0 border ${item.bgBadge} shadow`}>
 {item.icon}
 </div>
 <div className="overflow-hidden">
 <span className="text-xs font-black text-zinc-400 uppercase tracking-wider block">{item.title}</span>
 <span className="text-sm font-bold text-indigo-400 group-hover:text-indigo-300 truncate block transition-colors mt-0.5">
 {item.displayUrl}
 </span>
 </div>
 </div>
 <ExternalLink className="h-5 w-5 text-zinc-500 group-hover:text-white transition-colors shrink-0 ml-3" />
 </a>
 ))}
 </div>
 </div>
 );
};

export const CommunityModule: React.FC<{ 
 audioActive: boolean;
 notifications: AppNotification[];
 onClearNotifications: () => void;
 currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}> = ({ audioActive, notifications, onClearNotifications, currentLang = 'IT' }) => {
 void audioActive; void notifications; void onClearNotifications;
 const t = (key: string): string => {
 const dict: any = (translations as any)?.[currentLang] || (translations as any)?.IT || {};
 const val = dict?.[key];
 return typeof val === 'string' ? val : '';
 };

 const communityLinks = [
 {
 title: "GRUPPO BOT AVATAR",
 url: "https://t.me/SorareAvatarBot",
 displayUrl: "t.me/SorareAvatarBot",
 icon: "🤖",
 bgBadge: "bg-sky-500/20 text-sky-400 border-sky-500/30"
 },
 {
 title: "X - TWITTER",
 url: "https://x.com/SorareAvatar",
 displayUrl: "x.com/SorareAvatar",
 icon: <XLogo className="w-5 h-5" />,
 bgBadge: "bg-zinc-700/40 text-zinc-200 border-zinc-600"
 },
 {
 title: "CANALE DISCORD DOUBLET9095",
 url: "https://discord.gg/ZG2EsABDQ",
 displayUrl: "discord.gg/ZG2EsABDQ",
 icon: <DiscordLogo className="w-6 h-6" />,
 bgBadge: "bg-indigo-500/20 text-indigo-400 border-indigo-500/30"
 },
 {
 title: "CANALE YOUTUBE",
 url: "https://www.youtube.com/@sorare.avatar",
 displayUrl: "youtube.com/@sorare.avatar",
 icon: <YouTubeLogo className="w-6 h-6" />,
 bgBadge: "bg-red-500/20 text-red-400 border-red-500/30"
 }
 ];

 return (
 <div className="space-y-6 max-w-4xl mx-auto w-full">
 <div className="flex justify-end items-center mb-2">
 </div>
 <div className="bg-[#16161a] border border-[#2a2a32] p-8 rounded-2xl flex items-center space-x-4 text-white shadow-md">
 <div className="w-14 h-14 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-xl shrink-0">
 <Users strokeWidth={2.8} className="h-7 w-7 text-indigo-400" style={{ filter: 'drop-shadow(0 0 14px rgba(99,102,241,0.8))' }} />
 </div>
 <div>
 <h2 className="text-2xl font-bold">{t('community') || 'Community & Canali Ufficiali'}</h2>
 <p className="text-xs text-zinc-400 mt-0.5">Condividi insieme a tutti noi la grande avventura su Sorare!</p>
 </div>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 {communityLinks.map((item, index) => (
 <a
 key={index}
 href={`https://${item.url.replace(/https?:\/\//, '')}`}
 target="_blank"
 rel="noopener noreferrer"
 className="bg-[#16161a] hover:bg-[#1f1f26] border border-[#2a2a32] hover:border-indigo-500/50 p-5 rounded-2xl flex items-center justify-between transition-all group shadow-md cursor-pointer"
 >
 <div className="flex items-center space-x-4 overflow-hidden">
 <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-xl shrink-0 border ${item.bgBadge} shadow`}>
 {item.icon}
 </div>
 <div className="overflow-hidden">
 <span className="text-xs font-black text-zinc-400 uppercase tracking-wider block">{item.title}</span>
 <span className="text-sm font-bold text-indigo-400 group-hover:text-indigo-300 truncate block transition-colors mt-0.5">
 {item.displayUrl}
 </span>
 </div>
 </div>
 <ExternalLink className="h-5 w-5 text-zinc-500 group-hover:text-white transition-colors shrink-0 ml-3" />
 </a>
 ))}
 </div>
 </div>
 );
};

export const LiveModule: React.FC<{ 
 audioActive: boolean;
 notifications: AppNotification[];
 onClearNotifications: () => void;
 currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}> = ({ audioActive, notifications, onClearNotifications, currentLang = 'IT' }) => {
 void audioActive; void notifications; void onClearNotifications;
 const t = (key: string): string => {
 const dict: any = (translations as any)?.[currentLang] || (translations as any)?.IT || {};
 const val = dict?.[key];
 return typeof val === 'string' ? val : '';
 };

 return (
 <div className="space-y-6 max-w-4xl mx-auto w-full">
 <div className="flex justify-end items-center mb-2">
 </div>
 <div className="bg-[#16161a] border border-[#2a2a32] p-16 rounded-2xl flex flex-col items-center justify-center text-center shadow-md space-y-3">
 <div className="w-16 h-16 rounded-2xl bg-red-500/20 text-red-400 border border-red-500/30 flex items-center justify-center shadow-[0_0_3px_rgba(239,68,68,0.35)]">
 <Hourglass className="w-8 h-8 text-red-400 animate-pulse" />
 </div>
 <h3 className="text-xl font-black text-white uppercase tracking-wider">{t('liveScoresTitle') || 'Live Punteggi'}</h3>
 <p className="text-sm font-bold text-red-400 uppercase tracking-widest bg-red-500/10 px-4 py-1.5 rounded-full border border-red-500/20">
 {t('comingSoon') || 'Coming Soon'}
 </p>
 </div>
 </div>
 );
};

interface SettingModuleProps {
 audioActive: boolean;
 onToggleAudio: () => void;
 musicActive: boolean;
 onToggleMusic: () => void;
 cards: SorareCard[];
 accountName?: string;
 onLogout: () => void;
 notifications: AppNotification[];
 onClearNotifications: () => void;
 currentLang: 'IT' | 'EN' | 'FR' | 'ES';
 onLanguageChange: (lang: 'IT' | 'EN' | 'FR' | 'ES') => void;
}

export const SettingModule: React.FC<SettingModuleProps> = ({ 
 audioActive, 
 onToggleAudio,
 musicActive,
 onToggleMusic,
 cards, 
 accountName, 
 onLogout, 
 notifications, 
 onClearNotifications,
 currentLang,
 onLanguageChange
}) => {
 void audioActive; void notifications; void onClearNotifications;
 const t = (key: string): string => {
 const dict: any = (translations as any)?.[currentLang] || (translations as any)?.IT || {};
 const val = dict?.[key];
 return typeof val === 'string' ? val : '';
 };

 const [alertActive, setAlertActive] = useState<boolean>(() => localStorage.getItem('sorare_alerts') !== 'false');

 useEffect(() => {
 localStorage.setItem('sorare_alerts', String(alertActive));
 }, [alertActive]);

 const handleDownloadJsonData = () => {
 const exportData = {
 account: accountName || 'Ospite',
 exportDate: new Date().toISOString(),
 gdprNotice: t('gdprExportNotice') || "I diritti previsti dal GDPR includono l'accesso, la rettifica e la cancellazione dei dati personali.",
 cardsCount: cards.length,
 cardsGallery: cards
 };

 const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(exportData, null, 2));
 const downloadAnchor = document.createElement('a');
 downloadAnchor.setAttribute("href", dataStr);
 downloadAnchor.setAttribute("download", `sorarepilot_data_${accountName || 'user'}.json`);
 document.body.appendChild(downloadAnchor);
 downloadAnchor.click();
 downloadAnchor.remove();
 };

 const [deleteModalOpen, setDeleteModalOpen] = useState(false);
 const [deleteConfirmWord, setDeleteConfirmWord] = useState('');
 const [deleteError, setDeleteError] = useState('');
 const openDeleteModal = () => { setDeleteConfirmWord(''); setDeleteError(''); setDeleteModalOpen(true); };
 const closeDeleteModal = () => { setDeleteModalOpen(false); setDeleteConfirmWord(''); setDeleteError(''); };
 const canConfirmDelete = deleteConfirmWord.trim().toUpperCase() === 'ELIMINA';
 const handleDeleteAccount = () => openDeleteModal();
 const handleConfirmDeleteAccount = (e: React.FormEvent) => { e.preventDefault(); if (!canConfirmDelete) return setDeleteError('Digita ELIMINA per confermare.'); localStorage.clear(); closeDeleteModal(); alert(t('accountDeletedSuccess') || 'Dati locali e sessione eliminati con successo.'); try { if (typeof audioActive === 'undefined' || audioActive) playLogoutChime(); } catch {}
        onLogout(); };

 return (
 <div className="space-y-6 max-w-4xl mx-auto w-full">
 <div className="flex justify-end items-center mb-2">
 </div>
 <div className="bg-[#16161a] border border-[#2a2a32] p-8 rounded-2xl flex items-center space-x-4 text-white shadow-md">
 <div className="w-14 h-14 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-xl shrink-0">
 <Settings strokeWidth={2.8} className="h-7 w-7 text-amber-400" style={{ filter: 'drop-shadow(0 0 14px rgba(245,158,11,0.8))' }} />
 </div>
 <div>
 <h2 className="text-2xl font-bold">{t('settings') || 'Impostazioni'}</h2>
 <p className="text-xs text-zinc-400 mt-0.5">{t('settingsSubtitle') || "Gestisci le preferenze dell'applicazione, l'audio, la lingua e i tuoi dati personali (GDPR)."}</p>
 </div>
 </div>
 <ExtensionBar />

 <div className="bg-[#16161a] border border-[#2a2a32] p-6 rounded-2xl space-y-4 shadow-md">
 <div className="flex items-center space-x-3">
 <div className="w-10 h-10 rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 flex items-center justify-center">
 <Globe className="h-5 w-5" />
 </div>
 <div>
 <h3 className="text-base font-bold text-white">{t('language') || 'Lingua'}</h3>
 <p className="text-xs text-zinc-400">{t('languageSubtitle') || "Scegli la lingua dell'interfaccia"}</p>
 </div>
 </div>

 <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
 {[
 { code: 'EN', label: t('langEnglish') || 'Inglese' },
 { code: 'FR', label: t('langFrench') || 'Francese' },
 { code: 'ES', label: t('langSpanish') || 'Spagnolo' },
 { code: 'IT', label: t('langItalian') || 'Italiano' }
 ].map((lang) => (
 <button
 key={lang.code}
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 if (audioActive) sounds.playClick();
 onLanguageChange(lang.code as 'IT' | 'EN' | 'FR' | 'ES');
 }}
 className={`py-3 px-4 rounded-xl border text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
 currentLang === lang.code
 ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300 shadow-[0_0_3px_rgba(6,182,212,0.25)]'
 : 'bg-[#0e0e12] border-[#282834] text-zinc-400 hover:border-zinc-500 hover:text-white'
 }`}
 >
 {lang.label}
 </button>
 ))}
 </div>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
 <div className="bg-[#16161a] border border-[#2a2a32] p-5 rounded-2xl flex flex-col justify-between space-y-4 shadow-md">
 <div className="flex items-center space-x-3">
 <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${audioActive ? 'bg-amber-500/20 text-amber-400 border-amber-500/30' : 'bg-zinc-800 text-zinc-400 border-zinc-700'}`}>
 {audioActive ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
 </div>
 <div>
 <h3 className="text-sm font-bold text-white">{t('audio') || 'Audio'}</h3>
 <p className="text-[11px] text-zinc-400">{t('audioSubtitle') || 'Effetti sonori UI'}</p>
 </div>
 </div>
 <div className="flex items-center justify-between pt-2 border-t border-[#2a2a32]">
 <span className="text-xs font-bold text-zinc-300">{audioActive ? 'ON' : 'OFF'}</span>
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 if (audioActive) sounds.playClick();
 onToggleAudio();
 }}
 className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer ${audioActive ? 'bg-amber-500 shadow-[0_0_3px_rgba(245,158,11,0.4)]' : 'bg-zinc-700'}`}
 >
 <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${audioActive ? 'translate-x-6' : 'translate-x-0'}`} />
 </button>
 </div>
 </div>

 <div className="bg-[#16161a] border border-[#2a2a32] p-5 rounded-2xl flex flex-col justify-between space-y-4 shadow-md">
 <div className="flex items-center space-x-3">
 <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${musicActive ? 'bg-purple-500/20 text-purple-400 border-purple-500/30' : 'bg-zinc-800 text-zinc-400 border-zinc-700'}`}>
 <Music className="h-5 w-5" />
 </div>
 <div>
 <h3 className="text-sm font-bold text-white">{t('music') || 'Musica'}</h3>
 <p className="text-[11px] text-zinc-400">{t('musicSubtitle') || 'Musica di sottofondo'}</p>
 </div>
 </div>
 <div className="flex items-center justify-between pt-2 border-t border-[#2a2a32]">
 <span className="text-xs font-bold text-zinc-300">{musicActive ? 'ON' : 'OFF'}</span>
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 if (audioActive) sounds.playClick();
 onToggleMusic();
 }}
 className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer ${musicActive ? 'bg-purple-600 shadow-[0_0_3px_rgba(168,85,247,0.4)]' : 'bg-zinc-700'}`}
 >
 <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${musicActive ? 'translate-x-6' : 'translate-x-0'}`} />
 </button>
 </div>
 </div>

 <div className="bg-[#16161a] border border-[#2a2a32] p-5 rounded-2xl flex flex-col justify-between space-y-4 shadow-md">
 <div className="flex items-center space-x-3">
 <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${alertActive ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : 'bg-zinc-800 text-zinc-400 border-zinc-700'}`}>
 <Bell className="h-5 w-5" />
 </div>
 <div>
 <h3 className="text-sm font-bold text-white">{t('alerts') || 'Alert'}</h3>
 <p className="text-[11px] text-zinc-400">{t('alertsSubtitle') || 'Notifiche di sistema'}</p>
 </div>
 </div>
 <div className="flex items-center justify-between pt-2 border-t border-[#2a2a32]">
 <span className="text-xs font-bold text-zinc-300">{alertActive ? 'ON' : 'OFF'}</span>
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 if (audioActive) sounds.playClick();
 setAlertActive(!alertActive);
 }}
 className={`w-12 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer ${alertActive ? 'bg-emerald-500 shadow-[0_0_3px_rgba(16,185,129,0.4)]' : 'bg-zinc-700'}`}
 >
 <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${alertActive ? 'translate-x-6' : 'translate-x-0'}`} />
 </button>
 </div>
 </div>
 </div>

 <div className="bg-[#16161a] border border-[#2a2a32] p-6 rounded-2xl space-y-4 shadow-md">
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
 <div className="flex items-center space-x-3">
 <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center">
 <ShieldCheck className="h-5 w-5" />
 </div>
 <div>
 <h3 className="text-base font-bold text-white">{t('gdprData') || 'I tuoi dati (GDPR)'}</h3>
 <p className="text-xs text-zinc-400">{t('gdprSubtitle') || 'I diritti previsti dal GDPR (Accesso, Portabilit? e Cancellazione)'}</p>
 </div>
 </div>

 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 if (audioActive) sounds.playClick();
 handleDownloadJsonData();
 }}
 className="bg-indigo-600 hover:bg-indigo-500 text-white font-black px-5 py-2.5 rounded-xl flex items-center space-x-2 text-xs uppercase tracking-wider transition-all shadow cursor-pointer"
 >
 <Download className="h-4 w-4" />
 <span>{t('downloadJson') || 'Scarica i tuoi dati (JSON)'}</span>
 </button>
 </div>
 <p className="text-xs text-zinc-400 bg-[#0e0e12] p-3.5 rounded-xl border border-[#282834]">
 {t('gdprDescription') || 'Il file JSON scaricabile contiene tutte le informazioni salvate su di te da SorarePilot, inclusa la tua galleria di carte sincronizzate ed eventuali preferenze memorizzate localmente.'}
 </p>
 </div>

 <div className="bg-red-500/5 border border-red-500/20 p-6 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shadow-md">
 <div className="flex items-center space-x-3">
 <div className="w-10 h-10 rounded-xl bg-red-500/20 text-red-400 border border-red-500/30 flex items-center justify-center">
 <Trash2 className="h-5 w-5" />
 </div>
 <div>
 <h3 className="text-base font-bold text-red-400">{t('deleteAccount') || 'Elimina Account'}</h3>
 <p className="text-xs text-zinc-400">{t('deleteAccountSubtitle') || 'Cancella permanentemente tutti i dati e le sessioni attive'}</p>
 </div>
 </div>

 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 if (audioActive) sounds.playClick();
 handleDeleteAccount();
 }}
 className="bg-red-600 hover:bg-red-500 text-white font-black px-5 py-2.5 rounded-xl flex items-center space-x-2 text-xs uppercase tracking-wider transition-all shadow cursor-pointer"
 >
 <Trash2 className="h-4 w-4" />
 <span>{t('deleteAccountButton') || 'Elimina Account'}</span>
 </button>
 {deleteModalOpen && (<div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">·<form onSubmit={handleConfirmDeleteAccount} className="bg-[#16161a] border border-red-500/40 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-sm">·<h3 className="text-lg font-black text-red-400 uppercase">Conferma Eliminazione</h3>·<p className="text-xs text-zinc-300">Verranno eliminati solo i <strong>dati locali e la sessione dell'app</strong> per <strong>{accountName || 'questo account'}</strong> (non tocca il tuo account Sorare).</p>·<input type="text" value={deleteConfirmWord} onChange={(e) => { setDeleteConfirmWord(e.target.value); setDeleteError(''); }} placeholder="Digita ELIMINA" className="w-full bg-[#101014] border border-[#2c2c38] rounded-xl px-3.5 py-2.5 text-sm font-bold text-white uppercase outline-none" />{deleteError && <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-bold px-3.5 py-2.5 rounded-xl">{deleteError}</div>}<div className="flex justify-end space-x-3 pt-2">·<button type="button" onClick={closeDeleteModal} className="px-4 py-2.5 rounded-xl text-xs font-bold text-zinc-300 bg-[#22222b] cursor-pointer ${className}">Annulla</button>·<button type="submit" disabled={!canConfirmDelete} className="px-5 py-2.5 rounded-xl text-xs font-black uppercase text-white bg-red-600 disabled:opacity-40 cursor-pointer">Elimina</button>·</div>·</form>·</div>)}
 </div>
 </div>
 );
};

export const HomeModule: React.FC<{ 
 setActiveTab: (tab: PilotTab) => void; 
 onOpenSync: () => void;
 onManualSync: () => void;
 onLogout: () => void;
 accountName?: string;
 accountAvatarUrl?: string;
 user?: any;
 currentUser?: any;
 isSyncing?: boolean;
 audioActive: boolean;
 onToggleAudio: () => void;
 musicActive: boolean;
 onToggleMusic: () => void;
 notifications: AppNotification[];
 onClearNotifications: () => void;
 currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
 setCurrentLang?: (lang: 'IT' | 'EN' | 'FR' | 'ES') => void;
}> = ({ 
 setActiveTab, 
 onManualSync, 
 onLogout, 
 accountName, 
 accountAvatarUrl, 
 user, 
 currentUser, 
 isSyncing, 
 audioActive, 
 onToggleAudio, 
 musicActive,
 onToggleMusic,
 notifications, 
 onClearNotifications,
 currentLang = 'IT',
 setCurrentLang
}) => {
  void musicActive; void onToggleMusic;

 const [showSyncSuccess, setShowSyncSuccess] = useState(false);
const [userMenuOpen, setUserMenuOpen] = useState(false);
 const [langMenuOpen, setLangMenuOpen] = useState(false);
 const [isCircleHovered, setIsCircleHovered] = useState(false);
 const [isTitleHovered, setIsTitleHovered] = useState(false);

 const circleRef = React.useRef<HTMLDivElement | null>(null);
 const titleImgRef = React.useRef<HTMLImageElement | null>(null);
 const wasSyncingRef = React.useRef(false);

 const isLogoHovered = isCircleHovered || isTitleHovered;
 const prevLogoHoveredRef = React.useRef(false);

 useEffect(() => {
 if (isLogoHovered && !prevLogoHoveredRef.current && audioActive) {
 sounds.playHover();
 }
 prevLogoHoveredRef.current = isLogoHovered;
 }, [isLogoHovered, audioActive]);

 // Gestione sicura della lingua attiva
 const activeLang = currentLang || (localStorage.getItem('sorare_lang') as any) || 'IT';
 const t = (key: string): string => { const lang = (typeof currentLang !== 'undefined' && currentLang) ? currentLang : 'IT'; const dict: any = (translations as any)?.[lang] || (translations as any)?.IT || {}; return dict[key] ?? ''; };

 const handleLangChange = (lang: 'IT' | 'EN' | 'FR' | 'ES') => {
 localStorage.setItem('sorare_lang', lang);
 if (setCurrentLang) {
 setCurrentLang(lang);
 }
 setLangMenuOpen(false);
 };

 useEffect(() => {
 if (isSyncing) {
 wasSyncingRef.current = true;
 } else if (wasSyncingRef.current) {
 wasSyncingRef.current = false;
 setShowSyncSuccess(true);
 }
 }, [isSyncing]);

 useEffect(() => {
 if (!showSyncSuccess) return;
 const timer = setTimeout(() => {
 setShowSyncSuccess(false);
 }, 3500);
 return () => clearTimeout(timer);
 }, [showSyncSuccess]);

 const handleSyncClick = () => {
 if (isSyncing) return;
 setShowSyncSuccess(false);
 if (audioActive) sounds.playClick();
 onManualSync();
 };

 const handleAudioToggle = () => {
 const nextState = !audioActive;
 onToggleAudio();
 if (nextState && typeof sounds !== 'undefined') {
 setTimeout(() => sounds.playClick(), 50);
 }
 };


 const updateCircleHoverFromPoint = (clientX: number, clientY: number) => {
 void audioActive;
 const el = circleRef.current;
 if (!el) return;
 const rect = el.getBoundingClientRect();
 const scaleFactor = isLogoHovered ? 1.05 : 1;
 const cx = rect.left + rect.width / 2;
 const cy = rect.top + rect.height / 2;
 const baseDiameter = Math.min(rect.width, rect.height) / scaleFactor;
 const radius = Math.max(0, baseDiameter / 2 - 2);
 const dx = clientX - cx;
 const dy = clientY - cy;
 const inside = dx * dx + dy * dy <= radius * radius;
 setIsCircleHovered((prev) => (prev === inside ? prev : inside));
 };

 const updateTitleHoverFromPoint = (clientX: number, clientY: number) => {
 const el = titleImgRef.current;
 if (!el) return;
 const rect = el.getBoundingClientRect();
 if (rect.width === 0 || rect.height === 0) {
 setIsTitleHovered(false);
 return;
 }
 const scaleFactor = isTitleHovered ? 1.05 : 1;
 const baseW = rect.width / scaleFactor;
 const baseH = rect.height / scaleFactor;
 const cx = rect.left + rect.width / 2;
 const cy = rect.top + rect.height / 2;
 const inside =
 Math.abs(clientX - cx) <= baseW / 2 &&
 Math.abs(clientY - cy) <= baseH / 2;
 setIsTitleHovered((prev) => (prev === inside ? prev : inside));
 };

 // Recupero esatto della foto profilo ufficiale Sorare dall'utente loggato
const [accountFlash, setAccountFlash] = useState(false);
  const sorareAvatar = 
 accountAvatarUrl || 
 user?.pictureUrl || 
 currentUser?.pictureUrl || 
 user?.avatarUrl || 
 currentUser?.avatarUrl || 
 user?.profile?.pictureUrl || 
 currentUser?.profile?.pictureUrl;

 return (
 <div
 onMouseMove={(e) => {
 updateCircleHoverFromPoint(e.clientX, e.clientY);
 updateTitleHoverFromPoint(e.clientX, e.clientY);
 }}
 onMouseLeave={() => {
 setIsCircleHovered(false);
 setIsTitleHovered(false);
 }}
 className="flex flex-col items-center justify-center min-h-[88vh] relative px-4 pt-4 pb-4 select-none w-full"
 >
 
 {/* CONTENITORE PRINCIPALE IN ALTO A SINISTRA */}
<div className="absolute top-1 left-[1cm] z-30 flex items-center space-x-6 select-none translate-y-[2mm]">
 
 {/* Slogan inclinato */}
 <div className="transform -rotate-4">
 <h1 className="text-2xl sm:text-2xl font-black uppercase tracking-tighter italic text-white leading-none drop-shadow-[0_4px_12px_rgba(0,0,0,0.9)]">
 <span className="text-white drop-shadow-[0_0_4px_rgba(255,255,255,0.7)]">
 {t('sloganTop') || 'PREPARATI AL'}
 </span>
 <br />
 <span className="bg-gradient-to-r from-indigo-300 via-purple-300 to-pink-400 bg-clip-text text-transparent text-xl sm:text-2xl tracking-normal drop-shadow-[0_0_4px_rgba(168,85,247,0.6)]">
 {t('sloganBottom') || 'DECOLLO SU'}
 </span>
 </h1>
 </div>
 {/* Logo Sorare dritto e cliccabile di fianco */}
 <a
 href="https://sorare.com"
 target="_blank"
 rel="noopener noreferrer"
 className="transition-transform duration-300 hover:scale-110 cursor-pointer drop-shadow-[0_0_4px_rgba(255,255,255,0.4)] shrink-0"
 title={t('goToSorare') || 'Vai al sito ufficiale di Sorare'}
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => { if (audioActive) sounds.playClick(); }}
 >
 <img 
 src="/sorare-logo.png"
 style={{ transform: 'translateX(38px) scale(1.08)' }} 
 alt="Sorare Official Logo" 
 className="w-12 h-12 sm:w-54 sm:h-24 object-contain"
 />
 </a>

</div>

{/* ---> PULSANTE MY CLUB AGGIORNATO <--- */}
 <div className="absolute left-7 top-1/13 z-30 flex flex-col items-start gap-12" style={{ transform: 'translateY(calc(-50% + 5.2cm + 3mm))' }}>
 <button data-home-live="true"
  type="button"
  onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
  onClick={() => {
    if (audioActive) sounds.playClick();
    setActiveTab('LIVE');
  }}
  className="px-10 py-6 rounded-2xl flex items-center justify-center space-x-3 bg-red-600/90 hover:bg-red-600 text-white font-black text-base uppercase tracking-wider transition-all border-2 border-red-500 hover:border-red-400 active:scale-95 cursor-pointer relative group"
  title={t('liveScoresTitle') || 'Segui i punteggi in diretta'}
>
  <span className="w-3 h-3 rounded-full bg-white shrink-0"></span>
  <span className="tracking-widest">{t('live') || 'LIVE'}</span>
</button>
 
  <div className="relative inline-block translate-y-[5mm] group select-none">
    <div
      aria-hidden="true"
      className="absolute inset-0 translate-y-[6px] bg-amber-950/95 transition-transform duration-150 group-hover:translate-y-[7px] group-active:translate-y-[2px]"
      style={{ clipPath: 'polygon(14px 0%, calc(100% - 14px) 0%, 100% 28%, 100% 72%, calc(100% - 14px) 100%, 14px 100%, 0% 72%, 0% 28%)' }}
    />
    <button data-no-ring-3d
      type="button"
      onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
      onClick={() => {
        if (audioActive) sounds.playClick();
        setActiveTab('MY_CLUB');
      }}
      title={t('goToMyClub') || 'Vai al tuo club'}
      className="relative px-7 py-6 bg-gradient-to-b from-amber-400 via-amber-500 to-amber-700 text-slate-950 font-black text-sm uppercase tracking-wider transition-transform duration-150 ease-out hover:scale-[1.04] hover:-translate-y-[2px] hover:brightness-105 active:scale-[0.98] active:translate-y-[4px] cursor-pointer flex items-center space-x-2.5"
      style={{ clipPath: 'polygon(14px 0%, calc(100% - 14px) 0%, 100% 28%, 100% 72%, calc(100% - 14px) 100%, 14px 100%, 0% 72%, 0% 28%)' }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-amber-400 via-amber-500 to-amber-700"
        style={{ clipPath: 'polygon(14px 2px, calc(100% - 14px) 2px, calc(100% - 2px) 28%, calc(100% - 2px) 72%, calc(100% - 14px) calc(100% - 2px), 14px calc(100% - 2px), 2px 72%, 2px 28%)', boxShadow: 'inset 0 0 0 1px rgba(120, 53, 15, 0.25)' }}
      />
      <span className="relative z-10 flex items-center space-x-2.5 drop-shadow-[0_1px_0_rgba(255,255,255,0.45)]">
        <ShieldCheck className="h-8 w-8 shrink-0" />
        <span>{t('myClub') || 'Il Mio Club'}</span>
      </span>
    </button>
  </div>
</div>

 {/* 1. BLOCCO SUPERIORE ESTREMO IN ALTO A DESTRA */}
 <div className="absolute top-1 right-0 flex items-center space-x-2.5 z-30">
 
 {/* Pulsante LIVE Rosso */}
 <button
  type="button"
  onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
  onClick={() => {
    if (audioActive) sounds.playClick();
    setActiveTab('CALENDAR');
  }}
  className="translate-y-[5mm] bg-[#16161a] hover:bg-[#202028] border-2 border-[#00ff66] px-4 py-3 rounded-2xl flex items-center space-x-3 transition-all group shadow-sm cursor-pointer fixed right-6 top-[252px] z-30"
  style={{ filter: 'drop-shadow(0 0 6px rgba(0, 255, 102, 0.6))' }}
>
  <div className="w-9 h-9 rounded-full bg-[#00ff66]/20 text-[#00ff66] border border-[#00ff66]/40 flex items-center justify-center shrink-0 shadow-[0_0_2px_rgba(0,255,102,0.2)]">
    <Calendar className="h-4 w-4 stroke-[2.5]" />
  </div>
  <div className="text-left">
    <p className="text-sm font-black text-white tracking-widest group-hover:text-[#00ff66] transition-colors uppercase">{t('calendar')}</p>
    <p className="text-[10px] font-bold text-[#00ff66]/80 uppercase tracking-wider">GAME WEEKS</p>
  </div>
</button>

 
 {accountName && (
  <div className="relative inline-flex flex-col items-center">
  <button
  type="button"
  onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
  onClick={handleSyncClick}
  disabled={isSyncing}
  className={`h-12 px-4 rounded-2xl inline-flex items-center gap-2 whitespace-nowrap transition-all shadow-sm relative group bg-white hover:bg-blue-600 text-blue-700 hover:text-white border-2 border-blue-600 hover:border-blue-700 ring-2 ring-blue-500/35 hover:ring-2 hover:ring-blue-500/45 hover:shadow-[0_0_16px_rgba(37,99,235,0.55)] hover:-translate-y-0.5 hover:scale-[1.02] cursor-pointer disabled:opacity-55 ${(() => { try { const n = Number(localStorage.getItem(`sorarepilot_last_sync_click_${accountName || 'default'}`) || 0); return n > 0 && (Date.now() - n) >= 43200000; } catch { return false; } })() ? 'animate-pulse border-amber-400 shadow-[0_0_18px_rgba(251,191,36,0.85)]' : ''}`}
  title={t('syncAccount') || 'Sincronizza account'}
  >
  <RefreshCw className={`h-5 w-5 text-blue-600 shrink-0 transition-transform ${isSyncing ? 'animate-spin' : 'group-hover:scale-110 group-hover:rotate-45 group-hover:text-white'} uppercase`} />
  <span className="text-xs font-black tracking-wide text-blue-700 group-hover:text-white uppercase">Aggiorna account</span>
  </button>
  {showSyncSuccess && (
  <span className="pointer-events-none absolute top-full mt-1.5 left-1/2 -translate-x-1/2 z-30 inline-flex items-center space-x-1.5 bg-emerald-950/95 border border-emerald-500/60 px-3 py-1.5 rounded-xl text-xs font-black text-emerald-300 tracking-wide whitespace-nowrap shadow-lg">
  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
  <span>Sincronizzazione completata</span>
  </span>
  )}
  </div>
  )}
 <NotificationBell
 className="sp-notif-bell"
 audioActive={Boolean(audioActive)}
 notifications={notifications}
 onClearNotifications={onClearNotifications}
 currentLang={currentLang}
 />{/* Tasto Sincronizza a icona */}


 {accountName && (
 <div className="relative">
 <button
 type="button"
 onClick={() => {
                    if (audioActive) sounds.playClick();
                    setAccountFlash(true);
                    setTimeout(() => setAccountFlash(false), 260);
                    setUserMenuOpen(!userMenuOpen);
                  }}
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 className={`flex items-center space-x-2.5 bg-[#16161a] hover:bg-[#202028] border-2 px-3 py-1.5 rounded-2xl shadow-sm cursor-pointer transition-all h-12 active:border-indigo-400 active:shadow-[0_0_18px_rgba(99,102,241,0.65)] active:scale-[0.98] ${accountFlash ? 'border-indigo-400 shadow-[0_0_18px_rgba(99,102,241,0.65)] scale-[0.98]' : 'border-[#2a2a32] hover:border-zinc-600'}`}
 >
 {/* Avatar ufficiale di Sorare identico al sito */}
 <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 border border-indigo-400/40 flex items-center justify-center overflow-hidden shadow shrink-0">
 {sorareAvatar ? (
 <img 
 src={sorareAvatar} 
 alt={accountName} 
 className="w-full h-full object-cover"
 />
 ) : (
 <img 
 src="https://images.sorare.com/users/default.png" 
 alt="Sorare Default" 
 className="w-full h-full object-cover"
 />
 )}
 </div>
 <div className="text-left">
 <p className="text-xs font-black text-white tracking-wide leading-tight">{accountName}</p>
 <p className="text-[10px] font-bold text-emerald-400 leading-tight">{t('connected') || 'Connesso'}</p>
 </div>
 <ChevronDown className={`h-4 w-4 text-zinc-400 transition-transform ${userMenuOpen ? 'rotate-180' : ''}`} />
 </button>

 {/* Menu a tendina utente */}
 {userMenuOpen && (
 <div className="absolute right-0 mt-2 w-60 bg-[#16161a] border border-[#2a2a32] rounded-2xl p-2.5 shadow-2xl z-50 space-y-1">
 <button
 type="button"
 onClick={() => {
 setUserMenuOpen(false);
 if (audioActive) sounds.playClick();
 setActiveTab('SETTING');
 window.dispatchEvent(new CustomEvent("sorarepilot:focus-extension"));
 }}
 className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-zinc-100 hover:bg-zinc-800 hover:text-white transition-all cursor-pointer"
 >
 <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
  <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="#0ea5e9" fillOpacity="0.18" stroke="#38bdf8" strokeWidth="2" />
  <path d="M10.5 7.5a1.5 1.5 0 1 1 3 0V9h2a1 1 0 0 1 1 1v2h1.5a1.5 1.5 0 1 1 0 3H16.5v2a1 1 0 0 1-1 1h-2.5v-1.5a1 1 0 0 0-2 0V19H8.5a1 1 0 0 1-1-1v-2.5H6a1.5 1.5 0 1 1 0-3h1.5V10a1 1 0 0 1 1-1h2V7.5z" fill="#38bdf8" />
  </svg>
 <span>Estensione</span>
 </button>
 <button
 type="button"
 onClick={() => {
 setUserMenuOpen(false);
 if (audioActive) sounds.playClick();
 setActiveTab('SETTING');
 }}
 className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-zinc-100 hover:bg-zinc-800 hover:text-white transition-all cursor-pointer"
 >
 <Settings strokeWidth={2.4} className="h-5 w-5 text-amber-400 shrink-0" />
 <span>{t("settings") || "Impostazioni"}</span>
 </button>
 <button
 type="button"
 onClick={() => {
 setUserMenuOpen(false);
 if (audioActive) sounds.playClick();
 try { if (typeof audioActive === 'undefined' || audioActive) playLogoutChime(); } catch {}
        onLogout();
 }}
 className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-red-400 hover:bg-red-500/20 hover:text-red-300 transition-all cursor-pointer"
 >
 <LogOut strokeWidth={2.4} className="h-5 w-5 shrink-0" />
 <span>Esci</span>
 </button>
 </div>
 )}
 </div>
 )}
 </div>

 

 {/* 2. SELETTORE LINGUA, PULSANTE AUDIO E PULSANTE MUSICA IN BASSO A SINISTRA */}
 <div className="absolute bottom-1.5 left-0 z-30 flex items-center space-x-2 -translate-y-[3mm] translate-x-[5mm]">

 {/* PULSANTE AUDIO */}
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={handleAudioToggle}
 className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-none cursor-pointer border-2 ${
 audioActive 
 ? 'bg-[#16161a] hover:bg-[#202028] border-amber-500/50 text-amber-400 shadow-none' 
 : 'bg-[#16161a] hover:bg-[#202028] border-zinc-800 text-zinc-500 hover:text-zinc-300'
 }`}
 title={audioActive ? (t('disableAudio') || 'Disattiva Audio') : (t('enableAudio') || 'Attiva Audio')}
 >
 {audioActive ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
 </button>

 {/* SELETTORE LINGUA CON BANDIERE VETTORIALI */}
 <div className="relative">
 <button
 type="button"
 onClick={() => {
 if (audioActive) sounds.playClick();
 setLangMenuOpen(!langMenuOpen);
 }}
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 className="h-12 px-3 rounded-2xl bg-[#16161a] hover:bg-[#202028] border-2 border-zinc-700 hover:border-indigo-500 flex items-center space-x-2 text-white font-bold text-sm shadow-none cursor-pointer transition-all"
 title={t('changeLanguage') || 'Cambia Lingua'}
 >
 <img 
 src={`https://flagcdn.com/w40/${activeLang === 'EN' ? 'gb' : activeLang.toLowerCase()}.png`} 
 alt={activeLang} 
 className="w-6 h-4 object-cover rounded shadow-none" 
 />
 <span className="text-xs uppercase font-black">{activeLang}</span>
 <ChevronDown className={`h-3.5 w-3.5 text-zinc-400 transition-transform ${langMenuOpen ? 'rotate-180' : ''}`} />
 </button>

 {langMenuOpen && (
 <div className="absolute right-0 bottom-full mb-2 w-40 bg-[#16161a] border border-[#2a2a32] rounded-2xl p-1.5 shadow-none z-50 space-y-1">
 <button
 type="button"
 onClick={() => { handleLangChange('IT'); if(audioActive) sounds.playClick(); }}
 className={`w-full flex items-center space-x-3 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeLang === 'IT' ? 'bg-indigo-600 text-white' : 'text-zinc-300 hover:bg-[#202028]'}`}
 >
 <img src="https://flagcdn.com/w40/it.png" alt="IT" className="w-5 h-3.5 object-cover rounded shadow-none" />
 <span>Italiano</span>
 </button>
 <button
 type="button"
 onClick={() => { handleLangChange('EN'); if(audioActive) sounds.playClick(); }}
 className={`w-full flex items-center space-x-3 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeLang === 'EN' ? 'bg-indigo-600 text-white' : 'text-zinc-300 hover:bg-[#202028]'}`}
 >
 <img src="https://flagcdn.com/w40/gb.png" alt="EN" className="w-5 h-3.5 object-cover rounded shadow-none" />
 <span>English</span>
 </button>
 <button
 type="button"
 onClick={() => { handleLangChange('FR'); if(audioActive) sounds.playClick(); }}
 className={`w-full flex items-center space-x-3 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeLang === 'FR' ? 'bg-indigo-600 text-white' : 'text-zinc-300 hover:bg-[#202028]'}`}
 >
 <img src="https://flagcdn.com/w40/fr.png" alt="FR" className="w-5 h-3.5 object-cover rounded shadow-none" />
 <span>Français</span>
 </button>
 <button
 type="button"
 onClick={() => { handleLangChange('ES'); if(audioActive) sounds.playClick(); }}
 className={`w-full flex items-center space-x-3 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeLang === 'ES' ? 'bg-indigo-600 text-white' : 'text-zinc-300 hover:bg-[#202028]'}`}
 >
 <img src="https://flagcdn.com/w40/es.png" alt="ES" className="w-5 h-3.5 object-cover rounded shadow-none" />
 <span>Español</span>
 </button>
 </div>
 )}
 </div>
 </div>

 {/* 3. LOGO CENTRALE E TITLE UNIFICATI COME UN UNICO LINK AL CANALE YOUTUBE */}
 <div className="relative flex flex-col items-center justify-center my-auto translate-y-32 sm:translate-y-40 pointer-events-none">
 <div className="flex flex-col items-center pointer-events-none">
 <div
 ref={circleRef} onMouseEnter={() => setIsCircleHovered(true)} onMouseLeave={() => setIsCircleHovered(false)}
 style={{
 transform: isCircleHovered ? 'scale(1.05)' : 'scale(1)',
 transition: 'transform 300ms ease',
 cursor: "url('/red-cursor.png') 0 0, auto",
 }}
 className="w-72 h-72 sm:w-[380px] sm:h-[380px] rounded-full overflow-hidden shrink-0 flex items-center justify-center bg-[#0a0a0c] border-[7px] border-zinc-200 pointer-events-auto"
 >
 <a
 href="https://www.youtube.com/@sorare.avatar"
 target="_blank"
 rel="noopener noreferrer"
 onClick={(e) => {
 if (!isCircleHovered) {
 e.preventDefault();
 return;
 }
 if (audioActive) sounds.playClick();
 }}
 className="w-full h-full flex items-center justify-center"
 title={t('visitYoutube') || 'Visita il canale YouTube'}
 >
 <img 
 src="/logo.png" 
 alt="SorarePilot Logo" 
 className="w-full h-full object-cover scale-105 pointer-events-none"
 style={{ filter: 'drop-shadow(0 0 18px #6365f194) brightness(1.0) contrast(1.5)' }}
 onError={(e) => { e.currentTarget.style.display = 'none'; }}
 />
 </a>
 </div>
 
 <div
 className="relative z-10 -mt-45 sm:-mt-63 w-full flex justify-center pointer-events-none"
 style={{ filter: 'drop-shadow(0 9px 3px rgba(0, 0, 0, 0.98)) drop-shadow(0 12px 4px rgba(0, 0, 0, 0.92)) drop-shadow(0 0 14px rgba(99, 102, 241, 0.65))' }}
 >
 <a
 href="https://www.youtube.com/@sorare.avatar"
 target="_blank"
 rel="noopener noreferrer"
 onClick={(e) => {
 if (!isCircleHovered) {
 e.preventDefault();
 return;
 }
 if (audioActive) sounds.playClick();
 }}
 style={{
 transform: isCircleHovered ? 'scale(1.05)' : 'scale(1)',
 transition: 'transform 300ms ease',
 cursor: "url('/red-cursor.png') 0 0, auto",
 }}
 onMouseEnter={() => setIsTitleHovered(true)} onMouseLeave={() => setIsTitleHovered(false)} className="relative inline-flex justify-center pointer-events-auto"
 title={t('visitYoutube') || 'Visita il canale YouTube'}
 >
 <img 
 ref={titleImgRef}
 src="/title.png" 
 alt="SorarePilot Title" 
 className="max-w-[650px] sm:max-w-[850px] object-contain h-auto relative z-10 pointer-events-none"
 style={{ imageRendering: 'auto', filter: 'brightness(1.4) contrast(1.5)' }}
 onError={(e) => { e.currentTarget.style.display = 'none'; }}
 />
 </a>
 </div>
 </div>
 
 <button
 type="button"
 onMouseEnter={() => { if (audioActive && accountName) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 setActiveTab('MISSIONS');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto", marginTop: '3mm' }}
 className={`absolute -top-30 sm:-top-38 group flex flex-col items-center transition-all z-20 pointer-events-auto ${accountName ? 'hover:scale-110' : 'opacity-40'}`}
 >
 <div className="w-14 h-14 sm:w-18 sm:h-18 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-2xl group-hover:border-[#00bfff]">
 <Target strokeWidth={2.8} className="h-7 w-7 sm:h-9 sm:w-9 text-[#00bfff]" style={{ filter: 'drop-shadow(0 0 12px rgba(0, 191, 255, 0.95)) drop-shadow(0 0 22px rgba(0, 191, 255, 0.65))' }} />
 </div>
 <span className="text-[11px] font-black text-white mt-1 uppercase tracking-wider bg-black/80 px-2 py-0.5 rounded-md border border-white/10 shadow">
 {accountName ? (t('missions') || 'Missioni') : (t('locked') || 'Bloccato')}
 </span>
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (audioActive && accountName) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 setActiveTab('SCOUTING');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto", marginTop: '3mm' }}
 className={`absolute -top-2 -left-12 sm:-top-10 sm:left-[120px] group flex flex-col items-center transition-all z-20 pointer-events-auto ${accountName ? 'hover:scale-110' : 'opacity-40'}`}
 >
 <div className="w-14 h-14 sm:w-18 sm:h-18 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-2xl group-hover:border-[#00ff66]">
 <Search strokeWidth={2.8} className="h-7 w-7 sm:h-9 sm:w-9 text-[#00ff66]" style={{ filter: 'drop-shadow(0 0 12px rgba(0, 255, 102, 0.95)) drop-shadow(0 0 22px rgba(0, 255, 102, 0.65))' }} />
 </div>
 <span className="text-[11px] font-black text-white mt-1 uppercase tracking-wider bg-black/80 px-2 py-0.5 rounded-md border border-white/10 shadow">
 {accountName ? (t('scouting') || 'Scouting') : (t('locked') || 'Bloccato')}
 </span>
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (audioActive && accountName) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 setActiveTab('ARENA');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto", marginTop: '3mm' }}
 className={`absolute -top-2 -right-12 sm:-top-10 sm:right-[120px] group flex flex-col items-center transition-all z-20 pointer-events-auto ${accountName ? 'hover:scale-110' : 'opacity-40'}`}
 >
 <div className="w-14 h-14 sm:w-18 sm:h-18 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-2xl group-hover:border-[#ffea00]">
 <Users strokeWidth={2.8} className="h-7 w-7 sm:h-9 sm:w-9 text-[#ffea00]" style={{ filter: 'drop-shadow(0 0 12px rgba(255, 234, 0, 0.95)) drop-shadow(0 0 22px rgba(255, 234, 0, 0.65))' }} />
 </div>
 <span className="text-[11px] font-black text-white mt-1 uppercase tracking-wider bg-black/80 px-2 py-0.5 rounded-md border border-white/10 shadow">
 {accountName ? (t('lineups') || 'Formazioni') : (t('locked') || 'Bloccato')}
 </span>
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (audioActive && accountName) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 setActiveTab('CRAFT');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto", marginTop: '3mm' }}
 className={`absolute top-52 -left-20 sm:top-56 sm:left-[64px] group flex flex-col items-center transition-all z-20 pointer-events-auto ${accountName ? 'hover:scale-110' : 'opacity-40'}`}
 >
 <div className="-translate-y-[1mm] w-14 h-14 sm:w-18 sm:h-18 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-2xl group-hover:border-[#d000ff]">
 <CraftingCapsuleIcon className="h-7 w-7 sm:h-9 sm:w-9" />
 </div>
 <span className="text-[11px] font-black text-white mt-1 uppercase tracking-wider bg-black/80 px-2 py-0.5 rounded-md border border-white/10 shadow">
 {accountName ? (t('crafting') || 'Crafting') : (t('locked') || 'Bloccato')}
 </span>
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (audioActive && accountName) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 setActiveTab('SELLING');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto", marginTop: '3mm' }}
 className={`absolute top-52 -right-20 sm:top-56 sm:right-[64px] group flex flex-col items-center transition-all z-20 pointer-events-auto ${accountName ? 'hover:scale-110' : 'opacity-40'}`}
 >
 <div className="-translate-y-[1mm] w-14 h-14 sm:w-18 sm:h-18 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-2xl group-hover:border-[#ff003c]">
 <DollarSign strokeWidth={2.8} className="h-7 w-7 sm:h-9 sm:w-9 text-[#ff003c]" style={{ filter: 'drop-shadow(0 0 12px rgba(255, 0, 60, 0.95)) drop-shadow(0 0 22px rgba(255, 0, 60, 0.65))' }} />
 </div>
 <span className="text-[11px] font-black text-white mt-1 uppercase tracking-wider bg-black/80 px-2 py-0.5 rounded-md border border-white/10 shadow">
 {accountName ? (t('selling') || 'Vendite') : (t('locked') || 'Bloccato')}
 </span>
 </button>
 </div>
 </div>
 );
};

interface SidebarProps {
 activeTab: PilotTab;
 setActiveTab: (tab: PilotTab) => void;
 accountName?: string;
 onLogout: () => void;
 audioActive: boolean;
 onToggleAudio: () => void;
  musicActive: boolean;
  onToggleMusic: () => void;
 currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}

const Sidebar: React.FC<SidebarProps> = ({ activeTab, setActiveTab, accountName, audioActive, musicActive, onToggleMusic, currentLang = 'IT' }) => {
  const jukeboxAnchorRef = React.useRef<HTMLDivElement | null>(null);
 const t = (key: string): string => { const lang = (typeof currentLang !== 'undefined' && currentLang) ? currentLang : 'IT'; const dict: any = (translations as any)?.[lang] || (translations as any)?.IT || {}; return dict[key] ?? ''; };

 const getItemStyle = (tab: PilotTab) => {
 return activeTab === tab
 ? 'bg-[#1e1e24] text-white font-black text-base shadow-sm'
 : 'text-[#9a9aa8] hover:bg-[#15151a] hover:text-white font-bold text-base';
 };

 const handleRestrictedTab = (tab: PilotTab) => {
 if (!accountName) return; 
 setActiveTab(tab);
 };

 // Sezioni in cui deve comparire SOLAMENTE il tasto Home (SET, Community, Assistenza e Impostazioni)
 const isLoggedIn = Boolean(accountName);

 const isUtilitySection = isLoggedIn && (['SET', 'COMMUNITY', 'ASSISTENZA', 'SETTING'] as PilotTab[]).includes(activeTab);
 
 // Sezioni in cui compaiono tutti i menu PRO completi
 
 const isProSection = isLoggedIn && ['MISSIONS', 'SCOUTING', 'ARENA', 'CALENDAR', 'SELLING', 'CRAFT', 'MY_CLUB', 'LIVE'].includes(activeTab);

 // In Home nessuno dei due è selezionato. Nelle altre pagine si accende quello giusto.
 const isSetSelected = activeTab === 'SET';
 const isProSelected = isProSection; // Acceso solo nelle sezioni PRO (spento in HOME)

 return (
 <aside className="w-68 bg-[#0a0a0c] border-r border-[#222228] flex flex-col justify-between shrink-0 h-screen sticky top-0 p-4 select-none z-30 overflow-hidden custom-scrollbar [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
 <div className="space-y-1.5">
 {/* LOGO E TASTI SET/PRO ATTACCATI IN ALTO */}
 <div className="space-y-0 px-1 pt-2">
 <div className="flex flex-col items-center text-center space-y-0 pb-1">
 <div 
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 if (audioActive) sounds.playClick();
 setActiveTab('HOME');
 }}
 className="flex flex-col items-center cursor-pointer p-1 rounded-2xl transition-all w-full origin-center hover:scale-105"
 >
 {/* Cerchio con bordo bianco/argento e glow identico alla Home */}
 <div 
 className="w-24 h-24 rounded-full overflow-hidden shrink-0 flex items-center justify-center bg-[#0a0a0c] border-[3px] border-zinc-200"
 style={{ filter: 'drop-shadow(0 0 2px rgba(99,102,241, 0.29)) brightness(1.1) contrast(1.05)' }}
 >
 <img 
 src="/logo.png" 
 alt="SorarePilot Logo" 
 className="w-full h-full object-cover scale-105" 
 onError={(e) => { e.currentTarget.style.display = 'none'; }} 
 />
 </div>

 {/* Scritta SorarePilot allargata e sovrapposta al bordo inferiore */}
 <div 
 className="relative z-10 -mt-16 w-full flex justify-center" 
 style={{ filter: 'drop-shadow(0 4px 1px rgba(0, 0, 0, 0.9)) drop-shadow(0 0 8px rgba(99,102,241, 0.29))' }}
 >
 <img 
 src="/title.png" 
 alt="SorarePilot Title" 
 className="w-[215px] max-w-none object-contain h-auto relative z-10" 
 style={{ imageRendering: 'auto', filter: 'brightness(1.5) contrast(1.1)' }}
 onError={(e) => { e.currentTarget.style.display = 'none'; }} 
 />
 </div>
 </div>
 </div>

 {/* TASTI SET E PRO NEUTRI IN HOME, CLICCABILI ENTRAMBI */}
 <div className="bg-[#121216] p-1.5 rounded-xl border border-[#222228] flex items-center justify-between text-sm font-bold text-zinc-400 -mt-[26px] relative z-10">
 <button 
 type="button" 
 onMouseEnter={() => { if (audioActive && accountName && !isSetSelected) sounds.playHover(); }}
 onClick={() => {
 if (!accountName || isSetSelected) return;
 if (audioActive) sounds.playClick();
 handleRestrictedTab('SET');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
 className={`w-1/2 py-1.5 rounded-lg text-center font-extrabold flex items-center justify-center space-x-1.5 transition-all ${
 !accountName ? 'opacity-40' : ''
 } ${isSetSelected ? 'bg-[#1c1c24] text-white shadow opacity-100' : 'hover:text-white opacity-70'}`}
 >
 <span className="text-[8px] bg-white text-black px-1.5 py-0.5 rounded font-black leading-tight">SET</span>
 <span>Set</span>
 </button>
 <button 
 type="button" 
 onMouseEnter={() => { if (audioActive && accountName && !isProSelected) sounds.playHover(); }}
 onClick={() => {
 if (!accountName || isProSelected) return;
 if (audioActive) sounds.playClick();
 setActiveTab('MISSIONS');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
 className={`w-1/2 py-1.5 rounded-lg text-center font-extrabold shadow flex items-center justify-center space-x-1.5 transition-all ${
 !accountName ? 'opacity-40' : ''
 } ${isProSelected ? 'bg-[#1c1c24] text-white opacity-100' : 'hover:text-white opacity-70 bg-transparent shadow-none'}`}
 >
 <span className="text-[8px] bg-white text-black px-1.5 py-0.5 rounded font-black leading-tight">PRO</span>
 <span>Pro</span>
 </button>
 </div>
 </div>

 {/* SE SIAMO IN SET, COMMUNITY, ASSISTENZA O IMPOSTAZIONI: MOSTRA SOLO IL TASTO HOME */}
 {/* TASTO HOME IN ALTO VISIBILE ANCHE NELLA PAGINA HOME */}
 {(!isUtilitySection && !isProSection) && (
 <nav className="space-y-0.5 pt-1">
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 if (audioActive) sounds.playClick();
 setActiveTab('HOME');
 }}
 className={`w-full px-4 py-2.5 rounded-xl flex items-center space-x-3.5 transition-all group cursor-pointer ${getItemStyle('HOME')}`}
 >
 <HomeIcon strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 7px rgba(255,255,255, 0.43)) drop-shadow(0 0 12px rgba(255,255,255, 0.29))' }} />
 <span>{t('home') || 'Home'}</span>
 </button>
 </nav>
 )}
 {isUtilitySection && (
 <nav className="space-y-0.5 pt-1">
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 if (audioActive) sounds.playClick();
 setActiveTab('HOME');
 }}
 className={`w-full px-4 py-2.5 rounded-xl flex items-center space-x-3.5 transition-all group cursor-pointer ${getItemStyle('HOME')}`}
 >
 <HomeIcon strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 7px rgba(255,255,255, 0.43)) drop-shadow(0 0 12px rgba(255,255,255, 0.29))' }} />
 <span>{t('home') || 'Home'}</span>
 </button>
 </nav>
 )}

 {/* SE SIAMO IN UNA SEZIONE PRO: MOSTRA TUTTI I MENU */}
 {isProSection && (
 <nav className="space-y-0.5 pt-1">
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 if (audioActive) sounds.playClick();
 setActiveTab('HOME');
 }}
 className={`w-full px-4 py-2.5 rounded-xl flex items-center space-x-3.5 transition-all group cursor-pointer ${getItemStyle('HOME')}`}
 >
 <HomeIcon strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 7px rgba(255,255,255, 0.43)) drop-shadow(0 0 12px rgba(255,255,255, 0.29))' }} />
 <span>{t('home') || 'Home'}</span>
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (audioActive && accountName) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 handleRestrictedTab('MISSIONS');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
 className={`w-full px-4 py-2.5 rounded-xl flex items-center space-x-3.5 transition-all group ${
 !accountName ? 'opacity-40' : ''
 } ${getItemStyle('MISSIONS')}`}
 >
 <Target strokeWidth={2.8} className="h-5 w-5 shrink-0 text-[#00bfff] transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 7px rgba(0,191,255, 0.43)) drop-shadow(0 0 12px rgba(0,191,255, 0.29))' }} />
 <span>{t('missions') || 'Missions'}</span>
 {!accountName && <Lock className="h-4 w-4 ml-auto text-zinc-500" />}
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (audioActive && accountName) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 handleRestrictedTab('SCOUTING');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
 className={`w-full px-4 py-2.5 rounded-xl flex items-center space-x-3.5 transition-all group ${
 !accountName ? 'opacity-40' : ''
 } ${getItemStyle('SCOUTING')}`}
 >
 <Search strokeWidth={2.8} className="h-5 w-5 shrink-0 text-[#00ff66] transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 7px rgba(0,255,102, 0.43)) drop-shadow(0 0 12px rgba(0,255,102, 0.29))' }} />
 <span>{t('scouting') || 'Scouting'}</span>
 {!accountName && <Lock className="h-4 w-4 ml-auto text-zinc-500" />}
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (audioActive && accountName) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 handleRestrictedTab('ARENA');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
 className={`w-full px-4 py-2.5 rounded-xl flex items-center space-x-3.5 transition-all group ${
 !accountName ? 'opacity-40' : ''
 } ${getItemStyle('ARENA')}`}
 >
 <Users strokeWidth={2.8} className="h-5 w-5 shrink-0 text-[#ffea00] transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 7px rgba(255,234,0, 0.43)) drop-shadow(0 0 12px rgba(255,234,0, 0.29))' }} />
 <span>{t('lineups') || 'Lineups'}</span>
 {!accountName && <Lock className="h-4 w-4 ml-auto text-zinc-500" />}
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (audioActive && accountName) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 handleRestrictedTab('SELLING');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
 className={`w-full px-4 py-2.5 rounded-xl flex items-center space-x-3.5 transition-all group ${
 !accountName ? 'opacity-40' : ''
 } ${getItemStyle('SELLING')}`}
 >
 <DollarSign strokeWidth={2.8} className="h-5 w-5 shrink-0 text-[#ff003c] transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 7px rgba(255,0,60, 0.43)) drop-shadow(0 0 12px rgba(255,0,60, 0.29))' }} />
 <span>{t('selling') || 'Selling'}</span>
 {!accountName && <Lock className="h-4 w-4 ml-auto text-zinc-500" />}
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (audioActive && accountName) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 handleRestrictedTab('CRAFT');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
 className={`w-full px-4 py-2.5 rounded-xl flex items-center space-x-3.5 transition-all group ${
 !accountName ? 'opacity-40' : ''
 } ${getItemStyle('CRAFT')}`}
 >
 <CraftingCapsuleIcon className="h-5 w-5 shrink-0" />
 <span>{t('crafting') || 'Crafting'}</span>
 {!accountName && <Lock className="h-4 w-4 ml-auto text-zinc-500" />}
 </button>
 </nav>
 )}

 {/* TASTI SECONDARI DELLA HOME (VISIBILI IN HOME E NELLE PAGINE DEDICATE) */}
 {(!isLoggedIn || activeTab === 'HOME' || isUtilitySection) && (
  <nav className="space-y-0.5 -mt-0.5">
 <button
 type="button"
 onMouseEnter={() => { if (accountName && audioActive) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 alert(t('guideInfo') || 'Guida & info');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
 className={`w-full px-4 py-2.5 rounded-xl flex items-center space-x-3.5 font-bold text-base transition-all group ${
 !accountName ? 'opacity-40 text-zinc-400' : 'text-[#9a9aa8] hover:bg-[#15151a] hover:text-white'
 }`}
 >
 <BookOpen strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 7px rgba(255,255,255, 0.43)) drop-shadow(0 0 12px rgba(255,255,255, 0.29))' }} />
 <span>{t('guideInfo') || 'Guida & info'}</span>
 {!accountName && <Lock className="h-4 w-4 ml-auto text-zinc-500" />}
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (accountName && audioActive) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 setActiveTab('COMMUNITY');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
 className={`w-full px-4 py-2.5 rounded-xl flex items-center space-x-3.5 transition-all group ${
 !accountName ? 'opacity-40 text-zinc-400 font-bold text-base' : getItemStyle('COMMUNITY')
 }`}
 >
 <MessageCircle strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 7px rgba(255,255,255, 0.43)) drop-shadow(0 0 12px rgba(255,255,255, 0.29))' }} />
 <span>{t('community') || 'Community'}</span>
 {!accountName && <Lock className="h-4 w-4 ml-auto text-zinc-500" />}
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (accountName && audioActive) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 setActiveTab('ASSISTENZA');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
 className={`w-full px-4 py-2.5 rounded-xl flex items-center space-x-3.5 transition-all group ${
 !accountName ? 'opacity-40 text-zinc-400 font-bold text-base' : getItemStyle('ASSISTENZA')
 }`}
 >
 <HelpCircle strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 7px rgba(255,255,255, 0.43)) drop-shadow(0 0 12px rgba(255,255,255, 0.29))' }} />
 <span>{t('support') || 'Assistenza'}</span>
 {!accountName && <Lock className="h-4 w-4 ml-auto text-zinc-500" />}
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (accountName && audioActive) sounds.playHover(); }}
 onClick={() => {
 if (!accountName) return;
 if (audioActive) sounds.playClick();
 setActiveTab('SETTING');
 }}
 style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
 className={`w-full px-4 py-2.5 rounded-xl flex items-center space-x-3.5 transition-all group ${
 !accountName ? 'opacity-40 text-zinc-400 font-bold text-base' : getItemStyle('SETTING')
 }`}
 >
 <Settings strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 7px rgba(255,255,255, 0.43)) drop-shadow(0 0 12px rgba(255,255,255, 0.29))' }} />
 <span>{t('settings') || 'Impostazioni'}</span>
 {!accountName && <Lock className="h-4 w-4 ml-auto text-zinc-500" />}
 </button>
 </nav>
 )}
 </div>
  {activeTab === 'HOME' && Boolean(accountName) && (
    <div ref={(el) => { jukeboxAnchorRef.current = el; if (typeof window !== "undefined") (window as any).__sorareJukeboxAnchorEl = el; }} className="-mt-2 w-full overflow-visible relative z-20">
      <img
        src="/jukebox-sidebar.jpg"
        alt="Juke Box Saturday Night"
        className="w-full h-[290px] object-cover object-[50%_45%] translate-y-8 mix-blend-lighten select-none pointer-events-none"
        style={{
          WebkitMaskImage: 'radial-gradient(ellipse 84% 86% at 50% 58%, #000 72%, rgba(0,0,0,0.25) 80%, transparent 96%), linear-gradient(to bottom, #000 0%, #000 35%, #000 100%)',
          WebkitMaskRepeat: 'no-repeat, no-repeat',
          WebkitMaskComposite: 'source-in',
          maskImage: 'radial-gradient(ellipse 84% 86% at 50% 58%, #000 72%, rgba(0,0,0,0.25) 80%, transparent 96%), linear-gradient(to bottom, #000 0%, #000 35%, #000 100%)',
          maskRepeat: 'no-repeat, no-repeat',
          maskComposite: 'intersect'
        }}
      />
      <div className="absolute z-[999] pointer-events-auto" style={{ top: '4.55cm', right: '91px', transform: 'none' }}>
        <style>{`.music-btn-hover[data-music-active="false"]:hover{background-color:#241423!important;border-color:rgba(255,56,203,0.55)!important;color:#f5a6e0!important;box-shadow:0 0 10px rgba(255,31,184,0.28),inset 0 0 6px rgba(255,56,203,0.12)!important;}`}</style>
        <button
          type="button"
          data-music-active={musicActive ? "true" : "false"}
          onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
      onMouseDown={(e) => { e.preventDefault(); const el = e.currentTarget; el.style.transition = 'none'; el.style.transform = 'scale(1.05)'; }}
      onMouseUp={(e) => { const el = e.currentTarget; el.style.transition = ''; el.style.transform = ''; }}
      onMouseLeave={(e) => { const el = e.currentTarget; el.style.transition = ''; el.style.transform = ''; }}
          onClick={onToggleMusic}
          title={musicActive ? (t('disableMusic') || 'Disattiva Musica') : (t('enableMusic') || 'Attiva Musica')}
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '16px',
            transform: 'none',
            backgroundColor: musicActive ? '#3a0b34' : '#16161a',
            borderColor: musicActive ? '#ff1fb8' : '#3f3f46',
            color: musicActive ? '#ff38cb' : '#d4d4d8',
            boxShadow: musicActive ? '0 0 18px rgba(255, 31, 184, 0.85), inset 0 0 10px rgba(255, 56, 203, 0.35)' : 'none'
          }}
          className="music-btn-hover rounded-2xl flex items-center justify-center transition-colors cursor-pointer border-2"
        >
          <Music className="w-6 h-6" />
        </button>
      </div>
    </div>
  )}
  {activeTab !== 'HOME' && activeTab !== 'MY_CLUB' && (
  <div className="pt-3 mt-2 border-t border-[#222228]">
  {accountName && (<button
  type="button"
  onMouseEnter={() => { if (accountName && audioActive) sounds.playHover(); }}
  onClick={() => {
  if (!accountName) return;
  if (audioActive) sounds.playClick();
  setActiveTab('MY_CLUB');
  }}
  style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
  title={t('goToMyClub') || 'Vai al tuo club'}
  className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3 bg-amber-600 hover:bg-amber-300 text-slate-10 font-black text-sm uppercase tracking-wider transition-all border-2 border-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.45)] hover:scale-[1.02] ${!accountName ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
  >
  <ShieldCheck className="h-6 w-6 shrink-0" />
  <span>{t('myClub') || 'Il Mio Club'}</span>
  {!accountName && <Lock className="h-4 w-4 ml-auto" />}
  </button>)}
  </div>
  )}
 </aside>
 );
};

const SetModule: React.FC<{ 
 cards: SorareCard[]; 
 audioActive: boolean;
 notifications: AppNotification[];
 onClearNotifications: () => void;
 currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}> = ({ cards, audioActive, notifications, onClearNotifications, currentLang: _currentLang = 'IT' }) => {
 void notifications; void _currentLang; void onClearNotifications;
 const [positionFilter, setPositionFilter] = useState<string>('ALL');
 const [searchQuery, setSearchQuery] = useState<string>('');

  const [setSubTab, setSetSubTab] = useState<'GALLERIA' | 'RICICLA'>('GALLERIA');
  const [sortMenuOpen, setSortMenuOpen] = useState<boolean>(false);
  const [setSortBy, setSetSortBy] = useState<'NOVITA' | 'LEVEL_HIGH' | 'LEVEL_LOW' | 'SPECIAL_EDITIONS' | 'L10_DESC' | 'PLAYER_NAME'>('NOVITA');
  const setPoolCards = useMemo(() => {
    const proRarities = new Set(['LIMITED', 'RARE', 'SUPER_RARE', 'UNIQUE']);
    const nbaPositions = new Set(['pg', 'sg', 'sf', 'pf', 'c', 'point guard', 'shooting guard', 'small forward', 'power forward', 'center']);
    const footballPositions = new Set(['goalkeeper', 'defender', 'midfielder', 'forward', 'gk', 'def', 'mid', 'fwd']);
    const isNbaOrOtherSport = (card: any) => {
      const sportText = [
        card?.sport,
        card?.player?.sport,
        card?.league?.sport,
        card?.competition,
        card?.league,
        card?.so5League?.displayName,
        card?.team,
        card?.club,
        card?.player?.club?.name,
        card?.player?.activeClub?.name,
        card?.slug,
        card?.pictureUrl,
        card?.imageUrl
      ].filter(Boolean).join(' ').toLowerCase();
      const rawPos = String(card?.position || card?.player?.position || '').trim().toLowerCase();
      if (/\b(nba|basketball|basket|wnba|mlb|baseball|nfl|american[\s_-]*football|nhl|hockey|point\s*guard|shooting\s*guard|small\s*forward|power\s*forward|center)\b/.test(sportText) || /\/nba\/|nba-card|basketball-card/.test(sportText)) return true;
      if (nbaPositions.has(rawPos)) return true;
      return false;
    };
    const isStrictFootballCard = (card: any) => {
      if (isNbaOrOtherSport(card)) return false;
      const sportText = [
        card?.sport,
        card?.player?.sport,
        card?.league?.sport,
        card?.competition,
        card?.league,
        card?.so5League?.displayName,
        card?.team,
        card?.club,
        card?.player?.club?.name,
        card?.player?.activeClub?.name,
        card?.slug,
        card?.pictureUrl,
        card?.imageUrl
      ].filter(Boolean).join(' ').toLowerCase();
      const pos = String(card?.position || card?.player?.position || '').trim().toLowerCase();
      if (/football|soccer|calcio/.test(sportText)) return true;
      return footballPositions.has(pos) && sportText.trim().length > 0;
    };
    return (cards || []).filter((card: any) => {
      const r = String(card?.rarity || card?.rarityTyped || card?.scarcity || card?.edition || '').trim().toUpperCase();
      if (proRarities.has(r)) return false;
      return isStrictFootballCard(card);
    });
  }, [cards]);

 const filteredSetCards = useMemo(() => {
  const q = searchQuery.trim().toLowerCase();
  const list = setPoolCards.filter((card) => {
    if (positionFilter !== 'ALL' && String(card.position || '') !== positionFilter) return false;
    if (q) {
      const hay = `${card.name || ''} ${card.team || ''} ${card.position || ''} ${card.serialNumber ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const getAvg = (c: any) => {
    const val = Number(c?.l10Average ?? c?.averageScore ?? c?.l5Average ?? 0);
    return Number.isFinite(val) ? val : 0;
  };
  const getName = (c: any) => String(c?.name || c?.player?.displayName || '').trim();
  const isSpecial = (c: any) => {
    if (Boolean(c?.specialEdition || c?.isSpecialEdition)) return true;
    const standardTokens = /^(common|classic|in-season|in season|standard|limited|rare|super_rare|super rare|unique)$/i;
    const candidateStrings = [
      c?.cardSubtitle,
      c?.edition,
      c?.scarcity,
      c?.rarityTyped,
      c?.rarity,
      c?.name,
      c?.slug,
      c?.season?.name
    ].map((v) => String(v || '').trim()).filter(Boolean);

    if (candidateStrings.some((val) => !standardTokens.test(val) && /(special|edition|\bed\b|celebration|most[\s_-]*wanted|divination|wntr|winter|all[\s_-]*star|legend|rookie|promo|event|set[\s_-]*card|exclusive)/i.test(val))) {
      return true;
    }
    const sub = String(c?.cardSubtitle || '').trim();
    if (sub && !standardTokens.test(sub)) return true;
    const ed = String(c?.edition || c?.scarcity || '').trim().toLowerCase();
    return Boolean(ed && !['common', 'limited', 'rare', 'super_rare', 'super rare', 'unique', 'classic', 'in-season', 'in season', 'set'].includes(ed));
  };

  if (setSortBy === 'SPECIAL_EDITIONS') {
    return [...list].sort((a, b) => {
      const diff = Number(isSpecial(b)) - Number(isSpecial(a));
      return diff !== 0 ? diff : getName(a).localeCompare(getName(b), 'it', { sensitivity: 'base' });
    });
  }
  if (setSortBy === 'L10_DESC') {
    return [...list].sort((a, b) => {
      const diff = getAvg(b) - getAvg(a);
      return diff !== 0 ? diff : getName(a).localeCompare(getName(b), 'it', { sensitivity: 'base' });
    });
  }
  if (setSortBy === 'PLAYER_NAME') {
    return [...list].sort((a, b) => getName(a).localeCompare(getName(b), 'it', { sensitivity: 'base' }));
  }
  return list;
}, [setPoolCards, positionFilter, searchQuery, setSortBy]);

 return (
 <div className="space-y-6 w-full">
 <div className="bg-[#16161a] border border-[#2a2a32] px-6 py-5 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-white shadow-md">
  <div>
    <h2 className="text-2xl font-black tracking-tight text-white">Set - Carte Collezione</h2>
    <p className="text-xs text-zinc-400 mt-1">
      {setSubTab === 'GALLERIA'
        ? `Collezione completa delle carte Set (${filteredSetCards.length} mostrate su ${setPoolCards.length} totali).`
        : `Modalità  Ricicla — Tutte le carte del set disponibili (${filteredSetCards.length} su ${setPoolCards.length}).`}
    </p>
  </div>

  <div className="px-4 py-2 rounded-xl bg-[#202026] border border-amber-500/40 text-xs font-extrabold text-amber-400 self-start sm:self-auto whitespace-nowrap">
    Totale Carte Set: {filteredSetCards.length} / {setPoolCards.length}
  </div>
</div>

<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
  <div className="flex flex-wrap items-center gap-2.5">
    <button
      type="button"
      onClick={() => { if (audioActive) sounds.playClick(); setSetSubTab('GALLERIA'); }}
      className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
        setSubTab === 'GALLERIA'
          ? 'bg-[#f59e0b] text-zinc-950 shadow-sm'
          : 'bg-[#16161a] text-zinc-300 border border-[#2a2a32] hover:border-zinc-500 hover:text-white'
      }`}
    >
      GALLERIA
    </button>
    <button
      type="button"
      onClick={() => { if (audioActive) sounds.playClick(); setSetSubTab('RICICLA'); }}
      className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
        setSubTab === 'RICICLA'
          ? 'bg-[#f59e0b] text-zinc-950 shadow-sm'
          : 'bg-[#16161a] text-zinc-300 border border-[#2a2a32] hover:border-zinc-500 hover:text-white'
      }`}
    >
      RICICLA
    </button>
  </div>

  <div className="relative self-start sm:self-auto">
  <button
    type="button"
    onClick={() => { if (audioActive) sounds.playClick(); setSortMenuOpen((prev) => !prev); }}
    className="inline-flex items-center gap-2.5 bg-[#1b1c24] hover:bg-[#23242f] border border-[#2f303d] text-white text-xs font-bold px-4 py-2 rounded-lg shadow-sm cursor-pointer transition-colors"
  >
    <span>
      {setSortBy === 'NOVITA' && 'Novità'}
      {setSortBy === 'LEVEL_HIGH' && 'Livello più alto'}
      {setSortBy === 'LEVEL_LOW' && 'Livello più basso'}
      {setSortBy === 'SPECIAL_EDITIONS' && 'Edizioni Speciali'}
      {setSortBy === 'L10_DESC' && 'Punteggio medio massimo'}
      {setSortBy === 'PLAYER_NAME' && 'Nome del giocatore'}
    </span>
    <span className="text-[10px] text-zinc-300 leading-none">{sortMenuOpen ? '▲' : '▼'}</span>
  </button>

  {sortMenuOpen && (
    <div className="absolute right-0 mt-2 w-64 rounded-xl bg-[#181922] border border-[#2c2d3a] shadow-2xl py-2 z-40">
      {[
        { id: 'NOVITA', label: 'Novità' },
        { id: 'LEVEL_HIGH', label: 'Livello più alto' },
        { id: 'LEVEL_LOW', label: 'Livello più basso' },
        { id: 'SPECIAL_EDITIONS', label: 'Edizioni Speciali' },
        { id: 'L10_DESC', label: 'Punteggio medio massimo' },
        { id: 'PLAYER_NAME', label: 'Nome del giocatore' },
      ].map((opt) => {
        const selected = setSortBy === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => {
              if (audioActive) sounds.playClick();
              setSetSortBy(opt.id as any);
              setSortMenuOpen(false);
            }}
            className={`w-full px-4 py-2.5 flex items-center justify-between text-left text-xs transition-colors cursor-pointer ${
              selected
                ? 'bg-[#2a2744] text-white font-semibold'
                : 'text-zinc-200 hover:bg-[#22232f]'
            }`}
          >
            <span>{opt.label}</span>
            <span
              className={`w-4 h-4 rounded-full flex items-center justify-center border ${
                selected ? 'border-indigo-400' : 'border-zinc-500'
              }`}
            >
              {selected && <span className="w-2 h-2 rounded-full bg-indigo-400" />}
            </span>
          </button>
        );
      })}
    </div>
  )}
</div>
</div>

<div className="bg-[#16161a] border border-[#2a2a32] p-4 rounded-2xl space-y-3">
  <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
    <input
      type="text"
      value={searchQuery}
      onChange={(e) => setSearchQuery(e.target.value)}
      placeholder="Filtra per giocatore o squadra..."
      className="flex-1 bg-[#0e0e12] border border-[#282834] focus:border-zinc-500 rounded-xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 outline-none"
    />
    <div className="flex flex-wrap items-center gap-2">
      <PilotSelect value={positionFilter} onChange={(val) => { if (audioActive) sounds.playClick(); setPositionFilter(val as any); }} className="min-w-[185px]" buttonClassName="bg-[#0e0e12] border-[#282834] focus:border-zinc-500 rounded-xl px-3.5 py-2.5 text-xs font-black uppercase tracking-wider text-zinc-200" options={[{ value: 'ALL', label: 'TUTTE LE POSIZIONI' }, { value: 'Goalkeeper', label: 'PORTIERE' }, { value: 'Defender', label: 'DIFENSORE' }, { value: 'Midfielder', label: 'CENTROCAMPISTA' }, { value: 'Forward', label: 'ATTACCANTE' }]} />
      <button
        type="button"
        onClick={() => {
          if (audioActive) sounds.playClick();
          setSearchQuery('');
          setPositionFilter('ALL');
          setSetSortBy('NOVITA');
        }}
        className="px-4 py-2.5 rounded-xl bg-[#0e0e12] hover:bg-[#1c1c24] border border-[#282834] text-[11px] font-black uppercase tracking-wider text-zinc-300 cursor-pointer"
      >
        RESET PARAMETRI
      </button>
    </div>
  </div>
</div>

 {filteredSetCards.length === 0 ? (
 <div className="bg-[#16161a] border border-[#2a2a32] p-14 rounded-2xl flex flex-col items-center justify-center text-center shadow-md space-y-2.5">
 <div className="w-14 h-14 rounded-2xl bg-white/5 text-zinc-300 border border-white/10 flex items-center justify-center text-xs font-black uppercase">
 SET
 </div>
 <h3 className="text-lg font-black text-white">Nessuna carta del set trovata</h3>
 <p className="text-xs text-zinc-400 max-w-md">
 {setPoolCards.length === 0
 ? "Non ci sono carte Set sincronizzate per questo account."
 : "Nessuna carta corrisponde ai filtri selezionati. Prova ad azzerare la ricerca o il filtro posizione."}
 </p>
 </div>
 ) : (
 <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5 px-3 sm:px-5">
 {filteredSetCards.map((card) => {
 const imgSrc = card.pictureUrl || card.imageUrl || 'https://images.sorare.com/cards/default.png';
 return (
 <div
 key={String(card.id || card.slug || `${card.name}-${card.serialNumber ?? ''}`)}
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 className="bg-[#16161a] border border-[#2a2a32] p-3 rounded-2xl overflow-visible flex flex-col items-center space-y-1.5 shadow-lg"
 >
 <div className="w-full max-w-[180px] aspect-[5/8] overflow-visible p-1 flex items-center justify-center relative">
 <img
 src={imgSrc}
 alt={card.name}
 loading="lazy"
 className="w-full h-full object-contain"
 onError={(e) => { e.currentTarget.src = 'https://images.sorare.com/cards/default.png'; }}
 />
 </div>
 <div className="w-full space-y-1.5 pt-0.5 text-left">
 <p className="text-xs font-black text-white truncate text-center">{card.name}</p>
 <div className="flex items-center justify-center gap-1.5 flex-wrap">
 <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-extrabold ${
 (card.l10Average || 0) >= 60
 ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
 : (card.l10Average || 0) >= 45
 ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30'
 : 'bg-zinc-700/60 text-zinc-200 border border-zinc-600/50'
 }`}>
 <span className="inline-flex items-end gap-[1.5px] h-2.5">
 <span className="w-[2px] h-1 bg-current opacity-60 rounded-xs" />
 <span className="w-[2px] h-1.5 bg-current opacity-75 rounded-xs" />
 <span className="w-[2px] h-2 bg-current opacity-90 rounded-xs" />
 <span className="w-[2px] h-2.5 bg-current rounded-xs" />
 </span>
 {card.l10Average ?? 0}
 </span>
 {Number(card.xpBonus || 0) > 0 && (
 <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-200 border border-zinc-700">
 +{card.xpBonus}%
 </span>
 )}
 {Number(card.l5Average || 0) > 0 && (
 <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/25">
 {card.l5Average}
 </span>
 )}
 </div>
 <div className="flex items-center gap-1.5 text-[11px] text-zinc-300 px-0.5 min-h-[18px]">
 <span className="text-zinc-500 font-bold leading-none"> · </span>
 {Number(card.priceEur || 0) > 0 ? (
 <span className="truncate font-semibold text-white">
 {Number(card.priceEth || (Number(card.priceEur) / 2800)).toFixed(4).replace('.', ',')} ETH{' '}
 <span className="text-zinc-400 font-normal">
 {Number(card.priceEur).toFixed(2).replace('.', ',')} € 
 </span>
 </span>
 ) : (
 <span className="text-[10px] text-zinc-500 truncate">{card.position}</span>
 )}
 </div>
 </div>
 </div>
 );
 })}
 </div>
 )}
 </div>
 );
};

interface DailyMissionsModuleProps {
  isAccountSyncing?: boolean;
 cards: SorareCard[];
 missions: DailyMission[];
 setMissions: React.Dispatch<React.SetStateAction<DailyMission[]>>;
 token: string;
 audioActive: boolean;
 notifications: AppNotification[];
 onClearNotifications: () => void;
 currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}



const MISSIONS_FOOTBALL_URL = "https://sorare.com/it/football/play/missions/play/limited";

const isFootballMission = (m: any): boolean => {
  const title = String((m && (m.title || m.titolo || m.label || m.name)) || "").toLowerCase();
  const desc = String((m && (m.description || m.descrizione || "")) || "").toLowerCase();
  const sport = String((m && (m.sport || m.discipline || m.league || "")) || "").toLowerCase();
  const url = String((m && (m.url || m.sourceUrl || "")) || "").toLowerCase();
  const blob = `${title} ${desc} ${sport} ${url}`;

  if (/\/(basketball|baseball|nba|mlb|nfl|nhl)\b/i.test(url)) return false;
  if (/\b(nba|basketball|basket|mlb|baseball|nfl|nhl|hockey|dnp plus)\b/i.test(blob)) return false;
  if (/\/football\//i.test(url) || /\b(football|calcio|soccer|decisive|intercett[oi]|intercept(?:ion)?|assist|dribbling|clean sheet|tackle|gol|goal|passagg\w*|duell\w*|missione\s+giornaliera|tutte\s+le\s+partite)\b/i.test(blob)) {
    return true;
  }
  return false;
};

const isFakeDashboardMission = (m: any): boolean => {
  const title = String((m && (m.title || m.titolo || m.label || m.name)) || "").replace(/\s+/g, " ").trim();
  const desc = String((m && (m.description || m.descrizione || "")) || "").replace(/\s+/g, " ").trim();
  if (!title) return true;
  if (!isFootballMission(m)) return true;
  if (/^\(?\d+\)?$/.test(title)) return true;
  if (/^(richiesto|required|limited|rare|common|serie|giornaliero)(\s*\(?\d+\)?)?$/i.test(title)) return true;
  if (/^earn\s+\d+\s+xp\b/i.test(title)) return true;
  if (/^earn\s+\d+\s+xp\b/i.test(desc) && title.length <= 6) return true;
  return false;
};

const setGlobalMissionsSyncing = (val: boolean) => {
  try {
    (window as any).__sorareMissionsSyncing = val;
    window.dispatchEvent(new CustomEvent('sorarepilot:missions-sync-state', { detail: Boolean(val) }));
  } catch {}
};
const getGlobalMissionsSyncing = (): boolean => {
  try { return Boolean((window as any).__sorareMissionsSyncing); } catch { return false; }
};

const clearGlobalMissionsSyncing = () => {
  try {
    (window as any).__sorareMissionsSyncing = false;
    const acct = localStorage.getItem('sorare_account_name') || 'default';
    localStorage.removeItem(getMissionsSyncKey(acct));
    window.dispatchEvent(new CustomEvent('sorarepilot:missions-sync-state', { detail: false }));
  } catch {}
};

const getMissionsSyncKey = (acct?: string) => `sorarepilot_missions_sync_until_${(acct || 'default').trim() || 'default'}`;

const DailyMissionsModule: React.FC<DailyMissionsModuleProps> = ({ 
 isAccountSyncing = false,
  cards, 
 missions, 
 setMissions, 
 token, 
 audioActive, 
 notifications, 
 onClearNotifications,
 currentLang = 'IT'
}) => {
 void audioActive; void notifications; void onClearNotifications;
 const t = (key: string) => translations[currentLang]?.[key] || translations['IT']?.[key] || key;

 const [activeSubTab, setActiveSubTab] = useState<'DAILY' | 'COLLECTION'>('DAILY');
 const [replacingSlot, setReplacingSlot] = useState<{ missionId: string; slotIndex: number } | null>(null);
 const [searchQuery, setSearchQuery] = useState('');
 const [isSubmitting, setIsSubmitting] = useState(false);
 const [submitStatus, setSubmitStatus] = useState<string | null>(null);

 const proCards = cards.filter((c) => {
 const r = (c.rarity || '').toUpperCase();
 return r !== 'SET' && r !== 'COMMON';
 });

  const getTodayKey = (): string => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const isGameToday = (card: SorareCard): boolean => {
    const rawDate = card.upcomingGameDate || (card as any).nextGameDate || null;
    if (!rawDate) return false;
    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) return false;
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}` === getTodayKey();
  };

  const isCardFreeAndAvailable = (card: SorareCard, alreadyUsedIds: Set<string>): boolean => {
    if (!card.isAvailable || !card.hasUpcomingGame || !isGameToday(card)) return false;
    if ((card as any).hasX) return false;
    if (card.isListedForSale) return false;
    if (card.isInOffer) return false;
    if (alreadyUsedIds.has(card.id)) return false;
    return true;
  };

 const calculateAdvancedMissionScore = (card: SorareCard, type: MissionType): number => {
 let score = 0;
 if (card.isHome) score += 30;

 if (type === 'GOALS') {
 if (card.position === 'Forward') score += 100;
 else if (card.position === 'Midfielder') score += 40;
 else if (card.position === 'Defender') score += 0;
 else if (card.position === 'Goalkeeper') score -= 200;
 } else if (type === 'PASSES' || type === 'ATTACK_PASSES') {
 if (card.position === 'Midfielder') score += 40; 
 else if (card.position === 'Defender') score += 100; 
 else score += 0; 
 } else if (type === 'TACKLES') {
 if (card.position === 'Defender' || card.position === 'Midfielder') score += 90;
 else score += 10; 
 } else if (type === 'DECISIVE') {
 score += (card.l5Average * 2);
 }

 score += (card.l10Average * 0.4);
 score += (card.l5Average * 0.6);
 const decisiveL10Count = (card as any).decisiveL10Count || 0;
 score += (decisiveL10Count * 105);

 return score;
 };

 const executeAutoFill = (): DailyMission[] => {
 if (proCards.length === 0 || missions.length === 0) return missions;
 const usedCardIds = new Set<string>();

 return missions.filter((m) => (!isFakeDashboardMission(m) && isFootballMission(m)) || String(m?.id || '').startsWith('ext-')).map((mission) => {
 const state = (mission as any).aasmState;
 if (mission.completed || state === 'started') {
 return mission;
 }

 const eligible = proCards.filter((c) => isCardFreeAndAvailable(c, usedCardIds));
 
 eligible.sort((a, b) => {
 const scoreA = calculateAdvancedMissionScore(a, mission.type);
 const scoreB = calculateAdvancedMissionScore(b, mission.type);
 if (scoreB !== scoreA) return scoreB - scoreA;
 return b.l5Average - a.l5Average;
 });

 const selected: (SorareCard | null)[] = [null, null, null];
 for (let i = 0; i < 3; i++) {
 if (eligible[i]) {
 selected[i] = eligible[i];
 usedCardIds.add(eligible[i].id);
 }
 }

 const filledCount = selected.filter(Boolean).length;
 return {
 ...mission,
 selectedCards: selected,
 completed: filledCount === 3,
 };
 });
 };

 const handleRefreshMissions = async () => {
  setGlobalMissionsSyncing(true);
 try { const acct = localStorage.getItem('sorare_account_name') || 'default'; localStorage.setItem(getMissionsSyncKey(acct), String(Date.now() + 120000)); } catch {} setSubmitStatus(t('syncingMissions'));

 try {
      const extResp: any = await new Promise((resolve) => {
        const requestId = `scrape-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const timer = setTimeout(() => {
          window.removeEventListener('message', onMsg);
          resolve(null);
        }, 4500);
        function onMsg(ev: MessageEvent) {
          if (ev.source !== window || !ev.data) return;
          if (ev.data.source === 'sorarepilot-ext' && ev.data.type === 'SORAREPILOT_EXT_ACK' && ev.data.requestId === requestId) {
            clearTimeout(timer);
            window.removeEventListener('message', onMsg);
            resolve(ev.data.response || null);
          }
        }
        window.addEventListener('message', onMsg);
        window.postMessage({
          source: 'sorarepilot-app',
          type: 'SORAREPILOT_EXT_COMMAND',
          requestId,
          payload: { type: 'SCRAPE_MISSIONS_NOW' }
        }, '*');
      });
      if (extResp && extResp.ok && Array.isArray(extResp.missioni) && extResp.missioni.length > 0) {
        const extHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) extHeaders.Authorization = 'Bearer ' + token;
        await fetch(`${API_BASE_URL}/api/extension/missions`, {
          method: 'POST',
          headers: extHeaders,
          body: JSON.stringify({
            token,
            missioni: extResp.missioni,
            sourceUrl: MISSIONS_FOOTBALL_URL })
        }).catch(() => {});
      }

 const response: Response = await fetch(`${API_BASE_URL}/api/fetch-missions`, {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ token: token, forceRefresh: true, sourceUrl: MISSIONS_FOOTBALL_URL, sport: 'football' }),
 });

 const text = await response.text();
 if (!text) throw new Error('Empty response');

 let data = JSON.parse(text);
 if (!response.ok) throw new Error(data.error || 'Error');

 const rawFetched = Array.isArray(data?.missions) ? data.missions : (Array.isArray(data) ? data : []);
      const fetchedList = rawFetched.filter((m: any) => {
        if (!m || typeof m !== 'object') return false;
        const titleStr = String(m.title || m.titolo || '').trim();
        if (!titleStr) return false;
        return true;
      });
      if (fetchedList.length === 0) {
        let recoveredMissions: any[] = Array.isArray(missions) && missions.length > 0 ? missions : [];
        if (recoveredMissions.length === 0) {
          try {
            const day = getMissionDayKey(new Date(), 9);
            const acct = localStorage.getItem('sorare_account_name') || 'default';
            const rawCache = localStorage.getItem(`sorarepilot_daily_missions_${acct}_${day}`);
            const parsed = rawCache ? JSON.parse(rawCache) : null;
            if (Array.isArray(parsed) && parsed.length > 0) {
              recoveredMissions = parsed;
            }
          } catch {}
        }
        if (recoveredMissions.length > 0) {
          try {
            const acct = localStorage.getItem('sorare_account_name') || 'default';
            const day = new Date().toISOString().slice(0, 10);
            localStorage.removeItem(`sorarepilot_daily_missions_${acct}_${day}`);
          } catch {}
          setMissions([]);
        } else {
          setMissions([]);
        }
        return;
      }
 if (Array.isArray(fetchedList)) {
 const formattedMissions = fetchedList.map((m: any) => ({
 id: m.id || (m.titolo || m.title || 'missione').toLowerCase().replace(/\s+/g, '-'),
 title: m.title || m.titolo || 'Mission',
 type: m.type || 'DECISIVE',
 description: m.description || m.descrizione || '',
 reward: m.reward || 'Reward',
 requiredCount: 3,
 selectedCards: m.selectedCards || [null, null, null],
 completed: m.completed || false,
 fixtureSlug: m.fixtureSlug || null,
 gameWeek: m.gameWeek ?? null,
 aasmState: m.aasmState || null,
 endDate: m.endDate || null
 }));

 const normalizeMissionTitle = (m: any) =>
        String((m && (m.title || m.titolo || m.label || m.name)) || "")
          .toLowerCase()
          .replace(/\s+/g, " ")
          .trim();

      const filteredFormatted = formattedMissions.filter((m: any) => !isFakeDashboardMission(m));
      const extNormalized = (Array.isArray(extResp?.missioni) ? extResp.missioni : [])
        .filter((m: any) => !isFakeDashboardMission(m))
        .map((m: any, i: number) => ({
          id: m?.id || `ext-${i}-${normalizeMissionTitle(m).replace(/[^a-z0-9]+/g, "-")}`,
          title: String(m?.title || m?.titolo || m?.label || m?.name || "").trim(),
          description: String(m?.description || m?.descrizione || "").trim(),
          type: (m?.type || "DECISIVE") as MissionType,
          progress: typeof m?.progress === "number" ? m.progress : 0,
          total: typeof m?.total === "number" ? m.total : 3,
          reward: String(m?.reward || m?.ricompensa || "XP / Essence"),
          slots: Array.isArray(m?.slots) ? m.slots : [null, null, null],
          completed: Boolean(m?.completed),
        }));

      const mergedByTitle = new Map<string, any>();
      for (const m of filteredFormatted) {
        const key = normalizeMissionTitle(m);
        if (key) mergedByTitle.set(key, m);
      }
      for (const m of extNormalized) {
        const key = normalizeMissionTitle(m);
        if (key && !mergedByTitle.has(key)) mergedByTitle.set(key, m);
      }
      const allMerged = Array.from(mergedByTitle.values());
      const droppedByFootballFilter = allMerged.filter((m: any) => !isFootballMission(m));
      if (droppedByFootballFilter.length > 0) console.info("[SorarePilot] droppedByFootballFilter:", droppedByFootballFilter.map((x: any) => ({ title: x.title, desc: x.description })));
      const extKeys = new Set(extNormalized.map((m: any) => normalizeMissionTitle(m)).filter(Boolean));
      const mergedMissions = allMerged.filter((m: any) => {
        const key = normalizeMissionTitle(m);
        if (key && extKeys.has(key)) return true;
        return isFootballMission(m);
      });

      console.info("[SorarePilot] missions merge:", {
        fetchCount: filteredFormatted.length,
        extCount: extNormalized.length,
        mergedCount: mergedMissions.length,
        fetchTitles: filteredFormatted.map((m: any) => m.title),
        extTitles: extNormalized.map((m: any) => m.title),
      });

      const candidateMissions = mergedMissions.length > 0 ? mergedMissions : filteredFormatted;
      if (candidateMissions.length === 0 && missions.length > 0) {
        setSubmitStatus(t('missionsUpdatedSuccess')); try { const acct = localStorage.getItem('sorare_account_name') || 'default'; localStorage.removeItem(getMissionsSyncKey(acct)); setIsMissionsSyncActive(false); clearGlobalMissionsSyncing(); } catch {}
        return;
      }
      console.info("[SorarePilot] candidateMissions:", candidateMissions.map((x: any) => ({ title: x.title, type: x.type, id: x.id })));
      setMissions(candidateMissions);
      setSubmitStatus(`${candidateMissions.length} ${t('missionsUpdatedSuccess')}`); try { const acct = localStorage.getItem('sorare_account_name') || 'default'; localStorage.removeItem(getMissionsSyncKey(acct)); setIsMissionsSyncActive(false); clearGlobalMissionsSyncing(); } catch {}
 }
 } catch (error: any) {
 setSubmitStatus(`Errore: ${error.message}`); try { const acct = localStorage.getItem('sorare_account_name') || 'default'; localStorage.removeItem(getMissionsSyncKey(acct)); setIsMissionsSyncActive(false); clearGlobalMissionsSyncing(); } catch {}
 }
 };

  const missionSyncRef = React.useRef<() => Promise<any> | void>(() => {});
  missionSyncRef.current = () => handleRefreshMissions();
  const missionSyncLockRef = React.useRef(false);

  const [isMissionsSyncActive, setIsMissionsSyncActive] = React.useState<boolean>(() => {
    try {
      const acct = localStorage.getItem('sorare_account_name') || 'default';
      return (getGlobalMissionsSyncing() || (getGlobalMissionsSyncing() || Number(localStorage.getItem(getMissionsSyncKey(acct)) || '0') > Date.now()));
    } catch {
      return false;
    }
  });

  React.useEffect(() => {
    const syncStateFromStorage = () => {
      try {
        const acct = localStorage.getItem('sorare_account_name') || 'default';
        const until = Number(localStorage.getItem(getMissionsSyncKey(acct)) || '0');
        const active = until > Date.now() || getGlobalMissionsSyncing();
        setIsMissionsSyncActive(active);
        if (active) {
          setSubmitStatus((prev) => prev || t('syncingMissions'));
        } else {
          clearGlobalMissionsSyncing();
          setIsMissionsSyncActive(false);
          setSubmitStatus((prev) => (prev === t('syncingMissions') ? null : prev));
        }
      } catch {}
    };
    syncStateFromStorage();
    const intervalId = window.setInterval(syncStateFromStorage, 1000);
    const onSyncMissions = () => {
      if (missionSyncLockRef.current) return;
      missionSyncLockRef.current = true;
      setGlobalMissionsSyncing(true);
      try {
        const acct = localStorage.getItem('sorare_account_name') || 'default';
        localStorage.setItem(getMissionsSyncKey(acct), String(Date.now() + 120000));
        setIsMissionsSyncActive(true);
        setSubmitStatus(t('syncingMissions'));
      } catch {}
      Promise.resolve(missionSyncRef.current()).finally(() => {
        missionSyncLockRef.current = false;
        clearGlobalMissionsSyncing();
        setIsMissionsSyncActive(false);
        setSubmitStatus((prev) => (prev === t('syncingMissions') ? null : prev));
      });
    };
    window.addEventListener('sorarepilot:sync-missions', onSyncMissions);
    return () => { window.clearInterval(intervalId); window.removeEventListener('sorarepilot:sync-missions', onSyncMissions); };
  }, []);

 const handleSelectAndSubmit = async () => {
 if (proCards.length === 0) return;
 if (missions.length === 0) return;
 const elig = proCards.filter((c) => c.isAvailable && c.hasUpcomingGame === true && isGameToday(c) && !(c as any).hasX);
 if (elig.length < 3) { setSubmitStatus(t('noCardsAvailableForMission')); return; }
 setIsSubmitting(true); setSubmitStatus(null);
 const nextM = executeAutoFill(); setMissions(nextM);
 const payload = nextM.filter((m: any) => m.aasmState !== 'started' && Array.isArray(m.selectedCards) && m.selectedCards.some(Boolean)).map((m: any) => { const rawCards = m.selectedCards ? m.selectedCards : []; const ch = rawCards.filter(Boolean) as SorareCard[]; return { missionId: m.id, title: m.title, type: m.type, fixtureSlug: m.fixtureSlug || null, gameWeek: m.gameWeek ?? null, aasmState: m.aasmState || null, cardIds: ch.map((c) => c.id), cards: ch.map((c) => ({ id: c.id, name: c.name, slug: c.slug || null, team: c.team || null, position: c.position || null, rarity: c.rarity || null })) }; });
 if (payload.length === 0) { setSubmitStatus(t('noEligibleCardsToSend')); setIsSubmitting(false); return; }
 try {
 const h: Record<string, string> = { 'Content-Type': 'application/json' };
 if (token) h.Authorization = 'Bearer ' + token;
 const r = await fetch(API_BASE_URL + '/api/submit-missions', { method: 'POST', headers: h, body: JSON.stringify({ token: token, submissions: payload }) });
 const out = await r.json().catch(() => ({}));
 const queueItems = payload.map((m, idx) => ({ id: String(idx), label: m.title ? m.title : ('Missione #' + (idx + 1)), mission: m }));
 if (!r.ok) {
   startMissionsFlow(queueItems);
   setSubmitStatus('Auth ' + r.status + ' (fallback estensione): ' + (out.error ? out.error : 'Error'));
   return;
 }
 startMissionsFlow(queueItems);
 playInsertCoinReady(audioActive); setSubmitStatus(formatInsertCoinReady('Missioni inviate sull app'));
 } catch (err: any) { setSubmitStatus('Error: ' + err.message); } finally { setIsSubmitting(false); }
 };
 const handleClearAllMissions = () => {
 void audioActive;
 setMissions((prev) =>
 prev.map((mission) => ({
 ...mission,
 selectedCards: [null, null, null],
 completed: false,
 }))
 );
 setSubmitStatus(t('missionsCleared'));
 };

 const handleSelectReplacementCard = (card: SorareCard) => {
 if (!replacingSlot) return;

 setMissions((prev) =>
 prev.map((mission) => {
 if (mission.id !== replacingSlot.missionId) return mission;
 const safeCards = mission.selectedCards || [null, null, null];
 const newSelected = [...safeCards];
 newSelected[replacingSlot.slotIndex] = card;
 const filledCount = newSelected.filter(Boolean).length;

 return {
 ...mission,
 selectedCards: newSelected,
 completed: filledCount === 3,
 };
 })
 );

 setReplacingSlot(null);
 setSearchQuery('');
 };

 const getRarityBadge = (rarity: string) => {
 switch (rarity) {
 case 'LIMITED': return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
 case 'RARE': return 'bg-red-500/20 text-red-400 border-red-500/30';
 case 'SUPER_RARE': return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
 case 'UNIQUE': return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
 default: return 'bg-[#282834] text-zinc-300 border-zinc-700';
 }
 };

 const getAvailableReplacementCards = (): SorareCard[] => {
 if (!replacingSlot) return [];
 const usedCardIds = new Set<string>();
 missions.forEach((m) => {
 const safeCards = m.selectedCards || [];
 safeCards.forEach((c, idx) => {
 if (c && !(m.id === replacingSlot.missionId && idx === replacingSlot.slotIndex)) {
 usedCardIds.add(c.id);
 }
 });
 });

 return proCards
 .filter((c) => isCardFreeAndAvailable(c, usedCardIds))
 .filter((c) => c.name.toLowerCase().includes(searchQuery.toLowerCase()) || c.team.toLowerCase().includes(searchQuery.toLowerCase()))
 .sort((a, b) => b.l5Average - a.l5Average);
 };

 return (
 <div className="space-y-6 w-full">
 <div className="flex justify-end items-center mb-2">
 </div>
 <div className="bg-[#16161a] border border-[#2a2a32] p-8 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shadow-md">
 <div className="flex items-center space-x-4">
 <div className="w-14 h-14 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-xl shrink-0">
 <Target strokeWidth={2.8} className="h-7 w-7 text-[#00bfff]" style={{ filter: 'drop-shadow(0 0 12px rgba(0, 191, 255, 0.95)) drop-shadow(0 0 22px rgba(0, 191, 255, 0.65))' }} />
 </div>
 <div>
 <h2 className="text-2xl font-bold text-white">{t('missionsManager')}</h2>
 <p className="text-xs text-zinc-400 mt-1">{t('missionsManagerSubtitle')}</p>
 </div>
 </div>

 <div className="flex items-center space-x-3 flex-wrap gap-2">

 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => { if (audioActive) sounds.playClick(); handleSelectAndSubmit(); }}
 disabled={proCards.length === 0 || missions.length === 0 || isSubmitting}
 className="bg-emerald-500 hover:bg-emerald-400 text-black font-black px-6 py-3 rounded-xl flex items-center space-x-2 transition-all text-xs uppercase tracking-wider disabled:opacity-55 shadow cursor-pointer"
 >
 {isSubmitting ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4 fill-current text-black" />}
 <span>{isSubmitting ? t('processing') : t('selectAndSubmit')}</span>
 </button>

 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => { if (audioActive) sounds.playClick(); handleClearAllMissions(); }}
 disabled={missions.length === 0}
 className="bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 font-bold px-4 py-3 rounded-xl flex items-center space-x-2 transition-all text-xs uppercase tracking-wider shadow cursor-pointer"
 >
 <X className="h-4 w-4" />
 <span>{t('clearAll')}</span>
 </button>
 </div>
 </div>

 <div className="flex items-center space-x-3 bg-[#121216] p-1.5 rounded-xl border border-[#222228] w-fit">
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => { if (audioActive) sounds.playClick(); setActiveSubTab('DAILY'); }}
 className={`px-6 py-2.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
 activeSubTab === 'DAILY' ? 'bg-[#1c1c24] text-white shadow' : 'text-zinc-400 hover:text-white'
 }`}
 >
 {t('dailyMissionsTab')}
 </button>
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => { if (audioActive) sounds.playClick(); setActiveSubTab('COLLECTION'); }}
 className={`px-6 py-2.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
 activeSubTab === 'COLLECTION' ? 'bg-[#1c1c24] text-white shadow' : 'text-zinc-400 hover:text-white'
 }`}
 >
 {t('collectionMissionsTab')}
 </button>
 </div>

 {activeSubTab === 'COLLECTION' ? (
 <div className="bg-[#16161a] border border-[#2a2a32] p-16 rounded-2xl flex flex-col items-center justify-center text-center shadow-md space-y-3">
 <div className="w-16 h-16 rounded-2xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center text-2xl font-black shadow-[0_0_3px_rgba(99,102,241,0.4)]">
 ?
 </div>
 <h3 className="text-xl font-black text-white uppercase tracking-wider">{t('collectionMissionsTab')}</h3>
 <p className="text-sm font-bold text-indigo-400 uppercase tracking-widest bg-indigo-500/10 px-4 py-1.5 rounded-full border border-indigo-500/20">
 {t('comingSoon')}
 </p>
 </div>
 ) : (
 <>
 {(submitStatus || isMissionsSyncActive || isAccountSyncing) && (
 <div className="p-4 rounded-xl border text-xs font-bold bg-emerald-500/10 border-emerald-500/30 text-emerald-400">
 {isAccountSyncing && !submitStatus ? t('syncingMissions') : (submitStatus || t('syncingMissions'))}
 </div>
 )}

 {proCards.length === 0 && (
 <div className="bg-amber-500/10 border border-amber-500/20 p-4 rounded-2xl flex items-center space-x-3 text-amber-400 text-sm font-bold">
 <AlertCircle className="h-5 w-5 shrink-0" />
 <span>{t('noLimitedCardsWarning')}</span>
 </div>
 )}

  <div className="space-y-4">
  {(missions.length > 0 && missions.every((m: any) => Boolean(m?.completed))) ? (
    <div className="bg-emerald-950/25 border border-emerald-500/40 p-8 rounded-2xl text-center text-emerald-200 text-sm font-bold space-y-1">
      <div className="uppercase tracking-wide">Missioni di oggi completate</div>
      <div className="text-xs text-emerald-300/80 font-medium">Non ci sono missioni disponibili fino all'arrivo delle nuove missioni del giorno successivo.</div>
    </div>
  ) : missions.length === 0 ? (
    <div className="bg-[#16161a] border border-[#2a2a32] p-8 rounded-2xl text-center space-y-1">
      <div className="text-zinc-300 text-sm font-bold uppercase tracking-wide">Nessuna missione disponibile oggi</div>
      <div className="text-xs text-zinc-400 font-medium">Le missioni e i relativi slot non sono disponibili: attendi il giorno successivo per le nuove missioni.</div>
    </div>
  ) : (
 missions.map((mission) => {
 const safeSelectedCards = mission.selectedCards || [null, null, null];
 const filledCount = safeSelectedCards.filter(Boolean).length;

 return (
 <div key={mission.id} className={`bg-[#16161a] border rounded-2xl p-6 transition-all space-y-4 shadow-md ${mission.completed ? 'border-emerald-500/40' : 'border-[#2a2a32]'}`}>
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
 <div>
 <div className="flex items-center space-x-2">
 <h3 className="text-lg font-black text-white">{mission.title}</h3>
 {mission.completed ? (
 <span className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 px-3 py-0.5 rounded-lg text-xs font-black uppercase flex items-center space-x-1">
 <CheckCircle2 className="h-4 w-4" />
 <span>{t('completedSlot')} (3/3)</span>
 </span>
 ) : (
 <span className="bg-amber-500/10 text-amber-400 border border-amber-500/30 px-3 py-0.5 rounded-lg text-xs font-black uppercase">
 {t('incompleteSlot')} ({filledCount}/3)
 </span>
 )}
 </div>
 <p className="text-sm text-zinc-300 mt-1">{mission.description}</p>
 </div>
 </div>

 <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
 {[0, 1, 2].map((index) => {
 const card = safeSelectedCards[index];

 return (
 <div key={index} className={`p-4 rounded-xl border relative transition-all ${card ? 'bg-[#1c1c22] border-[#323240]' : 'bg-[#101014] border-dashed border-[#282834] flex items-center justify-center min-h-[125px]'}`}>
 {card ? (
 <div className="flex items-center space-x-4 w-full relative">
 <div className="w-16 h-20 bg-black rounded-lg overflow-hidden border border-[#2a2a32] shrink-0 relative shadow flex items-center justify-center">
 <img src={card.pictureUrl} alt={card.name} loading="lazy" decoding="async" className="w-full h-full object-contain" />
 {(() => {
 const rawBadge = String((card as any)?.xBadgeType || (card as any)?.player?.xBadgeType || '').toLowerCase();
                const hasAnyX = rawBadge === 'blue' || rawBadge === 'red' || Boolean((card as any)?.hasX) || Boolean((card as any)?.hasCross) || Boolean((card as any)?.uncovered) || Boolean((card as any)?.uncoveredLeague);
 if (!hasAnyX) return null;
 const isBlue = rawBadge === 'blue';
 return (
 <span
 title={isBlue ? 'X Blu: competizioni licenziate attive nonostante la lega domestica non licenziata' : 'X Rossa: nessuna competizione licenziata attiva, giocatore ritirato o club mancante'}
 className={`absolute top-1.5 right-1.5 z-10 w-6 h-6 rounded-full text-xs font-black flex items-center justify-center border-2 border-[#16161a] shadow-md select-none ${isBlue ? 'bg-blue-600 text-white shadow-blue-950/80' : 'bg-red-600 text-white shadow-red-950/80'}`}
 >
 X
 </span>
 );
 })()}
 </div>

 <div className="overflow-hidden flex-1 space-y-1.5">
 <div className="flex items-center justify-between">
 <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded border ${getRarityBadge(card.rarity)}`}>
 {card.rarity}
 </span>
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => { if (audioActive) sounds.playClick(); setReplacingSlot({ missionId: mission.id, slotIndex: index }); }}
 className="text-xs font-bold text-zinc-200 hover:text-white bg-[#282834] hover:bg-[#323242] px-2.5 py-1 rounded-lg border border-[#3a3a4c] flex items-center space-x-1 transition-all cursor-pointer"
 >
 <Edit3 className="h-3 w-3" />
 <span>{t('change')}</span>
 </button>
 </div>

 <h4 className="font-black text-white text-sm truncate leading-snug">{card.name}</h4>

 <div className="flex items-center space-x-1 text-xs text-zinc-300">
 {card.isHome ? (
 <span className="text-amber-400 font-bold flex items-center">·<HomeIcon className="h-3 w-3 mr-1" /> {t('homeVs')}</span>
 ) : (
 <span className="text-cyan-400 font-bold flex items-center">·<Plane className="h-3 w-3 mr-1" /> {t('awayVs')}</span>
 )}
 <span className="font-bold text-zinc-100 truncate">{card.opponent}</span>
 </div>

 <div className="flex items-center justify-between text-xs pt-1.5 border-t border-[#282834] mt-1">
 <span className="bg-amber-400 text-black font-black px-2 py-0.5 rounded text-[10px]">
 L5: {card.l5Average}
 </span>
 <span className="text-zinc-300 font-bold">L10: {card.l10Average}</span>
 <span className="text-emerald-400 font-bold flex items-center text-[10px]">
 <ShieldCheck className="h-3 w-3 mr-0.5" /> {t('freeCard')}
 </span>
 </div>
 </div>
 </div>
 ) : (
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => { if (audioActive) sounds.playClick(); setReplacingSlot({ missionId: mission.id, slotIndex: index }); }}
 className="flex flex-col items-center justify-center text-zinc-400 hover:text-white text-xs font-bold uppercase space-y-1.5 w-full h-full py-4 cursor-pointer"
 >
 <Lock className="h-6 w-6 opacity-40" />
 <span>{t('replaceSlot').replace('{slot}', String(index + 1))}</span>
 </button>
 )}
 </div>
 );
 })}
 </div>
 
 </div>
 );
 })
 )}
 
 </div>
 </>
 )}

 {replacingSlot && (
 <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 z-50">
 <div className="bg-[#16161a] border border-[#2a2a32] rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
 <div className="flex justify-between items-center">
 <h3 className="text-lg font-black text-white uppercase tracking-wide">
 {t('selectReplacementCardTitle').replace('{slot}', String(replacingSlot.slotIndex + 1))}
 </h3>
 <button 
 type="button" 
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => { if (audioActive) sounds.playClick(); setReplacingSlot(null); setSearchQuery(''); }} 
 className="text-zinc-400 hover:text-white cursor-pointer"
 >
 <X className="h-5 w-5" />
 </button>
 </div>

 <div className="relative">
 <Search className="h-4 w-4 absolute left-3.5 top-3.5 text-zinc-400" />
 <input
 type="text"
 placeholder={t('searchPlayerOrTeam')}
 value={searchQuery}
 onChange={(e) => setSearchQuery(e.target.value)}
 className="w-full bg-[#0e0e12] border border-[#282834] rounded-xl pl-10 pr-4 py-2.5 text-white text-sm font-bold focus:outline-none focus:border-zinc-500"
 />
 </div>

 <div className="max-h-80 overflow-y-auto space-y-2.5 pr-1 custom-scrollbar">
 {getAvailableReplacementCards().length === 0 ? (
 <div className="p-8 text-center text-zinc-400 font-bold text-sm uppercase">
 {t('noEligibleFreeCards')}
 </div>
 ) : (
 getAvailableReplacementCards().map((card) => (
 <div
 key={card.id}
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => { if (audioActive) sounds.playClick(); handleSelectReplacementCard(card); }}
 className="p-3.5 bg-[#1c1c22] hover:bg-[#252530] border border-[#282834] rounded-xl flex items-center justify-between cursor-pointer transition-all shadow-sm"
 >
 <div className="flex items-center space-x-3.5">
 <div className="w-12 h-14 bg-black rounded-lg overflow-hidden border border-[#282834] shrink-0 flex items-center justify-center">
 <img src={card.pictureUrl} alt={card.name} loading="lazy" decoding="async" className="w-full h-full object-contain" />
 </div>
 <div>
 <div className="flex items-center space-x-2">
 <h4 className="font-bold text-white text-sm">{card.name}</h4>
 <span className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded border ${getRarityBadge(card.rarity)}`}>
 {card.rarity}
 </span>
 </div>
 <p className="text-xs text-zinc-300 mt-0.5">
 {card.team} vs <span className="text-zinc-100 font-bold">{card.opponent}</span>
 </p>
 </div>
 </div>
 <div className="text-right">
 <span className="text-sm font-black text-amber-400 block">L5: {card.l5Average}</span>
 <span className="text-xs font-bold text-zinc-400">L10: {card.l10Average}</span>
 </div>
 </div>
 ))
 )}
 </div>
 </div>
 </div>
 )}
 </div>
 );
};

const LineupsModule: React.FC<{ 
 cards: SorareCard[]; 
 audioActive: boolean;
 notifications: AppNotification[];
 onClearNotifications: () => void;
 currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
 setActiveTab: (tab: PilotTab) => void;

  activeLineups?: any[];
  officialGameWeeks?: any[];
}> = ({ cards, audioActive, notifications, onClearNotifications, currentLang = 'IT', setActiveTab }, activeLineups = [], officialGameWeeks = []) => {
 void audioActive; void notifications; void onClearNotifications;
 const t = (key: string) => translations[currentLang]?.[key] || translations['IT']?.[key] || key;
 const [lineupSubTab, setLineupSubTab] = useState<'IN_SEASON' | 'CLASSIC' | 'ROOMS' | 'HOTSTREAKS'>('ROOMS');

 return (
 <div className="space-y-6 w-full">
 <div className="flex justify-end items-center mb-2">
 </div>
 <div className="bg-[#16161a] border border-[#2a2a32] p-8 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6 shadow-md">
 <div className="flex items-center space-x-4">
 <div className="w-14 h-14 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-xl shrink-0">
 <Users 
 strokeWidth={2.8}
 className="h-7 w-7 text-[#ffea00]" 
 style={{ filter: 'drop-shadow(0 0 12px rgba(255, 234, 0, 0.95)) drop-shadow(0 0 22px rgba(255, 234, 0, 0.65))' }}
 />
 </div>
 <div>
 <h2 className="text-2xl font-bold text-white">{t('lineups')}</h2>
 <p className="text-xs text-zinc-400 mt-0.5">{t('lineupsSubtitle')}</p>
 </div>
 </div>

 {/* Pulsante Calendario collegato al tab CALENDAR */}
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 if (audioActive) sounds.playClick();
 setActiveTab('CALENDAR');
 }}
 className="bg-[#16161a] hover:bg-[#202028] border-2 border-[#00ff66] px-4 py-3 rounded-2xl flex items-center space-x-3 transition-all group shadow-sm cursor-pointer"
 style={{ filter: 'drop-shadow(0 0 6px rgba(0, 255, 102, 0.6))' }}
 >
 <div className="w-9 h-9 rounded-full bg-[#00ff66]/20 text-[#00ff66] border border-[#00ff66]/40 flex items-center justify-center shrink-0 shadow-[0_0_5px_rgba(0,255,102,0.65)]">
 <Calendar className="h-4 w-4 stroke-[2.5]" />
 </div>
 <div className="text-left">
 <p className="text-sm font-black text-white tracking-widest group-hover:text-[#00ff66] transition-colors uppercase">{t('calendar')}</p>
 <p className="text-[10px] font-bold text-[#00ff66]/80 uppercase tracking-wider">{t('GAME WEEKS')}</p>
 </div>
 </button>

 </div>

 {/* Sotto-tab delle Formazioni */}
 <div className="flex space-x-2 border-b border-[#2a2a32] pb-4">
 <button
 onClick={() => setLineupSubTab('HOTSTREAKS')}
 className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase transition-all cursor-pointer ${
 lineupSubTab === 'HOTSTREAKS'
 ? 'bg-[#ffea00] text-black shadow-lg'
 : 'bg-[#16161a] text-zinc-400 border border-[#2a2a32] hover:text-white'
 }`}
 >
 HOTSTREAKS
 </button>
        <button
 onClick={() => setLineupSubTab('IN_SEASON')}
 className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase transition-all cursor-pointer ${
 lineupSubTab === 'IN_SEASON'
 ? 'bg-[#ffea00] text-black shadow-lg'
 : 'bg-[#16161a] text-zinc-400 border border-[#2a2a32] hover:text-white'
 }`}
 >
 {t('arenasInSeason')}
 </button>
        <button
 onClick={() => setLineupSubTab('CLASSIC')}
 className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase transition-all cursor-pointer ${
 lineupSubTab === 'CLASSIC'
 ? 'bg-[#ffea00] text-black shadow-lg'
 : 'bg-[#16161a] text-zinc-400 border border-[#2a2a32] hover:text-white'
 }`}
 >
 {t('arenasClassic')}
 </button>
        <button
 onClick={() => setLineupSubTab('ROOMS')}
 className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase transition-all cursor-pointer ${
 lineupSubTab === 'ROOMS'
 ? 'bg-[#ffea00] text-black shadow-lg'
 : 'bg-[#16161a] text-zinc-400 border border-[#2a2a32] hover:text-white'
 }`}
 >
 {t('arenasRooms')}
 </button>
 </div>

 {/* Contenuto Scheda 1: Arene In-Season (Coming Soon) */}
 {lineupSubTab === 'IN_SEASON' && (
 <div className="bg-[#16161a] border border-[#2a2a32] p-20 rounded-2xl flex flex-col items-center justify-center text-center space-y-4 shadow-xl">
 <div className="w-16 h-16 rounded-2xl bg-[#0e0e12] border border-[#ffea00]/30 flex items-center justify-center shadow-inner">
 <Hourglass className="h-8 w-8 text-[#ffea00] animate-spin" />
 </div>
 <div>
 <h3 className="text-lg font-black text-white uppercase tracking-wider">{t('arenasInSeason')}</h3>
 <div className="mt-3 inline-block px-4 py-1.5 rounded-full bg-[#16161a] border border-[#ffea00]/30 text-xs font-bold text-[#ffea00] tracking-widest uppercase shadow">
 {t('comingSoonStatus')}
 </div>
 </div>
 </div>
 )}

 {/* Contenuto Scheda 2: Arene Classic (Coming Soon) */}
 {lineupSubTab === 'CLASSIC' && (
 <div className="bg-[#16161a] border border-[#2a2a32] p-20 rounded-2xl flex flex-col items-center justify-center text-center space-y-4 shadow-xl">
 <div className="w-16 h-16 rounded-2xl bg-[#0e0e12] border border-[#ffea00]/30 flex items-center justify-center shadow-inner">
 <Hourglass className="h-8 w-8 text-[#ffea00] animate-spin" />
 </div>
 <div>
 <h3 className="text-lg font-black text-white uppercase tracking-wider">{t('arenasClassic')}</h3>
 <div className="mt-3 inline-block px-4 py-1.5 rounded-full bg-[#16161a] border border-[#ffea00]/30 text-xs font-bold text-[#ffea00] tracking-widest uppercase shadow">
 {t('comingSoonStatus')}
 </div>
 </div>
 </div>
 )}

 {/* Contenuto Scheda 3: Arene Rooms */}
 {lineupSubTab === 'ROOMS' && (
 <div className="space-y-4">
 <LineupBuilder cards={cards} currentLang={currentLang} activeLineups={activeLineups} officialGameWeeks={officialGameWeeks} />
 </div>
 )}

 {/* Contenuto Scheda 4: Hotstreaks (Coming Soon) */}
 {lineupSubTab === 'HOTSTREAKS' && (
 <div className="bg-[#16161a] border border-[#2a2a32] p-20 rounded-2xl flex flex-col items-center justify-center text-center space-y-4 shadow-xl">
 <div className="w-16 h-16 rounded-2xl bg-[#0e0e12] border border-[#ffea00]/30 flex items-center justify-center shadow-inner">
 <Hourglass className="h-8 w-8 text-[#ffea00] animate-spin" />
 </div>
 <div>
 <h3 className="text-lg font-black text-white uppercase tracking-wider">HOTSTREAKS</h3>
 <div className="mt-3 inline-block px-4 py-1.5 rounded-full bg-[#16161a] border border-[#ffea00]/30 text-xs font-bold text-[#ffea00] tracking-widest uppercase shadow">
 {t('comingSoonStatus')}
 </div>
 </div>
 </div>
 )}
 </div>
 );
};

interface SellingModuleProps {
 cards: SorareCard[];
 token: string;
 audioActive: boolean;
 notifications: AppNotification[];
 onClearNotifications: () => void;
 currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}

const SellingModule: React.FC<SellingModuleProps> = ({ cards, audioActive, notifications, onClearNotifications, currentLang = 'IT' }) => {
 void onClearNotifications;
 const t = (key: string) => translations[currentLang]?.[key] || translations['IT']?.[key] || key;

 type SellFilterCategory = 'UNSOLD' | 'OVER_30' | 'CAPITAL_GAIN' | 'DUPLICATES' | 'WITH_X';

 const [sellCategory, setSellCategory] = useState<SellFilterCategory>('UNSOLD');
 const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
 const [sellingStatus, setSellingStatus] = useState<string | null>(null);
 const proCards = cards.filter((c) => {
 const r = (c.rarity || '').toUpperCase();
 return r !== 'SET' && r !== 'COMMON';
 });

 // Carte tornate dalla vendita senza essere state vendute (incluse notifiche di vendita terminata)
 const endedSaleNames = (Array.isArray(notifications) ? notifications : [])
 .map((n: any) => String(n?.title || n?.message || n?.body || ''))
 .filter((txt: string) => /vendita.*terminat|asta.*terminat|sale.*ended|listing.*end|unsold|invendut|non vendut|scadut/i.test(txt))
 .map((txt: string) => txt.toLowerCase());

 const expiredCards = proCards.filter((c: any) => {
 void notifications;
 const statusVal = String(
 c?.listingStatus || c?.saleStatus || c?.offerStatus || c?.status || ''
 ).toUpperCase().trim();

 const directUnsold =
 Boolean(c?.returnedFromSale) ||
 Boolean(c?.unsold) ||
 Boolean(c?.expired) ||
 Boolean(c?.saleEnded) ||
 Boolean(c?.offerCancelled) ||
 Boolean(c?.cancelled) ||
 statusVal === 'RETURNED' ||
 statusVal === 'EXPIRED' ||
 statusVal === 'UNSOLD' ||
 statusVal === 'ENDED' ||
 statusVal === 'CANCELLED' ||
 statusVal === 'CANCELED';

 if (directUnsold) return true;

 const cardLabel = String(
 c?.name || c?.player?.displayName || c?.fullName || ''
 ).toLowerCase().trim();
 if (!cardLabel || endedSaleNames.length === 0) return false;
 return endedSaleNames.some((endedName: string) => endedName && cardLabel.includes(endedName));
 });

 const getCardAge = (c: any): number | null => {
 if (typeof c?.age === 'number' && Number.isFinite(c.age)) return c.age;
 if (typeof c?.playerAge === 'number' && Number.isFinite(c.playerAge)) return c.playerAge;
 if (typeof c?.player?.age === 'number' && Number.isFinite(c.player.age)) return c.player.age;

 const rawBirth =
 c?.birthDate ||
 c?.playerBirthDate ||
 c?.player?.birthDate ||
 c?.player?.dateOfBirth;
 if (!rawBirth) return null;

 const dob = new Date(rawBirth);
 if (Number.isNaN(dob.getTime())) return null;

 const now = new Date();
 let age = now.getFullYear() - dob.getFullYear();
 const m = now.getMonth() - dob.getMonth();
 if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--;
 return age;
 };

 const [saleFloorMap, setSaleFloorMap] = useState<Record<string, number>>({});

 const over30Cards = proCards.filter((c: any) => {
 const age = getCardAge(c);
 return age !== null && age > 30;
 });

  const capitalGainCards = proCards.filter((c: any) => {
    const cardSlug = String(c?.slug || c?.cardSlug || c?.player?.slug || '').trim();
    const mappedFloor = cardSlug ? Number(saleFloorMap[cardSlug]) : 0;
    const currentRaw =
      (Number.isFinite(mappedFloor) && mappedFloor > 0 ? mappedFloor : undefined) ??
      c?.marketValueEur ??
      c?.currentValueEur ??
      c?.floorPriceEur ??
      c?.valueEur ??
      c?.priceEur;
    const boughtRaw =
      c?.buyPriceEur ??
      c?.buyPrice ??
      c?.purchasePriceEur ??
      c?.purchasePrice ??
      c?.boughtPriceEur ??
      c?.costEur;

    const currentVal = Number(currentRaw);
    const boughtVal = Number(boughtRaw);

    if (
      Number.isFinite(currentVal) &&
      Number.isFinite(boughtVal) &&
      boughtVal > 0 &&
      currentVal > boughtVal
    ) {
      return true;
    }

    return Boolean(c?.inCapitalGain);
  });

 const duplicateCards = (() => {
 const getPlayerKey = (c: any): string => {
 const pId = String(c?.player?.id || '').trim().toLowerCase();
 if (pId) return `id:${pId}`;
 const pSlug = String(c?.player?.slug || '').trim().toLowerCase();
 if (pSlug) return `slug:${pSlug}`;
 const pName = String(c?.player?.displayName || c?.name || '').trim().toLowerCase();
 if (pName) return `name:${pName}`;
 return String(c?.slug || '').trim().toLowerCase();
 };

 const counts = new Map<string, number>();
 proCards.forEach((c: any) => {
 const key = getPlayerKey(c);
 if (!key) return;
 counts.set(key, (counts.get(key) || 0) + 1);
 });

 return proCards.filter((c: any) => {
 const key = getPlayerKey(c);
 return key ? (counts.get(key) || 0) > 1 : false;
 });
 })();

 const cardsWithX = proCards.filter((c: any) => {
 const badgeType = String(
 c?.xBadgeType ||
 c?.player?.xBadgeType ||
 ''
 ).toLowerCase();
 if (badgeType === 'red' || badgeType === 'blue') return true;

 const pStatus = String(
 c?.playingStatus ||
 c?.player?.playingStatus ||
 ''
 ).toUpperCase();
 if (pStatus === 'RETIRED') return true;

 const activeClub = c?.player?.activeClub;
 if (activeClub?.domesticLeague?.licensed === false) return true;

 const flags = [
 c?.hasX,
 c?.hasCross,
 c?.retired,
 c?.isRetired,
 c?.player?.retired,
 c?.player?.isRetired,
 c?.uncovered,
 c?.nonCovered,
 c?.isUncovered,
 c?.uncoveredLeague,
 c?.notCovered
 ];
 if (flags.some(Boolean)) return true;

 const textSignals = [
 c?.status,
 c?.availabilityStatus,
 c?.playerStatus,
 c?.leagueStatus,
 c?.competitionStatus,
 c?.leagueSlug,
 c?.competitionSlug,
 c?.player?.status,
 c?.player?.activeClub?.league,
 c?.player?.activeClub?.competition,
 Array.isArray(c?.activeCompetitions) ? c.activeCompetitions.join(' ') : ''
 ]
 .filter(Boolean)
 .map((v: any) => String(v).toLowerCase());

 return textSignals.some(
 (s: string) =>
 s.includes('retired') ||
 s.includes('ritirat') ||
 s.includes('uncovered') ||
 s.includes('non covered') ||
 s.includes('not covered') ||
 s.includes('non coperto') ||
 s.includes('x badge') ||
 s.includes('has_x')
 );
 });
 const [sellSortBy, setSellSortBy] = useState<string>('novita');
 const visibleSaleCards = (() => {
 let baseList: any[] = [];
 switch (sellCategory) {
 case 'OVER_30':
 baseList = over30Cards;
 break;
 case 'CAPITAL_GAIN':
 baseList = capitalGainCards;
 break;
 case 'DUPLICATES':
 baseList = duplicateCards;
 break;
 case 'WITH_X':
 baseList = cardsWithX;
 break;
 case 'UNSOLD':
 default:
 baseList = expiredCards;
 break;
 }

 const toNum = (v: any) => {
 const n = Number(String(v ?? '').replace(',', '.').replace(/[^0-9.-]/g, ''));
 return Number.isFinite(n) ? n : 0;
 };
 const toName = (c: any) => String(c?.name || c?.player?.displayName || c?.player?.name || '').trim();
 const toPrice = (c: any) => {
 const candidates = [c?.priceEur, c?.floorPriceEur, c?.askingPrice, c?.minPrice, c?.amount];
 for (const item of candidates) {
 const num = toNum(item);
 if (num > 0) return num;
 }
 return 0;
 };
 const toSeal = (c: any) => {
 const direct = toNum(c?.sealingPoints ?? c?.vaultPoints ?? c?.sealScore);
 if (direct > 0) return direct;
 const rKey = String(c?.rarity || 'LIMITED').toUpperCase();
 const baseMap: Record<string, number> = {
 LIMITED: 100,
 RARE: 500,
 SUPER_RARE: 2500,
 UNIQUE: 10000,
 SET: 40,
 COMMON: 10,
 };
 const base = baseMap[rKey] || 100;
 const avg = toNum(c?.l10Average) || toNum(c?.l5Average);
 const mult = avg > 0 ? Math.max(0.75, Math.min(1.6, 0.7 + avg / 100)) : 1;
 return Math.round(base * mult);
 };

 const indexed = baseList.map((card: any, idx: number) => ({ card, idx }));
 indexed.sort((a, b) => {
 const ca = a.card;
 const cb = b.card;
 const byName = () => toName(ca).localeCompare(toName(cb), undefined, { sensitivity: 'base' });
 if (sellSortBy === 'novita') return a.idx - b.idx;
 if (sellSortBy === 'punteggio_max') {
 const sa = toNum(ca?.l10Average);
 const sb = toNum(cb?.l10Average);
 return sb !== sa ? sb - sa : byName();
 }
 if (sellSortBy === 'prezzo_max') {
 const pa = toPrice(ca);
 const pb = toPrice(cb);
 return pb !== pa ? pb - pa : byName();
 }
 if (sellSortBy === 'prezzo_min') {
 const pa = toPrice(ca);
 const pb = toPrice(cb);
 const aZero = pa <= 0;
 const bZero = pb <= 0;
 if (aZero !== bZero) return aZero ? 1 : -1;
 return pa !== pb ? pa - pb : byName();
 }
 if (sellSortBy === 'nome') {
 const cmp = byName();
 return cmp !== 0 ? cmp : toNum(cb?.l10Average) - toNum(ca?.l10Average);
 }
 if (sellSortBy === 'sealing') {
 const sa = toSeal(ca);
 const sb = toSeal(cb);
 return sb !== sa ? sb - sa : byName();
 }
 return a.idx - b.idx;
 });

 return indexed.map((item) => item.card);
 })();

 const fetchedSaleFloorSlugsRef = useRef<Set<string>>(new Set());
 useEffect(() => {
 if (!Array.isArray(visibleSaleCards) || visibleSaleCards.length === 0) return;
 const missingSlugs = Array.from(
 new Set(
 visibleSaleCards
 .filter((c: any) => {
 const slug = String(c?.slug || c?.cardSlug || c?.player?.slug || '').trim();
 if (slug && Number(saleFloorMap[slug]) > 0) return false;
 const hasVal = [
 c?.floorPriceEur,
 c?.marketValueEur,
 c?.currentValueEur,
 c?.valueEur,
 c?.priceEur,
 c?.lastPriceEur,
 c?.askingPrice,
 ].some((v) => Number.isFinite(Number(v)) && Number(v) > 0);
 return !hasVal;
 })
 .map((c: any) => String(c?.slug || c?.cardSlug || c?.player?.slug || '').trim())
 .filter((slug: string) => Boolean(slug) && !fetchedSaleFloorSlugsRef.current.has(slug))
 )
 );
 if (missingSlugs.length === 0) return;
 missingSlugs.forEach((slug) => fetchedSaleFloorSlugsRef.current.add(slug));
 fetchOfficialFloorPricesBySlugs(missingSlugs, false)
 .then((floorMap) => {
 if (!floorMap || typeof floorMap !== 'object') return;
 const nextEntries: Record<string, number> = {};
 for (const [k, v] of Object.entries(floorMap as Record<string, any>)) {
 const num = Number(typeof v === 'object' && v !== null ? (v.floorPriceEur ?? v.priceEur ?? v.eur ?? v.amount ?? v) : v);
 if (Number.isFinite(num) && num > 0) nextEntries[String(k).trim()] = num;
 }
 if (Object.keys(nextEntries).length > 0) {
 setSaleFloorMap((prev) => ({ ...prev, ...nextEntries }));
 }
 })
 .catch(() => {
 missingSlugs.forEach((slug) => fetchedSaleFloorSlugsRef.current.delete(slug));
 });
 }, [visibleSaleCards, saleFloorMap]);

 const toggleSelectCard = (id: string) => {
 setSelectedCardIds((prev) =>
 prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
 );
 };

 // Carte tornate non ancora rilistate in questo ciclo



 const getRarityBadge = (rarity: string) => {
 switch (rarity) {
 case 'LIMITED': return 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30';
 case 'RARE': return 'bg-red-500/20 text-red-400 border-red-500/30';
 case 'SUPER_RARE': return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
 case 'UNIQUE': return 'bg-purple-500/20 text-purple-400 border-purple-500/30';
 default: return 'bg-[#282834] text-zinc-300 border-zinc-700';
 }
 };

 const [bulkPriceMode, setBulkPriceMode] = useState<'PERCENT' | 'FIXED'>('PERCENT');
 const [bulkPriceDeltaPct, setBulkPriceDeltaPct] = useState<string>('0');
 const [bulkFixedPriceEur, setBulkFixedPriceEur] = useState<string>('');
 const [bulkDurationDays, setBulkDurationDays] = useState<number>(7);
 const [copiedQueue, setCopiedQueue] = useState<boolean>(false);

 const getBaseCardPrice = (c: any): number => {
  const slug = String(c?.slug || c?.cardSlug || c?.player?.slug || '').trim();
  const mappedFloor = slug ? Number(saleFloorMap[slug]) : 0;
  const rawPrice = Number(
    c?.askingPrice ??
      c?.floorPriceEur ??
      c?.marketValueEur ??
      c?.priceEur ??
      c?.lastPriceEur ??
      (Number.isFinite(mappedFloor) && mappedFloor > 0 ? mappedFloor : 0)
  );
  return Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 0;
};

 const computePreparedPrice = (c: any): number => {
 if (bulkPriceMode === 'FIXED') {
 const fixedVal = parseFloat(String(bulkFixedPriceEur).replace(',', '.'));
 return Number.isFinite(fixedVal) && fixedVal > 0 ? Number(fixedVal.toFixed(2)) : getBaseCardPrice(c);
 }
 const base = getBaseCardPrice(c);
 const pct = parseFloat(String(bulkPriceDeltaPct).replace(',', '.'));
 if (!base) return 0;
 if (!Number.isFinite(pct) || pct === 0) return Number(base.toFixed(2));
 return Math.max(0.01, Number((base * (1 + pct / 100)).toFixed(2)));
 };

 const selectedSaleCards = visibleSaleCards.filter((c: any) => selectedCardIds.includes(String(c.id)));
 const preparedTotalEur = selectedSaleCards.reduce((acc: number, c: any) => acc + computePreparedPrice(c), 0);

 const handleCopySelectedQueue = async () => {
 if (selectedSaleCards.length === 0) return;
 const summary = selectedSaleCards
 .map((c: any, idx: number) => `${idx + 1}. ${c.name || c.player?.displayName || c.id} (${c.rarity || 'PRO'}) -> €${computePreparedPrice(c).toFixed(2)} | ${bulkDurationDays}d`)
 .join('\n');
 try {
 await navigator.clipboard?.writeText(summary);
 setCopiedQueue(true);
 setTimeout(() => setCopiedQueue(false), 2000);
 } catch {
 setSellingStatus(summary);
 }
 };

 const [copiedCardId, setCopiedCardId] = useState<string | null>(null);

 const getSorareCardUrl = (c: any): string => {
 const slug = String(c?.slug || '').trim();
 if (slug) return `https://sorare.com/football/cards/${encodeURIComponent(slug)}`;
 const playerSlug = String(c?.player?.slug || '').trim();
 if (playerSlug) return `https://sorare.com/football/players/${encodeURIComponent(playerSlug)}/cards`;
 const query = encodeURIComponent(String(c?.name || c?.player?.displayName || ''));
 return `https://sorare.com/football/market?query=${query}`;
 };

 const handleCopySinglePrice = async (cardId: string, price: number) => {
 const formatted = price.toFixed(2);
 try {
 await navigator.clipboard?.writeText(formatted);
 setCopiedCardId(cardId);
 setTimeout(() => setCopiedCardId((prev) => (prev === cardId ? null : prev)), 1500);
 } catch {
 setSellingStatus(`Prezzo copiato: €${formatted}`);
 }
 };

 const handleSubmitSelectedBatch = async () => {
 if (selectedSaleCards.length === 0) return;
 // Flusso 100% locale: nessuna chiamata all'estensione o apertura di pagine esterne
 await handleCopySelectedQueue();
 setSellingStatus(`✓ Coda pronta per ${selectedSaleCards.length} carte (Totale €${preparedTotalEur.toFixed(2)}). Usa 'Copia €' e 'Apri su Sorare â†—' qui sotto.`);
 };







 return (
 <div className="space-y-6 w-full px-1">
 <div className="flex justify-end items-center mb-2">
 </div>
 <div className="bg-[#16161a] border border-[#2a2a32] p-8 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6 shadow-md">
 <div className="flex items-center space-x-4">
 <div className="w-14 h-14 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-xl shrink-0">
 <DollarSign
 strokeWidth={2.8}
 className="h-7 w-7 text-[#ff003c]"
 style={{ filter: 'drop-shadow(0 0 12px rgba(255, 0, 60, 0.95)) drop-shadow(0 0 22px rgba(255, 0, 60, 0.65))' }}
 />
 </div>
 <div>
 <h2 className="text-2xl font-bold text-white">{t('selling')}</h2>
 <p className="text-xs text-zinc-400 mt-0.5">{t('sellingSubtitle')}</p>
 </div>
 </div>

 <div className="flex items-center space-x-3 bg-[#0e0e12] border border-[#282834] px-5 py-3 rounded-2xl shadow-inner">
 <div className="flex flex-col text-left">
 <span className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-1.5">
 <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
 Coda Assistita
 </span>
 <span className="text-[10px] text-zinc-400">
 {selectedSaleCards.length > 0 ? `${selectedSaleCards.length} carte pronte (€${preparedTotalEur.toFixed(2)})` : "Seleziona le carte per preparare i prezzi"}
 </span>
 </div>
 </div>
 </div>

 {sellingStatus && (
 <div className={`p-4 rounded-xl border text-xs font-bold ${sellingStatus.includes('❌') ? 'bg-red-500/10 border-red-500/30 text-red-400' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'}`}>
 {sellingStatus}
 </div>
 )}

 <div className="bg-[#16161a] border border-[#2a2a32] p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-md">
 <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
 <label htmlFor="sell-category-select" className="text-xs font-black text-zinc-300 uppercase tracking-wider shrink-0">
 Carte da mettere in vendita
 </label>
 <PilotSelect id="sell-category-select" value={sellCategory} onChange={(val) => { if (audioActive) sounds.playClick(); setSellCategory(val as SellFilterCategory); setSelectedCardIds([]); }} className="min-w-[240px]" buttonClassName="bg-[#0e0e12] border-[#2e2e3a] focus:border-[#ff003c] text-white text-sm font-bold rounded-xl px-4 py-2.5" options={[{ value: 'UNSOLD', label: `Invendute (${expiredCards.length})` }, { value: 'CAPITAL_GAIN', label: `Plusvalenze (${capitalGainCards.length})` }, { value: 'OVER_30', label: `Over 30 (${over30Cards.length})` }, { value: 'DUPLICATES', label: `Doppione (${duplicateCards.length})` }, { value: 'WITH_X', label: `Non coperte (${cardsWithX.length})` }]} />
 <div className="flex items-center gap-2 sm:ml-2">
 <label htmlFor="sell-sort-select" className="text-xs font-black text-zinc-300 uppercase tracking-wider shrink-0">
 ORDINA PER:
 </label>
 <PilotSelect id="sell-sort-select" value={sellSortBy} onChange={(val) => { if (audioActive) sounds.playClick(); setSellSortBy(val); }} className="w-[270px] max-w-full shrink-0" buttonClassName="bg-[#0e0e12] border-[#2e2e3a] focus:border-[#ff003c] text-white text-sm font-bold rounded-xl px-4 py-2.5" options={[{ value: 'novita', label: 'Novità' }, { value: 'punteggio_max', label: 'Punteggio Medio Massimo (L10)' }, { value: 'prezzo_max', label: 'Prezzo Massimo' }, { value: 'prezzo_min', label: 'Prezzo Minimo' }, { value: 'nome', label: 'Nome Giocatore (A-Z)' }, { value: 'sealing', label: 'Valore Sealing' }]} />
 </div>
 </div>

 <div className="flex items-center gap-2">
 <button
 type="button"
 onClick={() => {
 if (audioActive) sounds.playClick();
 const allIds = visibleSaleCards.map((c: any) => String(c.id));
 setSelectedCardIds(allIds);
 }}
 className="px-3 py-2 rounded-xl bg-[#0e0e12] hover:bg-[#1f1f27] border border-[#2e2e3a] text-xs font-bold text-zinc-200 cursor-pointer"
 >
 Seleziona tutte ({visibleSaleCards.length})
 </button>
 {selectedCardIds.length > 0 && (
 <button
 type="button"
 onClick={() => {
 if (audioActive) sounds.playClick();
 setSelectedCardIds([]);
 }}
 className="px-3 py-2 rounded-xl bg-[#0e0e12] hover:bg-[#1f1f27] border border-[#2e2e3a] text-xs font-bold text-zinc-400 cursor-pointer"
 >
 Deseleziona ({selectedCardIds.length})
 </button>
 )}
 </div>
 </div>



 {selectedSaleCards.length > 0 && (
 <div className="bg-[#16161a] border border-[#ff003c]/40 p-4 rounded-2xl space-y-3 shadow-md">
 <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
 <div className="flex flex-wrap items-center gap-2">
 <span className="text-xs font-black uppercase tracking-wider text-white bg-[#ff003c]/20 border border-[#ff003c]/40 px-2.5 py-1 rounded-lg">
 {selectedSaleCards.length} selezionate
 </span>
 <span className="text-xs font-bold text-emerald-400">
 Totale stimato: €{preparedTotalEur.toFixed(2)}
 </span>
 </div>

 <div className="flex flex-wrap items-center gap-2">
 <PilotSelect value={bulkPriceMode} onChange={(val) => setBulkPriceMode(val as 'PERCENT' | 'FIXED')} className="min-w-[190px]" buttonClassName="bg-[#0e0e12] border-[#2e2e3a] text-white text-xs font-bold rounded-xl px-3 py-2" options={[{ value: 'PERCENT', label: 'Variazione % su prezzo base' }, { value: 'FIXED', label: 'Prezzo fisso (€)' }]} />

 {bulkPriceMode === 'PERCENT' ? (
 <input
 type="number"
 step="1"
 value={bulkPriceDeltaPct}
 onChange={(e) => setBulkPriceDeltaPct(e.target.value)}
 placeholder="% (es. -5 o +10)"
 className="w-28 bg-[#0e0e12] border border-[#2e2e3a] text-white text-xs font-bold rounded-xl px-3 py-2 outline-none"
 />
 ) : (
 <input
 type="number"
 step="0.1"
 min="0.01"
 value={bulkFixedPriceEur}
 onChange={(e) => setBulkFixedPriceEur(e.target.value)}
 placeholder="Prezzo €"
 className="w-28 bg-[#0e0e12] border border-[#2e2e3a] text-white text-xs font-bold rounded-xl px-3 py-2 outline-none"
 />
 )}

 <PilotSelect value={String(bulkDurationDays)} onChange={(val) => setBulkDurationDays(Number(val))} className="min-w-[120px]" buttonClassName="bg-[#0e0e12] border-[#2e2e3a] text-white text-xs font-bold rounded-xl px-3 py-2" options={[{ value: '3', label: '3 giorni' }, { value: '5', label: '5 giorni' }, { value: '7', label: '7 giorni' }, { value: '14', label: '14 giorni' }]} />

 <button
 type="button"
 onClick={handleCopySelectedQueue}
 className="px-3 py-2 rounded-xl bg-[#0e0e12] hover:bg-[#1f1f27] border border-[#2e2e3a] text-xs font-bold text-zinc-200 cursor-pointer"
 >
 {copiedQueue ? 'Coda copiata ✓' : 'Copia riepilogo'}
 </button>

 <button
 type="button"
 onClick={handleSubmitSelectedBatch}
 className="px-4 py-2 rounded-xl bg-[#ff003c] hover:bg-[#e00035] text-white text-xs font-black uppercase tracking-wider cursor-pointer"
 >
 {`Prepara coda (${selectedSaleCards.length})`}
 </button>
 </div>
 </div>

 <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t border-[#2a2a32]">
 {selectedSaleCards.map((c: any) => {
 const price = computePreparedPrice(c);
 const idStr = String(c.id);
 return (
 <div
 key={idStr}
 className="flex items-center justify-between gap-2 bg-[#0e0e12] border border-[#2a2a32] px-3 py-2 rounded-xl text-xs"
 >
 <div className="truncate">
 <span className="font-bold text-white">{c.name}</span>
 <span className="text-zinc-500 ml-1.5">({c.rarity})</span>
                    <span className="text-emerald-400 font-black ml-2">?{price.toFixed(2)}</span>
                    <span className="text-[10px] text-zinc-400 ml-1.5">({(price / 2800).toFixed(4)} ETH ≈ ${(price / 0.92).toFixed(2)})</span>
 </div>
 <div className="flex items-center gap-1.5 shrink-0">
 <button
 type="button"
 onClick={() => handleCopySinglePrice(idStr, price)}
 className="px-2.5 py-1 rounded-lg bg-[#16161a] hover:bg-[#23232c] border border-[#2e2e3a] text-[11px] font-bold text-zinc-200 cursor-pointer"
 >
 {copiedCardId === idStr ? 'Copiato ✓' : 'Copia €'}
 </button>
 <a
 href={getSorareCardUrl(c)}
 target="_blank"
 rel="noopener noreferrer"
 className="px-2.5 py-1 rounded-lg bg-[#ff003c]/15 hover:bg-[#ff003c]/25 border border-[#ff003c]/40 text-[11px] font-bold text-[#ff4d79]"
 >
 Apri su Sorare ?
 </a>
 </div>
 </div>
 );
 })}
 </div>
 </div>
 )}

 <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
 {visibleSaleCards.length === 0 ? (
 <div className="col-span-full bg-[#16161a] border border-[#2a2a32] py-14 px-8 rounded-2xl flex flex-col items-center justify-center text-center shadow-md text-zinc-400 font-bold text-sm uppercase">
 {t('noExpiredCards')}
 </div>
 ) : (
 visibleSaleCards.map((card: any) => (
 <div
 key={card.id}
 onClick={() => toggleSelectCard(String(card.id))}
 className={`bg-[#16161a] border p-4 rounded-xl flex items-center space-x-4 shadow-sm cursor-pointer transition-all ${
 selectedCardIds.includes(String(card.id))
 ? 'border-[#ff003c] ring-1 ring-[#ff003c]/40'
 : 'border-[#2a2a32] hover:border-[#3e3e4c]'
 }`}
 >
 <div className="w-16 h-20 flex items-center justify-center shrink-0">
 <img src={card.pictureUrl} alt={card.name} loading="lazy" decoding="async" className="w-full h-full object-contain" />
 </div>
 <div className="overflow-hidden flex-1">
 {String(card.rarity || '').trim().toUpperCase() !== 'LIMITED' && (
 <div className="flex items-center space-x-2">
 <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded border ${getRarityBadge(card.rarity)}`}>
 {card.rarity}
 </span>
 </div>
 )}
      {(() => {
        const cSlug = String(card?.slug || card?.cardSlug || card?.player?.slug || '').trim();
        const cFloor = Number(
          (cSlug && Number(saleFloorMap[cSlug]) > 0 ? saleFloorMap[cSlug] : undefined) ??
          card?.floorPriceEur ?? card?.marketValueEur ?? card?.currentValueEur ?? card?.valueEur ?? card?.priceEur
        );
        const cCost = Number(
          card?.buyPriceEur ?? card?.buyPrice ?? card?.purchasePriceEur ?? card?.purchasePrice ?? card?.boughtPriceEur ?? card?.costEur
        );
        const hasFloor = Number.isFinite(cFloor) && cFloor > 0;
        const hasCost = Number.isFinite(cCost) && cCost > 0;
        if (!hasFloor && !hasCost) return null;
        const diff = hasFloor && hasCost ? cFloor - cCost : null;
        const pct = diff !== null && hasCost ? (diff / cCost) * 100 : null;
        const isGain = diff !== null && diff > 0;
        const isLoss = diff !== null && diff < 0;
        return (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
            {hasCost && (
              <span className="px-1.5 py-0.5 rounded bg-zinc-800/90 text-zinc-300 border border-zinc-700/70">
                Acq. {cCost.toFixed(2)}?
              </span>
            )}
            {hasFloor && (
              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                Floor {cFloor.toFixed(2)}
              </span>
            )}
            {diff !== null && (
              <span className={`px-1.5 py-0.5 rounded border ${isGain ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35" : isLoss ? "bg-rose-500/15 text-rose-300 border-rose-500/35" : "bg-zinc-800 text-zinc-300 border-zinc-700"}`}>
                {diff >= 0 ? "+" : ""}{diff.toFixed(2)}€{pct !== null ? ` (${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%)` : ""}
              </span>
            )}
          </div>
        );
      })()}
 <h4 className="font-bold text-white text-sm truncate mt-1">{card.name}</h4>
 <p className="text-xs text-zinc-400 truncate">{card.team}</p>
 <div className="flex items-center justify-between text-xs mt-1.5 pt-1 border-t border-[#2a2a32]">
 <span className="text-amber-400 font-bold">L10: {card.l10Average ?? 0}</span>
 {(() => {
 const cardSlug = String(card?.slug || card?.cardSlug || card?.player?.slug || '').trim();

 const mappedSaleFloor = cardSlug && Number(saleFloorMap[cardSlug]) > 0 ? Number(saleFloorMap[cardSlug]) : undefined;

 const rawCurrent =

 card?.floorPriceEur ??

 card?.marketValueEur ??

 card?.currentValueEur ??

 card?.valueEur ??

 card?.priceEur ??

 card?.lastPriceEur ??

 card?.askingPrice ??

 mappedSaleFloor;
 const rawBought =
 card?.buyPriceEur ??
 card?.buyPrice ??
 card?.purchasePriceEur ??
 card?.purchasePrice ??
 card?.boughtPriceEur ??
 card?.costEur;
 const currentNum = Number(rawCurrent);
 const boughtNum = Number(rawBought);
 const hasCurrent = Number.isFinite(currentNum) && currentNum > 0;
 const hasBought = Number.isFinite(boughtNum) && boughtNum > 0;
 const displayVal = hasCurrent ? currentNum : (hasBought ? boughtNum : null);
 const delta = hasCurrent && hasBought ? currentNum - boughtNum : null;
 const fmt = (n: number) => `${n.toFixed(2).replace('.', ',')}`;
 return (
 <span className="text-emerald-400 font-bold text-right">
 {t('priceLabel')}: {displayVal !== null ? `${fmt(displayVal)} €` : '--'}
 {delta !== null && (
 <span className={`ml-1 text-[11px] font-semibold ${delta >= 0 ? 'text-emerald-300' : 'text-rose-400'}`}>
 ({delta >= 0 ? '+' : '-'}{fmt(Math.abs(delta))} €)
 </span>
 )}
 </span>
 );
 })()}
 </div>
 </div>
 </div>
 ))
 )}
 </div>
 </div>
 );
};

const CraftModule: React.FC<{
  cards?: any[];
  audioActive: boolean;
  notifications: AppNotification[];
  onClearNotifications: () => void;
  currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}> = (props) => (
  <CraftModuleView
    {...props}
    translations={translations}
    CapsuleIcon={CraftingCapsuleIcon}
  />
);

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';
const REDIRECT_URI = import.meta.env.VITE_REDIRECT_URI || window.location.origin;

interface ScoutPlayerItem {
 id: string;
 name: string;
 position: 'GK' | 'DEF' | 'MID' | 'FWD';
 age: number;
 club: string;
 league: string;
 status: 'TITOLARE' | 'IN ROTAZIONE';
 gwFixture: string;
 l10Avg: number;
 nextGwScore: number;
 valueRatio: number;
 priceEur: number;
 isAuction: boolean;
 auctionEndsIn?: string;
 trendBars: number[];
}

const DEMO_SCOUT_PLAYERS: ScoutPlayerItem[] = [
 {
 id: 'sp-1',
 name: 'Massire Sylla',
 position: 'DEF',
 age: 21,
 club: 'USG',
 league: 'Jupiler Pro League',
 status: 'TITOLARE',
 gwFixture: 'GW vs GNT · 78%',
 l10Avg: 68.4,
 nextGwScore: 74.2,
 valueRatio: 9.4,
 priceEur: 7.9,
 isAuction: true,
 auctionEndsIn: '01h 42m',
 trendBars: [45, 62, 58, 74, 81, 66, 79, 85, 72, 88]
 },
 {
 id: 'sp-2',
 name: 'Matteo Prati',
 position: 'MID',
 age: 22,
 club: 'Cagliari',
 league: 'Serie A',
 status: 'TITOLARE',
 gwFixture: 'GW vs LEC · 84%',
 l10Avg: 65.1,
 nextGwScore: 72.8,
 valueRatio: 9.1,
 priceEur: 8.0,
 isAuction: false,
 trendBars: [50, 55, 63, 60, 70, 68, 75, 71, 78, 74]
 },
 {
 id: 'sp-3',
 name: 'Noah Darvich',
 position: 'MID',
 age: 20,
 club: 'Barcelona Atlètic',
 league: 'LaLiga / Squadre',
 status: 'IN ROTAZIONE',
 gwFixture: 'GW vs CEL · 62%',
 l10Avg: 61.8,
 nextGwScore: 69.5,
 valueRatio: 8.8,
 priceEur: 7.9,
 isAuction: true,
 auctionEndsIn: '03h 15m',
 trendBars: [40, 48, 52, 59, 64, 57, 68, 72, 66, 73]
 },
 {
 id: 'sp-4',
 name: 'Lucas Bergvall',
 position: 'MID',
 age: 20,
 club: 'Tottenham',
 league: 'Premier League',
 status: 'TITOLARE',
 gwFixture: 'GW vs BOU · 81%',
 l10Avg: 71.2,
 nextGwScore: 77.6,
 valueRatio: 7.6,
 priceEur: 10.2,
 isAuction: false,
 trendBars: [58, 64, 70, 66, 76, 74, 80, 77, 83, 81]
 },
 {
 id: 'sp-5',
 name: 'Koki Ogawa',
 position: 'FWD',
 age: 29,
 club: 'NEC Nijmegen',
 league: 'Eredivisie',
 status: 'TITOLARE',
 gwFixture: 'GW vs PEC · 79%',
 l10Avg: 66.7,
 nextGwScore: 75.4,
 valueRatio: 8.9,
 priceEur: 8.5,
 isAuction: true,
 auctionEndsIn: '00h 54m',
 trendBars: [52, 49, 68, 73, 55, 79, 64, 82, 71, 84]
 },
 {
 id: 'sp-6',
 name: 'Lucas Chevalier',
 position: 'GK',
 age: 24,
 club: 'LOSC Lille',
 league: 'Ligue 1',
 status: 'TITOLARE',
 gwFixture: 'GW vs STR · 86%',
 l10Avg: 69.0,
 nextGwScore: 76.1,
 valueRatio: 8.2,
 priceEur: 9.3,
 isAuction: false,
 trendBars: [60, 65, 62, 72, 70, 75, 69, 78, 74, 80]
 }
];


const ScoutingModule: React.FC<{
 audioActive: boolean;
 notifications: AppNotification[];
 onClearNotifications: () => void;
 currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}> = ({ audioActive, notifications, onClearNotifications, currentLang = 'IT' }) => {
 void audioActive; void notifications; void onClearNotifications;
 const _t = (key: string): string => {
 const dict: any = (translations as any)?.[currentLang] || (translations as any)?.IT || {};
 const val = dict?.[key];
 return typeof val === 'string' ? val : '';
 };
 void _t;
 const [preset, setPreset] = useState<'ALL' | 'VALUE' | 'NEXT_GW' | 'AUCTIONS'>('ALL');
 const [searchQuery, setSearchQuery] = useState('');
 const [positionFilter, setPositionFilter] = useState<'ALL' | 'GK' | 'DEF' | 'MID' | 'FWD'>('ALL');
 const [statusFilter, setStatusFilter] = useState<'ALL' | 'TITOLARE' | 'IN ROTAZIONE'>('ALL');
 const [leagueFilter, setLeagueFilter] = useState<string>('ALL');
 const [drawerOpen, setDrawerOpen] = useState(false);

 const leagues = useMemo(() => Array.from(new Set(DEMO_SCOUT_PLAYERS.map((item) => item.league))), []);

 const filteredPlayers = useMemo(() => {
 const q = searchQuery.trim().toLowerCase();
 let list = DEMO_SCOUT_PLAYERS.filter((player) => {
 if (
 q &&
 !player.name.toLowerCase().includes(q) &&
 !player.club.toLowerCase().includes(q) &&
 !player.league.toLowerCase().includes(q)
 ) {
 return false;
 }
 if (positionFilter !== 'ALL' && player.position !== positionFilter) return false;
 if (statusFilter !== 'ALL' && player.status !== statusFilter) return false;
 if (leagueFilter !== 'ALL' && player.league !== leagueFilter) return false;
 if (preset === 'VALUE' && player.valueRatio < 8.5) return false;
 if (preset === 'NEXT_GW' && player.nextGwScore < 72) return false;
 if (preset === 'AUCTIONS' && !player.isAuction) return false;
 return true;
 });

 if (preset === 'VALUE') {
 list = [...list].sort((a, b) => b.valueRatio - a.valueRatio);
 } else if (preset === 'NEXT_GW') {
 list = [...list].sort((a, b) => b.nextGwScore - a.nextGwScore);
 } else if (preset === 'AUCTIONS') {
 list = [...list].sort((a, b) => a.priceEur - b.priceEur);
 }
 return list;
 }, [preset, searchQuery, positionFilter, statusFilter, leagueFilter]);

 const resetFilters = () => {
 setPreset('ALL');
 setSearchQuery('');
 setPositionFilter('ALL');
 setStatusFilter('ALL');
 setLeagueFilter('ALL');
 };

 const activeFilterCount =
 (preset !== 'ALL' ? 1 : 0) +
 (positionFilter !== 'ALL' ? 1 : 0) +
 (statusFilter !== 'ALL' ? 1 : 0) +
 (leagueFilter !== 'ALL' ? 1 : 0) +
 (searchQuery.trim() ? 1 : 0);

 return (
 <div className="space-y-6 max-w-7xl mx-auto w-full">
 <div className="flex justify-end items-center mb-2">
 </div>
 <div className="bg-[#16161a] border border-[#2a2a32] p-8 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-white shadow-md">
 <div className="flex items-center space-x-4">
 <div className="w-14 h-14 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-xl shrink-0">
 <Search strokeWidth={2.8} className="h-7 w-7 text-[#00ff66]" style={{ filter: 'drop-shadow(0 0 12px rgba(0, 255, 102, 0.95)) drop-shadow(0 0 22px rgba(0, 255, 102, 0.65))' }} />
 </div>
 <div>
 <h2 className="text-2xl font-bold">{translations[currentLang]?.scoutingManager || 'Scouting Manager'}</h2>
 <p className="text-xs text-zinc-400 mt-0.5">{translations[currentLang]?.scoutingSubtitle || 'Cerca nuovi talenti e monitora il mercato.'}</p>
 </div>
 </div>
 <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 self-start sm:self-auto">
 Demo Locale — Solo Consultazione
 </span>
 </div>

 <div className="bg-[#16161a] border border-[#2a2a32] rounded-2xl p-5 shadow-md space-y-4">
 <div className="flex flex-wrap items-center gap-2">
 <button
 type="button"
 onClick={() => setPreset('ALL')}
 className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border ${preset === 'ALL' ? 'bg-emerald-500/20 text-[#00ff66] border-[#00ff66]/60 shadow-[0_0_14px_rgba(0,255,102,0.35)]' : 'bg-[#0e0e12] text-zinc-300 border-[#2a2a32] hover:border-zinc-500'}`}
 >
 Tutti i giocatori
 </button>
 <button
 type="button"
 onClick={() => setPreset('VALUE')}
 className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border ${preset === 'VALUE' ? 'bg-emerald-500/20 text-[#00ff66] border-[#00ff66]/60 shadow-[0_0_14px_rgba(0,255,102,0.35)]' : 'bg-[#0e0e12] text-zinc-300 border-[#2a2a32] hover:border-zinc-500'}`}
 >
 Occasioni miglior rapporto qualità  /prezzo
 </button>
 <button
 type="button"
 onClick={() => setPreset('NEXT_GW')}
 className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border ${preset === 'NEXT_GW' ? 'bg-emerald-500/20 text-[#00ff66] border-[#00ff66]/60 shadow-[0_0_14px_rgba(0,255,102,0.35)]' : 'bg-[#0e0e12] text-zinc-300 border-[#2a2a32] hover:border-zinc-500'}`}
 >
 Migliori giocatori prossima GW
 </button>
 <button
 type="button"
 onClick={() => setPreset('AUCTIONS')}
 className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all border ${preset === 'AUCTIONS' ? 'bg-emerald-500/20 text-[#00ff66] border-[#00ff66]/60 shadow-[0_0_14px_rgba(0,255,102,0.35)]' : 'bg-[#0e0e12] text-zinc-300 border-[#2a2a32] hover:border-zinc-500'}`}
 >
 Aste
 </button>
 </div>

 <div className="flex flex-col md:flex-row md:items-center gap-3 pt-1">
 <input
 type="text"
 value={searchQuery}
 onChange={(e) => setSearchQuery(e.target.value)}
 placeholder="Filtra per giocatore, club o competizione..."
 className="flex-1 bg-[#0e0e12] border border-[#2a2a32] focus:border-emerald-500/60 rounded-xl px-4 py-2.5 text-sm text-white placeholder-zinc-500 outline-none"
 />
 <button
 type="button"
 onClick={() => setDrawerOpen((prev) => !prev)}
 className="px-4 py-2.5 rounded-xl bg-[#22222b] hover:bg-[#2a2a36] border border-[#343442] text-xs font-bold text-white flex items-center justify-center gap-2 shrink-0"
 >
 <span>Filtri ({activeFilterCount})</span>
 </button>
 {activeFilterCount > 0 && (
 <button
 type="button"
 onClick={resetFilters}
 className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-xs font-bold text-rose-300 shrink-0"
 >
 Elimina filtri
 </button>
 )}
 </div>

 {drawerOpen && (
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[#262630]">
 <div>
 <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">Posizione</label>
 <PilotSelect value={positionFilter} onChange={(val) => { if (audioActive) sounds.playClick(); setPositionFilter(val as any); }} className="min-w-[185px]" buttonClassName="bg-[#0e0e12] border-[#282834] focus:border-zinc-500 rounded-xl px-3.5 py-2.5 text-xs font-black uppercase tracking-wider text-zinc-200" options={[{ value: 'ALL', label: 'TUTTE LE POSIZIONI' }, { value: 'Goalkeeper', label: 'PORTIERE' }, { value: 'Defender', label: 'DIFENSORE' }, { value: 'Midfielder', label: 'CENTROCAMPISTA' }, { value: 'Forward', label: 'ATTACCANTE' }]} />
 </div>
 <div>
 <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">Stato del giocatore</label>
 <PilotSelect value={statusFilter} onChange={(val) => setStatusFilter(val as any)} className="w-full" buttonClassName="bg-[#0e0e12] border-[#2a2a32] rounded-xl px-3 py-2 text-xs text-white" options={[{ value: 'ALL', label: 'Tutti gli stati' }, { value: 'TITOLARE', label: 'Titolare' }, { value: 'IN ROTAZIONE', label: 'In rotazione' }]} />
 </div>
 <div>
 <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">League & Competizione</label>
 <PilotSelect value={leagueFilter} onChange={(val) => setLeagueFilter(val)} className="w-full" buttonClassName="bg-[#0e0e12] border-[#2a2a32] rounded-xl px-3 py-2 text-xs text-white" options={[{ value: 'ALL', label: 'Tutte le competizioni' }, ...leagues.map((lg: string) => ({ value: lg, label: lg }))]} />
 </div>
 </div>
 )}
 </div>

 <div className="bg-[#16161a] border border-[#2a2a32] rounded-2xl overflow-hidden shadow-xl">
 <div className="px-6 py-4 border-b border-[#262630] flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
 <span>Mostra risultati <strong className="text-white">{filteredPlayers.length}</strong> (anteprima demo locale)</span>
 <span>Ordine: {preset === 'VALUE' ? 'Miglior qualità  /prezzo' : preset === 'NEXT_GW' ? 'Proiezione prossima GW' : preset === 'AUCTIONS' ? 'Aste attive' : 'Standard'}</span>
 </div>
 <div className="divide-y divide-[#22222b]">
 {filteredPlayers.map((player: ScoutPlayerItem) => (
 <div key={player.id} className="p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 hover:bg-[#1c1c22] transition-colors">
 <div className="min-w-[220px]">
 <div className="flex items-center gap-2">
 <span className="font-bold text-white text-sm">{player.name}</span>
 <span className="px-2 py-0.5 rounded bg-[#0e0e12] border border-[#2a2a32] text-[10px] font-bold text-zinc-300">{player.position}</span>
 </div>
 <div className="text-xs text-zinc-400 mt-0.5">{player.club} · {player.age} anni · {player.league}</div>
 </div>

 <div className="flex items-center gap-4">
 <div className="flex items-end gap-1 h-7">
 {player.trendBars.map((val: number, idx: number) => (
 <span
 key={idx}
 style={{ height: `${Math.max(20, Math.min(100, val))}%` }}
 className={`w-1.5 rounded-sm ${val >= 70 ? 'bg-emerald-400' : 'bg-zinc-500'}`}
 />
 ))}
 </div>
 <div className="text-xs text-zinc-300">
 <div>{player.gwFixture}</div>
 <div className="text-[11px] text-zinc-500">{player.status}</div>
 </div>
 </div>

 <div className="flex flex-wrap items-center gap-4 sm:gap-6 lg:justify-end">
 <div className="text-right">
 <div className="text-[11px] text-zinc-400 uppercase">Prossima GW</div>
 <div className="text-sm font-black text-emerald-400">{player.nextGwScore.toFixed(1)}</div>
 </div>
 <div className="text-right">
 <div className="text-[11px] text-zinc-400 uppercase">Qualità / Prezzo</div>
 <div className="text-sm font-black text-amber-300">{player.valueRatio.toFixed(1)}x</div>
 </div>
 <div className="text-right min-w-[92px]">
 <div className="text-[11px] text-zinc-400 uppercase">{player.isAuction ? `Asta (${player.auctionEndsIn})` : 'Prezzo stim.'}</div>
                    <div className="text-sm font-bold text-white">?{player.priceEur.toFixed(2)}</div>
                    <div className="text-[10px] text-zinc-400">{(player.priceEur / 2800).toFixed(4)} ETH ≈ ${(player.priceEur / 0.92).toFixed(2)}</div>
 </div>
 </div>
 </div>
 ))}
 {filteredPlayers.length === 0 && (
 <div className="p-12 text-center text-sm text-zinc-400">
 Nessun giocatore trovato con i filtri selezionati.
 </div>
 )}
 </div>
 </div>
 </div>
 );
};

const GlobalTopRightBar: React.FC<{
 t: (key: string) => string;
 audioActive: boolean;
 accountName?: string;
 sorareAvatar?: string | null;
 isSyncing: boolean;
 userMenuOpen: boolean;
 setUserMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
 onSyncClick: () => void;
 onSelectLive: () => void;
 onLogout: () => void;
 notifications: AppNotification[];
 onClearNotifications: () => void;
 currentLang: 'IT' | 'EN' | 'FR' | 'ES';
  hideLiveButton?: boolean;
}> = ({
 t,
 audioActive,
 accountName,
 sorareAvatar,
 isSyncing,
 userMenuOpen,
 setUserMenuOpen,
 onSyncClick,
 onSelectLive,
 onLogout,
 notifications,
 onClearNotifications,
 currentLang,
  hideLiveButton = false,
}) => {
 const [showSyncSuccess, setShowSyncSuccess] = useState(false);
  const getLastSyncClick = () => {
    try {
      const raw = localStorage.getItem(`sorarepilot_last_sync_click_${accountName || 'default'}`);
      const n = raw ? Number(raw) : 0;
      return Number.isFinite(n) && n > 0 ? n : null;
    } catch { return null; }
  };

  const [isSyncOverdue, setIsSyncOverdue] = useState<boolean>(() => {
    const last = getLastSyncClick();
    return last !== null && (Date.now() - last) >= 43200000;
  });
  React.useEffect(() => {
    const checkOverdue = () => {
      const last = getLastSyncClick(); const overdue = last !== null && (Date.now() - last) >= 43200000;
      setIsSyncOverdue((prev) => prev === overdue ? prev : overdue);
    };
    checkOverdue();
    const timer = window.setInterval(checkOverdue, 30000);
    return () => window.clearInterval(timer);
  }, [accountName]);
  const [accountFlash, setAccountFlash] = useState(false);
 const wasSyncingRef = React.useRef(false);

 useEffect(() => {
 if (isSyncing) {
 wasSyncingRef.current = true;
 } else if (wasSyncingRef.current) {
 wasSyncingRef.current = false;
 setShowSyncSuccess(true);
 }
 }, [isSyncing]);

 useEffect(() => {
 if (!showSyncSuccess) return;
 const timer = setTimeout(() => {
 setShowSyncSuccess(false);
 }, 3500);
 return () => clearTimeout(timer);
 }, [showSyncSuccess]);

 return (
 <div className="flex items-center space-x-2.5 z-30">
  {!hideLiveButton && (
 <button data-live-label="true"
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 void notifications; void onClearNotifications;
 if (audioActive) sounds.playClick();
 onSelectLive();
 }}
 className="px-4 h-12 rounded-2xl flex items-center space-x-2 bg-red-600/90 hover:bg-red-600 text-white font-black text-xs uppercase tracking-wider transition-all border-2 border-red-500 hover:border-red-400 active:shadow-[0_0_18px_rgba(239,68,68,0.75)] active:scale-95 cursor-pointer relative group"
 title={t('liveScoresTitle') || 'Segui i punteggi in diretta'}
 >
 <span className="w-2.5 h-2.5 rounded-full bg-white shrink-0"></span>
 <span className="tracking-widest">{t('live') || 'LIVE'}</span>
 </button>
  )}

 {accountName && (
 <div className="relative inline-flex flex-col items-center">
 <button
 type="button"
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 setShowSyncSuccess(false);
 try { localStorage.setItem(`sorarepilot_last_sync_click_${accountName || 'default'}`, String(Date.now())); } catch {} setIsSyncOverdue(false); onSyncClick();
 }}
 disabled={isSyncing}
 className={`h-12 px-4 rounded-2xl inline-flex items-center gap-2 whitespace-nowrap transition-all relative group bg-white hover:bg-blue-600 text-blue-700 hover:text-white border-2 border-blue-600 hover:border-blue-700 ring-2 ring-blue-500/35 hover:ring-2 hover:ring-blue-500/45 hover:shadow-[0_0_16px_rgba(37,99,235,0.55)] hover:-translate-y-0.5 hover:scale-[1.02] active:scale-95 cursor-pointer disabled:opacity-55 ${isSyncOverdue && !isSyncing ? 'animate-pulse ring-2 ring-blue-500/75' : ''}`}
 title={t('syncAccount') || 'Sincronizza account'}
 >
 <RefreshCw className={`h-5 w-5 text-blue-600 shrink-0 transition-transform ${isSyncing ? 'animate-spin' : 'group-hover:scale-110 group-hover:rotate-45 group-hover:text-white'} uppercase`} />
  <span className="text-xs font-black tracking-wide text-blue-700 group-hover:text-white uppercase">Aggiorna account</span>
 </button>
 {showSyncSuccess && (
 <span className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 z-40 inline-flex items-center space-x-1 bg-emerald-950/95 border border-emerald-500/60 px-2.5 py-1 rounded-xl text-[11px] font-black text-emerald-300 tracking-wide whitespace-nowrap shadow-lg">
 <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
 <span>Sincronizzazione completata</span>
 </span>
 )}
 </div>
 )}

 <NotificationBell
 className="sp-notif-bell"
 audioActive={audioActive}
 notifications={notifications}
 onClearNotifications={onClearNotifications}
 currentLang={currentLang}
 />

 {accountName && (
 <div className="relative">
 <button
 type="button"
 onClick={() => {
                    if (audioActive) sounds.playClick();
                    setAccountFlash(true);
                    setTimeout(() => setAccountFlash(false), 260);
                    setUserMenuOpen(!userMenuOpen);
                  }}
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 className={`flex items-center space-x-2.5 bg-[#16161a] hover:bg-[#202028] border-2 px-3 py-1.5 rounded-2xl cursor-pointer transition-all h-12 active:border-indigo-400 active:shadow-[0_0_18px_rgba(99,102,241,0.65)] active:scale-[0.98] ${accountFlash ? 'border-indigo-400 shadow-[0_0_18px_rgba(99,102,241,0.65)] scale-[0.98]' : 'border-[#2a2a32] hover:border-zinc-600'}`}
 >
 <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 border border-indigo-400/40 flex items-center justify-center overflow-hidden shrink-0">
 {sorareAvatar ? (
 <img
 src={sorareAvatar}
 alt={accountName}
 className="w-full h-full object-cover"
 />
 ) : (
 <img
 src="https://images.sorare.com/users/default.png"
 alt="Sorare Default"
 className="w-full h-full object-cover"
 />
 )}
 </div>
 <div className="text-left">
 <p className="text-xs font-black text-white tracking-wide leading-tight">{accountName}</p>
 <p className="text-[10px] font-bold text-emerald-400 leading-tight">{t('connected') || 'Connesso'}</p>
 </div>
 <ChevronDown className={`h-4 w-4 text-zinc-400 transition-transform ${userMenuOpen ? 'rotate-180' : ''}`} />
 </button>

 {userMenuOpen && (
 <div className="absolute right-0 mt-2 w-60 bg-[#16161a] border border-[#2a2a32] rounded-2xl p-2.5 shadow-2xl z-50 space-y-1">
 <button
 type="button"
 onClick={() => {
 setUserMenuOpen(false);
 if (audioActive) sounds.playClick();
 /* handled by focus-extension */
 window.dispatchEvent(new CustomEvent("sorarepilot:focus-extension"));
 }}
 className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-zinc-100 hover:bg-zinc-800 hover:text-white transition-all cursor-pointer"
 >
 <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
  <rect x="2.5" y="2.5" width="19" height="19" rx="5" fill="#0ea5e9" fillOpacity="0.18" stroke="#38bdf8" strokeWidth="2" />
  <path d="M10.5 7.5a1.5 1.5 0 1 1 3 0V9h2a1 1 0 0 1 1 1v2h1.5a1.5 1.5 0 1 1 0 3H16.5v2a1 1 0 0 1-1 1h-2.5v-1.5a1 1 0 0 0-2 0V19H8.5a1 1 0 0 1-1-1v-2.5H6a1.5 1.5 0 1 1 0-3h1.5V10a1 1 0 0 1 1-1h2V7.5z" fill="#38bdf8" />
  </svg>
 <span>Estensione</span>
 </button>
 <button
 type="button"
 onClick={() => {
 setUserMenuOpen(false);
 if (audioActive) sounds.playClick();
 window.dispatchEvent(new CustomEvent("sorarepilot:open-settings"));
 }}
 className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-zinc-100 hover:bg-zinc-800 hover:text-white transition-all cursor-pointer"
 >
 <Settings strokeWidth={2.4} className="h-5 w-5 text-amber-400 shrink-0" />
 <span>{t("settings") || "Impostazioni"}</span>
 </button>
 <button
 type="button"
 onClick={() => {
 setUserMenuOpen(false);
 if (audioActive) sounds.playClick();
 try { if (typeof audioActive === 'undefined' || audioActive) playLogoutChime(); } catch {}
        onLogout();
 }}
 className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-red-400 hover:bg-red-500/20 hover:text-red-300 transition-all cursor-pointer"
 >
 <LogOut strokeWidth={2.4} className="h-5 w-5 shrink-0" />
 <span>Esci</span>
 </button>
 </div>
 )}
 </div>
 )}
 </div>
 );
};



const isOfficialSorareU23 = (c: any): boolean => {
  if (typeof c?.u23Eligible === 'boolean') return c.u23Eligible;
  if (typeof c?.player?.u23Eligible === 'boolean') return c.player.u23Eligible;
  const rawBirth = c?.birthDate || c?.playerBirthDate || c?.player?.birthDate || c?.player?.dateOfBirth;
  const now = new Date();
  const cutoffYear = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
  const seasonCutoff = new Date(cutoffYear, 6, 1);
  if (rawBirth) {
    const dob = new Date(rawBirth);
    if (!Number.isNaN(dob.getTime())) {
      let seasonAge = seasonCutoff.getFullYear() - dob.getFullYear();
      const m = seasonCutoff.getMonth() - dob.getMonth();
      if (m < 0 || (m === 0 && seasonCutoff.getDate() < dob.getDate())) seasonAge--;
      return seasonAge <= 23;
    }
  }
  const directAge = [c?.age, c?.playerAge, c?.player?.age].find((v) => typeof v === 'number' && Number.isFinite(v));
  return typeof directAge === 'number' ? directAge <= 23 : false;
};

function getMissionDayKey(now = new Date(), resetHour = 9): string {
  const shifted = new Date(now.getTime() - resetHour * 60 * 60 * 1000);
  const y = shifted.getFullYear();
  const m = String(shifted.getMonth() + 1).padStart(2, '0');
  const d = String(shifted.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function App() {
 const [calGameWeeks, setCalGameWeeks] = useState<any[]>(() => {
 try { return getLocalGameWeeks();
} catch { return []; }
 });
  const [syncedActiveLineups, setSyncedActiveLineups] = useState<any[]>([]);
  const manualCalSelectionRef = useRef(false);
  const [selectedCalGw, setSelectedCalGw] = useState<any>(() => {
 try { return getCurrentGameWeek(); } catch { return null; }
 });
 const [activeTab, setActiveTab] = useState<PilotTab>(() => {
 try {
 const savedTab = localStorage.getItem('sorare_active_tab') as PilotTab | null;
 return savedTab || 'HOME';
 } catch {
 return 'HOME';
 }
 });
 const [myClubSubTab, setMyClubSubTab] = useState<'GALLERIA' | 'ALLENAMENTO' | 'CASSAFORTE'>(() => {
 try {
 const savedSub = localStorage.getItem('sorare_myclub_subtab') as 'GALLERIA' | 'ALLENAMENTO' | 'CASSAFORTE' | null;
 return savedSub || 'GALLERIA';
 } catch {
 return 'GALLERIA';
 }
 });
 const [trainingSubTab, setTrainingSubTab] = useState<'NEAR_LEVEL_UP' | 'QUALITY_XP_RATIO'>('NEAR_LEVEL_UP');
 const [vaultSubTab, setVaultSubTab] = useState<'BEST_RATIO' | 'RECOVERABLE_POINTS' | 'BEST_TO_SEAL' | 'BEST_TO_UNSEAL' | null>(null);
  const [vaultLockFilter, setVaultLockFilter] = useState<'FREE' | 'ALL' | 'SEALED'>('ALL');
 const [clubSortBy, setClubSortBy] = useState<string>('novita');
 /* GALLERY_FILTERS_STATE */
 const [galleryOpenGroups, setGalleryOpenGroups] = useState<Record<string, boolean>>({
 CARTA: false,
 INFO_PARTITA: false,
 GIOCATORE: false,
 COLLEZIONABILI: false
 });
 const [galleryFilters, setGalleryFilters] = useState<Record<string, string>>({
 league: '',
 position: '',
 season: '',
 team: '',
 currentGw: '',
 avgScore: '',
 gamesPlayed: '',
 age: '',
 nationality: '',
 playerName: '',
 tournament: '',
 currentClub: '',
 nationalTeam: '',
 playerStatus: '',
 serialNumber: '',
 cardLevel: '',
 cardEdition: ''
 });
 const toggleGalleryGroup = (grp: string) => {
 setGalleryOpenGroups((prev: Record<string, boolean>) => ({ ...prev, [grp]: !prev[grp] }));
 };
 const setGalleryFilterVal = (key: string, val: string) => {
 setGalleryFilters((prev: Record<string, string>) => ({ ...prev, [key]: val }));
 };
 const resetGalleryFilters = () => {
 if (audioActive) sounds.playClick();
 setGalleryFilters({
 league: '',
 position: '',
 season: '',
 team: '',
 currentGw: '',
 avgScore: '',
 gamesPlayed: '',
 age: '',
 nationality: '',
 playerName: '',
 tournament: '',
 currentClub: '',
 nationalTeam: '',
 playerStatus: '',
 serialNumber: '',
 cardLevel: '',
 cardEdition: ''
 });
 setInSeasonOnly(false);
 setHideListedCards(false);
 setOnlyNotInLineup(false);
 setClubOnlyWithX(false);
    setGalleryUnder23(false);
    setGalleryOver30(false);
 setClubOnlyDuplicates(false);
 };
 
 const [currentLang, setCurrentLang] = useState<'IT' | 'EN' | 'FR' | 'ES'>(() => {
 return (localStorage.getItem('sorare_lang') as 'IT' | 'EN' | 'FR' | 'ES') || 'IT';
 });

 const handleLanguageChange = (lang: 'IT' | 'EN' | 'FR' | 'ES') => {
 setCurrentLang(lang);
 localStorage.setItem('sorare_lang', lang);
 };
 
 const [playerSearchQuery, setPlayerSearchQuery] = useState<string>('');
 const [inSeasonOnly, setInSeasonOnly] = useState<boolean>(false);
 const [hideListedCards, setHideListedCards] = useState<boolean>(false);
 const [onlyNotInLineup, setOnlyNotInLineup] = useState<boolean>(false);

 const [clubOnlyWithX, setClubOnlyWithX] = useState<boolean>(false);
  const [galleryUnder23, setGalleryUnder23] = useState<boolean>(false);
  const [galleryOver30, setGalleryOver30] = useState<boolean>(false);
 const [clubOnlyDuplicates, setClubOnlyDuplicates] = useState<boolean>(false);
 
 // sorarepilot_tab_session_guard_v1: reset auth su nuova apertura mantenendo il flusso durante il callback OAuth
 (() => {
   try {
     if (typeof window === 'undefined' || !window.sessionStorage || !window.localStorage) return;
     const params = new URLSearchParams(window.location.search || '');
     const hasOAuthCallback = Boolean(params.get('code') || params.get('error') || params.get('state'));
     if (hasOAuthCallback) {
       window.sessionStorage.setItem('sorarepilot_tab_session', '1');
       return;
     }
     if (!window.sessionStorage.getItem('sorarepilot_tab_session')) {
       const authKeys = [
         'sorare_token',
         'sorare_auth_token',
         'sorare_account_name',
         'sorare_account',
         'sorare_avatar',
         'sorareAvatar',
         'sorare_account_avatar',
         'sorare_sync_completed'
       ];
       for (const k of authKeys) {
         window.localStorage.removeItem(k);
       }
       window.localStorage.setItem('sorare_active_tab', 'HOME');
       window.sessionStorage.setItem('sorarepilot_tab_session', '1');
     }
   } catch {}
 })();
 const [token, setToken] = useState<string>(() => {
   try {
     const params = new URLSearchParams(window.location.search || '');
     const hasOAuthCallback = Boolean(params.get('code') || params.get('error') || params.get('state'));
     return hasOAuthCallback ? (localStorage.getItem('sorare_token') || '') : '';
   } catch {
     return '';
   }
 });
 const [accountName, setAccountName] = useState<string>(() => {
   try {
     const params = new URLSearchParams(window.location.search || '');
     const hasOAuthCallback = Boolean(params.get('code') || params.get('error') || params.get('state'));
     return hasOAuthCallback ? (localStorage.getItem('sorare_account_name') || '') : '';
   } catch {
     return '';
   }
 });
 const [globalUserMenuOpen, setGlobalUserMenuOpen] = useState(false);
 const [globalSyncing, setGlobalSyncing] = useState(false);
 const [globalSyncSuccess, setGlobalSyncSuccess] = useState(false);
 const globalAccountName = (typeof accountName === 'string' && accountName) ? accountName : 'Pilot';
 const globalSorareAvatar: string | null = (() => {
 try {
 return localStorage.getItem('sorare_avatar') || localStorage.getItem('sorareAvatar') || null;
 } catch {
 return null;
 }
 })();
 const globalT = (key: string) => translations[currentLang]?.[key] || key;
 const _handleGlobalSync = () => {
 void _handleGlobalSync;
 if (globalSyncing) return;
 if (audioActive) sounds.playClick();
 setGlobalSyncing(true);
 setTimeout(() => {
 setGlobalSyncing(false);
 setGlobalSyncSuccess(true);
 setTimeout(() => setGlobalSyncSuccess(false), 2000);
 }, 450);
 };
 const _handleGlobalLogout = () => {
 void _handleGlobalLogout;
 setGlobalUserMenuOpen(false);
 try { localStorage.removeItem('sorare_account_name'); localStorage.removeItem('sorare_account'); localStorage.removeItem('sorare_token'); localStorage.removeItem('sorare_avatar'); } catch {}
 };
 const [accountAvatarUrl, setAccountAvatarUrl] = useState<string>(() => localStorage.getItem('sorare_account_avatar') || '');
 const [isLoading, setIsLoading] = useState(false);
 const [isBackgroundSyncing, setIsBackgroundSyncing] = useState(false);
 const syncInFlightRef = useRef(false);
 const [syncMessage, setSyncMessage] = useState<string | null>(null);
 const [errorMessage, setErrorMessage] = useState<string | null>(null);
 const [audioActive, setAudioActive] = useState<boolean>(() => {
 const saved = localStorage.getItem('sorare_audio');
 return saved === null ? true : saved === 'true';
 });
 const [musicActive, setMusicActive] = useState<boolean>(() => {
 const saved = localStorage.getItem('sorare_music');
 return saved === null ? false : saved === 'true';
 });
 const [notifications, setNotifications] = useState<AppNotification[]>([]);

 const resetPlaylistToStart = (_shouldPause = true) => {
 // Motore MP3 locale dismesso: riproduzione delegata a YouTubeJukebox.
 };
 const [_isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
 return Boolean(localStorage.getItem('sorare_auth_token') || localStorage.getItem('sorare_token'));
 });
 const [authError, setAuthError] = useState<string | null>(null);

 const [cards, setCards] = useState<SorareCard[]>(() => {
 const saved = localStorage.getItem('sorare_cards');
  return saved ? JSON.parse(saved).filter(isFootballOnlyCard) : [];
 });

 const [missions, setMissions] = useState<DailyMission[]>(() => {
  try {
    const day = getMissionDayKey(new Date(), 9);
    const acct = localStorage.getItem('sorare_account_name') || 'default';
    const raw = localStorage.getItem(`sorarepilot_daily_missions_${acct}_${day}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
});

useEffect(() => {
  try {
    if (!Array.isArray(missions) || missions.length === 0) return;
    const day = getMissionDayKey(new Date(), 9);
    const acct = accountName || localStorage.getItem('sorare_account_name') || 'default';
    const prefix = `sorarepilot_daily_missions_${acct}_`;
    localStorage.setItem(`${prefix}${day}`, JSON.stringify(missions));
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix) && k !== `${prefix}${day}`) {
        localStorage.removeItem(k);
      }
    }
  } catch {}
}, [missions, accountName]);

 useEffect(() => {
 localStorage.setItem('sorare_audio', String(audioActive));
 }, [audioActive]);

 useEffect(() => {
 localStorage.setItem('sorare_music', String(musicActive));
 }, [musicActive]);

 const navigateToTab = (tab: PilotTab) => {
 try {
 localStorage.setItem('sorare_active_tab', tab);
 } catch {}
 setActiveTab((current) => {
 if (current !== tab) {
 window.history.pushState({ tab }, '', window.location.pathname + window.location.search);
 }
 return tab;
 });
 };

 useEffect(() => {
 if (!accountName) return;

 const currentPersistedTab = (localStorage.getItem('sorare_active_tab') as PilotTab | null) || activeTab || 'HOME';
 window.history.replaceState({ tab: currentPersistedTab }, '', window.location.pathname);

 const handlePopState = (event: PopStateEvent) => {
 if (event.state && event.state.tab) {
 setActiveTab(event.state.tab as PilotTab);
 if (event.state.guard) {
 window.history.pushState({ tab: event.state.tab }, '', window.location.pathname);
 }
 } else {
 const fallbackTab = (localStorage.getItem('sorare_active_tab') as PilotTab | null) || 'HOME';
 setActiveTab(fallbackTab);
 window.history.pushState({ tab: fallbackTab }, '', window.location.pathname);
 }
 };
 window.addEventListener('popstate', handlePopState);
 return () => window.removeEventListener('popstate', handlePopState);
 }, [accountName]);

 useEffect(() => {
  let active = true;
 const initSessionAndCards = async () => {
 const savedToken = localStorage.getItem('sorare_token') || localStorage.getItem('sorare_auth_token');
 const savedName = localStorage.getItem('sorare_account_name');
 const savedAvatar = localStorage.getItem('sorare_account_avatar') || '';
 const persisted = await loadPersistedCards();

 if (persisted.length > 0) {
 setCards(persisted);
  const persistedSlugs = Array.from(new Set(persisted.map((c: any) => (typeof c?.slug === 'string' && c.slug.trim()) ? c.slug.trim() : (typeof c?.player?.slug === 'string' ? c.player.slug.trim() : '')).filter((s: string) => s.length > 0)));
  if (persistedSlugs.length > 0 && active) {
    const initialSlugs = persistedSlugs.slice(0, 30);
    window.setTimeout(() => {
      if (!active) return;
    const lastMountEnrich = Number((() => { try { return localStorage.getItem('sorarepilot_last_mount_enrich_at') || '0'; } catch { return '0'; } })());
    if (Date.now() - lastMountEnrich < 600000) return;
    try { localStorage.setItem('sorarepilot_last_mount_enrich_at', String(Date.now())); } catch {}
      fetchOfficialFloorPricesBySlugs(initialSlugs, false).then((floorMap) => {
        if (!active || !floorMap || Object.keys(floorMap).length === 0) return;
        setCards((prev: SorareCard[]) => applyFloorPricesToCards(prev, floorMap));
      }).catch(() => {});
      const acqToken = (savedToken || localStorage.getItem('sorare_token') || localStorage.getItem('sorare_auth_token') || '').trim() || null;
      const acqUserSlug = (savedName || accountName || '').trim() || null;
      fetchCardsAcquisitionBySlugs('', initialSlugs, { token: acqToken, userSlug: acqUserSlug }).then((acqMap) => {
        if (!active || !acqMap || Object.keys(acqMap).length === 0) return;
        setCards((prev: SorareCard[]) => applyAcquisitionsToCards(prev, acqMap));
      }).catch(() => {});
    }, 800);
  }
 }

 if (savedToken && savedName && !accountName) {
 setToken(savedToken);
 setAccountName(savedName);
 if (savedAvatar) setAccountAvatarUrl(savedAvatar);
 setIsAuthenticated(true);
 const wasSyncing = (() => { try { return localStorage.getItem('sorare_sync_in_progress') === '1'; } catch { return false; } })();
 const wasCompleted = (() => { try { return localStorage.getItem('sorare_sync_completed') === '1'; } catch { return false; } })();
 if (wasSyncing) {
 try { localStorage.setItem('sorare_sync_in_progress', '0'); } catch {}
 } else {
  const forceFullOnLogin = (() => { try { return localStorage.getItem('sorarepilot_force_full_sync_on_login') === '1'; } catch { return false; } })();
  if (forceFullOnLogin) {
    try {
      localStorage.removeItem('sorarepilot_force_full_sync_on_login');
      localStorage.setItem('sorare_sync_completed', '0');
    } catch {}
    void syncAllCardsInBackground(savedToken, false);
    window.setTimeout(() => {
      try { window.dispatchEvent(new Event('sorarepilot:sync-missions')); } catch {}
    }, 1500);
  } else if (!wasCompleted && (persisted.length === 0 || persisted.length < 100)) {
    const autoCooldownUntil = Number((() => { try { return localStorage.getItem('sorarepilot_sync_auto_cooldown_until') || '0'; } catch { return '0'; } })());
    if (Date.now() >= autoCooldownUntil) {
      try { localStorage.setItem('sorarepilot_sync_auto_cooldown_until', String(Date.now() + 60000)); } catch {}
      void syncAllCardsInBackground(savedToken, true);
    }
  }
  }
 }
 };
 initSessionAndCards();
    return () => { if (active) active = false; };
 }, []);

 useEffect(() => {
 if (cards.length === 0) return;
  const timer = window.setTimeout(() => {
    void savePersistedCards(cards);
  }, 1500);
  return () => window.clearTimeout(timer);
 }, [cards]);

 const exchangeCodeForToken = async (code: string) => {
 try {
 const res = await fetch(`${API_BASE_URL}/api/auth/sorare/callback`, {
 method: 'POST',
 headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({
 code,
 redirectUri: REDIRECT_URI,
 }),
 });
 const data = await res.json();
 if (!res.ok) {
 throw new Error(data.error || 'Errore durante lo scambio del codice OAuth');
 }

 const authToken = data.token || data.access_token;
 const nickname = data.nickname || data.username || 'SorareUser';
 const avatarUrl = data.avatarUrl || data.pictureUrl || '';

 if (authToken) {
 setToken(authToken);
 localStorage.setItem('sorare_token', authToken);
 localStorage.setItem('sorare_auth_token', authToken);
        setIsAuthenticated(true);
    try {
          if (typeof audioActive === 'undefined' || audioActive) {
            void playHomeLoginChimeOnce();
          }
        } catch {}
 setIsAuthenticated(true);
 setAccountName(nickname);
 localStorage.setItem('sorare_account_name', nickname);
 if (avatarUrl) { setAccountAvatarUrl(avatarUrl); localStorage.setItem('sorare_account_avatar', avatarUrl); }
 try {
   localStorage.setItem('sorare_active_tab', 'HOME');
   window.sessionStorage.setItem('sorarepilot_tab_session', '1');
 } catch {}
 setActiveTab('HOME');
 setAuthError(null);

 void syncAllCardsInBackground(authToken, false);
 }
 } catch (err: any) {
 setAuthError(err.message || 'Accesso Sorare non riuscito');
 } finally {
 setIsLoading(false);
 }
 };

 useEffect(() => {
 const params = new URLSearchParams(window.location.search);
 const code = params.get('code');

 if (code) {
 window.history.replaceState({}, document.title, window.location.pathname);

 setIsLoading(true);
 setAuthError(null);
 exchangeCodeForToken(code);
 }
 }, []);

 const handleToggleAudio = () => {
 const nextState = !audioActive;
 setAudioActive(nextState);
 if (nextState) {
 try {
 const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
 if (AudioCtx) {
 const tempCtx = new AudioCtx();
 if (tempCtx.state === 'suspended') {
 tempCtx.resume();
 }
 }
 } catch {
 // Ignora errori AudioContext
 }
 }
 };

 const handleToggleMusic = () => {
 void audioActive;
 setMusicActive((prev) => !prev);
 };

 const handleClearNotifications = () => {
 setNotifications([]);
 };

 const handleSorareOAuthLogin = () => {
 setAuthError(null);
 setIsLoading(true);

 const SORARE_CLIENT_ID = import.meta.env.VITE_SORARE_CLIENT_ID || "";

 const sorareAuthUrl =
 `https://sorare.com/oauth/authorize` +
 `?client_id=${encodeURIComponent(SORARE_CLIENT_ID)}` +
 `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
 `&response_type=code` +
 `&scope=${encodeURIComponent("openid read_user cards lineups")}`;

 markLoginSoundPending();
    try { if (audioActive) playLogoutChime(); } catch {}
  window.setTimeout(() => { window.location.href = sorareAuthUrl; }, 380);
 };

 const handleLogout = () => {
 const confirmed = window.confirm("Sei sicuro di voler effettuare il logout?");
 if (!confirmed) return;

 setToken('');
 setAccountName('');
 setAccountAvatarUrl('');
 localStorage.removeItem('sorare_account_avatar');
 setIsAuthenticated(false);
 setAuthError(null);
 setCards([]);
 setNotifications([]);
 localStorage.clear();
 window.history.replaceState({}, document.title, window.location.pathname);
 resetPlaylistToStart(true);
 setActiveTab('HOME');
 };

 const [fixtureWeatherMap, setFixtureWeatherMap] = useState<Record<string, { condition: string; temp: string; wind: string; rain: string }>>({});
  void fixtureWeatherMap;
  void setFixtureWeatherMap;

  useEffect(() => {
    if (activeTab !== 'CALENDAR') {
      manualCalSelectionRef.current = false;
      return;
    }
    let active = true;

    const run = async () => {
      const currentList = Array.isArray(calGameWeeks) ? calGameWeeks : [];
      const initialLive = resolveLiveGameWeek(currentList);
      if (initialLive && !manualCalSelectionRef.current && selectedCalGw?.id !== 'ALL_GWS') {
        setSelectedCalGw(initialLive);
      }

      if (currentList.length === 0 || !manualCalSelectionRef.current) {
        const fetched = await fetchOfficialGameWeeksFromGraphQL();
        if (!active) return;
        const latestList = Array.isArray(fetched) && fetched.length > 0 ? fetched : getLocalGameWeeks();
        if (Array.isArray(latestList) && latestList.length > 0) {
          setCalGameWeeks(latestList);
        }
        const refreshedLive = resolveLiveGameWeek(latestList);
        if (refreshedLive && !manualCalSelectionRef.current && selectedCalGw?.id !== 'ALL_GWS') {
          setSelectedCalGw(refreshedLive);
        }
      }
    };

    run();
    return () => {
      active = false;
    };
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'CALENDAR') return;
    let active = true;

    const rawFixtures = Array.isArray(selectedCalGw?.fixtures) ? selectedCalGw.fixtures : [];
    if (rawFixtures.length === 0) {
      setFixtureWeatherMap({});
      return;
    }

    const sortedFixtures = typeof sortFixturesByDate === 'function'
      ? sortFixturesByDate(rawFixtures)
      : rawFixtures;

    const mapWmoToCondition = (code: number): string => {
      if (code === 0) return 'Sereno';
      if (code === 1 || code === 2) return 'Poco nuvoloso';
      if (code === 3 || code === 45 || code === 48) return 'Nuvoloso';
      if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'Pioggia leggera';
      return 'Variabile';
    };

    const clubCityMap: Record<string, string> = {
      'atalanta': 'Bergamo', 'bologna': 'Bologna', 'cagliari': 'Cagliari', 'como': 'Como',
      'empoli': 'Empoli', 'fiorentina': 'Florence', 'genoa': 'Genoa', 'verona': 'Verona',
      'hellas verona': 'Verona', 'inter': 'Milan', 'internazionale': 'Milan', 'juventus': 'Turin',
      'lazio': 'Rome', 'lecce': 'Lecce', 'milan': 'Milan', 'monza': 'Monza', 'napoli': 'Naples',
      'parma': 'Parma', 'roma': 'Rome', 'salernitana': 'Salerno', 'sassuolo': 'Sassuolo',
      'spezia': 'La Spezia', 'torino': 'Turin', 'udinese': 'Udine', 'venezia': 'Venice',
      'palermo': 'Palermo', 'sampdoria': 'Genoa', 'bari': 'Bari', 'frosinone': 'Frosinone',
      'arsenal': 'London', 'aston villa': 'Birmingham', 'bournemouth': 'Bournemouth',
      'brentford': 'London', 'brighton': 'Brighton', 'burnley': 'Burnley', 'chelsea': 'London',
      'crystal palace': 'London', 'everton': 'Liverpool', 'fulham': 'London', 'ipswich': 'Ipswich',
      'leeds': 'Leeds', 'leicester': 'Leicester', 'liverpool': 'Liverpool',
      'manchester city': 'Manchester', 'manchester united': 'Manchester', 'middlesbrough': 'Middlesbrough',
      'newcastle': 'Newcastle upon Tyne', 'norwich': 'Norwich', 'nottingham forest': 'Nottingham',
      'sheffield united': 'Sheffield', 'sheffield wednesday': 'Sheffield', 'southampton': 'Southampton',
      'sunderland': 'Sunderland', 'tottenham': 'London', 'watford': 'Watford', 'west brom': 'West Bromwich',
      'west ham': 'London', 'wolves': 'Wolverhampton', 'wolverhampton': 'Wolverhampton',
      'real madrid': 'Madrid', 'barcelona': 'Barcelona', 'atletico madrid': 'Madrid',
      'athletic club': 'Bilbao', 'athletic bilbao': 'Bilbao', 'real sociedad': 'San Sebastian',
      'real betis': 'Seville', 'sevilla': 'Seville', 'valencia': 'Valencia', 'villarreal': 'Villarreal',
      'celta vigo': 'Vigo', 'espanyol': 'Barcelona', 'getafe': 'Getafe', 'girona': 'Girona',
      'las palmas': 'Las Palmas', 'mallorca': 'Palma', 'osasuna': 'Pamplona', 'rayo vallecano': 'Madrid',
      'cordoba': 'Cordoba', 'malaga': 'Malaga',
      'psg': 'Paris', 'paris saint germain': 'Paris', 'paris saint-germain': 'Paris',
      'marseille': 'Marseille', 'lyon': 'Lyon', 'monaco': 'Monaco', 'lille': 'Lille',
      'nice': 'Nice', 'lens': 'Lens', 'rennes': 'Rennes', 'brest': 'Brest', 'nantes': 'Nantes',
      'strasbourg': 'Strasbourg', 'toulouse': 'Toulouse', 'montpellier': 'Montpellier', 'reims': 'Reims',
      'bayern munich': 'Munich', 'bayern munchen': 'Munich', 'dortmund': 'Dortmund',
      'borussia dortmund': 'Dortmund', 'leverkusen': 'Leverkusen', 'bayer leverkusen': 'Leverkusen',
      'rb leipzig': 'Leipzig', 'leipzig': 'Leipzig', 'stuttgart': 'Stuttgart', 'frankfurt': 'Frankfurt',
      'freiburg': 'Freiburg', 'hoffenheim': 'Sinsheim', 'wolfsburg': 'Wolfsburg', 'mainz': 'Mainz',
      'augsburg': 'Augsburg', 'bochum': 'Bochum', 'heidenheim': 'Heidenheim', 'union berlin': 'Berlin',
      'werder bremen': 'Bremen', 'monchengladbach': 'Monchengladbach',
      'ajax': 'Amsterdam', 'psv': 'Eindhoven', 'feyenoord': 'Rotterdam', 'az alkmaar': 'Alkmaar',
      'utrecht': 'Utrecht', 'twente': 'Enschede',
      'porto': 'Porto', 'benfica': 'Lisbon', 'sporting cp': 'Lisbon', 'sporting lisbon': 'Lisbon',
      'braga': 'Braga', 'galatasaray': 'Istanbul', 'fenerbahce': 'Istanbul', 'besiktas': 'Istanbul',
      'celtic': 'Glasgow', 'rangers': 'Glasgow', 'club brugge': 'Bruges', 'anderlecht': 'Brussels',
      'salzburg': 'Salzburg', 'sturm graz': 'Graz', 'basel': 'Basel', 'young boys': 'Bern',
      'copenhagen': 'Copenhagen', 'midtjylland': 'Herning', 'malmo': 'Malmo', 'bodo glimt': 'Bodo'
    };

    const extractLeagueText = (fx: any): string => {
      const parts: string[] = [];
      const pushVal = (v: any) => {
        if (!v) return;
        if (typeof v === 'string') {
          if (v.trim()) parts.push(v.trim());
        } else if (typeof v === 'object') {
          if (typeof v.name === 'string' && v.name.trim()) parts.push(v.name.trim());
          if (typeof v.displayName === 'string' && v.displayName.trim()) parts.push(v.displayName.trim());
          if (typeof v.slug === 'string' && v.slug.trim()) parts.push(v.slug.trim());
          if (typeof v.country === 'string' && v.country.trim()) parts.push(v.country.trim());
        }
      };
      pushVal(fx?.league);
      pushVal(fx?.competition);
      pushVal(fx?.tournament);
      pushVal(fx?.leagueName);
      pushVal(fx?.competitionName);
      pushVal(fx?.tournamentName);
      pushVal(fx?.country);
      return parts.join(' ').toLowerCase();
    };

    const getLeagueCountryCode = (fx: any): string | null => {
      const rawLeague = extractLeagueText(fx);
      if (!rawLeague) return null;
      if (/\b(laliga|liga\s*ea\s*sports|hypermotion|segunda\s*division|copa\s*del\s*rey|spain|espana)\b/i.test(rawLeague)) return 'ES';
      if (/\b(serie\s*[ab]|coppa\s*italia|italy|italia)\b/i.test(rawLeague)) return 'IT';
      if (/\b(premier\s*league|championship|league\s*one|league\s*two|fa\s*cup|efl|england|english)\b/i.test(rawLeague)) return 'GB';
      if (/\b(ligue\s*[12]|coupe\s*de\s*france|france|french)\b/i.test(rawLeague)) return 'FR';
      if (/\b(bundesliga|2\.\s*bundesliga|dfb\s*pokal|germany|german)\b/i.test(rawLeague)) return 'DE';
      if (/\b(liga\s*portugal|primeira\s*liga|portugal|portuguese)\b/i.test(rawLeague)) return 'PT';
      if (/\b(eredivisie|eerste\s*divisie|netherlands|dutch)\b/i.test(rawLeague)) return 'NL';
      if (/\b(jupiler|pro\s*league|belgium|belgian)\b/i.test(rawLeague)) return 'BE';
      if (/\b(super\s*lig|turkiye|turkey|turkish)\b/i.test(rawLeague)) return 'TR';
      if (/\b(premiership|scottish|scotland)\b/i.test(rawLeague)) return 'SCO';
      if (/\b(super\s*league.*swiss|swiss|switzerland)\b/i.test(rawLeague)) return 'CH';
      if (/\b(bundesliga.*austria|austria|austrian)\b/i.test(rawLeague)) return 'AT';
      if (/\b(superliga.*denmark|denmark|danish)\b/i.test(rawLeague)) return 'DK';
      if (/\b(allsvenskan|sweden|swedish)\b/i.test(rawLeague)) return 'SE';
      if (/\b(eliteserien|norway|norwegian)\b/i.test(rawLeague)) return 'NO';
      if (/\b(primera\s*division.*argentina|liga\s*profesional|argentina)\b/i.test(rawLeague)) return 'AR';
      if (/\b(brasileirao|serie\s*a.*brazil|brazil)\b/i.test(rawLeague)) return 'BR';
      if (/\b(mls|major\s*league\s*soccer|usa|united\s*states)\b/i.test(rawLeague)) return 'US';
      if (/\b(liga\s*mx|mexico|mexican)\b/i.test(rawLeague)) return 'MX';
      if (/\b(j1|j\.?league|japan|japanese)\b/i.test(rawLeague)) return 'JP';
      if (/\b(k\s*league|korea)\b/i.test(rawLeague)) return 'KR';
      return null;
    };

    const countryHintName: Record<string, string> = {
      ES: 'Spain', IT: 'Italy', GB: 'United Kingdom', FR: 'France', DE: 'Germany',
      PT: 'Portugal', NL: 'Netherlands', BE: 'Belgium', TR: 'Turkey', SCO: 'Scotland',
      CH: 'Switzerland', AT: 'Austria', DK: 'Denmark', SE: 'Sweden', NO: 'Norway',
      AR: 'Argentina', BR: 'Brazil', US: 'United States', MX: 'Mexico', JP: 'Japan', KR: 'South Korea'
    };

    const getCityCandidates = (clubName: string): string[] => {
      const out: string[] = [];
      const add = (v: string) => {
        const c = v.replace(/\s+/g, ' ').trim();
        if (c.length >= 2 && !out.includes(c)) out.push(c);
      };
      const lower = clubName.toLowerCase().replace(/\s+/g, ' ').trim();
      if (clubCityMap[lower]) add(clubCityMap[lower]);
      for (const [k, city] of Object.entries(clubCityMap)) {
        if (lower.includes(k)) add(city);
      }
      const stripped = clubName
        .replace(/^(FC|CF|AC|AS|SC|SV|FK|SK|RC|CD|SD|UD|CA|1\.|VfB|VfL|RB|TSG|US|SS|SSC|AFC|SL|BSC|KRC|RSC|RCD)\s+/i, '')
        .replace(/\b(United|City|Hotspur|Albion|Wanderers|Rovers|Athletic|Atletico|Sporting|Calcio|Club|CF|FC|AC|SC|AFC|B|II|U21|U23|Women|Femminile|Femenino)\b/gi, '')
        .replace(/[-?/]+/g, ' ')
        .trim();
      add(stripped);
      const words = stripped.split(/\s+/).filter((w) => w.length >= 3);
      if (words.length > 0) add(words[0]);
      if (words.length > 1) add(words[words.length - 1]);
      add(clubName);
      return out;
    };

    const GEO_STORAGE_KEY = 'sorarepilot_meteo_geo_v2';
    const FC_STORAGE_KEY = 'sorarepilot_meteo_fc_v2';
    const GEO_TTL_MS = 14 * 24 * 60 * 60 * 1000;
    const FC_TTL_MS = 45 * 60 * 1000;

    const readStorageJson = (key: string): Record<string, { ts: number; data: any }> => {
      try {
        const rawVal = window.localStorage.getItem(key);
        if (!rawVal) return {};
        const parsed = JSON.parse(rawVal);
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch {
        return {};
      }
    };

    const writeStorageJson = (key: string, val: Record<string, { ts: number; data: any }>) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(val));
      } catch {}
    };

    const sleepMs = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

    const fetchOpenMeteoForFixtures = async () => {
      const now = Date.now();
      const persistedGeo = readStorageJson(GEO_STORAGE_KEY);
      const persistedFc = readStorageJson(FC_STORAGE_KEY);
      let geoDirty = false;
      let fcDirty = false;
      let rateLimited = false;

      const geoCache = new Map<string, { lat: number; lon: number } | null>();
      for (const [k, entry] of Object.entries(persistedGeo)) {
        if (entry && now - Number(entry.ts || 0) < GEO_TTL_MS) {
          geoCache.set(k, entry.data || null);
        }
      }

      const instantUpdates: Record<string, { condition: string; temp: string; wind: string; rain: string }> = {};
      const pendingItems: Array<{
        fxKey: string;
        homeClub: string;
        awayClub: string;
        countryCode: string | null;
        isoDay: string;
        utcHour: number;
      }> = [];

      for (let idx = 0; idx < sortedFixtures.length; idx++) {
        const fx = sortedFixtures[idx];
        const fxKey = fx?.id !== undefined && fx?.id !== null && String(fx.id).trim() !== ''
          ? String(fx.id)
          : (String(fx?.homeTeam || '') + '__' + String(fx?.awayTeam || '') + '__' + String(fx?.date || '') + '__' + idx);
        const homeClub = String(fx?.homeTeam || '').trim();
        const awayClub = String(fx?.awayTeam || '').trim();
        if (!homeClub && !awayClub) continue;

        const countryCode = getLeagueCountryCode(fx);
        const parsedDate = fx?.date ? new Date(fx.date) : new Date();
        const safeDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
        const isoDay = safeDate.toISOString().slice(0, 10);
        const utcHour = safeDate.getUTCHours();

        const primaryClub = (homeClub || awayClub).toLowerCase().trim();
        const geoKey = primaryClub + '||' + (countryCode || '');
        const knownCoords = geoCache.get(geoKey);
        const fcCacheKey = knownCoords
          ? (knownCoords.lat.toFixed(3) + ',' + knownCoords.lon.toFixed(3) + '|' + isoDay + '|' + utcHour)
          : '';

        const cachedFc = fcCacheKey ? persistedFc[fcCacheKey] : null;
        if (cachedFc && now - Number(cachedFc.ts || 0) < FC_TTL_MS && cachedFc.data) {
          instantUpdates[fxKey] = cachedFc.data;
        } else {
          pendingItems.push({ fxKey, homeClub, awayClub, countryCode, isoDay, utcHour });
        }
      }

      if (active && Object.keys(instantUpdates).length > 0) {
        setFixtureWeatherMap((prev) => ({ ...prev, ...instantUpdates }));
      }
      if (pendingItems.length === 0) return;

      const geocodeClub = async (clubName: string, countryCode: string | null): Promise<{ lat: number; lon: number } | null> => {
        if (rateLimited) return null;
        const key = (clubName + '||' + (countryCode || '')).toLowerCase().trim();
        if (geoCache.has(key)) return geoCache.get(key) || null;

        const baseCandidates = getCityCandidates(clubName);
        const countryWord = countryCode && countryHintName[countryCode] ? countryHintName[countryCode] : '';
        const queries: string[] = [];
        for (const q of baseCandidates) {
          if (countryWord) queries.push(q + ' ' + countryWord);
          queries.push(q);
        }

        for (const q of queries) {
          if (!active || rateLimited) return null;
          try {
            await sleepMs(75);
            const geoResp = await fetch('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(q) + '&count=5&language=it&format=json');
            if (geoResp.status === 429) {
              rateLimited = true;
              return null;
            }
            if (!geoResp.ok) continue;
            const geoData = await geoResp.json();
            const list: any[] = Array.isArray(geoData?.results) ? geoData.results : [];
            const hasCoords = (r: any) => typeof r?.latitude === 'number' && typeof r?.longitude === 'number';
            const matchesCountry = (r: any) => !countryCode || String(r?.country_code || '').toUpperCase() === countryCode;
            const isPopulated = (r: any) => String(r?.feature_code || '').startsWith('P');

            const best =
              (countryCode ? list.find((r) => hasCoords(r) && matchesCountry(r) && isPopulated(r)) : null) ||
              (countryCode ? list.find((r) => hasCoords(r) && matchesCountry(r)) : null) ||
              (!countryCode ? (list.find((r) => hasCoords(r) && isPopulated(r)) || list.find((r) => hasCoords(r))) : null);

            if (best) {
              const coords = { lat: best.latitude, lon: best.longitude };
              geoCache.set(key, coords);
              persistedGeo[key] = { ts: Date.now(), data: coords };
              geoDirty = true;
              return coords;
            }
          } catch {}
        }
        geoCache.set(key, null);
        persistedGeo[key] = { ts: Date.now(), data: null };
        geoDirty = true;
        return null;
      };

      const fetchSlotForecast = async (lat: number, lon: number, isoDay: string, utcHour: number) => {
        if (!active || rateLimited) return null;
        try {
          await sleepMs(75);
          let fcData: any = null;
          const datedResp = await fetch('https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon + '&hourly=temperature_2m,precipitation_probability,wind_speed_10m,weather_code&start_date=' + isoDay + '&end_date=' + isoDay + '&timezone=UTC');
          if (datedResp.status === 429) {
            rateLimited = true;
            return null;
          }
          if (datedResp.ok) {
            const json = await datedResp.json();
            if (Array.isArray(json?.hourly?.time) && json.hourly.time.length > 0) fcData = json;
          }
          if (!fcData && !rateLimited) {
            const fbResp = await fetch('https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon + '&hourly=temperature_2m,precipitation_probability,wind_speed_10m,weather_code&timezone=UTC');
            if (fbResp.status === 429) {
              rateLimited = true;
              return null;
            }
            if (fbResp.ok) fcData = await fbResp.json();
          }

          const times: string[] = fcData?.hourly?.time || [];
          let slotIdx = times.findIndex((t) => Number(String(t).slice(11, 13)) === utcHour);
          if (slotIdx < 0 && times.length > 0) slotIdx = Math.min(15, times.length - 1);
          if (slotIdx >= 0) {
            const tempNum = fcData.hourly.temperature_2m?.[slotIdx];
            const rainNum = fcData.hourly.precipitation_probability?.[slotIdx];
            const windNum = fcData.hourly.wind_speed_10m?.[slotIdx];
            const wmoCode = Number(fcData.hourly.weather_code?.[slotIdx] ?? 0);
            return {
              condition: mapWmoToCondition(wmoCode),
              temp: typeof tempNum === 'number' ? (Math.round(tempNum) + '°C') : ('--°C'),
              rain: typeof rainNum === 'number' ? (Math.round(rainNum) + '%') : '--%',
              wind: typeof windNum === 'number' ? (Math.round(windNum) + ' km/h') : '-- km/h',
            };
          }
        } catch {}
        return null;
      };

      const networkUpdates: Record<string, { condition: string; temp: string; wind: string; rain: string }> = {};
      const slotPromiseMap = new Map<string, Promise<{ condition: string; temp: string; wind: string; rain: string } | null>>();

      const concurrency = 2;
      let cursor = 0;
      const worker = async () => {
        while (active && !rateLimited && cursor < pendingItems.length) {
          const item = pendingItems[cursor++];
          let coords = item.homeClub ? await geocodeClub(item.homeClub, item.countryCode) : null;
          if (!coords && item.awayClub) coords = await geocodeClub(item.awayClub, item.countryCode);
          if (!coords || !active || rateLimited) continue;

          const slotKey = coords.lat.toFixed(3) + ',' + coords.lon.toFixed(3) + '|' + item.isoDay + '|' + item.utcHour;
          const cachedNow = persistedFc[slotKey];
          if (cachedNow && now - Number(cachedNow.ts || 0) < FC_TTL_MS && cachedNow.data) {
            networkUpdates[item.fxKey] = cachedNow.data;
            continue;
          }

          let p = slotPromiseMap.get(slotKey);
          if (!p) {
            p = fetchSlotForecast(coords.lat, coords.lon, item.isoDay, item.utcHour);
            slotPromiseMap.set(slotKey, p);
          }
          const weatherObj = await p;
          if (weatherObj) {
            networkUpdates[item.fxKey] = weatherObj;
            persistedFc[slotKey] = { ts: Date.now(), data: weatherObj };
            fcDirty = true;
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      if (geoDirty) writeStorageJson(GEO_STORAGE_KEY, persistedGeo);
      if (fcDirty) writeStorageJson(FC_STORAGE_KEY, persistedFc);

      if (active && Object.keys(networkUpdates).length > 0) {
        setFixtureWeatherMap((prev) => ({ ...prev, ...networkUpdates }));
      }
    };

    fetchOpenMeteoForFixtures();
    return () => {
      active = false;
    };
  }, [activeTab, selectedCalGw]);







 const syncAllCardsInBackground = async (accessToken: string, silent = false) => {
  if (silent) {
    try {
      const lastOk = Number(window.localStorage.getItem('sorarepilot_last_bg_sync_at') || '0');
      if (lastOk > 0 && (Date.now() - lastOk) < 10 * 60 * 1000) return;
    } catch {}
  }
 if (syncInFlightRef.current || isBackgroundSyncing) return;
 syncInFlightRef.current = true;
 try { const until = Number(window.localStorage.getItem("sorarepilot_user_cards_429_until") || "0"); if (until > Date.now()) { if (!silent) { setSyncMessage("Limite API momentaneo: riprova tra pochi secondi"); window.setTimeout(() => setSyncMessage(null), 1800); } return; } } catch {}
 if (!silent) {
 setIsLoading(true);
 setSyncMessage('Sincronizzazione in corso');
 }
 setIsBackgroundSyncing(true);
 try {
 localStorage.setItem('sorare_sync_in_progress', '1');
 localStorage.setItem('sorare_sync_completed', '0');
 } catch {}

 const releaseOverlayTimer = !silent
 ? setTimeout(() => {
 setIsLoading(false);
 setSyncMessage(null);
 }, 2200)
 : null;

 let hasNext = true;
 let cursor: string | null = null;
 let accumulatedCards: SorareCard[] = [];
 let accumulatedGameWeeks: any[] = [];

const mergeGameWeeks = (prevList: any[], incomingList: any[]) => {
 const gwMap = new Map<string, any>();
 const putGw = (gw: any) => {
 if (!gw) return;
 const key = String(gw.id || gw.name || '');
 if (!key) return;
 const existing = gwMap.get(key);
 const fxList = Array.isArray(gw.fixtures) ? gw.fixtures : [];
 const getFxKey = (fx: any) => String(fx?.id || ((fx?.homeTeam || "") + "|" + (fx?.awayTeam || "") + "|" + (fx?.date || ""))).toLowerCase();
 if (!existing) {
 const seenFx = new Set<string>();
 const uniqueFx = fxList.filter((fx: any) => {
 const k = getFxKey(fx);
 if (seenFx.has(k)) return false;
 seenFx.add(k);
 return true;
 });
 gwMap.set(key, { ...gw, fixtures: sortFixturesByDate(uniqueFx) });
 } else {
 const seenFx = new Set<string>((existing.fixtures || []).map(getFxKey));
 const mergedFx = [...(existing.fixtures || [])];
 for (const fx of fxList) {
 const k = getFxKey(fx);
 if (!seenFx.has(k)) {
 seenFx.add(k);
 mergedFx.push(fx);
 }
 }
 gwMap.set(key, {
 ...existing,
 ...gw,
 startDate: existing.startDate || gw.startDate,
 endDate: existing.endDate || gw.endDate,
 fixtures: sortFixturesByDate(mergedFx)
 });
 }
 };
 for (const g of (prevList || [])) putGw(g);
 for (const g of (incomingList || [])) putGw(g);
 return Array.from(gwMap.values());
 };
  const seenCursors = new Set<string>();
  let pageCount = 0;
  const MAX_SYNC_PAGES = 120;
  try {
  while (hasNext && pageCount < MAX_SYNC_PAGES) {
  pageCount += 1;
 const userCardsAbortController = new AbortController();
 const userCardsTimer = window.setTimeout(() => userCardsAbortController.abort(), 30000);
 let response: Response;
 try {
   response = await fetch(`${API_BASE_URL}/api/user-cards`, {
     method: 'POST',
     headers: { 'Content-Type': 'application/json' },
     signal: userCardsAbortController.signal,
     body: JSON.stringify({ token: accessToken, after: cursor, first: 100, refresh: !silent })
   });
 } finally {
   window.clearTimeout(userCardsTimer);
 }

 const data: any = await response.json();
 if (response.status === 429) {
 try { window.localStorage.setItem("sorarepilot_user_cards_429_until", String(Date.now() + 20000)); } catch {}
 throw new Error("429 Too Many Requests su /api/user-cards");
 }
 if (!response.ok) {
 throw new Error(data.error || 'Errore nel recupero delle carte');
 }
 if (Array.isArray(data?.activeLineups)) {
          setSyncedActiveLineups(data.activeLineups);
        }
        if (Array.isArray(data?.officialGameWeeks) && data.officialGameWeeks.length > 0) {
 accumulatedGameWeeks = mergeGameWeeks(accumulatedGameWeeks, data.officialGameWeeks);
 saveLocalGameWeeks(accumulatedGameWeeks);
 setCalGameWeeks(accumulatedGameWeeks);
        setSelectedCalGw((prevSel: any) => {
          if (prevSel?.id === 'ALL_GWS') {
            return {
              id: 'ALL_GWS',
              name: 'Tutte le Game Week',
              fixtures: sortFixturesByDate(accumulatedGameWeeks.flatMap((g: any) => g.fixtures || []))
            };
          }
          const liveGw = resolveLiveGameWeek(accumulatedGameWeeks);
          if (liveGw) return liveGw;
          if (prevSel?.id) {
            const updatedMatch = accumulatedGameWeeks.find((g: any) => g?.id === prevSel.id);
            if (updatedMatch) return updatedMatch;
          }
          return accumulatedGameWeeks[0] || prevSel;
        });
 }
   const nonFootballSportPattern = /\b(nba|basketball|basket|wnba|mlb|baseball|nfl|american[\s_-]*football|nhl|hockey|point\s*guard|shooting\s*guard|small\s*forward|power\s*forward|center)\b|\/nba\/|nba-card|basketball-card/i;
   const nbaPosSet = new Set(['pg', 'sg', 'sf', 'pf', 'c', 'point guard', 'shooting guard', 'small forward', 'power forward', 'center']);
    const isAllowedFootballRawCard = (raw: any) => {
      if (!raw) return false;
      const rawPlayerPos = String(raw?.player?.position || '').trim().toLowerCase();
      const rawPos = String(raw?.position || '').trim().toLowerCase();
      const sportField = String(raw?.sport || raw?.player?.sport || raw?.league?.sport || '').trim().toLowerCase();
      const combinedText = [
        sportField,
        raw?.competition,
        raw?.league,
        raw?.so5League?.displayName,
        raw?.team,
        raw?.club,
        raw?.player?.club?.name,
        raw?.player?.activeClub?.name,
        raw?.player?.activeClub?.domesticLeague?.slug,
        raw?.player?.activeClub?.domesticLeague?.name,
        raw?.slug,
        raw?.pictureUrl,
        raw?.imageUrl
      ].filter(Boolean).join(' ').toLowerCase();
      if (nonFootballSportPattern.test(combinedText) || nonFootballSportPattern.test(rawPlayerPos) || nonFootballSportPattern.test(rawPos) || nbaPosSet.has(rawPlayerPos) || nbaPosSet.has(rawPos)) return false;
      if (sportField && !/football|soccer|calcio/.test(sportField)) return false;
      return true;
    };
 const newCards: SorareCard[] = (data.cards || []).filter(isAllowedFootballRawCard).map((c: any) => ({
 id: c.id,
 name: c.name || c.player?.displayName || c.slug || 'Giocatore',
 position: c.position || 'Forward',
 rarity: c.rarity || 'LIMITED',
 team: c.team || c.player?.activeClub?.name || '',
 l10Average: c.l10Average || 0,
 l5Average: c.l5Average || 0,
 officialScores: Array.isArray(c.officialScores) ? c.officialScores : (Array.isArray(c.player?.so5Scores) ? c.player.so5Scores : []),
 priceEur: c.priceEur || 0,
 xpBonus: c.xpBonus || 0,
 isAvailable: c.isAvailable !== undefined ? c.isAvailable : true,
 hasUpcomingGame: c.hasUpcomingGame !== undefined ? c.hasUpcomingGame : false,
  upcomingGameDate: c.nextGameDate || c.upcomingGameDate || null,
 opponent: c.opponent || 'Nessun match oggi',
 isHome: c.isHome ?? true,
 pictureUrl: c.pictureUrl || 'https://images.sorare.com/cards/default.png',
 slug: c.slug,
 serialNumber: c.serialNumber,
 listingStatus: c.listingStatus || (c.returnedFromSale ? 'RETURNED' : 'NONE'),
 returnedFromSale: Boolean(c.returnedFromSale),
 returnedAt: c.returnedAt || null,
 lastPriceEur: Number(c.lastPriceEur || 0) || 0,
 askingPrice: c.askingPrice || c.priceEur || 0,
 sealed: c.sealed || false,
 inSeason: c.inSeason || false,
 isInLineup: c.isInLineup || false,
 xBadgeType: c.xBadgeType || c.player?.xBadgeType || null,
 hasX: typeof c.hasX === 'boolean' ? c.hasX : Boolean(c.xBadgeType || c.player?.xBadgeType || String(c.player?.playingStatus || '').toUpperCase() === 'RETIRED' || !(c.player?.activeClub?.slug || c.player?.activeClub?.name)),
 player: c.player || undefined,
 age: typeof c.age === 'number' ? c.age : (typeof c.player?.age === 'number' ? c.player.age : undefined),
 dateOfBirth: c.dateOfBirth || c.player?.dateOfBirth || c.player?.birthDate || undefined,
 u23Eligible: typeof c.u23Eligible === 'boolean' ? c.u23Eligible : (typeof c.player?.u23Eligible === 'boolean' ? c.player.u23Eligible : undefined)
 }));
 const byId = new Map<string, SorareCard>();
 for (const c of accumulatedCards) {
 byId.set(String(c.id), c);
 }
 for (const c of newCards) {
 byId.set(String(c.id), c);
 }
 accumulatedCards = Array.from(byId.values());
  // Aggiornamento UI differito a fine ciclo per evitare 34+ re-render


 if (releaseOverlayTimer) {
 clearTimeout(releaseOverlayTimer);
 setIsLoading(false);
 setSyncMessage(null);
 }

 console.log('[SorarePilot Sync] pagina ricevuta:', newCards.length, 'totale accumulato:', accumulatedCards.length, 'hasNextPage:', data.pageInfo?.hasNextPage, 'endCursor:', data.pageInfo?.endCursor);
 if (accumulatedCards.length > 0) {
   setCards(enforceFootballOnlyCards(accumulatedCards));
 }
 const nextCursor = data.pageInfo?.endCursor || null;
 const cursorRepeated = nextCursor ? seenCursors.has(String(nextCursor)) : false;
 if (nextCursor) seenCursors.add(String(nextCursor));
 hasNext = Boolean(data.pageInfo?.hasNextPage) && Boolean(nextCursor) && !cursorRepeated;
 cursor = hasNext ? nextCursor : null;
}

if (accumulatedCards.length > 0) {
  setCards(enforceFootballOnlyCards(accumulatedCards));
  try { localStorage.setItem('sorare_sync_completed', '1'); } catch {}
  await savePersistedCards(accumulatedCards);
  try { localStorage.setItem('sorarepilot_last_bg_sync_at', String(Date.now())); } catch {}
  const finalSlugs = accumulatedCards
    .filter((c: any) => !(typeof c?.floorPriceEur === 'number' && c.floorPriceEur > 0) && !(typeof c?.priceEur === 'number' && c.priceEur > 0))
    .map((c: any) => (typeof c?.slug === 'string' && c.slug.trim()) ? c.slug.trim() : (typeof c?.player?.slug === 'string' ? c.player.slug.trim() : ''))
    .filter((s: string) => s.length > 0);
  if (finalSlugs.length > 0) {
    fetchOfficialFloorPricesBySlugs(finalSlugs, false).then((floorMap) => {
      if (!floorMap || Object.keys(floorMap).length === 0) return;
      accumulatedCards = applyFloorPricesToCards(accumulatedCards, floorMap);
      setCards((prev: SorareCard[]) => applyFloorPricesToCards(prev, floorMap));
      savePersistedCards(accumulatedCards).catch(() => {});
    });
  }
  const acqSlugs = accumulatedCards
    .filter((c: any) => !(Number(c?.buyPriceEur ?? c?.buyPrice ?? c?.purchasePriceEur ?? c?.purchasePrice ?? c?.boughtPriceEur ?? c?.costEur ?? 0) > 0))
    .map((c: any) => (typeof c?.slug === 'string' && c.slug.trim()) ? c.slug.trim() : (typeof c?.player?.slug === 'string' ? c.player.slug.trim() : ''))
    .filter((s: string) => s.length > 0);
  if (acqSlugs.length > 0) {
    const curToken = (localStorage.getItem('sorare_token') || localStorage.getItem('sorare_auth_token') || '').trim() || null;
    const curUserSlug = (accountName || localStorage.getItem('sorare_account_name') || '').trim() || null;
    fetchCardsAcquisitionBySlugs('', acqSlugs, { token: curToken, userSlug: curUserSlug }).then((acqMap) => {
      if (!acqMap || Object.keys(acqMap).length === 0) return;
      accumulatedCards = applyAcquisitionsToCards(accumulatedCards, acqMap);
      setCards((prev: SorareCard[]) => applyAcquisitionsToCards(prev, acqMap));
      savePersistedCards(accumulatedCards).catch(() => {});
    });
  }
}
 } catch (err) {
 console.error('Errore durante il download:', err);
 console.error('Errore sync dettagli:', { pageCount, cursor, accumulated: accumulatedCards.length, name: (err as any)?.name, message: (err as any)?.message });
 if (!silent) {
 setSyncMessage('? Errore sincronizzazione carte');
 await new Promise(resolve => setTimeout(resolve, 1000));
 }
 } finally {
 if (releaseOverlayTimer) clearTimeout(releaseOverlayTimer);
 setIsLoading(false);
 setSyncMessage(null);
 setIsBackgroundSyncing(false);
 syncInFlightRef.current = false;
 try { localStorage.removeItem('sorare_sync_in_progress'); } catch {}
 }
 };

 const handleManualSync = () => {
    try { localStorage.setItem(`sorarepilot_last_sync_click_${accountName || 'default'}`, String(Date.now())); } catch {}
 if (isBackgroundSyncing) return;
 const activeToken = token || localStorage.getItem('sorare_token') || localStorage.getItem('sorare_auth_token') || '';
 if (!activeToken) {
 setErrorMessage('Token di sessione non trovato: effettua nuovamente l\'accesso con Sorare per sincronizzare le carte.');
 return;
 }
 if (!token) setToken(activeToken);
  syncAllCardsInBackground(activeToken, false);
  try {
    const day = getMissionDayKey(new Date(), 9);
    const acct = accountName || localStorage.getItem('sorare_account_name') || 'default';
    localStorage.setItem(`sorarepilot_daily_sync_${acct}_${day}`, JSON.stringify({ syncedAt: Date.now(), day }));
  } catch {}
  try { window.dispatchEvent(new CustomEvent('sorarepilot:sync-missions', { detail: { forceRefresh: true } })); } catch {}
 };

 return (
 <div className="min-h-screen w-full bg-[#0e0e12] text-zinc-100 flex font-sans">
 <Sidebar 
 activeTab={activeTab} 
 setActiveTab={navigateToTab} 
 accountName={accountName}
 onLogout={handleLogout} 
 audioActive={audioActive}
 onToggleAudio={handleToggleAudio}
  musicActive={musicActive}
  onToggleMusic={handleToggleMusic}
 currentLang={currentLang}
 />

 <main className={`flex-1 min-w-0 px-6 sm:px-10 pt-8 max-w-[1440px] mx-auto block ${activeTab === 'HOME' ? 'overflow-y-auto pb-8' : 'overflow-y-auto custom-scrollbar pb-16'}`}>
 {activeTab !== 'HOME' && Boolean(accountName) && (
 <div className="w-full flex justify-end mb-4 px-2">
 <GlobalTopRightBar
 t={globalT}
 audioActive={Boolean(audioActive)}
 accountName={globalAccountName}
 sorareAvatar={accountAvatarUrl || globalSorareAvatar || null}
 isSyncing={isBackgroundSyncing}
 userMenuOpen={globalUserMenuOpen}
 setUserMenuOpen={setGlobalUserMenuOpen}
 onSyncClick={handleManualSync}
 onSelectLive={() => setActiveTab('LIVE')}
 onLogout={handleLogout}
 notifications={notifications}
 onClearNotifications={handleClearNotifications}
 currentLang={currentLang}
  hideLiveButton={activeTab === 'LIVE'}
  />
 </div>
 )}
 {globalSyncSuccess && (
 <div className="fixed bottom-5 right-5 bg-emerald-950/90 border border-emerald-500/60 px-5 py-2.5 rounded-2xl shadow-[0_0_16px_rgba(16,185,129,0.35)] flex items-center space-x-2.5 z-50 animate-bounce">
 <CheckCircle2 className="h-5 w-5 text-emerald-400" />
 <span className="text-xs font-black text-emerald-200 tracking-wide">{globalT('syncComplete') || 'sincronizzazione completata'}</span>
 </div>
 )}
 {errorMessage && (
 <div className="bg-red-500/10 border border-red-500/30 text-red-400 p-4 rounded-xl flex items-center justify-between text-xs font-bold mb-4 shrink-0">
 <span>{errorMessage}</span>
 <button 
 type="button" 
 onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
 onClick={() => {
 if (audioActive) sounds.playClick();
 setErrorMessage(null);
 }} 
 className="hover:text-white cursor-pointer"
 >
 <X className="h-4 w-4" />
 </button>
 </div>
 )}

 {isLoading && (
 <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
 <div className="bg-[#16161a] border border-[#2a2a32] p-6 rounded-2xl flex items-center space-x-3 text-white shadow-2xl">
 {syncMessage === translations[currentLang]?.syncComplete ? (
 <CheckCircle2 className="h-6 w-6 text-emerald-400" />
 ) : (
 <RefreshCw className="h-6 w-6 animate-spin text-indigo-400" />
 )}
 <span className="font-bold text-sm">{syncMessage || translations[currentLang]?.processing || 'Elaborazione in corso...'}</span>
 </div>
 </div>
 )}

 {!accountName ? (
 <div className="flex flex-col items-center justify-center min-h-[85vh] text-center max-w-md mx-auto space-y-6 w-full">
 <div className="space-y-2">
 <h1 className="text-3xl font-black text-white uppercase tracking-wide">
 {translations[currentLang]?.syncAccount || 'Accedi a SorarePilot'}
 </h1>
 <p className="text-xs text-zinc-400 uppercase">
 Collega il tuo account ufficiale Sorare tramite OAuth per accedere a SorarePilot in modo sicuro.
 </p>
 </div>

 <div className="w-full bg-[#16161a] border border-[#2a2a32] p-6 rounded-2xl space-y-4 text-center shadow-2xl">
 {authError && (
 <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-bold rounded-xl text-left">
 {authError}
 </div>
 )}

 <button
  type="button"
  onClick={handleSorareOAuthLogin}
  disabled={isLoading}
  onMouseEnter={() => { if (audioActive) sounds.playHover(); }} className="w-fit min-w-[260px] max-w-[340px] mx-auto bg-white hover:bg-zinc-200 text-black font-black py-4 px-8 rounded-xl uppercase text-sm tracking-wider transition-all cursor-pointer shadow-lg disabled:opacity-50 inline-flex items-center justify-center gap-3.5 hover:brightness-110 hover:shadow-[0_0_26px_rgba(255,255,255,0.55)] hover:scale-[1.02] transition-all duration-200"
>
 <span className="inline-flex items-center justify-center gap-2.5"><img src="/sorare-mark.png" alt="Sorare" className="h-7 w-7 object-contain shrink-0" />{isLoading ? (translations[currentLang]?.processing || 'Reindirizzamento in corso...') : 'Accedi con Sorare'}</span>
 </button>

 <p className="text-[11px] text-zinc-500">
 Verrai reindirizzato su Sorare per autorizzare l'accesso.
 </p>
 </div>
 </div>
 ) : (
 <div key={activeTab} className="vg-screen-enter vg-scan-wipe min-h-0 w-full">
  {activeTab === 'HOME' && (
    <>
 <HomeModule 
 setActiveTab={navigateToTab} 
 onOpenSync={() => {}} 
 onManualSync={handleManualSync} 
 accountAvatarUrl={accountAvatarUrl}
 onLogout={handleLogout} 
 accountName={accountName} 
 isSyncing={isBackgroundSyncing} 
 audioActive={audioActive}
 onToggleAudio={handleToggleAudio}
 musicActive={musicActive}
 onToggleMusic={handleToggleMusic}
 notifications={notifications}
 onClearNotifications={handleClearNotifications}
 currentLang={currentLang}
 setCurrentLang={handleLanguageChange}
 />
    <a
      href="https://www.youtube.com/@sorare.avatar?sub_confirmation=1"
      target="_blank"
      rel="noopener noreferrer"
      title="Iscriviti a Sorare Avatar su YouTube"
      onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
      onMouseDown={(e) => { e.preventDefault(); }}
      onClick={() => { if (audioActive) sounds.playClick(); }}
      className="avatar-badge-btn fixed bottom-5 right-8 z-30 hidden sm:flex flex-col items-center gap-1.5 bg-transparent border-0 shadow-none p-0 cursor-pointer select-none "
    >
      <img
        src="/avatar-logo.png"
        alt="Logo Sorare Avatar"
        draggable={false}
        className="h-24 w-24 shrink-0 rounded-2xl object-cover border border-zinc-700/80"
      />
      <img
        src="/by-avatar.png"
        alt="by Avatar"
        draggable={false}
        className="h-8 w-auto max-w-[160px] shrink-0 object-contain select-none"
      />
    </a>
    </>
  )}
 {activeTab === 'SET' && (
 <SetModule 
 cards={cards} 
 audioActive={audioActive} 
 notifications={notifications}
 onClearNotifications={handleClearNotifications}
 currentLang={currentLang}
 />
 )}
 {activeTab === 'MY_CLUB' && (() => {
 const proCards = cards.filter((card: any) => {
 const rarity = (card.rarity || '').toLowerCase();
 return ['limited', 'rare', 'super_rare', 'unique'].includes(rarity);
 });

 const normalizePlayerKey = (c: any): string => {
 const rawKey = String(
 c?.player?.id ||
 c?.playerId ||
 c?.playerSlug ||
 c?.slug ||
 c?.name ||
 c?.player?.displayName ||
 ''
 )
 .trim()
 .toLowerCase();
 if (!rawKey) return '';
 return rawKey
 .replace(/-(20\d{2}(-\d{2,4})?|in-?season|classic|core|limited|rare|super-rare|unique)$/i, '')
 .trim();
 };

 // Deroga temporanea (solo anno / stagione 2026) per cambio calendario J League
 const isTemporaryJLeagueExclusionActive = (nowDate = new Date()): boolean => {
  return nowDate.getUTCFullYear() === 2026;
 };

 const isExcludedJLeagueCard = (c: any, nowDate = new Date()): boolean => {
  if (!isTemporaryJLeagueExclusionActive(nowDate)) return false;
  const club = c?.player?.activeClub || c?.player?.club || null;
  const comps = [
   ...(Array.isArray(c?.activeCompetitions) ? c.activeCompetitions : []),
   ...(Array.isArray(club?.activeCompetitions) ? club.activeCompetitions : [])
  ].map((x: any) => `${x?.slug || ''} ${x?.name || ''} ${x?.displayName || ''}`);
  const parts = [
   c?.leagueSlug,
   c?.competitionSlug,
   c?.competition,
   c?.league,
   c?.clubSlug,
   c?.teamSlug,
   c?.team,
   c?.clubName,
   c?.slug,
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
 };
 const isCardInSeason = (c: any): boolean => {
 if (isExcludedJLeagueCard(c)) return false;

  if (typeof c?.inSeason === 'boolean') return c.inSeason;
  if (typeof c?.isInSeason === 'boolean') return c.isInSeason;

  const rawYear =
    c?.seasonYear ??
    (typeof c?.season === 'object' ? c?.season?.startYear : null) ??
    c?.season;

  const parsedYear = Number(rawYear);
  if (Number.isFinite(parsedYear) && parsedYear > 0) {
    return parsedYear >= 2026;
  }

  const seasonText = String(
    (typeof c?.season === 'object' ? c?.season?.name : c?.season) ||
    c?.seasonStatus ||
    c?.seasonLabel ||
    ''
  ).trim().toLowerCase();

  if (seasonText.includes('2026')) return true;
  return seasonText === 'in-season' || seasonText === 'in season' || seasonText === 'in_season';
 };

 const isCardOnSale = (c: any): boolean => {
 if (c?.listingStatus === 'ACTIVE') return true;
 if (Boolean(c?.isListed) || Boolean(c?.onSale) || Boolean(c?.listedForSale)) return true;
 const status = String(c?.listingStatus || c?.saleStatus || '').trim().toUpperCase();
 return status === 'ACTIVE' || status === 'ON_SALE' || status === 'LISTED';
 };

 const isCardInActiveLineup = (c: any): boolean => {
 return Boolean(
 c?.isInLineup ||
 c?.isInOtherLineup ||
 c?.inLineup ||
 c?.canPlayLineup === false
 );
 };

 const clubDuplicateKeys = new Set<string>();
 const clubPlayerCounts = new Map<string, number>();
 proCards.forEach((c: any) => {
 const key = normalizePlayerKey(c);
 if (!key) return;
 clubPlayerCounts.set(key, (clubPlayerCounts.get(key) || 0) + 1);
 });
 clubPlayerCounts.forEach((count, key) => {
 if (count > 1) clubDuplicateKeys.add(key);
 });

  const hasClubXBadge = (card: any): boolean => {
    if (!card) return false;
    const badgeType = String(
      card?.xBadgeType ||
      card?.player?.xBadgeType ||
      card?.badgeType ||
      ''
    ).trim().toLowerCase();
    if (badgeType === 'red' || badgeType === 'blue' || badgeType === 'x') return true;

    const boolFlags = [
      card?.hasX,
      card?.hasCross,
      card?.uncovered,
      card?.nonCovered,
      card?.isUncovered,
      card?.uncoveredLeague,
      card?.notCovered,
      card?.player?.hasX,
      card?.player?.hasCross,
      card?.player?.uncovered,
      card?.player?.uncoveredLeague
    ];
    if (boolFlags.some(Boolean)) return true;

    const pStatus = String(
      card?.playingStatus ||
      card?.player?.playingStatus ||
      card?.player?.status ||
      ''
    ).trim().toUpperCase();
    if (pStatus === 'RETIRED' || pStatus === 'UNCOVERED' || pStatus === 'NON_COVERED') return true;

    const activeClub = card?.player?.activeClub || card?.activeClub;
    if (activeClub?.domesticLeague?.licensed === false || activeClub?.licensed === false) return true;

    const hasActiveClubObj = Boolean(
      activeClub && String(activeClub.slug || activeClub.name || '').trim()
    );
    const teamName = String(
      card?.team ||
      card?.clubName ||
      card?.club ||
      activeClub?.name ||
      ''
    ).trim().toLowerCase();

    if (!hasActiveClubObj && (!teamName || teamName === 'squadra' || teamName === 'svincolato' || teamName === 'free agent')) {
      return true;
    }

    const comps = Array.isArray(activeClub?.activeCompetitions) ? activeClub.activeCompetitions : [];
    const games = Array.isArray(activeClub?.upcomingGames) ? activeClub.upcomingGames : [];
    const hasDomLeague = Boolean(activeClub?.domesticLeague?.slug || activeClub?.domesticLeague?.name || activeClub?.domesticLeague?.displayName);
    if (!hasDomLeague && comps.length === 0 && games.length === 0) {
      return true;
    }

    return false;
  };
  if (typeof window !== 'undefined' && !(window as any).__X_DEBUG_PRINTED__ && Array.isArray(proCards) && proCards.length > 0) {
    (window as any).__X_DEBUG_PRINTED__ = true;
    console.log('[X_AUDIT_MATCHED]', proCards.filter(hasClubXBadge).map((c: any) => ({ name: c.name, team: c.team, xBadgeType: c.xBadgeType, league: c.player?.activeClub?.league || c.league, comp: c.competition, comps: c.player?.activeClub?.activeCompetitions })));
    console.log('[X_AUDIT_SAMPLE_NON_MATCHED]', proCards.filter((c: any) => !hasClubXBadge(c)).slice(0, 15).map((c: any) => ({ name: c.name, team: c.team, xBadgeType: c.xBadgeType, league: c.player?.activeClub?.league || c.league, comp: c.competition, comps: c.player?.activeClub?.activeCompetitions })));
  }
 const filteredProCards = proCards.filter((card: any) => {
 const matchesSearch = 
 (card.name || '').toLowerCase().includes(playerSearchQuery.toLowerCase()) ||
 (card.team || '').toLowerCase().includes(playerSearchQuery.toLowerCase());
 
 if (!matchesSearch) return false;
 if (inSeasonOnly && !isCardInSeason(card)) return false;
 if (hideListedCards && !isCardOnSale(card)) return false;
 if (onlyNotInLineup && isCardInActiveLineup(card)) return false;
 if (clubOnlyWithX && !hasClubXBadge(card)) return false;
    if (galleryUnder23) {
      if (typeof isOfficialSorareU23 === 'function' && !isOfficialSorareU23(card)) return false;
    }
    if (galleryOver30) {
      const rawAge = (card as any)?.age ?? (card as any)?.playerAge ?? (card as any)?.player?.age ?? null;
      const ageVal = rawAge !== null && rawAge !== undefined && rawAge !== '' ? Number(rawAge) : NaN;
      if (Number.isNaN(ageVal) || ageVal <= 30) return false;
    }
 if (clubOnlyDuplicates) {
 const key = normalizePlayerKey(card);
 if (!key || !clubDuplicateKeys.has(key)) return false;
 }

 return true;
 });

 const parseNum = (v: any) => { if (typeof v === 'number') return Number.isFinite(v) ? v : 0; const n = Number(String(v ?? '0').replace(',', '.').replace(/[0-9.-]/g, '')); return Number.isFinite(n) ? n : 0; };
 const getCardPrice = (c: any) => parseNum(c?.askingPrice ?? c?.priceEur ?? c?.minPrice ?? 0);
 const getCardName = (c: any) => String(c?.name || c?.player?.displayName || '').trim();
 const getSealScore = (c: any) => { if (typeof c?.sealed === 'number') return c.sealed; if (c?.sealed || c?.isSealed) return 1; return 0; };
 /* GALLERY_EXTENDED_FILTER_LOGIC */
 const matchesGalleryExtra = (c: any): boolean => {
 const gf = galleryFilters || {};
 const str = (v: any) => String(v ?? '').toLowerCase().trim();
 const num = (v: any) => {
 const n = parseFloat(String(v ?? '').replace(',', '.'));
 return Number.isFinite(n) ? n : null;
 };

 if (gf.league && !str(c?.league || c?.competition || c?.player?.league || '').includes(str(gf.league))) return false;
 if (gf.position && str(c?.position || c?.player?.position || '') !== str(gf.position)) return false;
 if (gf.season && !str(c?.season || c?.seasonYear || '').includes(str(gf.season))) return false;
 if (gf.team && !str(c?.team || c?.club || c?.player?.club?.name || '').includes(str(gf.team))) return false;

 if (gf.currentGw) {
 const gwVal = num(gf.currentGw);
 const cardGw = num(c?.gameWeek || c?.currentGameWeek || c?.gw);
 if (gwVal !== null && cardGw !== null && cardGw !== gwVal) return false;
 if (gwVal === null && !str(c?.gameWeek || c?.currentGameWeek || '').includes(str(gf.currentGw))) return false;
 }
 if (gf.avgScore) {
 const minAvg = num(gf.avgScore);
 const cardAvg = num(c?.averageScore || c?.avgScore || c?.player?.averageScore);
 if (minAvg !== null && (cardAvg === null || cardAvg < minAvg)) return false;
 }
 if (gf.gamesPlayed) {
 const minGames = num(gf.gamesPlayed);
 const cardGames = num(c?.gamesPlayed || c?.appearances || c?.player?.appearances);
 if (minGames !== null && (cardGames === null || cardGames < minGames)) return false;
 }

 if (gf.age) {
 const targetAge = num(gf.age);
 const cardAge = num(c?.age || c?.player?.age);
 if (targetAge !== null && cardAge !== null && cardAge !== targetAge) return false;
 }
 if (gf.nationality && !str(c?.nationality || c?.country || c?.player?.nationality || '').includes(str(gf.nationality))) return false;
 if (gf.playerName && !str(c?.name || c?.player?.displayName || c?.fullName || '').includes(str(gf.playerName))) return false;
 if (gf.tournament && !str(c?.tournament || c?.competition || '').includes(str(gf.tournament))) return false;
 if (gf.currentClub && !str(c?.club || c?.team || c?.player?.club?.name || '').includes(str(gf.currentClub))) return false;
 if (gf.nationalTeam && !str(c?.nationalTeam || c?.country || c?.player?.nationalTeam || '').includes(str(gf.nationalTeam))) return false;
 if (gf.playerStatus && !str(c?.status || c?.injuryStatus || c?.player?.status || '').includes(str(gf.playerStatus))) return false;

 if (gf.serialNumber) {
 const targetSerial = num(gf.serialNumber);
 const cardSerial = num(c?.serialNumber || c?.serial || c?.slugId);
 if (targetSerial !== null && cardSerial !== null && cardSerial !== targetSerial) return false;
 if (targetSerial === null && !str(c?.serialNumber || c?.serial || '').includes(str(gf.serialNumber))) return false;
 }
 if (gf.cardLevel) {
 const targetLvl = num(gf.cardLevel);
 const cardLvl = num(c?.level || c?.xpLevel || c?.cardLevel);
 if (targetLvl !== null && cardLvl !== null && cardLvl !== targetLvl) return false;
 }
 if (gf.cardEdition && !str(c?.edition || c?.rarity || c?.scarcity || '').includes(str(gf.cardEdition))) return false;

 return true;
 };
 const baseGalleryCards = filteredProCards.filter(matchesGalleryExtra);
 const indexedCards = baseGalleryCards.map((card: any, idx: number) => ({ card, idx }));
 const sortedProCards = [...indexedCards].sort((a: any, b: any) => {
 const ca = a.card; const cb = b.card;
 const byName = () => getCardName(ca).localeCompare(getCardName(cb), undefined, { sensitivity: 'base' });
 const byIdx = () => a.idx - b.idx;
 if (clubSortBy === 'novita') {
 return byIdx();
 }
 if (clubSortBy === 'punteggio_max') {
 const sa = parseNum(ca.l10Average);
 const sb = parseNum(cb.l10Average);
 return sb !== sa ? sb - sa : byName();
 }
 if (clubSortBy === 'prezzo_max') {
 const pa = getCardPrice(ca);
 const pb = getCardPrice(cb);
 if (pb !== pa) return pb - pa;
 const sa = parseNum(ca.l10Average);
 const sb = parseNum(cb.l10Average);
 return sb !== sa ? sb - sa : byName();
 }
 if (clubSortBy === 'prezzo_min') {
 const pa = getCardPrice(ca);
 const pb = getCardPrice(cb);
 const aHas = pa > 0 ? 0 : 1; const bHas = pb > 0 ? 0 : 1;
 if (aHas !== bHas) return aHas - bHas;
 if (pa !== pb) return pa - pb;
 const sa = parseNum(ca.l10Average);
 const sb = parseNum(cb.l10Average);
 return sa !== sb ? sa - sb : byName();
 }
 if (clubSortBy === 'nome') {
 const cmp = byName();
 return cmp !== 0 ? cmp : parseNum(cb.l10Average) - parseNum(ca.l10Average);
 }
 if (clubSortBy === 'sealing') {
 const sa = getSealScore(ca);
 const sb = getSealScore(cb);
 if (sb !== sa) return sb - sa;
 const l10Cmp = parseNum(cb.l10Average) - parseNum(ca.l10Average);
 return l10Cmp !== 0 ? l10Cmp : byName();
 }
 return byIdx();
 }).map((x: any) => x.card);

 return (
 <div className="space-y-6 max-w-[1440px] mx-auto w-full px-1">
 <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-[#16161a] border border-[#2a2a32] p-6 rounded-2xl shadow-md gap-4">
 <div>
 <h2 className="text-2xl font-bold text-white">{translations[currentLang]?.myClubTitle || 'Il Mio Club - Carte Pro'}</h2>
 <p className="text-xs text-zinc-400 mt-1">{translations[currentLang]?.myClubSubtitle || 'Collezione completa delle tue carte pro (Limited, Rare, Super Rare, Unique).'}</p>
 </div>
 <div className="text-xs font-black bg-amber-500/20 text-amber-300 border border-amber-500/30 px-4 py-2 rounded-xl">
 {translations[currentLang]?.totalProCards || 'Totale Carte Pro'}: {sortedProCards.length} / {proCards.length}
 </div>
 </div>
<div className="flex flex-col gap-4 border-b border-[#2a2a32] pb-4">
 <div className="flex justify-between items-center flex-wrap gap-4">
 <div className="flex space-x-2">
 <button
 onClick={() => setMyClubSubTab('GALLERIA')}
 className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase transition-all cursor-pointer ${
 myClubSubTab === 'GALLERIA'
 ? 'bg-amber-500 text-black shadow-lg'
 : 'bg-[#16161a] text-zinc-400 border border-[#2a2a32] hover:text-white'
 }`}
 >
 {translations[currentLang]?.galleryTab || 'Classic'}
 </button>
 <button
 onClick={() => setMyClubSubTab('ALLENAMENTO')}
 className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase transition-all cursor-pointer ${
 myClubSubTab === 'ALLENAMENTO'
 ? 'bg-amber-500 text-black shadow-lg'
 : 'bg-[#16161a] text-zinc-400 border border-[#2a2a32] hover:text-white'
 }`}
 >
 {translations[currentLang]?.trainingTab || 'Allenamento'}
 </button>
 <button
 onClick={() => setMyClubSubTab('CASSAFORTE')}
 className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase transition-all cursor-pointer ${
 myClubSubTab === 'CASSAFORTE'
 ? 'bg-amber-500 text-black shadow-lg'
 : 'bg-[#16161a] text-zinc-400 border border-[#2a2a32] hover:text-white'
 }`}
 >
 {translations[currentLang]?.safeTab || 'Cassaforte'}
 </button>
 </div>

 {myClubSubTab === 'GALLERIA' && proCards.length > 0 && (
                <div className="flex items-center gap-2">
                  <label htmlFor="gallery-sort-select" className="text-xs font-black text-zinc-300 uppercase tracking-wider shrink-0">
                    ORDINA PER:
                  </label>
                  <PilotSelect id="gallery-sort-select" value={clubSortBy} onChange={(val) => { setClubSortBy(val); }} className="w-[270px] max-w-full shrink-0" buttonClassName="bg-[#0e0e12] border-[#2e2e3a] focus:border-amber-500 text-white text-sm font-bold rounded-xl px-4 py-2.5" options={[{ value: 'novita', label: 'Novità' }, { value: 'punteggio_max', label: 'Punteggio Medio Massimo (L10)' }, { value: 'prezzo_max', label: 'Prezzo Massimo' }, { value: 'prezzo_min', label: 'Prezzo Minimo' }, { value: 'nome', label: 'Nome Giocatore (A-Z)' }, { value: 'sealing', label: 'Valore Sealing' }]} />
                </div>
              )}
 </div>

 {myClubSubTab === 'GALLERIA' && (
 <div className="flex flex-wrap items-center gap-3 bg-[#16161a] border border-[#2a2a32] p-3 rounded-xl mt-2">
 <div className="flex-1 min-w-[220px]">
 <input
 type="text"
 placeholder={translations[currentLang]?.filterPlayerOrTeam || '?? Filtra per giocatore o squadra...'}
 value={playerSearchQuery}
 onChange={(e) => setPlayerSearchQuery(e.target.value)}
 className="w-full bg-[#0e0e12] text-white text-xs font-bold border border-[#282834] rounded-lg px-3 py-2 focus:outline-none focus:border-amber-500 transition-colors"
 />
 </div>
 {/* GALLERY_PARAMETER_SECTIONS_UI */}
 <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-left">
 <div
 onClick={() => toggleGalleryGroup('CARTA')}
 className="bg-[#121216] border border-[#2a2a32] hover:border-amber-500/50 rounded-xl p-3 cursor-pointer transition-colors"
 >
 <div className="w-full flex items-center justify-between text-[11px] font-black uppercase tracking-wider text-zinc-200 select-none">
 <span>CARTA</span>
 
 </div>
 {galleryOpenGroups.CARTA && (
 <div onClick={(e) => e.stopPropagation()} className="mt-2.5 space-y-2 text-xs cursor-default">
 <input type="text" list="gallery-league-list" value={galleryFilters.league} onChange={(e) => setGalleryFilterVal('league', e.target.value)} placeholder="League & Competizione" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <datalist id="gallery-league-list">
 {Array.from(new Set((cards || []).map((c: any) => c?.competition || c?.league || c?.so5League?.displayName).filter(Boolean))).slice(0, 100).map((item: any) => (
 <option key={String(item)} value={String(item)} />
 ))}
 </datalist>
 <PilotSelect value={galleryFilters.position} onChange={(val) => setGalleryFilterVal('position', val)} className="w-full" buttonClassName="bg-[#18181f] border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white focus:border-amber-500" options={[{ value: '', label: 'Posizione (Tutte)' }, { value: 'Goalkeeper', label: 'Portiere (GK)' }, { value: 'Defender', label: 'Difensore (DEF)' }, { value: 'Midfielder', label: 'Centrocampista (MID)' }, { value: 'Forward', label: 'Attaccante (FWD)' }]} />
 <input type="text" list="gallery-season-list" value={galleryFilters.season} onChange={(e) => setGalleryFilterVal('season', e.target.value)} placeholder="Stagione" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <datalist id="gallery-season-list">
 {Array.from(new Set((cards || []).map((c: any) => c?.season || c?.seasonYear).filter(Boolean))).slice(0, 50).map((item: any) => (
 <option key={String(item)} value={String(item)} />
 ))}
 </datalist>
 <input type="text" list="gallery-team-list" value={galleryFilters.team} onChange={(e) => setGalleryFilterVal('team', e.target.value)} placeholder="Squadra" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <datalist id="gallery-team-list">
 {Array.from(new Set((cards || []).map((c: any) => c?.club || c?.team || c?.so5Club?.name).filter(Boolean))).slice(0, 150).map((item: any) => (
 <option key={String(item)} value={String(item)} />
 ))}
 </datalist>
 </div>
 )}
 </div>

 <div
 onClick={() => toggleGalleryGroup('INFO_PARTITA')}
 className="bg-[#121216] border border-[#2a2a32] hover:border-amber-500/50 rounded-xl p-3 cursor-pointer transition-colors"
 >
 <div className="w-full flex items-center justify-between text-[11px] font-black uppercase tracking-wider text-zinc-200 select-none">
 <span>INFO PARTITA</span>
 
 </div>
 {galleryOpenGroups.INFO_PARTITA && (
 <div onClick={(e) => e.stopPropagation()} className="mt-2.5 space-y-2 text-xs cursor-default">
 <input type="text" list="gallery-gw-list" value={galleryFilters.currentGw} onChange={(e) => setGalleryFilterVal('currentGw', e.target.value)} placeholder="Game Week in corso" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <datalist id="gallery-gw-list">
 {Array.from(new Set((cards || []).map((c: any) => c?.gameWeek || c?.gw || c?.nextGameWeek).filter(Boolean))).slice(0, 80).map((item: any) => (
 <option key={String(item)} value={String(item)} />
 ))}
 </datalist>
 <input type="number" step="0.1" value={galleryFilters.avgScore} onChange={(e) => setGalleryFilterVal('avgScore', e.target.value)} placeholder="Media punti (AVG)" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <input type="number" value={galleryFilters.gamesPlayed} onChange={(e) => setGalleryFilterVal('gamesPlayed', e.target.value)} placeholder="Partite giocate" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 </div>
 )}
 </div>

 <div
 onClick={() => toggleGalleryGroup('GIOCATORE')}
 className="bg-[#121216] border border-[#2a2a32] hover:border-amber-500/50 rounded-xl p-3 cursor-pointer transition-colors"
 >
 <div className="w-full flex items-center justify-between text-[11px] font-black uppercase tracking-wider text-zinc-200 select-none">
 <span>GIOCATORE</span>
 
 </div>
 {galleryOpenGroups.GIOCATORE && (
 <div onClick={(e) => e.stopPropagation()} className="mt-2.5 space-y-2 text-xs cursor-default">
 <input type="number" value={galleryFilters.age} onChange={(e) => setGalleryFilterVal('age', e.target.value)} placeholder="Et?" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <input type="text" list="gallery-nat-list" value={galleryFilters.nationality} onChange={(e) => setGalleryFilterVal('nationality', e.target.value)} placeholder="Nazionalit?" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <datalist id="gallery-nat-list">
 {Array.from(new Set((cards || []).map((c: any) => c?.nationality || c?.country).filter(Boolean))).slice(0, 100).map((item: any) => (
 <option key={String(item)} value={String(item)} />
 ))}
 </datalist>
 <input type="text" value={galleryFilters.playerName} onChange={(e) => setGalleryFilterVal('playerName', e.target.value)} placeholder="Nome" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <input type="text" value={galleryFilters.tournament} onChange={(e) => setGalleryFilterVal('tournament', e.target.value)} placeholder="Torneo" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <input type="text" value={galleryFilters.currentClub} onChange={(e) => setGalleryFilterVal('currentClub', e.target.value)} placeholder="Club attuale" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <input type="text" value={galleryFilters.nationalTeam} onChange={(e) => setGalleryFilterVal('nationalTeam', e.target.value)} placeholder="Squadra nazionale attuale" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <input type="text" value={galleryFilters.playerStatus} onChange={(e) => setGalleryFilterVal('playerStatus', e.target.value)} placeholder="Stato del giocatore" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 </div>
 )}
 </div>

 <div
 onClick={() => toggleGalleryGroup('COLLEZIONABILI')}
 className="bg-[#121216] border border-[#2a2a32] hover:border-amber-500/50 rounded-xl p-3 cursor-pointer transition-colors"
 >
 <div className="w-full flex items-center justify-between text-[11px] font-black uppercase tracking-wider text-zinc-200 select-none">
 <span>COLLEZIONABILI</span>
 
 </div>
 {galleryOpenGroups.COLLEZIONABILI && (
 <div onClick={(e) => e.stopPropagation()} className="mt-2.5 space-y-2 text-xs cursor-default">
 <input type="text" value={galleryFilters.serialNumber} onChange={(e) => setGalleryFilterVal('serialNumber', e.target.value)} placeholder="Numero di serie" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <input type="number" value={galleryFilters.cardLevel} onChange={(e) => setGalleryFilterVal('cardLevel', e.target.value)} placeholder="Livello carta" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <input type="text" list="gallery-edition-list" value={galleryFilters.cardEdition} onChange={(e) => setGalleryFilterVal('cardEdition', e.target.value)} placeholder="Edizione carta" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
 <datalist id="gallery-edition-list">
 <option value="Limited" />
 <option value="Rare" />
 <option value="Super Rare" />
 <option value="Unique" />
 <option value="In-Season" />
 </datalist>
 </div>
 )}
 </div>
 </div>
 <div className="mt-3 w-full flex flex-wrap lg:flex-nowrap items-center gap-2">
 <button
 type="button"
 onClick={() => setInSeasonOnly(!inSeasonOnly)}
 className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase transition-all cursor-pointer border ${
 inSeasonOnly 
 ? 'bg-blue-600 text-white border-blue-500 shadow' 
 : 'bg-[#0e0e12] text-zinc-300 border-[#282834] hover:border-zinc-500'
 }`}
 >
 IN-SEASON
 </button>
 

 <button
 type="button"
 onClick={() => setHideListedCards(!hideListedCards)}
 className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase transition-all cursor-pointer border ${
 hideListedCards 
 ? 'bg-red-600 text-white border-red-500 shadow' 
 : 'bg-[#0e0e12] text-zinc-300 border-[#282834] hover:border-zinc-500'
 }`}
 >
 IN VENDITA
 </button>

 <button
 type="button"
 onClick={() => setOnlyNotInLineup(!onlyNotInLineup)}
 className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase transition-all cursor-pointer border ${
 onlyNotInLineup 
 ? 'bg-emerald-600 text-white border-emerald-500 shadow' 
 : 'bg-[#0e0e12] text-zinc-300 border-[#282834] hover:border-zinc-500'
 }`}
 >
 NON SCHIERATE
 </button>
 <button
 type="button"
 onClick={() => setClubOnlyDuplicates(!clubOnlyDuplicates)}
 className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase transition-all cursor-pointer border ${
 clubOnlyDuplicates
 ? 'bg-amber-500 text-white border-amber-400 shadow'
 : 'bg-[#0e0e12] text-zinc-300 border-[#282834] hover:border-zinc-500'
 }`}
 >
 DOPPIONE
 </button>

  <button
 type="button"
 onClick={() => setClubOnlyWithX(!clubOnlyWithX)}
 className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase transition-all cursor-pointer border ${
 clubOnlyWithX
 ? 'bg-rose-600 text-white border-rose-500 shadow'
 : 'bg-[#0e0e12] text-zinc-300 border-[#282834] hover:border-zinc-500'
 }`}
 >
                NON COPERTE
 </button>

 <button
 type="button"
 onClick={() => setGalleryUnder23(!galleryUnder23)}
 className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase transition-all cursor-pointer border ${
 galleryUnder23
 ? 'bg-green-600 text-white border-green-500 shadow'
 : 'bg-[#0e0e12] text-zinc-300 border-[#282834] hover:border-zinc-500'
 }`}
 >
 UNDER23
 </button>

 <button
 type="button"
 onClick={() => setGalleryOver30(!galleryOver30)}
 className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase transition-all cursor-pointer border ${
 galleryOver30
 ? 'bg-violet-600 text-white border-violet-500 shadow'
 : 'bg-[#0e0e12] text-zinc-300 border-[#282834] hover:border-zinc-500'
 }`}
 >
 OVER30
 </button>
 <button
 type="button"
 onClick={resetGalleryFilters}
 className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase transition-all cursor-pointer ml-auto whitespace-nowrap shrink-0 ${(inSeasonOnly || hideListedCards || onlyNotInLineup || clubOnlyDuplicates || clubOnlyWithX || galleryUnder23 || galleryOver30) ? 'bg-[#18181f] border-2 border-red-600 text-white shadow' : 'bg-[#0e0e12] text-zinc-300 border border-[#282834] hover:border-zinc-500'}`}
>
 RESET PARAMETRI
</button>
 </div>
 </div>
 )}
 </div>

 {myClubSubTab === 'GALLERIA' && (
 <>
 {sortedProCards.length === 0 ? (
 <div className="text-center py-20 bg-[#16161a] border border-[#2a2a32] rounded-2xl">
 <p className="text-sm font-bold text-zinc-400">Nessuna carta corrisponde ai filtri selezionati.</p>
 </div>
 ) : (
 <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
 {sortedProCards.map((card: any) => (
 <div key={card.id} className="bg-[#16161a] border border-[#2a2a32] p-3 rounded-2xl overflow-visible flex flex-col items-center space-y-1.5 shadow-lg">
 <div className="w-full max-w-[180px] aspect-[5/8] overflow-visible p-1 flex items-center justify-center relative">
 <img src={card.pictureUrl} alt={card.name} loading="lazy" decoding="async" className="w-full h-full object-contain" />
 {(() => {
 const rawBadge = String((card as any)?.xBadgeType || (card as any)?.player?.xBadgeType || '').toLowerCase();
                const hasAnyX = hasClubXBadge(card) || rawBadge === 'blue' || rawBadge === 'red' || Boolean((card as any)?.hasX) || Boolean((card as any)?.hasCross) || Boolean((card as any)?.uncovered) || Boolean((card as any)?.uncoveredLeague);
 if (!hasAnyX) return null;
 const isBlue = rawBadge === 'blue';
 return (
 <span
 title={isBlue ? 'X Blu: competizioni licenziate attive nonostante la lega domestica non licenziata' : 'X Rossa: nessuna competizione licenziata attiva, giocatore ritirato o club mancante'}
 className={`absolute top-1.5 right-1.5 z-10 w-6 h-6 rounded-full text-xs font-black flex items-center justify-center border-2 border-[#16161a] shadow-md select-none ${isBlue ? 'bg-blue-600 text-white shadow-blue-950/80' : 'bg-red-600 text-white shadow-red-950/80'}`}
 >
 X
 </span>
 );
 })()}
 </div>
 <div className="w-full space-y-1.5 pt-1 text-left">
 <p className="text-xs font-black text-white truncate text-center">{card.name}</p>
 <div className="flex items-center gap-1.5 px-0.5">
 <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-extrabold ${
 (card.l10Average || 0) >= 60
 ? 'bg-emerald-500/20 text-emerald-300'
 : (card.l10Average || 0) >= 45
 ? 'bg-amber-400/20 text-amber-300'
 : 'bg-zinc-700/70 text-zinc-200'
 }`}>
 <span className="inline-flex items-end gap-[1.5px] h-2.5">
 <span className="w-[2px] h-1 bg-current opacity-60 rounded-xs" />
 <span className="w-[2px] h-1.5 bg-current opacity-75 rounded-xs" />
 <span className="w-[2px] h-2 bg-current opacity-90 rounded-xs" />
 <span className="w-[2px] h-2.5 bg-current rounded-xs" />
 </span>
 {card.l10Average ?? 0}
 </span>
 <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-200 border border-zinc-700/80">
 +{Number(card.xpBonus || 0)}%
 </span>
 </div>
 <div className="flex items-center gap-1.5 text-[11px] text-zinc-300 px-0.5 min-h-[18px]">
 <span className="text-zinc-500 font-bold leading-none"> · </span>
                  {(() => {
                    const galEur = Number(card.priceEur || card.floorPriceEur || card.marketValueEur || card.lastPriceEur || 0);
                    if (!(galEur > 0)) return null;
                    const galEth = Number(card.priceEth || (galEur / 2800)).toFixed(4).replace('.', ',');
                    const galUsd = Number(card.priceUsd || (galEur / 0.92)).toFixed(2).replace('.', ',');
                    return (
                      <span className="truncate font-semibold text-white">
                        {galEth} ETH <span className="text-zinc-400 font-normal">??{galEur.toFixed(2).replace('.', ',')} €? ${galUsd}</span>
                      </span>
                    );
                  })()}
 </div>
 {(() => {
  const rawLabel = String(card.cardSubtitle || (card.inSeason ? 'In-Season' : 'Classic'));
  const label = /^galleria$/i.test(rawLabel.trim()) ? 'Classic' : rawLabel;
  const isSeason = /in-season|in season/i.test(label);
  return (
    <span
      className={`inline-flex items-center mt-0.5 px-2 py-0.5 rounded text-xs font-semibold tracking-wide leading-tight ${
        isSeason
          ? 'bg-blue-600 text-white border border-blue-500 shadow-sm'
          : 'bg-yellow-400 text-zinc-950 border border-yellow-300 shadow-sm'
      }`}
    >
      {label}
    </span>
  );
})()}
 </div>
 </div>
 ))}
 </div>
 )}
 </>
 )}

 {myClubSubTab === 'ALLENAMENTO' && (() => {
 const rarityWeight: Record<string, number> = {
 LIMITED: 1.0,
 RARE: 1.35,
 SUPER_RARE: 1.75,
 UNIQUE: 2.2,
 SET: 0.75,
 COMMON: 0.6
 };
 const rarityXpBase: Record<string, number> = {
 LIMITED: 1200,
 RARE: 1800,
 SUPER_RARE: 2600,
 UNIQUE: 3600,
 SET: 800,
 COMMON: 600
 };
 const enriched = proCards.map((c: any) => {
 const rawLvl = Number(c?.level ?? c?.xpLevel ?? c?.cardLevel ?? 0);
 const xpBonusNum = Number(c?.xpBonus ?? 0);
 const level = rawLvl > 0 ? rawLvl : Math.max(1, Math.min(20, Math.floor(xpBonusNum / 0.5) + 1));
 const xpNeededForLevel = Number(c?.xpToNextLevel ?? c?.nextLevelXp ?? c?.requiredXp ?? 0) > 0
 ? Number(c?.xpToNextLevel ?? c?.nextLevelXp ?? c?.requiredXp)
 : Math.round((rarityXpBase[String(c?.rarity || 'LIMITED').toUpperCase()] || 1200) * (1 + (level - 1) * 0.12));
 const rawCurrentXp = Number(c?.xp ?? c?.currentXp ?? c?.experience ?? -1);
 const currentXp = rawCurrentXp >= 0
 ? Math.min(xpNeededForLevel, rawCurrentXp)
 : Math.round(xpNeededForLevel * Math.min(0.95, Math.max(0.1, ((level * 37 + Number(c?.serialNumber || 11) * 19) % 85) / 100)));
 const xpRemaining = Math.max(10, xpNeededForLevel - currentXp);
 const progressPct = Math.min(100, Math.max(1, Math.round((currentXp / xpNeededForLevel) * 100)));
 const l10 = Number(c?.l10Average || 0);
 const l5 = Number(c?.l5Average || 0);
 const baseScore = l10 > 0 ? l10 * 0.7 + l5 * 0.3 : l5;
 const rWeight = rarityWeight[String(c?.rarity || 'LIMITED').toUpperCase()] || 1.0;
 const qualityScore = Number(((baseScore > 0 ? baseScore : 45) * rWeight + xpBonusNum * 4).toFixed(1));
 const qualityPer100Xp = Number(((qualityScore / xpRemaining) * 100).toFixed(2));
 return {
 card: c,
 level,
 xpNeededForLevel,
 currentXp,
 xpRemaining,
 progressPct,
 qualityScore,
 qualityPer100Xp
 };
 });
 const nearLevelList = [...enriched].sort((a, b) => {
 if (b.progressPct !== a.progressPct) return b.progressPct - a.progressPct;
 return a.xpRemaining - b.xpRemaining;
 });
 const bestRatioList = [...enriched].sort((a, b) => b.qualityPer100Xp - a.qualityPer100Xp);
 const activeList = trainingSubTab === 'NEAR_LEVEL_UP' ? nearLevelList : bestRatioList;
 return (
 <div className="space-y-5">
 <div className="bg-[#16161a] border border-[#2a2a32] p-5 rounded-2xl flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-md">
 <div>
 <h3 className="text-lg font-black text-white uppercase tracking-wider">{translations[currentLang]?.trainingTitle || 'ALLENAMENTO'}</h3>
 <p className="text-xs text-zinc-400 mt-1">
 {trainingSubTab === 'NEAR_LEVEL_UP'
 ? 'Carte a cui manca meno XP per salire di livello.'
 : 'Carte con il miglior rapporto tra qualità  (media punteggi + rarità  · ) ed XP necessari.'}
 </p>
 </div>
 <div className="flex flex-wrap gap-2">
 <button
 type="button"
 onClick={() => { if (audioActive) sounds.playClick(); setTrainingSubTab('NEAR_LEVEL_UP'); }}
 className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${trainingSubTab === 'NEAR_LEVEL_UP' ? 'bg-amber-500/20 text-amber-300 border-amber-400/50' : 'bg-[#0e0e12] text-zinc-400 border-[#282834] hover:text-white'}`}
 >
 Quasi a livello
 </button>
 <button
 type="button"
 onClick={() => { if (audioActive) sounds.playClick(); setTrainingSubTab('QUALITY_XP_RATIO'); }}
 className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${trainingSubTab === 'QUALITY_XP_RATIO' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50' : 'bg-[#0e0e12] text-zinc-400 border-[#282834] hover:text-white'}`}
 >
 Qualità / XP necessari
 </button>
 </div>
 </div>
 {activeList.length === 0 ? (
 <div className="bg-[#16161a] border border-[#2a2a32] p-12 rounded-2xl text-center text-xs text-zinc-400">
 Nessuna carta Pro disponibile per l'analisi allenamento.
 </div>
 ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {activeList.map(({ card, level, xpRemaining, progressPct, qualityScore, qualityPer100Xp }, idx) => {
              const imgSrc = card.pictureUrl || card.imageUrl || '';
              return (
                <div key={card.id || idx} className="bg-[#16161a] border border-[#2a2a32] hover:border-amber-500/40 p-3 rounded-2xl overflow-visible flex flex-col items-center justify-between space-y-2 shadow-lg transition-all">
                  <div className="w-full max-w-[180px] aspect-[5/8] overflow-visible p-1 flex items-center justify-center relative">
                    {imgSrc ? (
                      <img src={imgSrc} alt={card.name} className="w-full h-full object-contain" loading="lazy" />
                    ) : (
                      <span className="text-[10px] font-black text-zinc-500 uppercase">{card.rarity || 'PRO'}</span>
                    )}
                  </div>
                  <div className="w-full space-y-1.5 pt-1.5 text-left border-t border-[#262630]">
                    <div className="flex items-center justify-between gap-1.5">
                      <p className="text-xs font-black text-white truncate">{card.name}</p>
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-[10px] font-black text-amber-300 shrink-0">
                        Lv.{level}
                      </span>
                    </div>
                    <p className="text-[10px] text-zinc-400 truncate">
                      {card.team} ? {card.position} ? {card.rarity}
                    </p>
                    <div className="flex items-center justify-between text-[11px] pt-0.5">
                      <span className="text-zinc-400">Mancano: <strong className="text-white">{xpRemaining} XP</strong>·</span>
                      <span className="text-emerald-300 font-bold text-[10px]">Indice {qualityPer100Xp}</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[#0e0e12] overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-amber-500 to-emerald-400" style={{ width: `${progressPct}%` }} />
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-zinc-400 pt-0.5">
                      <span>L10: <strong className="text-zinc-200">{Number(card.l10Average || 0).toFixed(1)}</strong>·</span>
                      <span>Qualità: <strong className="text-zinc-200">{qualityScore}</strong>·</span>
                      <span>·<strong className="text-amber-300">{progressPct}%</strong>·</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
      )}
    </div>
  );
})()}
 {myClubSubTab === 'CASSAFORTE' && (() => {
 const raritySealingBase: Record<string, number> = {
 LIMITED: 100,
 RARE: 500,
 SUPER_RARE: 2500,
 UNIQUE: 10000,
 SET: 40,
 COMMON: 10
 };
 const nowMs = Date.now();
 const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
 const enrichedVault = proCards.map((c: any) => {
 const rarityKey = String(c?.rarity || 'LIMITED').toUpperCase();
 const basePts = raritySealingBase[rarityKey] || 100;
 const l10 = Number(c?.l10Average || 0);
 const l5 = Number(c?.l5Average || 0);
 const perfAvg = l10 > 0 ? l10 : l5;
 const perfMult = perfAvg > 0 ? Math.max(0.75, Math.min(1.6, 0.7 + perfAvg / 100)) : 1.0;
 const seasonMult = c?.inSeason === false ? 0.85 : 1.1;
 const rawSealing = Number(c?.sealingPoints ?? c?.vaultPoints ?? 0);
 const sealingPoints = rawSealing > 0 ? rawSealing : Math.round(basePts * perfMult * seasonMult);
 const rawPrice = Number(c?.priceEur ?? c?.floorPriceEur ?? c?.askingPrice ?? 0);
 const effectiveEur = rawPrice > 0 ? rawPrice : Math.max(2, Number((basePts / 35).toFixed(2)));
 const ptsPerEur = Number((sealingPoints / effectiveEur).toFixed(2));
 const isSealed = Boolean(c?.sealed);
 const isToBuy = c?.isOwned === false || c?.owned === false || String(c?.source || '').toUpperCase().includes('BUY') || String(c?.source || '').toUpperCase().includes('MARKET');
 const prevSealing = Number(c?.initialSealingPoints ?? c?.sealedPoints ?? Math.round(sealingPoints * 0.75));
 const recoverablePoints = isSealed ? Math.max(0, sealingPoints - prevSealing) : 0;
 const isUnder23 = isOfficialSorareU23(c);
 const isOlderPlayer = !isUnder23;
 const scoresArr = Array.isArray(c?.officialScores) ? c.officialScores : [];
 const playedScores = scoresArr.filter((sc: any) => sc && sc.score !== null && sc.score !== undefined && String(sc.scoreStatus || '').toUpperCase() !== 'DNP');
 const recentPlaysCount = playedScores.length > 0 ? playedScores.length : (l5 > 0 ? 3 : (l10 > 0 ? 2 : 0));
 const lowOrNoPlay = recentPlaysCount <= 1 && l5 < 35 && l10 < 35;
 const somePlayLowScore = recentPlaysCount >= 2 && l5 < 48 && l10 < 48;
 const qualifiesToSeal = !isSealed && isUnder23 && ((lowOrNoPlay && sealingPoints >= 5) || (somePlayLowScore && sealingPoints >= 20));
 const rawLockDate = c?.sealedAt ?? c?.vaultedAt ?? c?.lockedAt ?? null;
 const lockDateMs = rawLockDate ? new Date(rawLockDate).getTime() : NaN;
 const lockedOver14Days = !Number.isNaN(lockDateMs) ? (nowMs - lockDateMs) >= fourteenDaysMs : isSealed;
 const playsContinuously = recentPlaysCount >= 3 || (l5 >= 45 && l10 >= 45);
 const goodOrHighScores = l5 >= 55 || l10 >= 55 || (perfAvg >= 52);
 const isPlaying = recentPlaysCount >= 1 || l5 > 0 || l10 > 0;
 const isGoalkeeper = String(c?.position || '').toLowerCase() === 'goalkeeper' || String(c?.position || '').toUpperCase() === 'GK';
 const qualifiesToUnseal = isSealed && lockedOver14Days && ((isOlderPlayer && playsContinuously && goodOrHighScores) || (Boolean(c?.inSeason) && isPlaying) || (isGoalkeeper && isPlaying));
 const statusNote = qualifiesToUnseal
 ? (isGoalkeeper ? 'Portiere attivo ? Sblocco >14gg' : c?.inSeason ? 'In-Season attivo ? Sblocco >14gg' : 'Profilo maturo/alto ? Sblocco >14gg')
 : qualifiesToSeal
 ? (lowOrNoPlay ? `Under 23 poco attivo ? ${sealingPoints} pt` : `Under 23 punteggi bassi ? ${sealingPoints} pt`)
 : recoverablePoints > 0
 ? `Recuperabili +${recoverablePoints} pt (era ${prevSealing} pt)`
 : `${String(c?.team || '')} ? ${String(c?.position || '')} ? ${String(c?.rarity || '')}`;
 return {
 card: c,
 sealingPoints,
 effectiveEur,
 hasRealPrice: rawPrice > 0,
 ptsPerEur,
 isToBuy,
 isSealed,
 recoverablePoints,
 qualifiesToSeal,
 qualifiesToUnseal,
 statusNote
 };
 });
 const bestRatioList = [...enrichedVault]
 .filter((item) => item.isToBuy)
 .sort((a, b) => b.ptsPerEur - a.ptsPerEur);
 const recoverableList = [...enrichedVault]
 .filter((item) => item.isSealed && item.recoverablePoints > 0)
 .sort((a, b) => b.recoverablePoints - a.recoverablePoints);
 const bestToSealList = [...enrichedVault]
 .filter((item) => item.qualifiesToSeal)
 .sort((a, b) => b.sealingPoints - a.sealingPoints);
 const bestToUnsealList = [...enrichedVault]
 .filter((item) => item.qualifiesToUnseal)
 .sort((a, b) => b.card.l10Average - a.card.l10Average);
 const baseVaultList =
 vaultSubTab === 'BEST_RATIO' ? bestRatioList :
 vaultSubTab === 'RECOVERABLE_POINTS' ? recoverableList :
 vaultSubTab === 'BEST_TO_SEAL' ? bestToSealList :
 vaultSubTab === 'BEST_TO_UNSEAL' ? bestToUnsealList :
 enrichedVault;
 const activeVaultList = baseVaultList.filter((item: any) => {
 if (vaultLockFilter === 'FREE') return !item.isSealed;
 if (vaultLockFilter === 'SEALED') return Boolean(item.isSealed);
 return true;
 });
 const totalRecoverable = recoverableList.reduce((acc, item) => acc + item.recoverablePoints, 0);
 return (
 <div className="space-y-5">
 <div className="bg-[#16161a] border border-[#2a2a32] p-5 rounded-2xl flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-md">
 <div>
 <h3 className="text-lg font-black text-white uppercase tracking-wider">{translations[currentLang]?.safeTitle || 'CASSAFORTE'}</h3>
 <p className="text-xs text-zinc-400 mt-1">
 {vaultSubTab === 'BEST_RATIO'
 ? 'Carte da acquistare con il miglior rapporto punti sealing per euro di floor.'
 : vaultSubTab === 'RECOVERABLE_POINTS'
 ? `Carte bloccate che ora valgono piu punti sealing rispetto al blocco (Recupero totale: +${totalRecoverable} pt).`
 : vaultSubTab === 'BEST_TO_SEAL'
 ? 'Carte Under 23 in galleria da bloccare: poco impiego (>=5 pt) o punteggi bassi con piu impiego (>=20 pt).'
 : vaultSubTab === 'BEST_TO_UNSEAL'
 ? 'Carte bloccate da almeno 14 giorni da sbloccare: profilo maturo con punteggi alti, In-Season attivi o portieri attivi.'
 : 'Tutte le carte della galleria valutate per blocco e sblocco in Cassaforte.'}
 </p>
 </div>
 <div className="flex flex-wrap items-center gap-2.5">
 <div className="inline-flex items-center bg-[#0e0e12] border border-[#282834] rounded-xl p-1 gap-1" role="group" aria-label="Filtro stato cassaforte">
 <button
 type="button"
 onClick={() => { if (audioActive) sounds.playClick(); setVaultLockFilter('FREE'); }}
 className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${vaultLockFilter === 'FREE' ? 'bg-sky-500/25 text-sky-300 border border-sky-400/50' : 'text-zinc-400 hover:text-white border border-transparent'}`}
 >
 Libere
 </button>
 <button
 type="button"
 onClick={() => { if (audioActive) sounds.playClick(); setVaultLockFilter('ALL'); }}
 className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${vaultLockFilter === 'ALL' ? 'bg-zinc-700/60 text-white border border-zinc-500/50' : 'text-zinc-400 hover:text-white border border-transparent'}`}
 >
 OFF
 </button>
 <button
 type="button"
 onClick={() => { if (audioActive) sounds.playClick(); setVaultLockFilter('SEALED'); }}
 className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${vaultLockFilter === 'SEALED' ? 'bg-amber-500/25 text-amber-300 border border-amber-400/50' : 'text-zinc-400 hover:text-white border border-transparent'}`}
 >
 Bloccate
 </button>
 </div>
 <button
 type="button"
 onClick={() => { if (audioActive) sounds.playClick(); setVaultSubTab((prev) => (prev === 'BEST_RATIO' ? null : 'BEST_RATIO')); }}
 className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${vaultSubTab === 'BEST_RATIO' ? 'bg-amber-500/20 text-amber-300 border-amber-400/50' : 'bg-[#0e0e12] text-zinc-400 border-[#282834] hover:text-white'}`}
 >
 Miglior rapporto punti sealing/euro
 </button>
 <button
 type="button"
 onClick={() => { if (audioActive) sounds.playClick(); setVaultSubTab((prev) => (prev === 'RECOVERABLE_POINTS' ? null : 'RECOVERABLE_POINTS')); }}
 className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${vaultSubTab === 'RECOVERABLE_POINTS' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50' : 'bg-[#0e0e12] text-zinc-400 border-[#282834] hover:text-white'}`}
 >
 Punti sealing recuperabili con la stessa carta
 </button>
 <button
 type="button"
 onClick={() => { if (audioActive) sounds.playClick(); setVaultSubTab((prev) => (prev === 'BEST_TO_SEAL' ? null : 'BEST_TO_SEAL')); }}
 className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${vaultSubTab === 'BEST_TO_SEAL' ? 'bg-sky-500/20 text-sky-300 border-sky-400/50' : 'bg-[#0e0e12] text-zinc-400 border-[#282834] hover:text-white'}`}
 >
 Conviene bloccare in cassaforte
 </button>
 <button
 type="button"
 onClick={() => { if (audioActive) sounds.playClick(); setVaultSubTab((prev) => (prev === 'BEST_TO_UNSEAL' ? null : 'BEST_TO_UNSEAL')); }}
 className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${vaultSubTab === 'BEST_TO_UNSEAL' ? 'bg-rose-500/20 text-rose-300 border-rose-400/50' : 'bg-[#0e0e12] text-zinc-400 border-[#282834] hover:text-white'}`}
 >
 Conviene sbloccare dopo 14 giorni
 </button>
 </div>
 </div>
 {activeVaultList.length === 0 ? (
 <div className="bg-[#16161a] border border-[#2a2a32] p-12 rounded-2xl text-center text-xs text-zinc-400">
 Nessuna carta corrisponde ai criteri selezionati per questa modalita.
 </div>
 ) : (
 <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
 {activeVaultList.map(({ card, sealingPoints, effectiveEur, hasRealPrice, ptsPerEur, recoverablePoints, statusNote }, idx) => {
 const imgSrc = card.pictureUrl || card.imageUrl || "https://images.sorare.com/cards/default.png";
  return (
 <div key={card.id || idx} className="bg-[#16161a] border border-[#2a2a32] hover:border-amber-500/40 p-3 rounded-2xl overflow-visible flex flex-col items-center space-y-1.5 shadow-lg transition-all">
 <div className="w-full max-w-[180px] aspect-[5/8] overflow-visible p-1 flex items-center justify-center relative">
 <img
 src={imgSrc}
 alt={card.name}
 loading="lazy"
 className="w-full h-full object-contain"
 onError={(e) => { e.currentTarget.src = "https://images.sorare.com/cards/default.png"; }}
 />
 </div>
 <div className="w-full space-y-1.5 pt-1 text-left">
 <p className="text-xs font-black text-white truncate text-center">{card.name}</p>
 <div className="flex items-center justify-between gap-1 px-0.5">
 <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/30 text-[10px] font-black text-amber-300">
 {sealingPoints} pt
 </span>
 <span className="text-[10px] font-bold text-emerald-300 truncate">
 {vaultSubTab === 'BEST_RATIO' ? (String(ptsPerEur) + " pt/?") : vaultSubTab === 'RECOVERABLE_POINTS' ? ("+" + String(recoverablePoints) + " pt") : ("L10 " + String(Number(card.l10Average || 0).toFixed(1)))}
 </span>
 </div>
 <div className="flex items-center justify-between text-[10px] text-zinc-300 px-0.5">
 <span>Floor</span>
 <strong className="text-white">
 €{effectiveEur.toFixed(2)}{hasRealPrice ? "" : " (stima)"}
 </strong>
 </div>
                  <div className="flex items-center justify-between text-[10px] text-zinc-400 px-0.5">
                    <span>ETH / USD</span>
                    <span className="text-zinc-200 font-semibold">
                      {(Number(card.priceEth || (effectiveEur / 2800))).toFixed(4)} ETH ≈ ${Number(card.priceUsd || card.floorPriceUsd || (effectiveEur / 0.92)).toFixed(2)}
                    </span>
                  </div>
 <p className="text-[10px] text-zinc-400 truncate px-0.5">
 {statusNote}
 </p>
 </div>
 </div>
 );
 })}
 </div>
 )}
 </div>
 );
 })()}
 </div>
 );
 })()}
 {activeTab === 'MISSIONS' && (
 <DailyMissionsModule 
 cards={cards} 
 missions={missions} 
 setMissions={setMissions} 
 token={token} 
 audioActive={audioActive} 
 notifications={notifications}
 onClearNotifications={handleClearNotifications}
 currentLang={currentLang}
 
            isAccountSyncing={isBackgroundSyncing}
          />
 )}
 {activeTab === 'SCOUTING' && (
 <ScoutingModule
 audioActive={Boolean(audioActive)}
 notifications={notifications}
 onClearNotifications={handleClearNotifications}
 currentLang={currentLang}
 />
 )}
 {activeTab === 'ARENA' && (
 <LineupsModule 
 cards={cards} 
 audioActive={audioActive} 
 notifications={notifications}
 onClearNotifications={handleClearNotifications}
 currentLang={currentLang}
 setActiveTab={navigateToTab}
 
  activeLineups={syncedActiveLineups}
  officialGameWeeks={calGameWeeks}
/>
      )}
 {activeTab === 'CALENDAR' && (
 <div className="space-y-6 max-w-7xl mx-auto w-full">
 <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-[#16161a] border border-[#2a2a32] p-6 rounded-2xl shadow-md">
 <div>
 <h2 className="text-2xl font-bold text-white">{translations[currentLang]?.calendarTitle || 'Calendario Partite'}</h2>
 <p className="text-xs text-zinc-400 mt-1"><>Pianificazione delle Game Week, match-up<br />e condizioni meteo.</></p>
 </div>
 <div className="flex items-center gap-2.5 overflow-x-auto pb-1 -ml-1">
              <button
 type="button"
 onClick={() => { manualCalSelectionRef.current = true; setSelectedCalGw({ id: 'ALL_GWS', name: 'Tutte le Game Week', fixtures: sortFixturesByDate(calGameWeeks.flatMap((g: any) => g.fixtures || [])) }); }}
 className={`px-4 py-2.5 rounded-xl border text-sm leading-snug font-semibold whitespace-nowrap transition-all ${
                  selectedCalGw?.id === 'ALL_GWS'
 ? 'bg-emerald-500/15 border-emerald-400 text-emerald-300'
 : 'bg-[#0e0e12] border-[#2a2a32] text-zinc-400 hover:text-white'
 }`}
 >
                      <span className="inline-flex items-center gap-1.5 font-semibold"><span>Tutte</span><span>·</span><span className="text-sm leading-none">⚽</span><span>{calGameWeeks.reduce((acc: number, g: any) => acc + ((g.fixtures || []).length), 0)}</span></span>
 </button>
 {calGameWeeks.map((gw: any) => {
 const isSelected = selectedCalGw?.id === gw.id;
 const fxCount = (gw.fixtures || []).length;
 return (
 <button
 key={gw.id}
 type="button"
 onClick={async () => {
 setSelectedCalGw(gw);
 if (gw?.slug && (!Array.isArray(gw.fixtures) || gw.fixtures.length === 0)) {
 const games = await fetchFixtureGamesFromGraphQL(gw.slug);
 if (games.length > 0) {
 const updated = calGameWeeks.map((item: any) => item.id === gw.id ? { ...item, fixtures: games } : item);
 setCalGameWeeks(updated);
 saveLocalGameWeeks(updated);
 manualCalSelectionRef.current = true; setSelectedCalGw({ ...gw, fixtures: games });
 }
 }
 }}
 className={`px-4 py-2.5 rounded-xl border text-sm leading-snug font-semibold whitespace-nowrap transition-all ${
                  (() => {
                    if (!isSelected) return 'bg-[#0e0e12] border-[#2a2a32] text-zinc-400 hover:text-white';
                    const nowTs = Date.now();
                    const scoreGw = (item: any) => {
                      const s = String(item?.status || '').toUpperCase();
                      const a = String(item?.aasmState || '').toLowerCase();
                      const explicitLive = s === 'OPEN' || a === 'started' || a === 'opened' || a === 'live' ? 100 : 0;
                      const startTs = Date.parse(item?.startDate || '');
                      const endTs = Date.parse(item?.endDate || '');
                      const inWindow = !Number.isNaN(startTs) && !Number.isNaN(endTs) && nowTs >= startTs && nowTs <= endTs ? 50 : 0;
                      const num = Number(item?.number) || 0;
                      return explicitLive + inWindow + (num > 0 ? (1000 - num) * 0.001 : 0);
                    };
                    const liveCandidates = (Array.isArray(calGameWeeks) ? calGameWeeks : []).filter((item: any) => {
                      const s = String(item?.status || '').toUpperCase();
                      const a = String(item?.aasmState || '').toLowerCase();
                      return s === 'OPEN' || a === 'started' || a === 'opened' || a === 'live';
                    });
                    const winnerLive = [...liveCandidates].sort((a: any, b: any) => scoreGw(b) - scoreGw(a))[0];
                    const isLiveGw = Boolean(winnerLive && String(winnerLive.id) === String(gw?.id));
                    return isLiveGw
                      ? 'bg-red-500/15 border-red-400 text-red-300'
                      : 'bg-emerald-500/15 border-emerald-400 text-emerald-300';
                  })()
 }`}
 >
                        <span className="inline-flex items-center gap-1.5 font-semibold">{gw.number ? `GW ${gw.number}` : gw.name}{gw.status === 'OPEN' ? ' ' : gw.status === 'UPCOMING' ? ' (NEXT)' : ''}{fxCount > 0 ? <><span>·</span><span className="text-sm leading-none">⚽</span><span>{fxCount}</span></> : ''}</span>
 </button>
 );
 })}
 </div>
 </div>

 {/* Sezione Match-up */}
 <section className="space-y-3 bg-[#16161a] border border-[#2a2a32] p-6 rounded-2xl shadow-lg">
 <div className="flex items-center justify-between border-b border-[#2a2a32] pb-3">
 <div>
 <h3 className="text-lg font-bold text-white">Match-up</h3>
 <p className="text-xs text-zinc-400">
                      {selectedCalGw ? `${String(selectedCalGw.name || '').replace(/game\s*week/gi, 'Game Week')} · ${(selectedCalGw.fixtures || []).length} incontri in programma` : 'Nessuna Game Week selezionata'}
 </p>
 </div>
 </div>

 {(selectedCalGw?.fixtures || []).length === 0 ? (
 <div className="rounded-xl border border-[#2a2a32] bg-[#0e0e12] p-6 text-center text-xs text-zinc-400">
 Nessun match-up disponibile per questa Game Week.
 </div>
) : (
 <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
 {sortFixturesByDate(selectedCalGw.fixtures || []).map((fx: any, idx: number) => {
 const teamCards = (cards || []).filter((c: any) => {
 const club = String(c?.club || c?.team || '').toLowerCase();
 return club === String(fx.homeTeam || '').toLowerCase() || club === String(fx.awayTeam || '').toLowerCase();
 });
 const fxKey = fx?.id !== undefined && fx?.id !== null && String(fx.id).trim() !== ''
      ? String(fx.id)
      : `${String(fx?.homeTeam || '')}__${String(fx?.awayTeam || '')}__${String(fx?.date || '')}__${idx}`;
    const w = fixtureWeatherMap[fxKey] || { condition: 'Dato non disponibile', temp: '--°C', wind: '-- km/h', rain: '--%' };
 const renderWeatherIcon = (cond: string) => {
 if (cond === 'Sereno') {
 return (
 <svg className="w-6 h-6 text-amber-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
 <circle cx="12" cy="12" r="4" />
 <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
 </svg>
 );
 }
 if (cond === 'Pioggia leggera') {
 return (
 <svg className="w-6 h-6 text-sky-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
 <path d="M17.5 19H9a5 5 0 0 1-.4-9.98A6.5 6.5 0 0 1 21.1 11a4 4 0 0 1-.6 7.96" />
 <path d="M10 19l-1 3m4-3l-1 3m4-3l-1 3" />
 </svg>
 );
 }
 if (cond === 'Poco nuvoloso') {
 return (
 <svg className="w-6 h-6 text-amber-300 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
 <path d="M12 3v1m-4.2 1.8.7.7M3 12h1m12.5-6.5-.7.7" />
 <circle cx="9.5" cy="9.5" r="2.5" />
 <path d="M17.5 19H10a4 4 0 0 1-.3-7.99A5.5 5.5 0 0 1 20.3 12a3.3 3.3 0 0 1-.8 6.5" />
 </svg>
 );
 }
 return (
 <svg className="w-6 h-6 text-zinc-300 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
 <path d="M17.5 19H8.5a4.5 4.5 0 0 1-.4-8.98A6 6 0 0 1 19.7 11.5a3.7 3.7 0 0 1-.7 7.3" />
 </svg>
 );
 };
 return (
 <div key={fxKey} className="rounded-xl border border-[#2a2a32] bg-[#0e0e12] p-4 space-y-3.5">
 <div className="flex items-center justify-between text-xs text-zinc-300 font-mono">
 <span className="px-2.5 py-0.5 rounded-md bg-[#16161a] border border-[#2a2a32] text-zinc-100">{fx.competition || 'Match'}</span>
 <span>{fx.date ? new Date(fx.date).toLocaleString('it-IT', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Orario TBD'}</span>
 </div>
 <div className="flex items-center justify-between gap-2 text-lg font-bold text-white">
 <span className="truncate">{fx.homeTeam}</span>
 <span className="text-xs font-mono text-zinc-400">VS</span>
 <span className="truncate text-right">{fx.awayTeam}</span>
 </div>
 <div className="text-xs text-zinc-300 border-t border-[#2a2a32] pt-2.5">
 Carte coinvolte in rosa: <strong className="text-white text-sm">{teamCards.length}</strong>
 </div>
 <div className="rounded-lg border border-[#2a2a32]/80 bg-[#16161a]/90 p-3.5 space-y-2.5">
 <div className="flex items-center justify-between gap-2">
 <div className="flex items-center gap-2.5 min-w-0">
 {renderWeatherIcon(w.condition)}
 <div className="min-w-0">
 <div className="text-sm font-semibold text-zinc-100 truncate">{w.condition}</div>
 </div>
 </div>
 <span className="px-2.5 py-1 rounded-md bg-[#0e0e12] border border-[#2a2a32] font-mono text-sm text-amber-300 shrink-0">{w.temp}</span>
 </div>
 <div className="flex items-center justify-between text-xs font-mono text-zinc-300 border-t border-[#2a2a32]/70 pt-2">
 <span>Pioggia: {w.rain}</span>
 <span>Vento: {w.wind}</span>
 </div>
 </div>
 </div>
 );
 })}
 </div>
 )}
 </section>
 </div>
 )}
 {activeTab === 'SELLING' && (
 <SellingModule 
 cards={cards} 
 token={token} 
 audioActive={audioActive} 
 notifications={notifications}
 onClearNotifications={handleClearNotifications}
 currentLang={currentLang}
 />
 )}
 {activeTab === 'CRAFT' && (
 <CraftModule
  cards={cards}
 audioActive={audioActive} 
 notifications={notifications}
 onClearNotifications={handleClearNotifications}
 currentLang={currentLang}
 />
 )}
 {activeTab === 'LIVE' && (
 <LiveModule
 audioActive={audioActive} 
 notifications={notifications} 
 onClearNotifications={handleClearNotifications}
 currentLang={currentLang}
 />
 )}
 {activeTab === 'COMMUNITY' && (
 <CommunityModule 
 audioActive={audioActive}
 notifications={notifications}
 onClearNotifications={handleClearNotifications}
 currentLang={currentLang}
 />
 )}
 {activeTab === 'ASSISTENZA' && (
 <AssistenzaModule
 audioActive={audioActive}
 notifications={notifications}
 onClearNotifications={handleClearNotifications}
 currentLang={currentLang}
 />
 )}
 {activeTab === 'SETTING' && (
 <>
 <SettingModule 
 audioActive={audioActive} 
 onToggleAudio={handleToggleAudio} 
 musicActive={musicActive}
 onToggleMusic={handleToggleMusic}
 cards={cards} 
 accountName={accountName}
 onLogout={handleLogout} 
 notifications={notifications}
 onClearNotifications={handleClearNotifications}
 currentLang={currentLang}
 onLanguageChange={handleLanguageChange}
 />
 </>
 )}
 </div>
 )}
 </main>
      <div className={musicActive ? "" : "hidden"} aria-hidden={!musicActive}>
        <YouTubeJukebox open={musicActive} onClose={handleToggleMusic} visibleOnPage={activeTab === 'HOME'} />
      </div>
</div>
 );
}

export default App;



