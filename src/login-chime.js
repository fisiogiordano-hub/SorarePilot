const LOGIN_KEY = "sp_play_login_sound";
const LOGIN_AUDIO_URL = "/sounds/login-chime.mp3";

export function markLoginSoundPending() {
  try {
    window.sessionStorage.setItem(LOGIN_KEY, "1");
  } catch {}
}

export async function playHomeLoginChimeOnce() {
  try {
    if (window.sessionStorage.getItem(LOGIN_KEY) !== "1") return;
    window.sessionStorage.removeItem(LOGIN_KEY);

    const audio = new Audio(LOGIN_AUDIO_URL);
    audio.volume = 0.6;
    await audio.play();
  } catch {
    // Fallback silenzioso se il browser blocca l'autoplay dopo redirect OAuth
  }
}

export function playLogoutChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + i * 0.09;
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.1, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.34);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 900);
  } catch {}
}
