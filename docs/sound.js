// Soundeffekte: Holz und Marimba wie bei einem Metronom, live erzeugt, ohne Audiodateien.
// Wichtig: Der Modus "ambient" mischt die Töne unter laufende Musik, statt sie anzuhalten. Kann ein iPhone das nicht, bleibt Takt stumm.
const LEVELS = { Aus: 0, Leise: 0.35, Normal: 0.9 };
export const levels = Object.keys(LEVELS);
export const level = () => (localStorage.getItem('sound') in LEVELS ? localStorage.getItem('sound') : 'Normal');
export const setLevel = (l) => { localStorage.setItem('sound', l); if (!LEVELS[l]) close(); };

const iOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const supported = 'AudioContext' in window && (!iOS || 'audioSession' in navigator);
let ctx = null;

function open() {
  if (!supported || !LEVELS[level()] || document.visibilityState !== 'visible') return null;
  if (ctx?.state === 'closed') ctx = null;
  if (!ctx) {
    try { if ('audioSession' in navigator) navigator.audioSession.type = 'ambient'; } catch { return null; }
    if (iOS && navigator.audioSession.type !== 'ambient') return null;
    ctx = new AudioContext();
  }
  return ctx;
}
/** Im Hintergrund freigeben: iPhones lassen alte Tonkanäle nach der Rückkehr sonst manchmal stumm. */
export function close() { cancelCue(); ctx?.close().catch(() => {}); ctx = null; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') close(); });

/* ---------- Klänge ---------- */
function partial(c, out, freq, at, length, gain, type = 'sine') {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  o.connect(g).connect(out); o.start(at); o.stop(at + length + 0.02);
}
const marimba = (c, out, freq, at, gain = 0.3, length = 0.5) => {
  partial(c, out, freq, at, length, gain); partial(c, out, freq * 3.93, at, length * 0.22, gain * 0.28); partial(c, out, freq * 9.2, at, 0.04, gain * 0.1);
};
const wood = (c, out, freq, at, gain = 0.32) => { partial(c, out, freq, at, 0.07, gain); partial(c, out, freq * 2.42, at, 0.035, gain * 0.5); };
const SCALE = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5]; // Pentatonik ab G, steigt mit jedem Satz

export const SOUNDS = {
  tap: (c, o, t) => wood(c, o, 900, t, 0.16),
  set: (c, o, t, n = 0) => { const i = Math.min(n, 5); wood(c, o, 1100, t, 0.16); marimba(c, o, SCALE[i], t, 0.26); marimba(c, o, SCALE[i + 2], t + 0.08, 0.3); },
  undo: (c, o, t) => { marimba(c, o, 440, t, 0.2, 0.3); marimba(c, o, 330, t + 0.08, 0.2, 0.3); },
  exercise: (c, o, t) => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => marimba(c, o, f, t + i * 0.085, 0.27, 0.7)),
  record: (c, o, t) => [659.25, 783.99, 1046.5, 1318.5, 1568].forEach((f, i) => marimba(c, o, f, t + i * 0.075, 0.24, 0.9)),
  start: (c, o, t) => { wood(c, o, 1000, t); wood(c, o, 1000, t + 0.16); marimba(c, o, 523.25, t + 0.32, 0.28, 0.6); marimba(c, o, 783.99, t + 0.32, 0.22, 0.6); },
  finish: (c, o, t) => {
    [392, 523.25, 659.25, 783.99].forEach((f, i) => marimba(c, o, f, t + i * 0.13, 0.26, 0.6));
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => marimba(c, o, f, t + 0.58, 0.17, 1.4));
  },
  save: (c, o, t) => { marimba(c, o, 587.33, t, 0.22, 0.35); marimba(c, o, 880, t + 0.09, 0.24, 0.45); },
  nope: (c, o, t) => { wood(c, o, 300, t, 0.3); wood(c, o, 260, t + 0.11, 0.3); },
  beat: (c, o, t) => wood(c, o, 1150, t, 0.34),
  go: (c, o, t) => [0, 0.2].forEach((d) => { marimba(c, o, 783.99, t + d, 0.26, 0.8); marimba(c, o, 1174.66, t + d, 0.2, 0.8); }),
};
function output(c, volume = LEVELS[level()]) {
  const g = c.createGain(); g.gain.value = volume;
  const limit = c.createDynamicsCompressor();
  g.connect(limit).connect(c.destination);
  return g;
}

export function play(name, arg) {
  const c = open();
  if (!c) return;
  const now = () => SOUNDS[name](c, output(c), c.currentTime + 0.01, arg);
  if (c.state === 'running') return now();
  const asked = performance.now();
  // Kommt die Freigabe erst spät, lieber still bleiben als nachklingen.
  c.resume().then(() => { if (c === ctx && performance.now() - asked < 400) now(); }).catch(() => {});
}

/* ---------- Ende der Pause: 3, 2, 1, los ---------- */
let cue = null;
export function cancelCue() { cue?.out?.disconnect(); cue = null; }
/** Wird laufend aufgerufen und plant die Schläge einmal genau auf der Tonuhr ein. */
export function countdown(endsAt) {
  const left = endsAt ? (endsAt - Date.now()) / 1000 : 0;
  if (cue && cue.endsAt !== endsAt) cancelCue();
  if (cue || left <= 0.2 || left > 3.6) return;
  const c = open();
  if (!c) return;
  if (c.state !== 'running') { c.resume().catch(() => {}); return; }
  cue = { endsAt, out: output(c) };
  for (const s of [3, 2, 1]) if (left - s > 0) SOUNDS.beat(c, cue.out, c.currentTime + left - s);
  SOUNDS.go(c, cue.out, c.currentTime + left);
}
/** Spielt einen Klang in eine Datei statt in den Lautsprecher, nur für den Test. */
export async function render(name, arg) {
  const c = new OfflineAudioContext(1, 44100 * 3, 44100);
  SOUNDS[name](c, output(c, LEVELS.Normal), 0.01, arg);
  return (await c.startRendering()).getChannelData(0);
}
