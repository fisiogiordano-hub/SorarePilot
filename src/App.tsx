import { playInsertCoinReady, formatInsertCoinReady } from './retroCue';
import React, { useMemo, useState, useEffect, useRef } from 'react';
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
import { getLocalGameWeeks, getCurrentGameWeek } from './lib/gameweek-service';

import LineupBuilder from './LineupBuilder';
import ExtensionBar from './ExtensionBar';
import { startMissionsFlow } from './extension-client';
import { sounds } from './soundEffects';
import { translations } from './translations';
import './vg-transitions.css';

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
    style={{ filter: 'drop-shadow(0 0 10px #d000ff)' }}
  >
    <g transform="rotate(15 12 12)">
      <path d="M9.5 0.5H14.5V2H9.5V0.5Z" fill="#d000ff" />
      <path d="M5.5 2H18.5V5.5H5.5V2Z" fill="#16161a" stroke="#d000ff" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M6.5 5.5H17.5V19.5H6.5V5.5Z" fill="#d000ff" fillOpacity="0.3" stroke="#d000ff" strokeWidth="1.5" />
      <path d="M8 9C10 11 14 10 16 12" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
      <path d="M8 13C11 12 13 15 16 14" stroke="#d000ff" strokeWidth="1" strokeLinecap="round" opacity="0.9" />
      <path d="M8 17C10 16 14 18 16 17" stroke="#ffffff" strokeWidth="1" strokeLinecap="round" opacity="0.7" />
      <path d="M5.5 19.5H18.5V23H5.5V19.5Z" fill="#16161a" stroke="#d000ff" strokeWidth="1.5" strokeLinejoin="round" />
    </g>
  </svg>
);

