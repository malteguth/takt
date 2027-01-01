// Das laufende Training. Der Stand liegt im lokalen Speicher, jeder abgehakte Satz zusätzlich sofort im Abgleich.
import { all, get, put, remove } from './store.js';
import * as L from './logic.js';
import * as timer from './timer.js';
import { play } from './sound.js';
import { h, button, icon, sheet, input, select, field, sure, toast, rowButton, tileRow, list, selectAll, decimal } from './ui.js';

let active = null;
try { active = JSON.parse(localStorage.getItem('active')); } catch { /* beschädigt: ohne laufendes Training starten */ }
const save = () => (active ? localStorage.setItem('active', JSON.stringify(active)) : localStorage.removeItem('active'));
export const current = () => active;
export const forget = () => { active = null; save(); };

let go = () => {};
export const onNavigate = (fn) => { go = fn; };

/* ---------- Gym ---------- */
export const gyms = () => all('gyms').sort((a, b) => a.sort - b.sort || L.byName(a, b));
export const gymId = () => gyms().find((g) => g.id === localStorage.getItem('gym'))?.id ?? gyms()[0]?.id ?? null;
export const setGym = (id) => localStorage.setItem('gym', id);
export const gymName = (id) => get('gyms', id)?.name ?? 'Ohne Gym';

export function gymSheet(currentId, onPick) {
  sheet('In welchem Gym bist du?', (close) => {
    const name = input({ placeholder: 'Name des Gyms', 'aria-label': 'Name des neuen Gyms' });
    const pick = (id) => { close(); onPick(id); };
    return [
      list(gyms().map((g) => rowButton(g.name, null, () => pick(g.id), g.id === currentId ? icon('haken') : h('span')))),
      h('form', { class: 'inline-form', onsubmit: (e) => { e.preventDefault(); if (name.value.trim()) pick(put('gyms', { name: name.value.trim(), sort: gyms().length }).id); } },
        name, h('button', { class: 'primary' }, 'Neues Gym')),
    ];
  });
}

/* ---------- Übung und Gerät wählen ---------- */
const KINDS = [['frei', 'Freies Gewicht'], ['geraet', 'Maschine oder Kabel'], ['koerper', 'Körpergewicht']];
export function exerciseForm(ex, onSave) {
  const name = input({ value: ex?.name ?? '', required: true });
  const kind = select(KINDS, ex?.kind ?? 'geraet');
  const step = decimal({ value: L.num(ex?.step ?? 2.5) });
  return h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault();
    if (!name.value.trim()) return;
    onSave(put('exercises', { ...(ex ? { id: ex.id } : {}), name: name.value.trim(), kind: kind.value, step: L.parse(step.value) || 2.5 }));
  } }, field('Name', name), field('Art', kind), field('Steigerung in kg', step),
  h('p', { class: 'hint' }, 'Bei Maschinen und Kabeln führt Takt für jedes Gym einen eigenen Verlauf.'),
  h('button', { class: 'primary' }, ex ? 'Speichern' : 'Übung anlegen'));
}

export function exercisePicker(title, onPick, extra = () => []) {
  sheet(title, (close) => {
    const search = input({ type: 'search', placeholder: 'Übung suchen', 'aria-label': 'Übung suchen' });
    const box = h('div', { class: 'stack' });
    const pick = (ex) => { close(); onPick(ex); };
    const draw = () => {
      const q = search.value.trim().toLocaleLowerCase('de');
      const hits = all('exercises').sort(L.byName).filter((e) => e.name.toLocaleLowerCase('de').includes(q));
      box.replaceChildren(list(hits.map((e) => tileRow(e.kind, e.name, null, () => pick(e))), 'Keine Übung gefunden.'),
        button('Neue Übung anlegen', () => {
          close();
          sheet('Neue Übung', (close2) => exerciseForm(null, (e) => { close2(); onPick(e); }));
        }, 'quiet'));
    };
    search.addEventListener('input', draw);
    draw();
    return [extra(close), search, box];
  });
}

