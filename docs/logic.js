// Reine Rechenregeln: Datum, Wochenplan, "Vorher" und Steigerung.
import { all, get } from './store.js';

/* ---------- Zahlen und Datum ---------- */
export const num = (n, digits = 2) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: digits });
export const parse = (s) => {
  const t = String(s).trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (s, n) => { const d = fromIso(s); d.setDate(d.getDate() + n); return iso(d); };
export const today = () => iso(new Date());
export const monday = (s) => addDays(s, -((fromIso(s).getDay() + 6) % 7));
export const dayName = (s) => fromIso(s).toLocaleDateString('de-DE', { weekday: 'long' });
export const longDate = (s) => fromIso(s).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
export const shortDate = (s) => fromIso(s).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
export const tinyDate = (s) => fromIso(s).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
export const clockText = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
export const restText = (s) => (s % 60 === 0 ? `${s / 60} min` : s < 120 ? `${s} s` : `${clockText(s)} min`);
/** "30", "30:15" oder "1:02:30" in Sekunden */
export const parseDuration = (s) => {
  const p = String(s).trim().split(':');
  if (p.length > 3 || p.some((x) => !/^\d+$/.test(x))) return null;
  const n = p.map(Number);
  return n.length === 1 ? n[0] * 60 : n.reduce((a, b) => a * 60 + b, 0);
};
export const durationText = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : clockText(s));

/* ---------- Plan ---------- */
export const byName = (a, b) => a.name.localeCompare(b.name, 'de');
export const templates = () => all('templates').sort((a, b) => a.sort - b.sort || byName(a, b));
export const items = (templateId) => all('template_items').filter((i) => i.template_id === templateId && get('exercises', i.exercise_id)).sort((a, b) => a.sort - b.sort);
export const range = (i) => (i.rep_min === i.rep_max ? `${i.rep_min}` : `${i.rep_min}–${i.rep_max}`);
export const workoutDay = (w) => iso(new Date(w.started_at));
export const change = (templateId, week) => all('schedule_changes').find((c) => c.template_id === templateId && c.week === week);

/** Alle geplanten Einheiten der Woche, die am Montag "week" beginnt. */
export function units(week) {
  const workouts = all('workouts').filter((w) => w.ended_at && monday(workoutDay(w)) === week);
  return templates().filter((t) => t.weekday).map((t) => {
    const c = change(t.id, week);
    return {
      template: t, week, date: c ? c.date : addDays(week, t.weekday - 1), moved: !!c,
      workout: workouts.find((w) => w.template_id === t.id),
    };
  }).sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9'));
}
export function upcoming() {
  const week = monday(today());
  const open = [...units(week), ...units(addDays(week, 7))].filter((u) => u.date && !u.workout);
  return open.find((u) => u.date >= today()) ?? open[0];
}

/* ---------- Gerät und Verlauf ---------- */
const stepOf = (item) => {
  const d = item.device_id && get('devices', item.device_id);
  return Number(d?.step ?? get('exercises', item.exercise_id)?.step ?? 2.5);
};
export const devicesFor = (exerciseId, gymId) => all('devices').filter((d) => d.exercise_id === exerciseId && (!gymId || d.gym_id === gymId)).sort(byName);

/** Gehört ein alter Satz zum selben Gerät? Freie Übungen zählen in jedem Gym, Maschinen nur im selben. */
export function sameKey(set, exerciseId, deviceId, gymId) {
  if (set.exercise_id !== exerciseId) return false;
  if (deviceId) return set.device_id === deviceId;
  if (set.device_id) return false;
  return get('exercises', exerciseId)?.kind !== 'geraet' || get('workouts', set.workout_id)?.gym_id === gymId;
}

export function groupByWorkout(sets) {
  const map = new Map();
  for (const s of sets) {
    const w = get('workouts', s.workout_id);
    if (!w || w.deleted) continue;
    if (!map.has(w.id)) map.set(w.id, { workout: w, sets: [] });
    map.get(w.id).sets.push(s);
  }
  const order = (a, b) => a.ex_index - b.ex_index || a.set_index - b.set_index;
  return [...map.values()].map((g) => ({ ...g, sets: g.sets.sort(order) }))
    .sort((a, b) => b.workout.started_at.localeCompare(a.workout.started_at));
}
const ts = (g) => Date.parse(g.workout.started_at);

export function lastSession(exerciseId, deviceId, gymId, exceptWorkout) {
  const sets = all('sets').filter((s) => s.workout_id !== exceptWorkout && sameKey(s, exerciseId, deviceId, gymId));
  return groupByWorkout(sets).sort((a, b) => ts(b) - ts(a))[0]?.sets ?? [];
}

