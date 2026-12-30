// Pausentimer. Die Endzeit steht im lokalen Speicher, deshalb übersteht er das Schließen der App.
// Die Mitteilung schickt der Server, dafür wird jede Änderung dorthin übertragen.
import { db } from './store.js';

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
let timer = read('timer', null);
let cancels = read('cancels', []);
let syncing = null;
let draw = () => {};
export const onChange = (fn) => { draw = fn; };
export const current = () => timer;
const save = () => { write('timer', timer); draw(); sync(); };

export function start(seconds, label = null) {
  if (timer) drop();
  timer = { id: crypto.randomUUID(), endsAt: Date.now() + seconds * 1000, total: seconds * 1000, label, synced: false };
  save();
}

export function shift(seconds) {
  if (!timer) return;
  const now = Date.now();
  if (timer.endsAt <= now) return start(seconds, timer.label);
  timer.endsAt = Math.max(now, timer.endsAt + seconds * 1000);
  timer.total = Math.max(timer.total, timer.endsAt - now);
  timer.synced = false;
  save();
}

function drop() {
  if (timer.endsAt > Date.now()) { cancels.push(timer.id); write('cancels', cancels); }
  timer = null;
}
export function stop() {
  if (!timer) return;
  drop(); save();
}

export const needsSync = () => (timer && !timer.synced) || cancels.length > 0;

/** Gleicht mit dem Server ab, immer nur eine Anfrage zur Zeit. Bei Fehlern übernimmt der nächste Versuch. */
export function sync() {
  syncing ??= (async () => {
    try {
      while (true) {
        if (timer && !timer.synced) {
          const { id, endsAt, label } = timer;
          const left = Math.round(endsAt - Date.now());
          if (left > 0) {
            const { error } = await db.rpc('start_timer', { p_id: id, p_remaining_ms: left, p_label: label });
            if (error) throw error;
          } else if (!cancels.includes(id)) {
            // Während der Pause verkürzt oder offline abgelaufen: keine späte Mitteilung mehr.
            cancels.push(id); write('cancels', cancels);
          }
          if (timer?.id === id && timer.endsAt === endsAt) { timer.synced = true; write('timer', timer); }
        } else if (cancels.length) {
          const id = cancels[0];
          const { error } = await db.rpc('cancel_timer', { p_id: id });
          if (error) throw error;
          cancels = cancels.filter((c) => c !== id); write('cancels', cancels);
        } else break;
      }
    } catch (e) {
      console.warn('Timer-Abgleich fehlgeschlagen', e);
    }
  })().finally(() => {
    // Erst hier zurücksetzen: Ohne Arbeit endet die Funktion oben sofort, noch vor der Zuweisung an "syncing".
    syncing = null;
    draw();
  });
  return syncing;
}
