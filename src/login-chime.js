const LOGIN_KEY = "sp_play_login_sound";
const LOGIN_AUDIO_URL = "/sounds/login-chime.mp3";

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

export function markLoginSoundPending() {
  try {
    window.sessionStorage.setItem(LOGIN_KEY, "1");
  } catch {}
}

export async function playHomeLoginChimeOnce() {
  try {
    if (window.sessionStorage.getItem(LOGIN_KEY) !== "1") return;
    window.sessionStorage.removeItem(LOGIN_KEY);

    duckBackgroundAudio(1600);
    const audio = new Audio(LOGIN_AUDIO_URL);
    audio.dataset.loginChimeEl = "1";
    audio.volume = 0.35;
    await audio.play();
  } catch {
    // Fallback silenzioso se il browser blocca l'autoplay dopo redirect OAuth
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