/* ---------- Bestwerte ---------- */
const better = (a, b) => Number(a.kg) > Number(b.kg) || (Number(a.kg) === Number(b.kg) && a.reps > b.reps);
const best = (sets) => sets.reduce((a, b) => (better(b, a) ? b : a));
/** Schlägt der Satz alles Bisherige am selben Gerät? Ohne frühere Einheit gibt es keinen Bestwert. */
export function isRecord(set) {
  const w = get('workouts', set.workout_id);
  const same = all('sets').filter((s) => s.id !== set.id && sameKey(s, set.exercise_id, set.device_id, w?.gym_id));
  const before = same.filter((s) => { const o = get('workouts', s.workout_id); return s.workout_id !== set.workout_id && o && !o.deleted && Date.parse(o.started_at) < Date.parse(w.started_at); });
  return before.length > 0 && better(set, best([...before, ...same.filter((s) => s.workout_id === set.workout_id)]));
}
/** Zusammenfassung einer Einheit: Sätze, bewegtes Gewicht, Minuten und neue Bestwerte */
export function summary(workoutId) {
  const w = get('workouts', workoutId);
  const sets = all('sets').filter((s) => s.workout_id === workoutId);
  const groups = new Map();
  for (const s of sets) { const k = `${s.exercise_id} ${s.device_id}`; groups.set(k, [...(groups.get(k) ?? []), s]); }
  return {
    workout: w, sets, volume: volume(sets), exercises: new Set(sets.map((s) => s.exercise_id)).size,
    minutes: w.ended_at ? Math.max(1, Math.round((Date.parse(w.ended_at) - Date.parse(w.started_at)) / 60000)) : null,
    records: [...groups.values()].map(best).filter(isRecordTop),
  };
}
const isRecordTop = (top) => {
  const w = get('workouts', top.workout_id);
  const before = all('sets').filter((s) => { const o = get('workouts', s.workout_id); return s.workout_id !== w.id && o && !o.deleted && Date.parse(o.started_at) < Date.parse(w.started_at) && sameKey(s, top.exercise_id, top.device_id, w.gym_id); });
  return before.length > 0 && better(top, best(before));
};
export const volume = (sets) => sets.reduce((a, s) => a + Number(s.kg) * s.reps, 0);
export const volumeText = (kg) => (kg >= 1000 ? `${num(kg / 1000, 1)} t` : `${num(kg, 0)} kg`);
/** Grobe Dauer: je Satz rund 45 Sekunden plus Pause */
export const estimate = (plan) => Math.round(plan.reduce((a, i) => a + i.sets * (i.rest_s + 45), 0) / 300) * 5;

/** Zuletzt in diesem Gym benutztes Gerät, sonst das einzige vorhandene. */
export function defaultDevice(exerciseId, gymId) {
  const own = devicesFor(exerciseId, gymId);
  if (!own.length) return null;
  const last = all('sets').filter((s) => s.exercise_id === exerciseId && get('workouts', s.workout_id)?.gym_id === gymId)
    .sort((a, b) => Date.parse(b.done_at) - Date.parse(a.done_at))[0];
  if (last) return own.some((d) => d.id === last.device_id) ? last.device_id : null;
  return own.length === 1 ? own[0].id : null;
}

/** Vorschlag für heute: oberes Ende in allen Sätzen geschafft = etwas mehr Gewicht. */
export function suggest(item, count, gymId, exceptWorkout) {
  const last = lastSession(item.exercise_id, item.device_id, gymId, exceptWorkout);
  const step = stepOf(item);
  const body = get('exercises', item.exercise_id)?.kind === 'koerper';
  if (!last.length) return { last, sets: Array.from({ length: count }, () => ({ kg: body ? '0' : '', reps: '' })), hint: '' };
  const up = item.rep_max != null && last.length >= count && last.slice(0, count).every((s) => s.reps >= item.rep_max);
  const sets = Array.from({ length: count }, (_, i) => {
    const s = last[i] ?? last.at(-1);
    return up ? { kg: num(Number(s.kg) + step), reps: String(item.rep_min) } : { kg: num(s.kg), reps: String(s.reps) };
  });
  const top = Math.max(...last.map((s) => Number(s.kg)));
  const unit = body ? 'kg Zusatzgewicht' : 'kg';
  let hint = '';
  if (up) hint = `Letztes Mal alles geschafft. Heute ${num(top + step)} ${unit}.`;
  else if (item.rep_max != null) hint = `Schaffst du heute ${count} × ${item.rep_max}, geht es nächstes Mal mit ${num(top + step)} ${unit} weiter.`;
  return { last, sets, hint };
}
