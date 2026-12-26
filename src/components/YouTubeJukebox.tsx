import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Eye, EyeOff, ListMusic, Minus, Plus, RotateCcw, Trash2, X } from 'lucide-react';

export interface JukeboxTrack { id: string; title: string; videoId: string; }
const STORAGE_TRACKS_KEY = 'sorarepilot.youtube_jukebox.tracks.v1';
const STORAGE_CURRENT_KEY = 'sorarepilot.youtube_jukebox.current_id.v1';
const STORAGE_MINIMIZED_KEY = 'sorarepilot.youtube_jukebox.minimized.v1';
const STORAGE_HIDE_VIDEO_KEY = 'sorarepilot.youtube_jukebox.hide_video.v1';
const DEFAULT_TRACKS: JukeboxTrack[] = [];

interface BoxPos { x: number; y: number; }
interface PillRect { left: number; top: number; }

function extractYouTubeId(input: string): string | null {
  const t = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(t)) return t;
  for (const re of [
    /(?:youtube\.com\/watch\?v=|youtube\.com\/embed\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
  ]) {
    const m = t.match(re);
    if (m?.[1]) return m[1];
  }
  return null;
}

function clampPos(pos: BoxPos): BoxPos {
  if (typeof window === 'undefined') return pos;
  const maxX = Math.max(8, window.innerWidth - 268);
  const maxY = Math.max(8, window.innerHeight - 60);
  return {
    x: Math.min(Math.max(8, pos.x), maxX),
    y: Math.min(Math.max(8, pos.y), maxY),
  };
}

function loadSavedPos(): BoxPos {
  return clampPos({ x: 275, y: 435 });
}

function loadSavedTracks(): JukeboxTrack[] {
  if (typeof window === 'undefined') return DEFAULT_TRACKS;
  try {
    const raw = window.localStorage.getItem(STORAGE_TRACKS_KEY);
    if (!raw) return DEFAULT_TRACKS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_TRACKS;
    return parsed.filter((i): i is JukeboxTrack => i && typeof i.id === 'string' && typeof i.title === 'string' && typeof i.videoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(i.videoId));
  } catch { return DEFAULT_TRACKS; }
}

function loadSavedCurrentId(tracks: JukeboxTrack[]): string {
  if (typeof window === 'undefined') return tracks[0]?.id ?? '';
  try {
    const s = window.localStorage.getItem(STORAGE_CURRENT_KEY);
    return s && tracks.some((t) => t.id === s) ? s : (tracks[0]?.id ?? '');
  } catch { return tracks[0]?.id ?? ''; }
}

function loadSavedMinimized(): boolean {
  if (typeof window === 'undefined') return false;
  try { return window.localStorage.getItem(STORAGE_MINIMIZED_KEY) === '1'; } catch { return false; }
}

function loadSavedHideVideo(): boolean {
  if (typeof window === 'undefined') return false;
  try { return window.localStorage.getItem(STORAGE_HIDE_VIDEO_KEY) === '1'; } catch { return false; }
}

