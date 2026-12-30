// Lokaler Speicher mit Abgleich: Jede Änderung landet zuerst auf dem iPhone (IndexedDB)
// und wartet dort in der Ausgangsliste, bis Supabase sie bestätigt hat.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { detectSessionInUrl: false },
  // keepalive: Kleine Anfragen laufen weiter, wenn die App sofort geschlossen wird. Safari erlaubt das nur bis 64 KB.
  global: { fetch: (url, o) => fetch(url, { ...o, keepalive: !(o?.body?.length > 20000) }) },
});
const SESSION_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
// Bewusst ohne Server: Offline und mit abgelaufenem Token muss die App trotzdem starten.
export const hasSession = () => !!localStorage.getItem(SESSION_KEY);

// Reihenfolge wichtig: Zeilen, auf die andere verweisen, zuerst. Die Werte sind die Vorgaben neuer Zeilen.
const TABLES = {
  gyms: { name: '', sort: 0 },
  exercises: { name: '', kind: 'frei', step: 2.5, note: null },
  devices: { exercise_id: null, gym_id: null, name: '', step: null, note: null },
  templates: { name: '', weekday: null, sort: 0 },
  template_items: { template_id: null, exercise_id: null, alt_ids: [], sort: 0, sets: 3, rep_min: 8, rep_max: 12, rest_s: 120, note: null },
  schedule_changes: { template_id: null, week: null, date: null },
  workouts: { template_id: null, gym_id: null, name: '', started_at: null, ended_at: null },
  sets: { workout_id: null, exercise_id: null, device_id: null, ex_index: 0, set_index: 0, kg: 0, reps: 0, rep_min: null, rep_max: null, done_at: null },
  body_weights: { date: null, kg: 0 },
  runs: { date: null, km: 0, seconds: 0, pulse: null, note: null },
  notes: { text: '', author: 'malte', workout_id: null },
};
const names = Object.keys(TABLES);
const data = Object.fromEntries(names.map((t) => [t, new Map()]));
const outbox = new Map(); // "tabelle/id" -> laufende Nummer der letzten Änderung
let seq = Date.now();
let idb;

const done = (tx) => new Promise((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error); });
const result = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });

export async function open() {
  const req = indexedDB.open('takt', 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('rows');   // Schlüssel "tabelle/id"
    req.result.createObjectStore('outbox');
    req.result.createObjectStore('meta');
  };
  idb = await result(req);
  const tx = idb.transaction(['rows', 'outbox']);
  const [keys, rows, okeys, ovals] = await Promise.all([
    result(tx.objectStore('rows').getAllKeys()), result(tx.objectStore('rows').getAll()),
    result(tx.objectStore('outbox').getAllKeys()), result(tx.objectStore('outbox').getAll()),
  ]);
  keys.forEach((k, i) => data[k.split('/')[0]]?.set(rows[i].id, rows[i]));
  okeys.forEach((k, i) => outbox.set(k, ovals[i]));
}

export const all = (t) => [...data[t].values()].filter((r) => !r.deleted);
export const get = (t, id) => data[t].get(id);
export const pending = () => outbox.size;

/** Legt eine Zeile an oder ändert sie. Gibt die ganze Zeile zurück. */
export function put(t, changes) {
  const old = data[t].get(changes.id);
  const row = {
    ...TABLES[t], id: crypto.randomUUID(), created_at: new Date().toISOString(), deleted: false, ...old, ...changes,
  };
  const key = `${t}/${row.id}`;
  data[t].set(row.id, row);
  outbox.set(key, ++seq);
  const tx = idb.transaction(['rows', 'outbox'], 'readwrite');
  tx.objectStore('rows').put(row, key);
  tx.objectStore('outbox').put(seq, key);
  done(tx).catch((e) => { console.error(e); listeners.error?.('Der Speicher auf dem iPhone ist voll oder gesperrt.'); });
  clearTimeout(soon);
  soon = setTimeout(sync, 300);
  return row;
}
export const remove = (t, id) => data[t].has(id) && put(t, { id, deleted: true });

const listeners = {};
export const on = (event, fn) => { listeners[event] = fn; };

let soon, running = null, again = false;
/** Schickt offene Änderungen und holt neue. Immer nur ein Durchlauf zur Zeit. */
export function sync() {
  if (running) { again = true; return running; }
  running = run().then(() => true, (e) => { console.warn('Abgleich fehlgeschlagen', e); return false; })
    .then((ok) => {
      running = null;
      listeners.state?.(ok);
      if (again && ok) { again = false; return sync(); }
      again = false;
      return ok;
    });
  return running;
}

async function run() {
  if (!hasSession()) return;
  for (const t of names) {
    const keys = [...outbox.keys()].filter((k) => k.startsWith(`${t}/`));
    for (let i = 0; i < keys.length; i += 200) {
      const part = keys.slice(i, i + 200).map((k) => [k, outbox.get(k)]);
      const rows = part.map(([k]) => {
        const { user_id, updated_at, ...row } = data[t].get(k.split('/')[1]);
        return row;
      });
      const { error } = await db.from(t).upsert(rows, { defaultToNull: false });
      if (error) throw error;
      const tx = idb.transaction('outbox', 'readwrite');
      for (const [k, n] of part) if (outbox.get(k) === n) { outbox.delete(k); tx.objectStore('outbox').delete(k); }
      await done(tx);
    }
  }
  const since = await result(idb.transaction('meta').objectStore('meta').get('since'));
  const { data: fresh, error } = await db.rpc('pull_changes', since ? { p_since: since } : {});
  if (error) throw error;
  let changed = false;
  const tx = idb.transaction(['rows', 'meta'], 'readwrite');
  for (const t of names) for (const row of fresh[t]) {
    const key = `${t}/${row.id}`;
    if (outbox.has(key) || data[t].get(row.id)?.updated_at === row.updated_at) continue;
    // Eigene, gerade hochgeladene Zeilen kommen nur mit neuem Zeitstempel zurück. Dafür muss nichts neu gezeichnet werden.
    const { updated_at: a, ...now } = row;
    const { updated_at: b, ...before } = data[t].get(row.id) ?? {};
    if (!same(now, before)) changed = true;
    data[t].set(row.id, row);
    tx.objectStore('rows').put(row, key);
  }
  tx.objectStore('meta').put(fresh.now, 'since');
  await done(tx);
  if (changed) listeners.change?.();
}

function same(a, b) {
  return Object.keys(a).every((k) => {
    if (/_at$/.test(k)) return a[k] === b[k] || Date.parse(a[k]) === Date.parse(b[k]);
    return JSON.stringify(a[k]) === JSON.stringify(b[k]);
  });
}

export async function clear() {
  const tx = idb.transaction(['rows', 'outbox', 'meta'], 'readwrite');
  for (const s of ['rows', 'outbox', 'meta']) tx.objectStore(s).clear();
  await done(tx);
  for (const t of names) data[t].clear();
  outbox.clear();
}

export const dump = () => Object.fromEntries(names.map((t) => [t, all(t)]));