const NotificationBell: React.FC<{
  audioActive: boolean;
  notifications: AppNotification[];
  onClearNotifications: () => void;
  currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}> = ({ audioActive, notifications, onClearNotifications, currentLang = 'IT' }) => {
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
        className="w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-sm relative group bg-[#16161a] hover:bg-[#202028] border-2 border-zinc-700 hover:border-amber-500/50 cursor-pointer"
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
      icon: "??",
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
      icon: "??",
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
  const handleConfirmDeleteAccount = (e: React.FormEvent) => { e.preventDefault(); if (!canConfirmDelete) return setDeleteError('Digita ELIMINA per confermare.'); localStorage.clear(); closeDeleteModal(); alert(t('accountDeletedSuccess') || 'Dati locali e sessione eliminati con successo.'); onLogout(); };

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
              <p className="text-xs text-zinc-400">{t('gdprSubtitle') || 'I diritti previsti dal GDPR (Accesso, PortabilitÃ  e Cancellazione)'}</p>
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
      {deleteModalOpen && (<div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"><form onSubmit={handleConfirmDeleteAccount} className="bg-[#16161a] border border-red-500/40 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-sm"><h3 className="text-lg font-black text-red-400 uppercase">Conferma Eliminazione</h3><p className="text-xs text-zinc-300">Verranno eliminati solo i <strong>dati locali e la sessione dell'app</strong> per <strong>{accountName || 'questo account'}</strong> (non tocca il tuo account Sorare).</p><input type="text" value={deleteConfirmWord} onChange={(e) => { setDeleteConfirmWord(e.target.value); setDeleteError(''); }} placeholder="Digita ELIMINA" className="w-full bg-[#101014] border border-[#2c2c38] rounded-xl px-3.5 py-2.5 text-sm font-bold text-white uppercase outline-none" />{deleteError && <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-bold px-3.5 py-2.5 rounded-xl">{deleteError}</div>}<div className="flex justify-end space-x-3 pt-2"><button type="button" onClick={closeDeleteModal} className="px-4 py-2.5 rounded-xl text-xs font-bold text-zinc-300 bg-[#22222b] cursor-pointer">Annulla</button><button type="submit" disabled={!canConfirmDelete} className="px-5 py-2.5 rounded-xl text-xs font-black uppercase text-white bg-red-600 disabled:opacity-40 cursor-pointer">Elimina</button></div></form></div>)}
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

  const [showSyncSuccess, setShowSyncSuccess] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [isCircleHovered, setIsCircleHovered] = useState(false);
  const [isTitleHovered, setIsTitleHovered] = useState(false);

  const circleRef = React.useRef<HTMLDivElement | null>(null);
  const titleImgRef = React.useRef<HTMLImageElement | null>(null);
  const prevSyncingRef = React.useRef(isSyncing);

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
    if (prevSyncingRef.current && !isSyncing) {
      setShowSyncSuccess(true);
      const timer = setTimeout(() => {
        setShowSyncSuccess(false);
      }, 2000);
      return () => clearTimeout(timer);
    }
    prevSyncingRef.current = isSyncing;
  }, [isSyncing]);

  const handleSyncClick = () => {
    if (isSyncing) return;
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

  const handleMusicToggle = () => {
    const nextState = !musicActive;
    onToggleMusic();
    if (nextState && audioActive && typeof sounds !== 'undefined') {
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
      <div className="absolute left-7 top-4/15 -translate-y-1/2 z-30">
        <button
          type="button"
          onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
          onClick={() => {
            if (audioActive) sounds.playClick();
            setActiveTab('MY_CLUB');
          }}
          className="px-6 py-4 rounded-2xl bg-amber-600 hover:bg-amber-300 text-slate-150 font-black text-sm uppercase tracking-wider transition-all shadow-[0_0_4px_rgba(251,191,36,0.3)] border-2 border-amber-300 hover:scale-105 cursor-pointer flex items-center space-x-2.5"
          title={t('goToMyClub') || 'Vai al tuo club'}
        >
          <ShieldCheck className="h-8 w-5" />
          <span>{t('myClub') || 'Il Mio Club'}</span>
        </button>
      </div>

      {/* 1. BLOCCO SUPERIORE ESTREMO IN ALTO A DESTRA */}
      <div className="absolute top-0 right-0 flex items-center space-x-2.5 z-30 translate-y-[3mm]">
        
        {/* Pulsante LIVE Rosso */}
        <button
          type="button"
          onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
          onClick={() => {
            if (audioActive) sounds.playClick();
            setActiveTab('LIVE');
          }}
      className="px-4 h-12 rounded-2xl flex items-center space-x-2 bg-red-600/90 hover:bg-red-600 text-white font-black text-xs uppercase tracking-wider transition-all border-2 border-red-500 hover:border-red-400 active:shadow-[0_0_18px_rgba(239,68,68,0.75)] active:scale-95 cursor-pointer relative group"
          title={t('liveScoresTitle') || 'Segui i punteggi in diretta'}
        >
      <span className="w-2.5 h-2.5 rounded-full bg-white shrink-0"></span>
          <span className="tracking-widest">{t('live') || 'LIVE'}</span>
        </button>

        {/* Tasto Sincronizza a icona */}
        {accountName && (
          <button
            type="button"
            onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
            onClick={handleSyncClick}
            disabled={isSyncing}
            className="w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-sm relative group bg-[#16161a] hover:bg-[#202028] border-2 border-zinc-700 hover:border-indigo-500 cursor-pointer disabled:opacity-55"
            title={t('syncAccount') || 'Sincronizza account'}
          >
            <RefreshCw className={`h-5 w-5 text-indigo-400 transition-transform ${isSyncing ? 'animate-spin' : 'group-hover:scale-110'}`} />
          </button>
        )}

        <NotificationBell
          audioActive={Boolean(audioActive)}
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
                setUserMenuOpen(!userMenuOpen);
              }}
              onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
              className="flex items-center space-x-2.5 bg-[#16161a] hover:bg-[#202028] border-2 border-[#2a2a32] hover:border-zinc-600 px-3 py-1.5 rounded-2xl shadow-sm cursor-pointer transition-all h-12"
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
              <div className="absolute right-0 mt-2 w-56 bg-[#16161a] border border-[#2a2a32] rounded-2xl p-2 shadow-2xl z-50 space-y-1">
                <div className="px-3 py-2 border-b border-[#282834]">
                  <p className="text-[10px] font-bold text-zinc-400 uppercase">{t('sorareAccount') || 'Account Sorare'}</p>
                  <p className="text-xs font-black text-white truncate">{accountName}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    if (audioActive) sounds.playClick();
                    onLogout();
                  }}
                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-red-400 hover:bg-red-500/20 transition-all cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  <span>{t('disconnect') || 'Disconnetti'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* FEEDBACK VISIVO "VISTO VERDE" A FINE SINCRONIZZAZIONE (2 SECONDI) */}
      {showSyncSuccess && (
        <div className="absolute top-16 right-2 bg-emerald-950/90 border border-emerald-500/60 px-5 py-2.5 rounded-2xl shadow-[0_0_4px_rgba(16,185,129,0.25)] flex items-center space-x-2.5 z-50 animate-bounce">
          <CheckCircle2 className="h-5 w-5 text-emerald-400" />
          <span className="text-xs font-black text-emerald-200 tracking-wide">{t('syncComplete') || 'Sincronizzazione completata'}</span>
        </div>
      )}

      {/* 2. SELETTORE LINGUA, PULSANTE AUDIO E PULSANTE MUSICA IN BASSO A SINISTRA */}
      <div className="absolute bottom-0 left-0 z-30 flex items-center space-x-2 -translate-y-[3mm]">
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
            <div className="absolute left-0 bottom-full mb-2 w-40 bg-[#16161a] border border-[#2a2a32] rounded-2xl p-1.5 shadow-none z-50 space-y-1">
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

        {/* PULSANTE MUSICA A FIANCO DELL'AUDIO */}
        <button
          type="button"
          onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
          onClick={handleMusicToggle}
          className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all shadow-none cursor-pointer border-2 ${
            musicActive 
              ? 'bg-[#16161a] hover:bg-[#202028] border-purple-500/60 text-purple-400 shadow-none' 
              : 'bg-[#16161a] hover:bg-[#202028] border-zinc-800 text-zinc-500 hover:text-zinc-300'
          }`}
          title={musicActive ? (t('disableMusic') || 'Disattiva Musica') : (t('enableMusic') || 'Attiva Musica')}
        >
          <Music className="h-5 w-5" />
        </button>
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
                style={{ filter: 'drop-shadow(0 0 18px rgba(99, 102, 241, 0.65)) brightness(1.1) contrast(1.05)' }}
                onError={(e) => { e.currentTarget.style.display = 'none'; }}
              />
            </a>
          </div>
          
          <div className="relative z-10 -mt-45 sm:-mt-63 flex justify-center px-3 py-1 pointer-events-none">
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
                filter: 'drop-shadow(0 0 22px rgba(99, 102, 241, 0.8)) brightness(1.05)',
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
                style={{ imageRendering: "auto", filter: "brightness(1.5) contrast(1.1)" }}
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
          style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
          className={`absolute -top-30 sm:-top-38 group flex flex-col items-center transition-all z-20 pointer-events-auto ${accountName ? 'hover:scale-110' : 'opacity-40'}`}
        >
          <div className="w-14 h-14 sm:w-18 sm:h-18 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-2xl group-hover:border-[#00bfff]">
            <Target strokeWidth={2.8} className="h-7 w-7 sm:h-9 sm:w-9 text-[#00bfff]" style={{ filter: 'drop-shadow(0 0 14px #00bfff)' }} />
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
          style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
          className={`absolute -top-2 -left-12 sm:-top-10 sm:left-[120px] group flex flex-col items-center transition-all z-20 pointer-events-auto ${accountName ? 'hover:scale-110' : 'opacity-40'}`}
        >
          <div className="w-14 h-14 sm:w-18 sm:h-18 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-2xl group-hover:border-[#00ff66]">
            <Search strokeWidth={2.8} className="h-7 w-7 sm:h-9 sm:w-9 text-[#00ff66]" style={{ filter: 'drop-shadow(0 0 14px #00ff66)' }} />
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
          style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
          className={`absolute -top-2 -right-12 sm:-top-10 sm:right-[120px] group flex flex-col items-center transition-all z-20 pointer-events-auto ${accountName ? 'hover:scale-110' : 'opacity-40'}`}
        >
          <div className="w-14 h-14 sm:w-18 sm:h-18 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-2xl group-hover:border-[#ffea00]">
            <Users strokeWidth={2.8} className="h-7 w-7 sm:h-9 sm:w-9 text-[#ffea00]" style={{ filter: 'drop-shadow(0 0 14px #ffea00)' }} />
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
            setActiveTab('SELLING');
          }}
          style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
          className={`absolute top-52 -left-20 sm:top-56 sm:left-[64px] group flex flex-col items-center transition-all z-20 pointer-events-auto ${accountName ? 'hover:scale-110' : 'opacity-40'}`}
        >
          <div className="w-14 h-14 sm:w-18 sm:h-18 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-2xl group-hover:border-[#ff003c]">
            <DollarSign strokeWidth={2.8} className="h-7 w-7 sm:h-9 sm:w-9 text-[#ff003c]" style={{ filter: 'drop-shadow(0 0 14px #ff003c)' }} />
          </div>
          <span className="text-[11px] font-black text-white mt-1 uppercase tracking-wider bg-black/80 px-2 py-0.5 rounded-md border border-white/10 shadow">
            {accountName ? (t('selling') || 'Vendite') : (t('locked') || 'Bloccato')}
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
          style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
          className={`absolute top-52 -right-20 sm:top-56 sm:right-[64px] group flex flex-col items-center transition-all z-20 pointer-events-auto ${accountName ? 'hover:scale-110' : 'opacity-40'}`}
        >
          <div className="w-14 h-14 sm:w-18 sm:h-18 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-2xl group-hover:border-[#d000ff]">
            <CraftingCapsuleIcon className="h-7 w-7 sm:h-9 sm:w-9" />
          </div>
          <span className="text-[11px] font-black text-white mt-1 uppercase tracking-wider bg-black/80 px-2 py-0.5 rounded-md border border-white/10 shadow">
            {accountName ? (t('crafting') || 'Crafting') : (t('locked') || 'Bloccato')}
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
  currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}

const Sidebar: React.FC<SidebarProps> = ({ activeTab, setActiveTab, accountName, audioActive, currentLang = 'IT' }) => {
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
  const isUtilitySection = (['SET', 'COMMUNITY', 'ASSISTENZA', 'SETTING'] as PilotTab[]).includes(activeTab);
  
  // Sezioni in cui compaiono tutti i menu PRO completi
  const isProSection = ['MISSIONS', 'SCOUTING', 'ARENA', 'CALENDAR', 'SELLING', 'CRAFT', 'MY_CLUB', 'LIVE'].includes(activeTab);

  // In Home nessuno dei due Â· selezionato. Nelle altre pagine si accende quello giusto.
  const isSetSelected = activeTab === 'SET';
  const isProSelected = isProSection; // Acceso solo nelle sezioni PRO (spento in HOME)

  return (
    <aside className="w-68 bg-[#0a0a0c] border-r border-[#222228] flex flex-col justify-between shrink-0 h-screen sticky top-0 p-4 select-none z-30 overflow-y-auto custom-scrollbar">
      <div className="space-y-1.5">
        {/* LOGO E TASTI SET/PRO ATTACCATI IN ALTO */}
        <div className="space-y-1 px-1 pt-0">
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
                style={{ filter: 'drop-shadow(0 0 18px rgba(99, 102, 241, 0.65)) brightness(1.1) contrast(1.05)' }}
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
                style={{ filter: 'drop-shadow(0 4px 12px rgba(0, 0, 0, 0.9)) drop-shadow(0 0 14px rgba(99, 102, 241, 0.65))' }}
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
          <div className="bg-[#121216] p-1.5 rounded-xl border border-[#222228] flex items-center justify-between text-sm font-bold text-zinc-400 mt-2">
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
              <span>SET</span>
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
              <span>PRO</span>
            </button>
          </div>
        </div>

        {/* SE SIAMO IN SET, COMMUNITY, ASSISTENZA O IMPOSTAZIONI: MOSTRA SOLO IL TASTO HOME */}
        {/* TASTO HOME IN ALTO VISIBILE ANCHE NELLA PAGINA HOME */}
        {(!isUtilitySection && !isProSection) && (
          <nav className="space-y-1.5 pt-1">
            <button
              type="button"
              onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
              onClick={() => {
                if (audioActive) sounds.playClick();
                setActiveTab('HOME');
              }}
              className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3.5 transition-all group cursor-pointer ${getItemStyle('HOME')}`}
            >
              <HomeIcon strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 12px #ffffff)' }} />
              <span>{t('home') || 'Home'}</span>
            </button>
          </nav>
        )}
        {isUtilitySection && (
          <nav className="space-y-1.5 pt-1">
            <button
              type="button"
              onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
              onClick={() => {
                if (audioActive) sounds.playClick();
    setActiveTab('HOME');
              }}
              className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3.5 transition-all group cursor-pointer ${getItemStyle('HOME')}`}
            >
              <HomeIcon strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 12px #ffffff)' }} />
              <span>{t('home') || 'Home'}</span>
            </button>
          </nav>
        )}

        {/* SE SIAMO IN UNA SEZIONE PRO: MOSTRA TUTTI I MENU */}
        {isProSection && (
          <nav className="space-y-1.5 pt-1">
            <button
              type="button"
              onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
              onClick={() => {
                if (audioActive) sounds.playClick();
    setActiveTab('HOME');
              }}
              className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3.5 transition-all group cursor-pointer ${getItemStyle('HOME')}`}
            >
              <HomeIcon strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 12px #ffffff)' }} />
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
              className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3.5 transition-all group ${
                !accountName ? 'opacity-40' : ''
              } ${getItemStyle('MISSIONS')}`}
            >
              <Target strokeWidth={2.8} className="h-5 w-5 shrink-0 text-[#00bfff] transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 14px #00bfff)' }} />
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
              className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3.5 transition-all group ${
                !accountName ? 'opacity-40' : ''
              } ${getItemStyle('SCOUTING')}`}
            >
              <Search strokeWidth={2.8} className="h-5 w-5 shrink-0 text-[#00ff66] transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 14px #00ff66)' }} />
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
              className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3.5 transition-all group ${
                !accountName ? 'opacity-40' : ''
              } ${getItemStyle('ARENA')}`}
            >
              <Users strokeWidth={2.8} className="h-5 w-5 shrink-0 text-[#ffea00] transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 14px #ffea00)' }} />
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
              className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3.5 transition-all group ${
                !accountName ? 'opacity-40' : ''
              } ${getItemStyle('SELLING')}`}
            >
              <DollarSign strokeWidth={2.8} className="h-5 w-5 shrink-0 text-[#ff003c] transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 14px #ff003c)' }} />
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
              className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3.5 transition-all group ${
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
        {(activeTab === 'HOME' || isUtilitySection) && (
          <nav className="space-y-1.5 pt-1">
            <button
              type="button"
              onMouseEnter={() => { if (accountName && audioActive) sounds.playHover(); }}
              onClick={() => {
                if (!accountName) return;
                if (audioActive) sounds.playClick();
                alert(t('guideInfo') || 'Guida & info');
              }}
              style={{ cursor: "url('/red-cursor.png') 0 0, auto" }}
              className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3.5 font-bold text-base transition-all group ${
                !accountName ? 'opacity-40 text-zinc-400' : 'text-[#9a9aa8] hover:bg-[#15151a] hover:text-white'
              }`}
            >
              <BookOpen strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 12px #ffffff)' }} />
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
              className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3.5 transition-all group ${
                !accountName ? 'opacity-40 text-zinc-400 font-bold text-base' : getItemStyle('COMMUNITY')
              }`}
            >
              <MessageCircle strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 12px #ffffff)' }} />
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
              className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3.5 transition-all group ${
                !accountName ? 'opacity-40 text-zinc-400 font-bold text-base' : getItemStyle('ASSISTENZA')
              }`}
            >
              <HelpCircle strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 12px #ffffff)' }} />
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
              className={`w-full px-4 py-3 rounded-xl flex items-center space-x-3.5 transition-all group ${
                !accountName ? 'opacity-40 text-zinc-400 font-bold text-base' : getItemStyle('SETTING')
              }`}
            >
              <Settings strokeWidth={2.8} className="h-5 w-5 shrink-0 text-white transition-all group-hover:scale-110" style={{ filter: 'drop-shadow(0 0 12px #ffffff)' }} />
              <span>{t('settings') || 'Impostazioni'}</span>
              {!accountName && <Lock className="h-4 w-4 ml-auto text-zinc-500" />}
            </button>
          </nav>
        )}
      </div>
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

  const setPoolCards = useMemo(() => {
    const proRarities = new Set(['LIMITED', 'RARE', 'SUPER_RARE', 'UNIQUE']);
    const getCardBlob = (card: any) => [
      card?.sport, card?.player?.sport, card?.league?.sport, card?.competition,
      card?.league, card?.so5League?.displayName, card?.team, card?.club,
      card?.player?.club?.name, card?.slug, card?.name
    ].filter(Boolean).join(' ').toLowerCase();
    const isFootballCard = (card: any) => {
      const text = getCardBlob(card);
      const pos = String(card?.position || card?.player?.position || '').toLowerCase();
      return /football|soccer|calcio/.test(text) || ['goalkeeper', 'defender', 'midfielder', 'forward', 'gk', 'def', 'mid', 'fwd'].includes(pos);
    };
    const filtered = (cards || []).filter((card: any) => {
      const r = String(card?.rarity || card?.scarcity || card?.edition || '').trim().toUpperCase();
      if (proRarities.has(r)) return false;
      return true;
    });
    return [...filtered].sort((a: any, b: any) => Number(isFootballCard(b)) - Number(isFootballCard(a)));
  }, [cards]);

  const filteredSetCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return setPoolCards.filter((card) => {
      if (positionFilter !== 'ALL' && String(card.position || '') !== positionFilter) return false;
      if (q) {
        const hay = `${card.name || ''} ${card.team || ''} ${card.position || ''} ${card.serialNumber ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [setPoolCards, positionFilter, searchQuery]);

  return (
    <div className="space-y-6 w-full">
      <div className="bg-[#16161a] border border-[#2a2a32] p-6 sm:p-8 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-white shadow-md">
        <div className="flex items-center space-x-4">
          <div className="w-14 h-14 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-xl shrink-0">
            <span className="text-xs bg-white text-black px-2 py-0.5 rounded font-black leading-tight">SET</span>
          </div>
          <div>
            <h2 className="text-2xl font-bold">Set</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              {`Carte Set dell'account: ${filteredSetCards.length} mostrate su ${setPoolCards.length} (${cards.length} carte totali in galleria).`}
            </p>
          </div>
        </div>

        <div className="px-4 py-2 rounded-xl bg-[#0e0e12] border border-[#282834] text-xs font-black uppercase tracking-wider text-zinc-200 self-start sm:self-auto">
          Set ({setPoolCards.length})
        </div>
      </div>


      <div className="bg-[#16161a] border border-[#2a2a32] p-4 rounded-2xl flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cerca giocatore, club o seriale nel set..."
          className="flex-1 bg-[#0e0e12] border border-[#282834] focus:border-indigo-500 rounded-xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 outline-none"
        />
        <select
          value={positionFilter}
          onChange={(e) => { if (audioActive) sounds.playClick(); setPositionFilter(e.target.value); }}
          className="bg-[#0e0e12] border border-[#282834] focus:border-indigo-500 rounded-xl px-3.5 py-2.5 text-xs font-bold text-zinc-200 outline-none cursor-pointer"
        >
          <option value="ALL">Tutte le posizioni</option>
          <option value="Goalkeeper">Goalkeeper</option>
          <option value="Defender">Defender</option>
          <option value="Midfielder">Midfielder</option>
          <option value="Forward">Forward</option>
        </select>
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
                                  <span className="text-zinc-500 font-bold leading-none">—</span>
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
                                <p className="text-[10px] text-zinc-400 truncate px-0.5">
                                  {card.cardSubtitle || (card.inSeason ? 'In-Season' : 'Galleria')}
                                </p>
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
  cards: SorareCard[];
  missions: DailyMission[];
  setMissions: React.Dispatch<React.SetStateAction<DailyMission[]>>;
  token: string;
  audioActive: boolean;
  notifications: AppNotification[];
  onClearNotifications: () => void;
  currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}

const DailyMissionsModule: React.FC<DailyMissionsModuleProps> = ({ 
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

  const isCardFreeAndAvailable = (card: SorareCard, alreadyUsedIds: Set<string>): boolean => {
    if (!card.isAvailable || !card.hasUpcomingGame) return false;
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

    return missions.map((mission) => {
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
    setSubmitStatus(t('syncingMissions'));

    try {
      const response: Response = await fetch(`${API_BASE_URL}/api/fetch-missions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token, forceRefresh: true }),
      });

      const text = await response.text();
      if (!text) throw new Error('Empty response');

      let data = JSON.parse(text);
      if (!response.ok) throw new Error(data.error || 'Error');

      const fetchedList = data.missions || data;
      if (Array.isArray(fetchedList)) {
        const formattedMissions = fetchedList.map((m: any) => ({
          id: m.id || (m.titolo || m.title || 'missione').toLowerCase().replace(/\s+/g, '-'),
          title: m.title || m.titolo || 'Mission',
          type: m.type || 'DECISIVE',
          description: m.description || m.descrizione || '',
          reward: m.reward || 'Reward',
          requiredCount: 3,
          selectedCards: m.selectedCards || [null, null, null],
          completed: m.completed || false
        }));

        setMissions(formattedMissions);
        setSubmitStatus(`? ${formattedMissions.length} ${t('missionsUpdatedSuccess')}`);
      }
    } catch (error: any) {
      setSubmitStatus(`? ${error.message}`);
    }
  };

  const handleSelectAndSubmit = async () => {
    if (proCards.length === 0) return;
    if (missions.length === 0) return;
    const elig = proCards.filter((c) => c.isAvailable && c.hasUpcomingGame === true);
    if (elig.length < 3) { setSubmitStatus(t('noCardsAvailableForMission')); return; }
    setIsSubmitting(true); setSubmitStatus(null);
    const nextM = executeAutoFill(); setMissions(nextM);
    const payload = nextM.filter((m) => m.selectedCards && m.selectedCards.some(Boolean)).map((m) => { const raw = m.selectedCards ? m.selectedCards : []; const ch = raw.filter(Boolean) as SorareCard[]; return { missionId: m.id, title: m.title, type: m.type, cardIds: ch.map((c) => c.id) }; });
    if (payload.length === 0) { setSubmitStatus(t('noEligibleCardsToSend')); setIsSubmitting(false); return; }
    try {
      const h: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) h.Authorization = 'Bearer ' + token;
      const r = await fetch(API_BASE_URL + '/api/submit-missions', { method: 'POST', headers: h, body: JSON.stringify({ token: token, submissions: payload }) });
      const out = await r.json();
      if (!r.ok) throw new Error(out.error ? out.error : 'Error');
      startMissionsFlow(payload.map((m, idx) => ({ id: String(idx), label: m.title ? m.title : ('Missione #' + (idx + 1)), mission: m })));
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
            <Target strokeWidth={2.8} className="h-7 w-7 text-[#00bfff]" style={{ filter: 'drop-shadow(0 0 14px #00bfff)' }} />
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
            onClick={() => { if (audioActive) sounds.playClick(); handleRefreshMissions(); }}
            className="bg-indigo-600 hover:bg-indigo-500 text-white font-black px-4 py-3 rounded-xl flex items-center space-x-2 transition-all text-xs uppercase tracking-wider shadow cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" />
            <span>{t('refreshMissions')}</span>
          </button>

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
          {submitStatus && (
            <div className={`p-4 rounded-xl border text-xs font-bold ${submitStatus.includes('?') ? 'bg-red-500/10 border-red-500/30 text-red-400' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'}`}>
              {submitStatus}
            </div>
          )}

          {proCards.length === 0 && (
            <div className="bg-amber-500/10 border border-amber-500/20 p-4 rounded-2xl flex items-center space-x-3 text-amber-400 text-sm font-bold">
              <AlertCircle className="h-5 w-5 shrink-0" />
              <span>{t('noLimitedCardsWarning')}</span>
            </div>
          )}

          <div className="space-y-4">
            {missions.length === 0 ? (
              <div className="bg-[#16161a] border border-[#2a2a32] p-8 rounded-2xl text-center text-zinc-400 text-sm font-bold uppercase">
                {t('noMissionsSynced')}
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
                                  <img src={card.pictureUrl} alt={card.name} className="w-full h-full object-contain" />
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
                                      <span className="text-amber-400 font-bold flex items-center"><HomeIcon className="h-3 w-3 mr-1" /> {t('homeVs')}</span>
                                    ) : (
                                      <span className="text-cyan-400 font-bold flex items-center"><Plane className="h-3 w-3 mr-1" /> {t('awayVs')}</span>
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
                        <img src={card.pictureUrl} alt={card.name} className="w-full h-full object-contain" />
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
}> = ({ cards, audioActive, notifications, onClearNotifications, currentLang = 'IT', setActiveTab }) => {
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
              style={{ filter: 'drop-shadow(0 0 14px #ffea00)' }}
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
          className="bg-[#16161a] hover:bg-[#202028] border-2 border-[#00ff66] px-5 py-3 rounded-2xl flex items-center space-x-3 transition-all group shadow-sm cursor-pointer"
          style={{ filter: 'drop-shadow(0 0 16px rgba(0, 255, 102, 0.6))' }}
        >
          <div className="w-9 h-9 rounded-full bg-[#00ff66]/20 text-[#00ff66] border border-[#00ff66]/40 flex items-center justify-center shrink-0 shadow-[0_0_5px_rgba(0,255,102,0.65)]">
            <Calendar className="h-4 w-4 stroke-[2.5]" />
          </div>
          <div className="text-left">
            <p className="text-sm font-black text-white tracking-widest group-hover:text-[#00ff66] transition-colors uppercase">{t('calendar')}</p>
            <p className="text-[10px] font-bold text-[#00ff66]/80 uppercase tracking-wider">{t('bestMatchups')}</p>
          </div>
        </button>

      </div>

      {/* Sotto-tab delle Formazioni */}
      <div className="flex space-x-2 border-b border-[#2a2a32] pb-4">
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
          <LineupBuilder cards={cards} currentLang={currentLang} />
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

  const over30Cards = proCards.filter((c: any) => {
    const age = getCardAge(c);
    return age !== null && age > 30;
  });

  const capitalGainCards = proCards.filter((c: any) => {
    const currentRaw =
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
  const visibleSaleCards = (() => {
    switch (sellCategory) {
      case 'OVER_30':
        return over30Cards;
      case 'CAPITAL_GAIN':
        return capitalGainCards;
      case 'DUPLICATES':
        return duplicateCards;
      case 'WITH_X':
        return cardsWithX;
      case 'UNSOLD':
      default:
        return expiredCards;
    }
  })();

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
    const rawPrice = Number(c?.lastPriceEur ?? c?.askingPrice ?? c?.priceEur ?? 0);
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
      .map((c: any, idx: number) => `${idx + 1}. ${c.name || c.player?.displayName || c.id} (${c.rarity || 'PRO'}) -> Â·${computePreparedPrice(c).toFixed(2)} | ${bulkDurationDays}d`)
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
      setSellingStatus(`Prezzo copiato: Â·${formatted}`);
    }
  };

  const handleSubmitSelectedBatch = async () => {
    if (selectedSaleCards.length === 0) return;
    // Flusso 100% locale: nessuna chiamata all'estensione o apertura di pagine esterne
    await handleCopySelectedQueue();
    setSellingStatus(`? Coda pronta per ${selectedSaleCards.length} carte (Totale Â·${preparedTotalEur.toFixed(2)}). Usa 'Copia Â·' e 'Apri su Sorare ?' qui sotto.`);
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
              style={{ filter: 'drop-shadow(0 0 14px #ff003c)' }}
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
              {selectedSaleCards.length > 0 ? `${selectedSaleCards.length} carte pronte (Â·${preparedTotalEur.toFixed(2)})` : "Seleziona le carte per preparare i prezzi"}
            </span>
          </div>
        </div>
      </div>

      {sellingStatus && (
        <div className={`p-4 rounded-xl border text-xs font-bold ${sellingStatus.includes('?') ? 'bg-red-500/10 border-red-500/30 text-red-400' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'}`}>
          {sellingStatus}
        </div>
      )}

      <div className="bg-[#16161a] border border-[#2a2a32] p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <label htmlFor="sell-category-select" className="text-xs font-black text-zinc-300 uppercase tracking-wider shrink-0">
            Seleziona carte da mettere in vendita
          </label>
          <select
            id="sell-category-select"
            value={sellCategory}
            onChange={(e) => {
              if (audioActive) sounds.playClick();
              setSellCategory(e.target.value as SellFilterCategory);
              setSelectedCardIds([]);
            }}
            className="bg-[#0e0e12] border border-[#2e2e3a] focus:border-[#ff003c] text-white text-sm font-bold rounded-xl px-4 py-2.5 outline-none cursor-pointer min-w-[240px]"
          >
            <option value="UNSOLD">Carte invendute ({expiredCards.length})</option>
            <option value="OVER_30">Carte over30 ({over30Cards.length})</option>
            <option value="CAPITAL_GAIN">Carte in plusvalenza ({capitalGainCards.length})</option>
            <option value="DUPLICATES">Carte doppioni / stesso giocatore ({duplicateCards.length})</option>
            <option value="WITH_X">Carte con la X ({cardsWithX.length})</option>
          </select>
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
              <select
                value={bulkPriceMode}
                onChange={(e) => setBulkPriceMode(e.target.value as 'PERCENT' | 'FIXED')}
                className="bg-[#0e0e12] border border-[#2e2e3a] text-white text-xs font-bold rounded-xl px-3 py-2 outline-none cursor-pointer"
              >
                <option value="PERCENT">Variazione % su prezzo base</option>
                <option value="FIXED">Prezzo fisso (Â·)</option>
              </select>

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

              <select
                value={bulkDurationDays}
                onChange={(e) => setBulkDurationDays(Number(e.target.value))}
                className="bg-[#0e0e12] border border-[#2e2e3a] text-white text-xs font-bold rounded-xl px-3 py-2 outline-none cursor-pointer"
              >
                <option value={3}>3 giorni</option>
                <option value={5}>5 giorni</option>
                <option value={7}>7 giorni</option>
                <option value={14}>14 giorni</option>
              </select>

              <button
                type="button"
                onClick={handleCopySelectedQueue}
                className="px-3 py-2 rounded-xl bg-[#0e0e12] hover:bg-[#1f1f27] border border-[#2e2e3a] text-xs font-bold text-zinc-200 cursor-pointer"
              >
                {copiedQueue ? 'Coda copiata ?' : 'Copia riepilogo'}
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
                    <span className="text-emerald-400 font-black ml-2">€{price.toFixed(2)}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopySinglePrice(idStr, price)}
                      className="px-2.5 py-1 rounded-lg bg-[#16161a] hover:bg-[#23232c] border border-[#2e2e3a] text-[11px] font-bold text-zinc-200 cursor-pointer"
                    >
                      {copiedCardId === idStr ? 'Copiato ✓' : 'Copia Â·'}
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
                <img src={card.pictureUrl} alt={card.name} className="w-full h-full object-contain" />
              </div>
              <div className="overflow-hidden flex-1">
                <div className="flex items-center space-x-2">
                  <span className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded border ${getRarityBadge(card.rarity)}`}>
                    {card.rarity}
                  </span>
                  <span className="text-[10px] bg-red-500/20 text-red-400 border border-red-500/30 font-black px-1.5 py-0.5 rounded uppercase">
                    {t('expiredCardBadge')}
                  </span>
                </div>
                <h4 className="font-bold text-white text-sm truncate mt-1">{card.name}</h4>
                <p className="text-xs text-zinc-400 truncate">{card.team}</p>
                <div className="flex items-center justify-between text-xs mt-1.5 pt-1 border-t border-[#2a2a32]">
                  <span className="text-amber-400 font-bold">L5: {card.l5Average}</span>
                  <span className="text-emerald-400 font-bold">{t('priceLabel')}: €{card.lastPriceEur || card.askingPrice || card.priceEur || '--'}</span>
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
  audioActive: boolean;
  notifications: AppNotification[];
  onClearNotifications: () => void;
  currentLang?: 'IT' | 'EN' | 'FR' | 'ES';
}> = ({ audioActive, notifications, onClearNotifications, currentLang = 'IT' }) => {
  void audioActive; void notifications; void onClearNotifications;
  const t = (key: string) => translations[currentLang]?.[key] || translations['IT']?.[key] || key;

  return (
    <div className="space-y-6 w-full">
      <div className="flex justify-end items-center mb-2">
      </div>
      <div className="bg-[#16161a] border border-[#2a2a32] p-8 rounded-2xl flex items-center space-x-4 text-white shadow-md">
        <div className="w-14 h-14 rounded-2xl bg-[#16161a] border border-[#2a2a32] flex items-center justify-center shadow-xl shrink-0">
          <CraftingCapsuleIcon className="h-7 w-7" />
        </div>
        <div>
          <h2 className="text-2xl font-bold">{t('craftingManager')}</h2>
          <p className="text-xs text-zinc-400 mt-0.5">{t('craftingSubtitle')}</p>
        </div>
      </div>

      <div className="bg-[#16161a] border border-[#2a2a32] p-16 rounded-2xl flex flex-col items-center justify-center text-center shadow-md space-y-3">
        <div className="w-16 h-16 rounded-2xl bg-[#d000ff]/20 text-[#d000ff] border border-[#d000ff]/30 flex items-center justify-center text-2xl font-black shadow-[0_0_3px_rgba(208,0,255,0.35)]">
          ?
        </div>
        <h3 className="text-xl font-black text-white uppercase tracking-wider">{t('crafting')}</h3>
        <p className="text-sm font-bold text-[#d000ff] uppercase tracking-widest bg-[#d000ff]/10 px-4 py-1.5 rounded-full border border-[#d000ff]/20">
          {t('comingSoon')}
        </p>
      </div>
    </div>
  );
};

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
    gwFixture: 'GW vs GNT € 78%',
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
    gwFixture: 'GW vs LEC € 84%',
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
    club: 'Barcelona AtlÃ¨tic',
    league: 'LaLiga / Squadre',
    status: 'IN ROTAZIONE',
    gwFixture: 'GW vs CEL € 62%',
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
    gwFixture: 'GW vs BOU € 81%',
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
    gwFixture: 'GW vs PEC € 79%',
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
    gwFixture: 'GW vs STR € 86%',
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
            <Search strokeWidth={2.8} className="h-7 w-7 text-[#00ff66]" style={{ filter: 'drop-shadow(0 0 14px #00ff66)' }} />
          </div>
          <div>
            <h2 className="text-2xl font-bold">{translations[currentLang]?.scoutingManager || 'Scouting Manager'}</h2>
            <p className="text-xs text-zinc-400 mt-0.5">{translations[currentLang]?.scoutingSubtitle || 'Cerca nuovi talenti e monitora il mercato.'}</p>
          </div>
        </div>
        <span className="inline-flex items-center px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 self-start sm:self-auto">
          Demo Locale Â· Solo Consultazione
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
            Occasioni miglior rapporto qualitÃ /prezzo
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
              <select
                value={positionFilter}
                onChange={(e) => setPositionFilter(e.target.value as any)}
                className="w-full bg-[#0e0e12] border border-[#2a2a32] rounded-xl px-3 py-2 text-xs text-white outline-none"
              >
                <option value="ALL">Tutte le posizioni</option>
                <option value="GK">Portieri (GK)</option>
                <option value="DEF">Difensori (DEF)</option>
                <option value="MID">Centrocampisti (MID)</option>
                <option value="FWD">Attaccanti (FWD)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">Stato del giocatore</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="w-full bg-[#0e0e12] border border-[#2a2a32] rounded-xl px-3 py-2 text-xs text-white outline-none"
              >
                <option value="ALL">Tutti gli stati</option>
                <option value="TITOLARE">Titolare</option>
                <option value="IN ROTAZIONE">In rotazione</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">League & Competizione</label>
              <select
                value={leagueFilter}
                onChange={(e) => setLeagueFilter(e.target.value)}
                className="w-full bg-[#0e0e12] border border-[#2a2a32] rounded-xl px-3 py-2 text-xs text-white outline-none"
              >
                <option value="ALL">Tutte le competizioni</option>
                {leagues.map((lg: string) => (
                  <option key={lg} value={lg}>{lg}</option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      <div className="bg-[#16161a] border border-[#2a2a32] rounded-2xl overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-[#262630] flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
          <span>Mostra risultati <strong className="text-white">{filteredPlayers.length}</strong> (anteprima demo locale)</span>
          <span>Ordine: {preset === 'VALUE' ? 'Miglior qualitÃ /prezzo' : preset === 'NEXT_GW' ? 'Proiezione prossima GW' : preset === 'AUCTIONS' ? 'Aste attive' : 'Standard'}</span>
        </div>
        <div className="divide-y divide-[#22222b]">
          {filteredPlayers.map((player: ScoutPlayerItem) => (
            <div key={player.id} className="p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 hover:bg-[#1c1c22] transition-colors">
              <div className="min-w-[220px]">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-white text-sm">{player.name}</span>
                  <span className="px-2 py-0.5 rounded bg-[#0e0e12] border border-[#2a2a32] text-[10px] font-bold text-zinc-300">{player.position}</span>
                </div>
                <div className="text-xs text-zinc-400 mt-0.5">{player.club} € {player.age} anni € {player.league}</div>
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
                  <div className="text-[11px] text-zinc-400 uppercase">QualitÂ· / Prezzo</div>
                  <div className="text-sm font-black text-amber-300">{player.valueRatio.toFixed(1)}x</div>
                </div>
                <div className="text-right min-w-[92px]">
                  <div className="text-[11px] text-zinc-400 uppercase">{player.isAuction ? `Asta (${player.auctionEndsIn})` : 'Prezzo stim.'}</div>
                  <div className="text-sm font-bold text-white">€ {player.priceEur.toFixed(2)}</div>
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
}) => (
  <div className="flex items-center space-x-2.5 z-30">
    <button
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

    {accountName && (
      <button
        type="button"
        onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
        onClick={onSyncClick}
        disabled={isSyncing}
        className="w-12 h-12 rounded-2xl flex items-center justify-center transition-all relative group bg-[#16161a] hover:bg-[#202028] border-2 border-zinc-700 hover:border-indigo-500 active:border-indigo-400 active:shadow-[0_0_16px_rgba(99,102,241,0.65)] active:scale-95 cursor-pointer disabled:opacity-55"
        title={t('syncAccount') || 'Sincronizza account'}
      >
        <RefreshCw className={`h-5 w-5 text-indigo-400 transition-transform ${isSyncing ? 'animate-spin' : 'group-hover:scale-110'}`} />
      </button>
    )}

    <NotificationBell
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
            setUserMenuOpen(!userMenuOpen);
          }}
          onMouseEnter={() => { if (audioActive) sounds.playHover(); }}
          className="flex items-center space-x-2.5 bg-[#16161a] hover:bg-[#202028] border-2 border-[#2a2a32] hover:border-zinc-600 active:border-indigo-400 active:shadow-[0_0_16px_rgba(99,102,241,0.55)] active:scale-[0.98] px-3 py-1.5 rounded-2xl cursor-pointer transition-all h-12"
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
          <div className="absolute right-0 mt-2 w-56 bg-[#16161a] border border-[#2a2a32] rounded-2xl p-2 shadow-2xl z-50 space-y-1">
            <div className="px-3 py-2 border-b border-[#282834]">
              <p className="text-[10px] font-bold text-zinc-400 uppercase">{t('sorareAccount') || 'Account Sorare'}</p>
              <p className="text-xs font-black text-white truncate">{accountName}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setUserMenuOpen(false);
                if (audioActive) sounds.playClick();
                onLogout();
              }}
              className="w-full flex items-center space-x-2 px-3 py-2 rounded-xl text-xs font-bold text-red-400 hover:bg-red-500/20 transition-all cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              <span>{t('disconnect') || 'Disconnetti'}</span>
            </button>
          </div>
        )}
      </div>
    )}
  </div>
);

export default function App() {
  const [calGameWeeks] = useState<any[]>(() => {
    try { return getLocalGameWeeks(); } catch { return []; }
  });
  const [selectedCalGw, setSelectedCalGw] = useState<any>(() => {
    try { return getCurrentGameWeek(); } catch { return null; }
  });
  const [activeTab, setActiveTab] = useState<PilotTab>('HOME');
  const [myClubSubTab, setMyClubSubTab] = useState<'GALLERIA' | 'ALLENAMENTO' | 'CASSAFORTE'>('GALLERIA');
  const [trainingSubTab, setTrainingSubTab] = useState<'NEAR_LEVEL_UP' | 'QUALITY_XP_RATIO'>('NEAR_LEVEL_UP');
  const [vaultSubTab, setVaultSubTab] = useState<'BEST_RATIO' | 'RECOVERABLE_POINTS'>('BEST_RATIO');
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
  const [clubOnlyDuplicates, setClubOnlyDuplicates] = useState<boolean>(false);
  
  const [token, setToken] = useState<string>(() => localStorage.getItem('sorare_token') || '');
  const [accountName, setAccountName] = useState<string>(() => localStorage.getItem('sorare_account_name') || '');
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

  const [currentTrackIndex, setCurrentTrackIndex] = useState<number>(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const playlist = [
    '/audio/1.mp3',
    '/audio/2.mp3',
    '/audio/3.mp3',
    '/audio/4.mp3',
    '/audio/5.mp3',
    '/audio/6.mp3',
    '/audio/7.mp3',
    '/audio/8.mp3',
    '/audio/9.mp3',
    '/audio/10.mp3'
  ];

  const CONSTANT_MUSIC_VOLUME = 0.15;

  const applyConstantVolume = (audio: HTMLAudioElement | null) => {
    void notifications;
    if (!audio) return;
    audio.volume = CONSTANT_MUSIC_VOLUME;
  };

  const resetPlaylistToStart = (shouldPause = true) => {
    setCurrentTrackIndex(0);
    const audio = audioRef.current;
    if (audio) {
      if (shouldPause) {
        audio.pause();
      }
      const firstTrack = playlist[0];
      if (!audio.src.endsWith(firstTrack)) {
        audio.src = firstTrack;
      }
      audio.currentTime = 0;
      applyConstantVolume(audio);
    }
  };

  useEffect(() => {
    const startIndex = playlist.length > 0 ? Math.floor(Math.random() * playlist.length) : 0;
    setCurrentTrackIndex(startIndex);
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.src = playlist[startIndex] ?? playlist[0];
    applyConstantVolume(audio);
    const handleVolumeLock = () => applyConstantVolume(audio);
    audio.addEventListener('loadedmetadata', handleVolumeLock);
    audio.addEventListener('play', handleVolumeLock);
    audio.onended = () => {
      setCurrentTrackIndex((prev) => {
        if (playlist.length <= 1) return 0;
        let next = Math.floor(Math.random() * playlist.length);
        if (next === prev) next = (prev + 1) % playlist.length;
        return next;
      });
    };
    audioRef.current = audio;

    return () => {
      audio.removeEventListener('loadedmetadata', handleVolumeLock);
      audio.removeEventListener('play', handleVolumeLock);
      audio.onended = null;
      audio.pause();
      audio.src = '';
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    applyConstantVolume(audio);
    if (musicActive) {
      const targetSrc = playlist[currentTrackIndex];
      if (!audio.src.endsWith(targetSrc)) {
        audio.src = targetSrc;
        audio.currentTime = 0;
      }
      applyConstantVolume(audio);
      audio.play().catch(err => console.log('Errore riproduzione musica:', err));
    } else {
      audio.pause();
    }
  }, [musicActive, currentTrackIndex]);
  const [_isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return Boolean(localStorage.getItem('sorare_auth_token') || localStorage.getItem('sorare_token'));
  });
  const [authError, setAuthError] = useState<string | null>(null);

  const [cards, setCards] = useState<SorareCard[]>(() => {
    const saved = localStorage.getItem('sorare_cards');
    return saved ? JSON.parse(saved) : [];
  });

  const [missions, setMissions] = useState<DailyMission[]>([
    {
      id: 'decisive-picker-live',
      title: 'Decisive Picker',
      type: 'DECISIVE',
      description: 'Seleziona le 3 migliori carte libere con le piÃ¹ alte probabilitÂ· di un\'azione decisiva.',
      reward: 'Ricompensa Giornaliera',
      requiredCount: 3,
      selectedCards: [null, null, null],
      completed: false
    }
  ]);

  useEffect(() => {
    localStorage.setItem('sorare_audio', String(audioActive));
  }, [audioActive]);

  useEffect(() => {
    localStorage.setItem('sorare_music', String(musicActive));
  }, [musicActive]);

  const navigateToTab = (tab: PilotTab) => {
    setActiveTab((current) => {
      if (current !== tab) {
        window.history.pushState({ tab }, '', window.location.pathname + window.location.search);
      }
      return tab;
    });
  };

  useEffect(() => {
    if (!accountName) return;

    window.history.replaceState({ tab: 'HOME', guard: true }, '', window.location.pathname);
    window.history.pushState({ tab: activeTab }, '', window.location.pathname);

    const handlePopState = (event: PopStateEvent) => {
      if (event.state && event.state.tab) {
        setActiveTab(event.state.tab as PilotTab);
        if (event.state.guard) {
          window.history.pushState({ tab: event.state.tab }, '', window.location.pathname);
        }
      } else {
    setActiveTab('HOME');
        window.history.pushState({ tab: 'HOME' }, '', window.location.pathname);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [accountName]);

  useEffect(() => {
    const savedToken = localStorage.getItem('sorare_token') || localStorage.getItem('sorare_auth_token');
    const savedName = localStorage.getItem('sorare_account_name');
    const savedAvatar = localStorage.getItem('sorare_account_avatar') || '';
    if (savedToken && savedName && !accountName) {
      setToken(savedToken);
      setAccountName(savedName);
      if (savedAvatar) setAccountAvatarUrl(savedAvatar);
      setIsAuthenticated(true);
      if (cards.length === 0) {
        syncAllCardsInBackground(savedToken, true);
      }
    }
  }, []);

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
        setAccountName(nickname);
        localStorage.setItem('sorare_account_name', nickname);
        if (avatarUrl) { setAccountAvatarUrl(avatarUrl); localStorage.setItem('sorare_account_avatar', avatarUrl); }
        setAuthError(null);

        await syncAllCardsInBackground(authToken, false);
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

    window.location.href = sorareAuthUrl;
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

  const syncAllCardsInBackground = async (accessToken: string, silent = false) => {
    if (!silent) {
      setIsLoading(true);
      setSyncMessage('Sincronizzazione rapida in corso...');
    }
    setIsBackgroundSyncing(true);

    const releaseOverlayTimer = !silent
      ? setTimeout(() => {
          setIsLoading(false);
          setSyncMessage(null);
        }, 2200)
      : null;

    let hasNext = true;
    let cursor: string | null = null;
    let accumulatedCards: SorareCard[] = [];

    try {
      while (hasNext) {
        const response = await fetch(`${API_BASE_URL}/api/user-cards`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: accessToken, after: cursor, first: 100 })
        });

        const data: any = await response.json();
        if (!response.ok) {
          throw new Error(data.error || 'Errore nel recupero delle carte');
        }
        const newCards: SorareCard[] = (data.cards || []).map((c: any) => ({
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
          dateOfBirth: c.dateOfBirth || c.player?.dateOfBirth || c.player?.birthDate || undefined
        }));
        accumulatedCards = [...accumulatedCards, ...newCards];
        setCards([...accumulatedCards]);

        if (releaseOverlayTimer) {
          clearTimeout(releaseOverlayTimer);
          setIsLoading(false);
          setSyncMessage(null);
        }

        hasNext = data.pageInfo?.hasNextPage || false;
        cursor = data.pageInfo?.endCursor || null;
      }

      localStorage.setItem('sorare_cards', JSON.stringify(accumulatedCards));
    } catch (err) {
      console.error('Errore durante il download:', err);
      if (!silent) {
        setSyncMessage('? Errore sincronizzazione carte');
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    } finally {
      if (releaseOverlayTimer) clearTimeout(releaseOverlayTimer);
      setIsLoading(false);
      setSyncMessage(null);
      setIsBackgroundSyncing(false);
    }
  };

  const handleManualSync = () => {
    if (isBackgroundSyncing) return;
    const activeToken = token || localStorage.getItem('sorare_token') || localStorage.getItem('sorare_auth_token') || '';
    if (!activeToken) {
      setErrorMessage('Token di sessione non trovato: effettua nuovamente l\'accesso con Sorare per sincronizzare le carte.');
      return;
    }
    if (!token) setToken(activeToken);
    syncAllCardsInBackground(activeToken, false);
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
        currentLang={currentLang}
      />

      <main className={`flex-1 min-w-0 px-6 sm:px-10 pt-8 max-w-[1440px] mx-auto block ${activeTab === 'HOME' ? 'overflow-y-auto pb-8' : 'overflow-y-auto custom-scrollbar pb-16'}`}>
        {activeTab !== 'HOME' && (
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
            />
          </div>
        )}
        {globalSyncSuccess && (
          <div className="fixed bottom-5 right-5 bg-emerald-950/90 border border-emerald-500/60 px-5 py-2.5 rounded-2xl shadow-[0_0_16px_rgba(16,185,129,0.35)] flex items-center space-x-2.5 z-50 animate-bounce">
            <CheckCircle2 className="h-5 w-5 text-emerald-400" />
            <span className="text-xs font-black text-emerald-200 tracking-wide">{globalT('syncComplete') || 'Sincronizzazione completata'}</span>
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
              <p className="text-xs text-zinc-400">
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
                className="w-full bg-white hover:bg-zinc-200 text-black font-black py-3.5 px-6 rounded-xl uppercase text-xs tracking-wider transition-all cursor-pointer shadow-lg disabled:opacity-50"
              >
                {isLoading ? (translations[currentLang]?.processing || 'Reindirizzamento in corso...') : 'Accedi con Sorare'}
              </button>

              <p className="text-[11px] text-zinc-500">
                Verrai reindirizzato su Sorare per autorizzare l'accesso.
              </p>
            </div>
          </div>
        ) : (
            <div key={activeTab} className="vg-screen-enter vg-scan-wipe min-h-0 w-full">
            {activeTab === 'HOME' && (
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

              const isCardInSeason = (c: any): boolean => {
                if (c?.inSeason === true || c?.isInSeason === true) return true;
                const statusText = [
                  c?.seasonStatus,
                  c?.seasonLabel
                ]
                  .filter(Boolean)
                  .join(' ')
                  .trim()
                  .toLowerCase();
                return statusText === 'in-season' || statusText === 'in season' || statusText === 'in_season';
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
                const badgeType = String(
                  card?.xBadgeType ||
                  card?.player?.xBadgeType ||
                  ''
                ).toLowerCase();
                if (badgeType === 'red' || badgeType === 'blue') {
                  return true;
                }

                const pStatus = String(
                  card?.playingStatus ||
                  card?.player?.playingStatus ||
                  ''
                ).toUpperCase();
                if (pStatus === 'RETIRED') {
                  return true;
                }

                const activeClub = card?.player?.activeClub;
                if (activeClub?.domesticLeague?.licensed === false) {
                  return true;
                }

                const hasActiveClubObj = Boolean(
                  activeClub && String(activeClub.slug || activeClub.name || '').trim()
                );
                const teamName = String(
                  card?.team ||
                  card?.clubName ||
                  activeClub?.name ||
                  ''
                )
                  .trim()
                  .toLowerCase();

                if (!hasActiveClubObj && (!teamName || teamName === 'squadra' || teamName === 'svincolato' || teamName === 'free agent')) {
                  return true;
                }

                return false;
              };
              const filteredProCards = proCards.filter((card: any) => {
                const matchesSearch = 
                  (card.name || '').toLowerCase().includes(playerSearchQuery.toLowerCase()) ||
                  (card.team || '').toLowerCase().includes(playerSearchQuery.toLowerCase());
                
                if (!matchesSearch) return false;
                if (inSeasonOnly && !isCardInSeason(card)) return false;
                if (hideListedCards && !isCardOnSale(card)) return false;
                if (onlyNotInLineup && isCardInActiveLineup(card)) return false;
                if (clubOnlyWithX && !hasClubXBadge(card)) return false;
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
                          {translations[currentLang]?.galleryTab || 'Galleria'}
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
                        <div className="flex items-center space-x-2 bg-[#16161a] border border-[#2a2a32] px-3 py-1.5 rounded-xl">
                          <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wide">{translations[currentLang]?.sortBy || 'Ordina per'}:</span>
                          <select
                            value={clubSortBy}
                            onChange={(e) => setClubSortBy(e.target.value)}
                            className="bg-[#0e0e12] text-white text-xs font-bold border border-[#282834] rounded-lg px-3 py-1.5 focus:outline-none focus:border-amber-500 transition-colors cursor-pointer"
                          >
                            <option value="novita">Novità</option>
                            <option value="punteggio_max">Punteggio Medio Massimo (L10)</option>
                            <option value="prezzo_max">Prezzo Massimo</option>
                            <option value="prezzo_min">Prezzo Minimo</option>
                            <option value="nome">Nome Giocatore (A-Z)</option>
                            <option value="sealing">Valore Sealing</option>
                          </select>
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
                            <span>{galleryOpenGroups.CARTA ? '▾' : '▸'}</span>
                          </div>
                          {galleryOpenGroups.CARTA && (
                            <div onClick={(e) => e.stopPropagation()} className="mt-2.5 space-y-2 text-xs cursor-default">
                              <input type="text" list="gallery-league-list" value={galleryFilters.league} onChange={(e) => setGalleryFilterVal('league', e.target.value)} placeholder="League & Competizione" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
                              <datalist id="gallery-league-list">
                                {Array.from(new Set((cards || []).map((c: any) => c?.competition || c?.league || c?.so5League?.displayName).filter(Boolean))).slice(0, 100).map((item: any) => (
                                  <option key={String(item)} value={String(item)} />
                                ))}
                              </datalist>
                              <select value={galleryFilters.position} onChange={(e) => setGalleryFilterVal('position', e.target.value)} className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white outline-none focus:border-amber-500">
                                <option value="">Posizione (Tutte)</option>
                                <option value="Goalkeeper">Portiere (GK)</option>
                                <option value="Defender">Difensore (DEF)</option>
                                <option value="Midfielder">Centrocampista (MID)</option>
                                <option value="Forward">Attaccante (FWD)</option>
                              </select>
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
                            <span>{galleryOpenGroups.INFO_PARTITA ? '▾' : '▸'}</span>
                          </div>
                          {galleryOpenGroups.INFO_PARTITA && (
                            <div onClick={(e) => e.stopPropagation()} className="mt-2.5 space-y-2 text-xs cursor-default">
                              <input type="text" list="gallery-gw-list" value={galleryFilters.currentGw} onChange={(e) => setGalleryFilterVal('currentGw', e.target.value)} placeholder="Gameweek in corso" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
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
                            <span>{galleryOpenGroups.GIOCATORE ? '▾' : '▸'}</span>
                          </div>
                          {galleryOpenGroups.GIOCATORE && (
                            <div onClick={(e) => e.stopPropagation()} className="mt-2.5 space-y-2 text-xs cursor-default">
                              <input type="number" value={galleryFilters.age} onChange={(e) => setGalleryFilterVal('age', e.target.value)} placeholder="Età" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
                              <input type="text" list="gallery-nat-list" value={galleryFilters.nationality} onChange={(e) => setGalleryFilterVal('nationality', e.target.value)} placeholder="Nazionalità" className="w-full bg-[#18181f] border border-[#2c2c38] rounded-lg px-2.5 py-1.5 text-white placeholder:text-zinc-500 outline-none focus:border-amber-500" />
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
                            <span>{galleryOpenGroups.COLLEZIONABILI ? '▾' : '▸'}</span>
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
                              ? 'bg-amber-500 text-black border-amber-400 shadow' 
                              : 'bg-[#0e0e12] text-zinc-300 border-[#282834] hover:border-zinc-500'
                          }`}
                        >
                          {inSeasonOnly ? 'In-Season (Attivo)' : translations[currentLang]?.allSeasons || 'Tutte le stagioni'}
                        </button>
                        

                        <button
                          type="button"
                          onClick={() => setHideListedCards(!hideListedCards)}
                          className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase transition-all cursor-pointer border ${
                            hideListedCards 
                              ? 'bg-indigo-600 text-white border-indigo-500 shadow' 
                              : 'bg-[#0e0e12] text-zinc-300 border-[#282834] hover:border-zinc-500'
                          }`}
                        >
                          {hideListedCards ? 'Solo In Vendita (Attivo)' : translations[currentLang]?.showOnSale || 'Mostra In Vendita'}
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
                          {onlyNotInLineup ? 'Solo Non In Lineup' : translations[currentLang]?.allFormationsFilter || 'Tutte (Formazioni)'}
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
                          Carte con la X
                        </button>

                        <button
                          type="button"
                          onClick={() => setClubOnlyDuplicates(!clubOnlyDuplicates)}
                          className={`px-3.5 py-2 rounded-lg text-xs font-bold uppercase transition-all cursor-pointer border ${
                            clubOnlyDuplicates
                              ? 'bg-amber-500 text-black border-amber-400 shadow'
                              : 'bg-[#0e0e12] text-zinc-300 border-[#282834] hover:border-zinc-500'
                          }`}
                        >
                          Doppioni
                        </button>
                        <button type="button" onClick={resetGalleryFilters} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#18181f] border border-[#2c2c38] text-zinc-300 hover:text-white cursor-pointer ml-auto whitespace-nowrap shrink-0">
                          Reset parametri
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
                                <img src={card.pictureUrl} alt={card.name} className="w-full h-full object-contain" />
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
                                  <span className="text-zinc-500 font-bold leading-none">—</span>
                                  {Number(card.priceEur || 0) > 0 && (
                                    <span className="truncate font-semibold text-white">
                                      {Number(card.priceEth || (Number(card.priceEur) / 2800)).toFixed(4).replace('.', ',')} ETH{' '}
                                      <span className="text-zinc-400 font-normal">
                                        {Number(card.priceEur).toFixed(2).replace('.', ',')} €
                                      </span>
                                    </span>
                                  )}
                                </div>
                                <p className="text-[10px] text-zinc-400 truncate px-0.5">
                                  {card.cardSubtitle || (card.inSeason ? 'In-Season' : 'Galleria')}
                                </p>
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
                                : 'Carte con il miglior rapporto tra qualitÃ  (media punteggi + raritÂ·) ed XP necessari.'}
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
                              QualitÂ· / XP necessari
                            </button>
                          </div>
                        </div>
                        {activeList.length === 0 ? (
                          <div className="bg-[#16161a] border border-[#2a2a32] p-12 rounded-2xl text-center text-xs text-zinc-400">
                            Nessuna carta Pro disponibile per l'analisi allenamento.
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                            {activeList.map(({ card, level, xpRemaining, progressPct, qualityScore, qualityPer100Xp }, idx) => {
                              const imgSrc = card.imageUrl || card.pictureUrl || '';
                              return (
                                <div key={card.id || idx} className="bg-[#16161a] border border-[#2a2a32] hover:border-amber-500/40 rounded-2xl p-4 flex gap-3.5 items-center transition-all shadow-md">
                                  <div className="w-14 h-20 rounded-xl bg-[#0e0e12] border border-[#282834] overflow-hidden shrink-0 flex items-center justify-center">
                                    {imgSrc ? (
                                      <img src={imgSrc} alt={card.name} className="w-full h-full object-cover" loading="lazy" />
                                    ) : (
                                      <span className="text-[10px] font-black text-zinc-500 uppercase">{card.rarity || 'PRO'}</span>
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1 space-y-2">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <div className="text-sm font-bold text-white truncate">{card.name}</div>
                                        <div className="text-[11px] text-zinc-400 truncate">{card.team} € {card.position} € {card.rarity}</div>
                                      </div>
                                      <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/30 text-[10px] font-black text-amber-300 shrink-0">
                                        Lv.{level}
                                      </span>
                                    </div>
                                    <div className="space-y-1">
                                      <div className="flex justify-between text-[11px]">
                                        <span className="text-zinc-400">Mancano: <strong className="text-white">{xpRemaining} XP</strong></span>
                                        <span className="text-emerald-300 font-bold">Indice {qualityPer100Xp}</span>
                                      </div>
                                      <div className="w-full h-1.5 rounded-full bg-[#0e0e12] overflow-hidden">
                                        <div className="h-full bg-gradient-to-r from-amber-500 to-emerald-400" style={{ width: `${progressPct}%` }} />
                                      </div>
                                    </div>
                                    <div className="flex items-center justify-between text-[10px] text-zinc-400 pt-0.5">
                                      <span>L10: <strong className="text-zinc-200">{Number(card.l10Average || 0).toFixed(1)}</strong></span>
                                      <span>QualitÂ·: <strong className="text-zinc-200">{qualityScore}</strong></span>
                                      <span>Avanzamento: <strong className="text-amber-300">{progressPct}%</strong></span>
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
                    const byPlayerName = new Map<string, any[]>();
                    const byTeamPos = new Map<string, any[]>();
                    proCards.forEach((card: any) => {
                      const pKey = String(card?.name || '').trim().toLowerCase();
                      if (pKey) {
                        const arr = byPlayerName.get(pKey) || [];
                        arr.push(card);
                        byPlayerName.set(pKey, arr);
                      }
                      const tpKey = `${String(card?.team || '').trim().toLowerCase()}__${String(card?.position || '').trim().toLowerCase()}`;
                      if (tpKey !== '__') {
                        const arr = byTeamPos.get(tpKey) || [];
                        arr.push(card);
                        byTeamPos.set(tpKey, arr);
                      }
                    });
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
                      const pKey = String(c?.name || '').trim().toLowerCase();
                      const samePlayerCards = (pKey ? byPlayerName.get(pKey) : null) || [];
                      const tpKey = `${String(c?.team || '').trim().toLowerCase()}__${String(c?.position || '').trim().toLowerCase()}`;
                      const sameRoleCards = (tpKey !== '__' ? byTeamPos.get(tpKey) : null) || [];
                      const duplicateCount = Math.max(0, samePlayerCards.length - 1);
                      const roleBackupCount = Math.max(0, sameRoleCards.length - 1);
                      const recoverablePoints = c?.sealed
                        ? sealingPoints
                        : duplicateCount > 0
                          ? sealingPoints
                          : roleBackupCount > 0
                            ? Math.round(sealingPoints * 0.75)
                            : 0;
                      const recoveryReason = c?.sealed
                        ? 'GiÂ· sigillata in Cassaforte'
                        : duplicateCount > 0
                          ? `Doppione in rosa (${samePlayerCards.length} copie)`
                          : roleBackupCount > 0
                            ? `Copertura stesso club/ruolo (${sameRoleCards.length} carte)`
                            : 'Unica copia titolare in rosa';
                      return {
                        card: c,
                        sealingPoints,
                        effectiveEur,
                        hasRealPrice: rawPrice > 0,
                        ptsPerEur,
                        recoverablePoints,
                        recoveryReason
                      };
                    });
                    const bestRatioList = [...enrichedVault]
                      .filter((item) => !item.card?.sealed)
                      .sort((a, b) => b.ptsPerEur - a.ptsPerEur);
                    const recoverableList = [...enrichedVault]
                      .filter((item) => item.recoverablePoints > 0)
                      .sort((a, b) => b.recoverablePoints - a.recoverablePoints);
                    const activeVaultList = vaultSubTab === 'BEST_RATIO' ? bestRatioList : recoverableList;
                    const totalRecoverable = recoverableList.reduce((acc, item) => acc + item.recoverablePoints, 0);
                    return (
                      <div className="space-y-5">
                        <div className="bg-[#16161a] border border-[#2a2a32] p-5 rounded-2xl flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-md">
                          <div>
                            <h3 className="text-lg font-black text-white uppercase tracking-wider">{translations[currentLang]?.safeTitle || 'CASSAFORTE'}</h3>
                            <p className="text-xs text-zinc-400 mt-1">
                              {vaultSubTab === 'BEST_RATIO'
                                ? 'Carte con il miglior rendimento in punti sealing per ogni euro di valore.'
                                : `Punti sealing recuperabili da carte giÃ  sigillate o doppioni/coperture in rosa (Totale: ${totalRecoverable} pt).`}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => { if (audioActive) sounds.playClick(); setVaultSubTab('BEST_RATIO'); }}
                              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${vaultSubTab === 'BEST_RATIO' ? 'bg-amber-500/20 text-amber-300 border-amber-400/50' : 'bg-[#0e0e12] text-zinc-400 border-[#282834] hover:text-white'}`}
                            >
                              Miglior rapporto punti sealing/euro
                            </button>
                            <button
                              type="button"
                              onClick={() => { if (audioActive) sounds.playClick(); setVaultSubTab('RECOVERABLE_POINTS'); }}
                              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${vaultSubTab === 'RECOVERABLE_POINTS' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50' : 'bg-[#0e0e12] text-zinc-400 border-[#282834] hover:text-white'}`}
                            >
                              Punti sealing recuperabili con la stessa carta
                            </button>
                          </div>
                        </div>
                        {activeVaultList.length === 0 ? (
                          <div className="bg-[#16161a] border border-[#2a2a32] p-12 rounded-2xl text-center text-xs text-zinc-400">
                            {vaultSubTab === 'BEST_RATIO'
                              ? 'Nessuna carta Pro disponibile per il calcolo punti sealing/euro.'
                              : 'Nessun punto sealing recuperabile rilevato su doppioni o carte giÃ  sigillate.'}
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                            {activeVaultList.map(({ card, sealingPoints, effectiveEur, hasRealPrice, ptsPerEur, recoverablePoints, recoveryReason }, idx) => {
                              const imgSrc = card.imageUrl || card.pictureUrl || '';
                              return (
                                <div key={card.id || idx} className="bg-[#16161a] border border-[#2a2a32] hover:border-amber-500/40 rounded-2xl p-4 flex gap-3.5 items-center transition-all shadow-md">
                                  <div className="w-14 h-20 rounded-xl bg-[#0e0e12] border border-[#282834] overflow-hidden shrink-0 flex items-center justify-center">
                                    {imgSrc ? (
                                      <img src={imgSrc} alt={card.name} className="w-full h-full object-cover" loading="lazy" />
                                    ) : (
                                      <span className="text-[10px] font-black text-zinc-500 uppercase">{card.rarity || 'PRO'}</span>
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1 space-y-2">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <div className="text-sm font-bold text-white truncate">{card.name}</div>
                                        <div className="text-[11px] text-zinc-400 truncate">{card.team} € {card.position} € {card.rarity}</div>
                                      </div>
                                      <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/30 text-[10px] font-black text-amber-300 shrink-0">
                                        {sealingPoints} pt
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between text-[11px] bg-[#0e0e12] border border-[#252530] rounded-lg px-2.5 py-1.5">
                                      <span className="text-zinc-400">
                                        {vaultSubTab === 'BEST_RATIO' ? 'Rapporto:' : 'Recuperabili:'}
                                      </span>
                                      <strong className="text-emerald-300">
                                        {vaultSubTab === 'BEST_RATIO' ? `${ptsPerEur} pt/Â·` : `+${recoverablePoints} pt`}
                                      </strong>
                                    </div>
                                    <div className="flex items-center justify-between text-[10px] text-zinc-400 pt-0.5">
                                      <span>
                                        Valore: <strong className="text-zinc-200">€{effectiveEur.toFixed(2)}{hasRealPrice ? '' : ' (stima)'}</strong>
                                      </span>
                                      <span className="truncate max-w-[165px] text-right text-zinc-300">{recoveryReason}</span>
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
              />
            )}
            {activeTab === 'CALENDAR' && (
              <div className="space-y-6 max-w-7xl mx-auto w-full">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-[#16161a] border border-[#2a2a32] p-6 rounded-2xl shadow-md">
                  <div>
                    <h2 className="text-2xl font-bold text-white">{translations[currentLang]?.calendarTitle || 'Calendario Partite'}</h2>
                    <p className="text-xs text-zinc-400 mt-1">{translations[currentLang]?.calendarSubtitle || 'Pianificazione delle Game Week, match-up e condizioni meteo.'}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {calGameWeeks.map((gw: any) => {
                      const isSelected = selectedCalGw?.id === gw.id;
                      return (
                        <button
                          key={gw.id}
                          type="button"
                          onClick={() => setSelectedCalGw(gw)}
                          className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all ${
                            isSelected
                              ? 'bg-emerald-500/15 border-emerald-400 text-emerald-300'
                              : 'bg-[#0e0e12] border-[#2a2a32] text-zinc-400 hover:text-white'
                          }`}
                        >
                          {gw.name}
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
                        {selectedCalGw ? `${selectedCalGw.name} Â· ${(selectedCalGw.fixtures || []).length} incontri in programma` : 'Nessuna Game Week selezionata'}
                      </p>
                    </div>
                  </div>

                  {(selectedCalGw?.fixtures || []).length === 0 ? (
                    <div className="rounded-xl border border-[#2a2a32] bg-[#0e0e12] p-6 text-center text-xs text-zinc-400">
                      Nessun match-up disponibile per questa Game Week.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {(selectedCalGw.fixtures || []).map((fx: any) => {
                        const teamCards = (cards || []).filter((c: any) => {
                          const club = String(c?.club || c?.team || '').toLowerCase();
                          return club === String(fx.homeTeam || '').toLowerCase() || club === String(fx.awayTeam || '').toLowerCase();
                        });
                        return (
                          <div key={fx.id} className="rounded-xl border border-[#2a2a32] bg-[#0e0e12] p-4 space-y-3">
                            <div className="flex items-center justify-between text-[11px] text-zinc-400 font-mono">
                              <span className="px-2 py-0.5 rounded-md bg-[#16161a] border border-[#2a2a32] text-zinc-200">{fx.competition || 'Match'}</span>
                              <span>{fx.date ? new Date(fx.date).toLocaleString('it-IT', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Orario TBD'}</span>
                            </div>
                            <div className="flex items-center justify-between gap-2 text-base font-bold text-white">
                              <span className="truncate">{fx.homeTeam}</span>
                              <span className="text-xs font-mono text-zinc-500">VS</span>
                              <span className="truncate text-right">{fx.awayTeam}</span>
                            </div>
                            <div className="text-[11px] text-zinc-400 border-t border-[#2a2a32] pt-2">
                              Carte coinvolte in rosa: <strong className="text-white">{teamCards.length}</strong>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Sezione Meteo */}
                <section className="space-y-3 bg-[#16161a] border border-[#2a2a32] p-6 rounded-2xl shadow-lg">
                  <div className="border-b border-[#2a2a32] pb-3">
                    <h3 className="text-lg font-bold text-white">Meteo</h3>
                    <p className="text-xs text-zinc-400">Condizioni previste per gli stadi della Game Week selezionata.</p>
                  </div>

                  {(selectedCalGw?.fixtures || []).length === 0 ? (
                    <div className="rounded-xl border border-[#2a2a32] bg-[#0e0e12] p-6 text-center text-xs text-zinc-400">
                      Nessun dato meteo disponibile per questa Game Week.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {(selectedCalGw.fixtures || []).map((fx: any, idx: number) => {
                        const presets = [
                          { condition: 'Sereno', temp: '16Â°C', wind: '11 km/h', rain: '10%' },
                          { condition: 'Nuvoloso', temp: '13Â°C', wind: '16 km/h', rain: '25%' },
                          { condition: 'Pioggia leggera', temp: '11Â°C', wind: '22 km/h', rain: '70%' },
                          { condition: 'Poco nuvoloso', temp: '15Â°C', wind: '14 km/h', rain: '15%' },
                        ];
                        const w = presets[idx % presets.length];
                        const venue = fx.venue || fx.city || fx.stadium || `${fx.homeTeam} Stadium`;
                        return (
                          <div key={`meteo-${fx.id}`} className="rounded-xl border border-[#2a2a32] bg-[#0e0e12] p-4 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-bold text-white truncate">{fx.homeTeam} vs {fx.awayTeam}</span>
                              <span className="px-2 py-0.5 rounded-md bg-[#16161a] border border-[#2a2a32] font-mono text-xs text-amber-300">{w.temp}</span>
                            </div>
                            <div className="text-xs text-zinc-400">
                              {venue} € <strong className="text-zinc-200">{w.condition}</strong>
                            </div>
                            <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400 border-t border-[#2a2a32] pt-2">
                              <span>Pioggia: {w.rain}</span>
                              <span>Vento: {w.wind}</span>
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
    </div>
  );
}