export function deviceForm(exerciseId, gym, onSave, device) {
  const name = input({ value: device?.name ?? '', placeholder: 'z. B. Beinpresse 45°', required: true });
  const where = select(gyms().map((g) => [g.id, g.name]), device?.gym_id ?? gym);
  const step = decimal({ value: device?.step ? L.num(device.step) : '', placeholder: L.num(get('exercises', exerciseId).step) });
  return h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault();
    if (!name.value.trim()) return;
    onSave(put('devices', { ...(device ? { id: device.id } : {}), exercise_id: exerciseId, gym_id: where.value, name: name.value.trim(), step: L.parse(step.value) || null }));
  } }, h('div', { class: 'cols' }, field('Name', name), field('Gym', where)), field('Steigerung in kg', step),
  h('button', { class: 'primary' }, device ? 'Speichern' : 'Anlegen und verwenden'));
}

/* ---------- Training ---------- */
const newSet = (s = {}) => ({ id: crypto.randomUUID(), kg: s.kg ?? '', reps: s.reps ?? '', done: false });
function newItem(plan) {
  const item = { exercise_id: plan.exercise_id, alt_ids: plan.alt_ids ?? [], rep_min: plan.rep_min ?? null, rep_max: plan.rep_max ?? null, rest_s: plan.rest_s ?? 120, note: plan.note ?? null };
  item.device_id = plan.device_id !== undefined ? plan.device_id : L.defaultDevice(plan.exercise_id, active.gym_id);
  const n = plan.sets ?? 3;
  item.sets = L.suggest(item, n, active.gym_id, active.id).sets.map(newSet);
  return item;
}

export function start(template) {
  if (active) return go('workout');
  active = { id: crypto.randomUUID(), template_id: template?.id ?? null, name: template?.name ?? 'Freies Training', gym_id: gymId(), started_at: new Date().toISOString(), items: [] };
  if (template) active.items = L.items(template.id).map(newItem);
  save(); play('start'); go('workout');
}

const label = (item) => {
  const ex = get('exercises', item.exercise_id);
  return ex?.name ?? 'Übung';
};
function nextLabel(from) {
  const order = [...active.items.slice(from), ...active.items.slice(0, from)];
  for (const item of order) {
    const i = item.sets.findIndex((s) => !s.done);
    if (i < 0) continue;
    const s = item.sets[i];
    const load = s.reps ? `: ${s.kg && s.kg !== '0' ? `${s.kg} kg × ` : ''}${s.reps}${s.kg && s.kg !== '0' ? '' : ' Wdh.'}` : '';
    return `${label(item)}, Satz ${i + 1} von ${item.sets.length}${load}`;
  }
  return null;
}

function storeSet(item, exIndex, s, i) {
  put('sets', { id: s.id, workout_id: active.id, exercise_id: item.exercise_id, device_id: item.device_id, ex_index: exIndex, set_index: i,
    kg: L.parse(s.kg) ?? 0, reps: L.parse(s.reps), rep_min: item.rep_min, rep_max: item.rep_max, done_at: s.done_at, deleted: false });
}
const storeAll = () => active.items.forEach((it, x) => it.sets.forEach((s, i) => s.done && storeSet(it, x, s, i)));

function toggle(item, i, card) {
  const s = item.sets[i];
  const x = active.items.indexOf(item);
  if (s.done) {
    s.done = false; remove('sets', s.id); save(); play('undo'); return card();
  }
  const body = get('exercises', item.exercise_id)?.kind === 'koerper';
  if (body && s.kg.trim() === '') s.kg = '0';
  const kg = L.parse(s.kg), reps = L.parse(s.reps);
  if (kg === null || !Number.isInteger(reps) || reps < 1) {
    play('nope');
    toast(kg === null ? 'Trag zuerst das Gewicht ein.' : 'Trag zuerst die Wiederholungen ein.');
    return card(kg === null ? `kg${i}` : `reps${i}`);
  }
  s.done = true; s.done_at = new Date().toISOString();
  if (!get('workouts', active.id)) put('workouts', { id: active.id, template_id: active.template_id, gym_id: active.gym_id, name: active.name, started_at: active.started_at });
  storeSet(item, x, s, i);
  save(); card(null, i);
  const next = nextLabel(x);
  const record = L.isRecord(get('sets', s.id));
  if (record) toast(`Neuer Bestwert: ${L.num(kg)} kg × ${reps}`, 'best');
  play(record ? 'record' : item.sets.every((o) => o.done) ? 'exercise' : 'set', item.sets.filter((o) => o.done).length - 1);
  if (next) timer.start(item.rest_s, next); else timer.stop();
}

