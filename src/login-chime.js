const KEY = "sp_play_login_sound";

export function markLoginSoundPending() {
try {
window.sessionStorage.setItem(KEY, "1");
} catch {}
}

export function playHomeLoginChimeOnce() {
try {
if (window.sessionStorage.getItem(KEY) !== "1") return;
window.sessionStorage.removeItem(KEY);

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
