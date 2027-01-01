const LOGIN_KEY = "sp_play_login_sound";
const LOGIN_AUDIO_URL = "/sounds/login-chime.mp3";
const FALLBACK_DURATION_MS = 2200;
const MAX_DURATION_MS = 15000;
const STYLE_ID = "sp-home-login-fade-style";

function duckBackgroundAudio(durationMs) {
  const restored = [];
  try {
    const els = Array.from(document.querySelectorAll("audio"));
    for (const el of els) {
      if (el.dataset.loginChimeEl === "1") continue;
      if (!el.paused && el.volume > 0.08) {
        const prev = el.volume;
        el.volume = Math.max(0.08, prev * 0.35);
        restored.push({ el, prev });
      }
    }
  } catch {}

  if (restored.length > 0) {
    window.setTimeout(() => {
      for (const item of restored) {
        try {
          item.el.volume = item.prev;
        } catch {}
      }
    }, durationMs);
  }
}

function ensureFadeStyle() {
  try {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent =
      "@keyframes spHomeSoftFade{" +
        "0%{opacity:1;transform:scale(1.035)}" +
        "55%{opacity:.72;transform:scale(1.012)}" +
        "100%{opacity:0;transform:scale(1)}" +
      "}" +
      "@media (prefers-reduced-motion:reduce){[data-sp-login-fade=\"1\"]{animation:none!important;opacity:0!important}}";
    document.head.appendChild(style);
  } catch {}
}

function triggerHomeLoginFade(durationMs) {
  try {
    if (typeof document === "undefined" || !document.body) return null;
    ensureFadeStyle();

    const prev = document.querySelector('[data-sp-login-fade="1"]');
    if (prev) prev.remove();

    const ms = Number.isFinite(durationMs) && durationMs > 200 ? durationMs : FALLBACK_DURATION_MS;
    const overlay = document.createElement("div");
    overlay.setAttribute("data-sp-login-fade", "1");
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.position = "fixed";
    overlay.style.inset = "0";
    overlay.style.zIndex = "60";
    overlay.style.pointerEvents = "none";
    overlay.style.willChange = "opacity, transform";
    overlay.style.background =
      "radial-gradient(circle at 50% 22%, rgba(255, 0, 60, 0.14), rgba(8, 8, 12, 0.96) 72%)";
    overlay.style.animation = `spHomeSoftFade ${ms}ms cubic-bezier(0.16, 1, 0.3, 1) forwards`;

    document.body.appendChild(overlay);
    const timer = window.setTimeout(() => {
      try {
        overlay.remove();
      } catch {}
    }, ms + 120);

    return () => {
      window.clearTimeout(timer);
      try {
        overlay.remove();
      } catch {}
    };
  } catch {
    return null;
  }
}

function resolveAudioDurationMs(audio) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ms) => {
      if (settled) return;
      settled = true;
      const safe = Number.isFinite(ms) && ms > 200 ? ms : FALLBACK_DURATION_MS;
      resolve(Math.min(MAX_DURATION_MS, Math.round(safe)));
    };

    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      finish(audio.duration * 1000);
      return;
    }

    const onLoaded = () => {
      cleanup();
      finish(audio.duration * 1000);
    };
    const onError = () => {
      cleanup();
      finish(FALLBACK_DURATION_MS);
    };
    const cleanup = () => {
      audio.removeEventListener("loadedmetadata", onLoaded);
      audio.removeEventListener("durationchange", onLoaded);
      audio.removeEventListener("error", onError);
    };

    audio.addEventListener("loadedmetadata", onLoaded, { once: true });
    audio.addEventListener("durationchange", onLoaded, { once: true });
    audio.addEventListener("error", onError, { once: true });
    window.setTimeout(() => {
      cleanup();
      finish(audio.duration * 1000);
    }, 1200);
  });
}

export function markLoginSoundPending() {
  try {
    window.sessionStorage.setItem(LOGIN_KEY, "1");
  } catch {}
}

export async function playHomeLoginChimeOnce() {
  try {
    if (window.sessionStorage.getItem(LOGIN_KEY) !== "1") {
      return { played: false, durationMs: 0 };
    }
    window.sessionStorage.removeItem(LOGIN_KEY);

    const audio = new Audio(LOGIN_AUDIO_URL);
    audio.preload = "auto";
    audio.dataset.loginChimeEl = "1";
    audio.volume = 0.35;

    const durationMs = await resolveAudioDurationMs(audio);
    duckBackgroundAudio(durationMs + 300);

    let fadeStarted = false;
    let cleanupFade = null;
    const startFade = () => {
      if (fadeStarted) return;
      fadeStarted = true;
      cleanupFade = triggerHomeLoginFade(durationMs);
    };

    audio.addEventListener("playing", startFade, { once: true });
    audio.addEventListener("ended", () => {
      if (cleanupFade) cleanupFade();
    }, { once: true });

    await audio.play().catch(() => {
      startFade();
    });

    // Fallback se il browser non emette 'playing' anche se l'audio è partito
    window.setTimeout(() => {
      if (!fadeStarted) startFade();
    }, 180);

    return { played: true, durationMs };
  } catch {
    return { played: false, durationMs: 0 };
  }
}

export function playLogoutChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    duckBackgroundAudio(950);
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + i * 0.09;
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.36);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 950);
  } catch {}
}