/** Tauscht Übung oder Gerät. Schon gemachte Sätze bleiben beim alten Eintrag. */
function swap(item, changes) {
  const x = active.items.indexOf(item);
  const doneSets = item.sets.filter((s) => s.done);
  const open = Math.max(1, item.sets.length - doneSets.length);
  const alt = changes.exercise_id && changes.exercise_id !== item.exercise_id
    ? [item.exercise_id, ...item.alt_ids.filter((a) => a !== changes.exercise_id)] : item.alt_ids;
  const fresh = newItem({ ...item, device_id: undefined, ...changes, alt_ids: alt, sets: doneSets.length ? open : item.sets.length });
  if (doneSets.length) { item.sets = doneSets; active.items.splice(x + 1, 0, fresh); } else active.items[x] = fresh;
  storeAll(); save(); go('workout');
}

function swapSheet(item) {
  const deviceRow = (d) => rowButton(d.name, lastText(item.exercise_id, d.id, d.gym_id), () => { closeAll(); swap(item, { device_id: d.id }); }, d.id === item.device_id ? icon('haken') : h('span'));
  let closeAll;
  const devices = () => {
    const mine = L.devicesFor(item.exercise_id, active.gym_id);
    return [
      h('h3', {}, `Gerät für ${label(item)}, ${gymName(active.gym_id)}`),
      list([
        rowButton('Ohne bestimmtes Gerät', lastText(item.exercise_id, null, active.gym_id), () => { closeAll(); swap(item, { device_id: null }); }, item.device_id ? h('span') : icon('haken')),
        ...mine.map(deviceRow)]),
      button('Neues Gerät anlegen', () => {
        closeAll();
        sheet('Neues Gerät', (close) => deviceForm(item.exercise_id, active.gym_id, (d) => {
          close();
          if (d.gym_id === active.gym_id) swap(item, { device_id: d.id }); else toast(`Gerät für ${gymName(d.gym_id)} angelegt.`);
        }));
      }, 'quiet'),
    ];
  };
  exercisePicker('Tauschen', (ex) => { if (ex.id !== item.exercise_id) swap(item, { exercise_id: ex.id }); }, (close) => {
    closeAll = close;
    const alts = item.alt_ids.map((id) => get('exercises', id)).filter((e) => e && !e.deleted);
    return h('div', { class: 'stack' }, devices(),
      alts.length ? [h('h3', {}, 'Alternativen im Plan'), list(alts.map((e) => tileRow(e.kind, e.name, null, () => { close(); swap(item, { exercise_id: e.id }); })))] : null,
      h('h3', {}, 'Andere Übung'));
  });
}
function lastText(exerciseId, deviceId, gym) {
  const last = L.lastSession(exerciseId, deviceId, gym, active?.id);
  if (!last.length) return 'Noch kein Eintrag';
  const top = last.reduce((a, b) => (Number(b.kg) > Number(a.kg) ? b : a));
  return `Zuletzt ${L.num(top.kg)} kg × ${top.reps} am ${L.tinyDate(L.iso(new Date(top.done_at)))}`;
}

function moreSheet(item) {
  const x = active.items.indexOf(item);
  sheet(label(item), (close) => {
    const move = (d) => { close(); active.items.splice(x, 1); active.items.splice(x + d, 0, item); storeAll(); save(); go('workout'); };
    const rest = h('input', { type: 'number', inputmode: 'numeric', min: 15, max: 900, step: 15, value: item.rest_s });
    rest.addEventListener('change', () => { const v = Number(rest.value); if (v >= 5 && v <= 900) { item.rest_s = v; save(); go('workout'); } });
    return h('div', { class: 'stack' }, field('Pause in Sekunden, nur für heute', rest),
      x > 0 && button('Weiter nach oben', () => move(-1)),
      x < active.items.length - 1 && button('Weiter nach unten', () => move(1)),
      sure('Übung heute weglassen', 'Wirklich weglassen? Auch erledigte Sätze', () => {
        close(); item.sets.forEach((s) => s.done && remove('sets', s.id)); active.items.splice(x, 1); storeAll(); save(); go('workout');
      }));
  });
}