export const YouTubeJukebox: React.FC<{
  open: boolean;
  onClose?: () => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
  visibleOnPage?: boolean;
}> = ({ open, onClose, anchorRef, visibleOnPage = true }) => {
  const [tracks, setTracks] = useState<JukeboxTrack[]>(() => loadSavedTracks());
  const [currentId, setCurrentId] = useState<string>(() => loadSavedCurrentId(tracks));
  const [autoplay, setAutoplay] = useState<boolean>(false);
  const [playNonce, setPlayNonce] = useState<number>(0);
  const [minimized, setMinimized] = useState<boolean>(() => loadSavedMinimized());
  const [hideVideo, setHideVideo] = useState<boolean>(() => loadSavedHideVideo());
  const [pos] = useState<BoxPos>(() => loadSavedPos());
  const [pillRect, setPillRect] = useState<PillRect | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [error, setError] = useState('');

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const prevOpenRef = useRef<boolean>(open);
  const tracksRef = useRef<JukeboxTrack[]>(tracks);
  const currentIndexRef = useRef<number>(0);
  const lastEndedAtRef = useRef<number>(0);
  const lastPillRectRef = useRef<PillRect | null>(null);

  useEffect(() => { try { window.localStorage.setItem(STORAGE_TRACKS_KEY, JSON.stringify(tracks)); } catch {} }, [tracks]);
  useEffect(() => { try { currentId ? window.localStorage.setItem(STORAGE_CURRENT_KEY, currentId) : window.localStorage.removeItem(STORAGE_CURRENT_KEY); } catch {} }, [currentId]);
  useEffect(() => { try { window.localStorage.setItem(STORAGE_MINIMIZED_KEY, minimized ? '1' : '0'); } catch {} }, [minimized]);
  useEffect(() => { try { window.localStorage.setItem(STORAGE_HIDE_VIDEO_KEY, hideVideo ? '1' : '0'); } catch {} }, [hideVideo]);

  const currentIndex = useMemo(() => {
    if (tracks.length === 0) return -1;
    const idx = tracks.findIndex((t) => t.id === currentId);
    return idx >= 0 ? idx : 0;
  }, [tracks, currentId]);
  const currentTrack = currentIndex >= 0 ? tracks[currentIndex] : undefined;

  useEffect(() => {
    tracksRef.current = tracks;
    currentIndexRef.current = currentIndex;
  }, [tracks, currentIndex]);

  const triggerPlayTrack = (id: string) => {
    setCurrentId(id);
    setAutoplay(true);
    setPlayNonce((n) => n + 1);
  };

  const advanceToNextTrack = () => {
    const list = tracksRef.current;
    if (list.length === 0) return;
    const now = Date.now();
    if (now - lastEndedAtRef.current < 1200) return;
    lastEndedAtRef.current = now;
    const idx = currentIndexRef.current >= 0 ? currentIndexRef.current : 0;
    const nextTrack = list[(idx + 1) % list.length];
    if (nextTrack) {
      setCurrentId(nextTrack.id);
      setAutoplay(true);
      setPlayNonce((n) => n + 1);
    }
  };

  const handleSelectPrev = () => {
    if (!tracks.length) return;
    const prevId = tracks[(currentIndex - 1 + tracks.length) % tracks.length].id;
    triggerPlayTrack(prevId);
  };
  const handleSelectNext = () => {
    if (!tracks.length) return;
    const nextId = tracks[(currentIndex + 1) % tracks.length].id;
    triggerPlayTrack(nextId);
  };

  const postPlayerCommand = (func: 'playVideo' | 'pauseVideo') => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
    } catch { /* ignore */ }
  };
  const sendPlayerHandshake = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(JSON.stringify({ event: 'listening', id: 1 }), '*');
      win.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }), '*');
    } catch {}
  };

  useEffect(() => {
    if (!open) {
      postPlayerCommand('pauseVideo');
    } else if (autoplay && currentId) {
      postPlayerCommand('playVideo');
    }
  }, [open, autoplay, currentId]);
  useEffect(() => {
    const updateAnchor = () => {
      const winAnchor = typeof window !== 'undefined' ? (window as any).__sorareJukeboxAnchorEl as HTMLElement | null : null;
      const el = anchorRef?.current ?? winAnchor;
      if (!el) {
        if (lastPillRectRef.current) setPillRect(lastPillRectRef.current);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      const nextRect = {
        left: Math.max(8, r.right - 82),
        top: Math.max(8, r.top + 38),
      };
      lastPillRectRef.current = nextRect;
      setPillRect(nextRect);
    };
    updateAnchor();
    const ro = typeof ResizeObserver !== 'undefined' && anchorRef?.current
      ? new ResizeObserver(updateAnchor)
      : null;
    if (ro && anchorRef?.current) ro.observe(anchorRef.current);
    window.addEventListener('resize', updateAnchor);
    window.addEventListener('scroll', updateAnchor, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateAnchor);
      window.removeEventListener('scroll', updateAnchor, true);
    };
  }, [anchorRef, open, minimized]);

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    if (!wasOpen && open && tracks.length > 0) {
      setAutoplay(true);
      setPlayNonce((n) => n + 1);
    }
  }, [open, tracks.length]);

  useEffect(() => {
    if (!open) return;
    const onMessage = (e: MessageEvent) => {
      if (!e.origin || !e.origin.includes('youtube')) return;
      let payload: any = e.data;
      if (typeof payload === 'string') {
        try { payload = JSON.parse(payload); } catch { return; }
      }
      if (!payload || typeof payload !== 'object') return;
      const isEnded =
        (payload.event === 'onStateChange' && payload.info === 0) ||
        (payload.event === 'infoDelivery' && payload.info?.playerState === 0);
      if (isEnded) {
        advanceToNextTrack();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [open]);


  const handleReset = () => {
    setTracks(DEFAULT_TRACKS); setCurrentId(''); setAutoplay(false); setError('');
    try { window.localStorage.removeItem(STORAGE_TRACKS_KEY); window.localStorage.removeItem(STORAGE_CURRENT_KEY); } catch {}
  };
  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const videoId = extractYouTubeId(urlInput);
    if (!videoId) { setError('Link o ID non valido.'); return; }
    const next: JukeboxTrack = { id: String(Date.now()), title: titleInput.trim() || `Traccia ${videoId}`, videoId };
    setTracks((p) => [next, ...p]);
    triggerPlayTrack(next.id);
    setUrlInput(''); setTitleInput(''); setError('');
  };
  const handleRemove = (id: string) => {
    setTracks((p) => {
      const next = p.filter((t) => t.id !== id);
      if (currentId === id) {
        setCurrentId(next[0]?.id ?? '');
        if (!next.length) setAutoplay(false);
      }
      return next;
    });
  };

  const originParam = typeof window !== 'undefined' ? `&origin=${encodeURIComponent(window.location.origin)}` : '';
  const embedSrc = currentTrack
    ? `https://www.youtube-nocookie.com/embed/${currentTrack.videoId}?rel=0&enablejsapi=1&autoplay=${autoplay ? 1 : 0}${originParam}`
    : '';

  const effectivePillPos: PillRect = pillRect ?? lastPillRectRef.current ?? { left: pos.x + 255 - 78, top: pos.y + 8 };

  return (
    <>
      {open && minimized && visibleOnPage && (
        <button
          type="button"
          onClick={() => setMinimized(false)}
          style={{ left: effectivePillPos.left, top: effectivePillPos.top }}
          className="fixed z-50 inline-flex items-center gap-1 rounded-full bg-[#3a0b34]/95 border border-[#ff1fb8] px-2.5 py-1 text-[10px] font-semibold text-[#ff5ad2] shadow-lg hover:border-[#ff5ad2] select-none cursor-pointer"
          title="Espandi YT Jukebox"
        >
          <ListMusic className="w-3 h-3" />
          <span>YT ({tracks.length})</span>
        </button>
      )}

      <div
        style={{ left: pos.x, top: `calc(${pos.y}px + 3mm)` }}
        className={`fixed z-50 w-[255px] max-w-[calc(100vw-16px)] max-h-[340px] overflow-y-auto rounded-xl bg-[#121217]/95 backdrop-blur border border-[#ff1fb8]/60 p-2 text-zinc-100 shadow-2xl ${(!open || minimized || !visibleOnPage) ? 'hidden opacity-0 pointer-events-none' : ''}`}
        aria-hidden={!open || minimized || !visibleOnPage}
      >
        <div className="flex items-center justify-between mb-1 gap-1">
          <div
            className="flex items-center gap-1 flex-1 min-w-0 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#ff5ad2] select-none cursor-default"
            title="Posizione bloccata"
          >
            <span className="truncate">YT Jukebox</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {currentTrack && (
              <button
                type="button"
                onClick={() => setHideVideo((v) => !v)}
                className="w-6 h-6 inline-flex items-center justify-center rounded-md bg-[#1c1c24] border border-zinc-700/80 text-zinc-200 hover:text-white hover:border-[#ff1fb8]/70 cursor-pointer"
                title={hideVideo ? 'Mostra video' : 'Compatta (nascondi video)'}
              >
                {hideVideo ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={handleReset}
              className="w-6 h-6 inline-flex items-center justify-center rounded-md bg-[#1c1c24] border border-zinc-700/80 text-zinc-200 hover:text-white hover:border-[#ff1fb8]/70 cursor-pointer"
              title="Svuota lista locale"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            {currentTrack && (
              <a
                href={`https://www.youtube.com/watch?v=${currentTrack.videoId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-6 h-6 inline-flex items-center justify-center rounded-md bg-[#1c1c24] border border-zinc-700/80 text-zinc-200 hover:text-white hover:border-[#ff1fb8]/70"
                title="Apri su YouTube"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              type="button"
              onClick={() => setMinimized(true)}
              className="w-6 h-6 inline-flex items-center justify-center rounded-md bg-[#1c1c24] border border-zinc-700/80 text-zinc-200 hover:text-white hover:border-[#ff1fb8]/70 cursor-pointer"
              title="Riduci a icona"
            >
              <Minus className="w-4 h-4" />
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="w-6 h-6 inline-flex items-center justify-center rounded-md bg-[#2a1226] border border-[#ff1fb8]/60 text-[#ff7be0] hover:text-white hover:border-[#ff1fb8] cursor-pointer"
                title="Chiudi"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {currentTrack ? (
          <>
            <div className={`w-full aspect-video rounded-lg overflow-hidden bg-black border border-zinc-800 ${hideVideo ? 'hidden' : ''}`}>
              <iframe
                ref={iframeRef}
                key={`${currentTrack.videoId}-${playNonce}`}
                src={embedSrc}
                title={currentTrack.title}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                onLoad={sendPlayerHandshake}
              />
            </div>
            <div className="mt-1 flex items-center justify-between gap-1 text-[10px]">
              <button type="button" onClick={handleSelectPrev} disabled={tracks.length <= 1} className="inline-flex items-center rounded bg-[#1a1a22] border border-zinc-800 px-1.5 py-0.5 text-zinc-200 hover:border-[#ff1fb8]/60 disabled:opacity-40 cursor-pointer"><ChevronLeft className="w-3 h-3" /></button>
              <span className="truncate text-zinc-400">{currentTrack.title} ({currentIndex + 1}/{tracks.length})</span>
              <button type="button" onClick={handleSelectNext} disabled={tracks.length <= 1} className="inline-flex items-center rounded bg-[#1a1a22] border border-zinc-800 px-1.5 py-0.5 text-zinc-200 hover:border-[#ff1fb8]/60 disabled:opacity-40 cursor-pointer"><ChevronRight className="w-3 h-3" /></button>
            </div>
          </>
        ) : (
          <div className="rounded-lg bg-[#17171d] border border-zinc-800 px-2 py-2 text-center text-[10px] text-zinc-400">Nessun link salvato.</div>
        )}

        <form onSubmit={handleAdd} className="mt-1.5 flex gap-1">
          <input type="text" value={titleInput} onChange={(e) => setTitleInput(e.target.value)} placeholder="Titolo" className="w-20 rounded bg-[#1a1a22] border border-zinc-800 px-1.5 py-1 text-[10px] text-white cursor-text" />
          <input type="text" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} placeholder="Link o ID" className="flex-1 min-w-0 rounded bg-[#1a1a22] border border-zinc-800 px-1.5 py-1 text-[10px] text-white cursor-text" />
          <button type="submit" className="px-1.5 py-1 rounded bg-[#3a0b34] border border-[#ff1fb8] text-[#ff5ad2] cursor-pointer shrink-0"><Plus className="w-3 h-3" /></button>
        </form>
        {error && <p className="mt-0.5 text-[10px] text-rose-400">{error}</p>}

        {tracks.length > 0 && (
          <div className="mt-1.5 max-h-14 overflow-y-auto space-y-0.5">
            {tracks.map((track) => (
              <div key={track.id} className={`flex items-center justify-between rounded px-1.5 py-0.5 text-[10px] ${track.id === currentTrack?.id ? 'bg-[#2a1028] text-white border border-[#ff1fb8]/50' : 'bg-[#17171d] text-zinc-300'}`}>
                <button type="button" onClick={() => triggerPlayTrack(track.id)} className="truncate text-left flex-1 cursor-pointer">{track.title}</button>
                <button type="button" onClick={() => handleRemove(track.id)} className="ml-1 text-zinc-500 hover:text-rose-400 cursor-pointer"><Trash2 className="w-3 h-3" /></button>
              </div>
            ))}
          </div>
        )}
        <p className="mt-1 text-[8px] leading-tight text-zinc-500">Link locali nel browser; diritti e ToS restano all'utente.</p>
      </div>
    </>
  );
};