function itemCard(item) {
  const el = h('section', { class: 'card exercise' });
  const draw = (focus, just) => {
    const ex = get('exercises', item.exercise_id);
    const { last, hint } = L.suggest(item, item.sets.length, active.gym_id, active.id);
    const device = item.device_id && get('devices', item.device_id);
    const target = [item.rep_max != null && `${item.sets.length} × ${L.range(item)}`, `Pause ${L.restText(item.rest_s)}`].filter(Boolean).join(', ');
    const rows = item.sets.map((set, i) => {
      const prev = last[i];
      const cell = (key, mode, what) => h('input', {
        inputmode: mode, autocomplete: 'off', value: set[key], 'data-f': `${key}${i}`, 'aria-label': `${ex.name}, Satz ${i + 1}, ${what}`, onfocus: selectAll,
        oninput: (e) => {
          const before = set[key];
          set[key] = e.target.value.trim();
          // Gewicht gilt gleich für die folgenden offenen Sätze mit, solange sie noch denselben Wert haben.
          if (key === 'kg') item.sets.slice(i + 1).forEach((o, n) => {
            if (!o.done && o.kg === before) { o.kg = set.kg; el.querySelector(`[data-f="kg${i + 1 + n}"]`).value = o.kg; }
          });
          save();
        },
        onchange: () => { if (set.done) { if (L.parse(set.kg) !== null && L.parse(set.reps) >= 1) storeSet(item, active.items.indexOf(item), set, i); else toast('Diese Zahl passt nicht.'); } },
      });
      return h('div', { class: `set${set.done ? ' done' : ''}${i === just ? ' just' : ''}` },
        h('span', { class: 'n' }, i + 1),
        prev ? h('button', { type: 'button', class: 'prev', 'aria-label': `Vorher ${L.num(prev.kg)} mal ${prev.reps} übernehmen`, onclick: () => { if (!set.done) { set.kg = L.num(prev.kg); set.reps = String(prev.reps); save(); draw(); } } }, `${L.num(prev.kg)} × ${prev.reps}`) : h('span', { class: 'prev' }, '–'),
        cell('kg', 'decimal', 'Gewicht in kg'), cell('reps', 'numeric', 'Wiederholungen'),
        h('button', { type: 'button', class: 'tick', 'aria-pressed': String(set.done), 'aria-label': `${ex.name}, Satz ${i + 1} abhaken`, onclick: () => toggle(item, i, draw) }, icon('haken', 26)));
    });
    el.replaceChildren(
      h('div', { class: 'ex-head' },
        h('span', { class: 'tile' }, icon(item.sets.every((o) => o.done) ? 'haken' : ex.kind, 22)),
        h('div', { class: 'grow' }, h('h2', {}, ex.name), device && h('p', { class: 'device' }, device.name), h('p', {}, target)),
        button('Tauschen', () => swapSheet(item), 'quiet')),
      h('div', { class: 'set labels', 'aria-hidden': 'true' }, h('span', {}, 'Satz'), h('span', {}, 'Vorher'), h('span', {}, ex.kind === 'koerper' ? '+ kg' : 'kg'), h('span', {}, 'Wdh.'), h('span')),
      ...rows,
      ...[item.note, hint].filter(Boolean).map((t) => h('p', { class: 'hint' }, t)),
      h('div', { class: 'ex-foot' },
        button('Satz dazu', () => { const l = item.sets.at(-1); item.sets.push(newSet(l)); save(); draw(); }, 'quiet'),
        item.sets.length > 1 && !item.sets.at(-1).done && button('Satz weg', () => { item.sets.pop(); save(); draw(); }, 'quiet'),
        button('Mehr', () => moreSheet(item), 'quiet')));
    drawProgress();
    if (focus) el.querySelector(`[data-f="${focus}"]`)?.focus();
  };
  draw();
  return el;
}

/** Fortschritt oben: ein Strich je Satz. Hebt auch die Übung hervor, die gerade dran ist. */
function drawProgress() {
  const box = document.getElementById('progress');
  if (!box || !active) return;
  const now = active.items.findIndex((i) => i.sets.some((s) => !s.done));
  box.replaceChildren(...active.items.map((i) => h('span', { style: { flexGrow: i.sets.length } }, i.sets.map((s) => h('i', { class: s.done ? 'on' : '' })))));
  const sets = active.items.flatMap((i) => i.sets);
  box.setAttribute('aria-label', `${sets.filter((s) => s.done).length} von ${sets.length} Sätzen erledigt`);
  document.querySelectorAll('.exercise').forEach((el, i) => { el.classList.toggle('now', i === now); el.classList.toggle('complete', active.items[i]?.sets.every((s) => s.done) ?? false); });
  const minutes = document.getElementById('minutes');
  if (minutes) minutes.textContent = `seit ${Math.round((Date.now() - Date.parse(active.started_at)) / 60000)} min`;
}
setInterval(drawProgress, 20000);

export function view() {
  if (!active) return null;
  // Eine Übung, die inzwischen gelöscht wurde, darf das Training nicht blockieren.
  active.items = active.items.filter((i) => get('exercises', i.exercise_id));
  queueMicrotask(drawProgress);
  return h('main', { class: 'page workout' },
    h('header', { class: 'workout-head' }, h('div', { class: 'head' }, h('div', {}, h('h1', { class: 'small' }, active.name),
      h('p', {}, h('button', { type: 'button', class: 'gym-link', onclick: () => gymSheet(active.gym_id, changeGym) }, gymName(active.gym_id), icon('runter', 16)), h('span', { id: 'minutes' }))),
    button('Beenden', finishSheet, 'pill')), h('div', { id: 'progress', role: 'img' })),
    active.items.map(itemCard),
    !active.items.length && h('p', { class: 'empty' }, 'Füg deine erste Übung hinzu.'),
    button('Übung hinzufügen', () => exercisePicker('Übung hinzufügen', (ex) => {
      active.items.push(newItem({ exercise_id: ex.id, sets: 3, rest_s: 120 })); save(); go('workout');
    }), 'wide'));
}

function changeGym(id) {
  if (id === active.gym_id) return;
  setGym(id);
  active.gym_id = id;
  if (get('workouts', active.id)) put('workouts', { id: active.id, gym_id: id });
  // Offene Übungen auf Geräte und Gewichte des neuen Gyms umstellen
  active.items = active.items.map((it) => (it.sets.some((s) => s.done) ? it : newItem({ ...it, device_id: undefined, sets: it.sets.length })));
  save(); go('workout');
}

function finishSheet() {
  const sets = active.items.flatMap((i) => i.sets);
  const doneCount = sets.filter((s) => s.done).length;
  sheet('Training beenden', (close) => {
    const note = h('textarea', { rows: 3, placeholder: 'Wie lief es?' });
    const end = () => { close(); timer.stop(); active = null; save(); };
    return h('div', { class: 'stack' },
      h('p', {}, doneCount === sets.length ? `Alle ${sets.length} Sätze erledigt.` : `${doneCount} von ${sets.length} Sätzen erledigt. Offene Sätze werden nicht gespeichert.`),
      doneCount > 0 && field('Notiz an den Coach', note),
      doneCount > 0 && button('Training speichern', () => {
        put('workouts', { id: active.id, ended_at: new Date().toISOString() });
        if (note.value.trim()) put('notes', { text: note.value.trim(), workout_id: active.id });
        const { id } = active;
        end(); play('finish'); go('summary', id);
      }, 'primary'),
      sure('Training verwerfen', 'Wirklich verwerfen? Noch einmal tippen', () => {
        sets.forEach((s) => s.done && remove('sets', s.id));
        if (get('workouts', active.id)) remove('workouts', active.id);
        end(); go('Training');
      }));
  });
}
