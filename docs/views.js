import { VERSION } from './config.js';
import { all, get, put, remove, dump, pending } from './store.js';
import * as L from './logic.js';
import * as W from './workout.js';
import * as push from './push.js';
import * as sound from './sound.js';
import { h, button, icon, card, cardHead, tileRow, empty, stats, dial, sheet, input, decimal, select, field, head, backHead, rowButton, list, sure, toast, chart } from './ui.js';

let go;
export const onNavigate = (fn) => { go = fn; };

/* ---------- Training (Start) ---------- */
export function home() {
  const day = L.today();
  const next = L.upcoming();
  const isToday = next?.date === day;
  const overdue = next && next.date < day;
  const doneToday = all('workouts').find((w) => w.ended_at && L.workoutDay(w) === day);
  const title = isToday ? 'Heute' : doneToday ? 'Erledigt' : 'Heute frei';
  const active = W.current();
  const gym = W.gymId();
  const plan = next && L.items(next.template.id);
  const week = L.monday(day);
  const nextWeek = next && next.week !== week;
  const units = L.units(nextWeek ? next.week : week);

  return h('main', { class: 'page' },
    head(title, L.longDate(day), !active && h('button', { type: 'button', class: 'pill', 'aria-label': `Gym wechseln, aktuell ${W.gymName(gym)}`, onclick: () => W.gymSheet(gym, (id) => { W.setGym(id); go(); }) }, h('span', {}, W.gymName(gym)), icon('runter', 18))),
    push.supported && !push.ready && pushCard(),
    coachCard(),
    active && h('section', { class: 'hero' }, dial(), h('p', { class: 'kicker' }, 'Läuft gerade'), h('h2', {}, active.name), button('Weiter trainieren', () => go('workout'), 'start')),
    !active && next && h('section', { class: 'hero' }, dial(),
      !isToday && h('p', { class: 'kicker' }, `${overdue ? 'Noch offen' : 'Als Nächstes'}: ${L.shortDate(next.date)}`),
      h('h2', {}, next.template.name),
      plan.length > 0 && h('p', { class: 'meta' }, `${exCount(plan.length)}, ${plan.reduce((a, i) => a + i.sets, 0)} Sätze, etwa ${L.estimate(plan)} min`),
      h('ul', {}, plan.map((i) => h('li', {}, h('span', {}, get('exercises', i.exercise_id).name), h('span', {}, `${i.sets} × ${L.range(i)}`)))),
      button('Training starten', () => W.start(next.template), 'start')),
    !next && h('section', { class: 'card' }, h('p', {}, 'Noch keine Einheit geplant. Leg unter „Vorlagen“ eine an.')),
    units.length > 0 && h('section', { class: 'stack' }, h('div', { class: 'section-head' }, h('h2', { class: 'section' }, nextWeek ? 'Nächste Woche' : 'Diese Woche'), h('span', {}, `${units.filter((u) => u.workout).length} von ${units.length} erledigt`)),
      list(units.map((u) => unitRow(u, active)))),
    h('div', { class: 'links' },
      !active && button('Leeres Training', () => W.start(null), 'chip'),
      button('Vorlagen', () => go('templates'), 'chip'),
      button('Einstellungen', () => go('settings'), 'chip')));
}

function dayTile(u) {
  const date = u.workout ? L.workoutDay(u.workout) : u.date;
  if (!date) return h('span', { class: 'day off' }, '–');
  const d = L.fromIso(date);
  return h('span', { class: `day${u.workout ? ' done' : date === L.today() ? ' today' : ''}`, 'aria-hidden': 'true' },
    u.workout ? icon('haken', 24) : [h('small', {}, d.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '')), h('b', {}, d.getDate())]);
}
function unitRow(u, active) {
  const names = L.items(u.template.id).map((i) => get('exercises', i.exercise_id).name).slice(0, 3).join(', ');
  const when = u.workout ? 'Erledigt' : u.date ? L.dayName(u.date) : 'Entfällt';
  return h('div', { class: 'list-row' },
    h('button', { type: 'button', class: 'row-button', onclick: () => (u.workout ? go('session', u.workout.id) : unitSheet(u, active)) },
      dayTile(u),
      h('span', { class: 'grow' }, h('strong', {}, u.template.name, ' ', h('small', {}, when)), h('span', { class: 'cut' }, names))),
    u.workout ? icon('weiter', 20) : button('Verschieben', () => moveSheet(u), 'quiet'));
}
function unitSheet(u, active) {
  sheet(u.template.name, (close) => h('div', { class: 'stack' },
    list(L.items(u.template.id).map((i) => h('div', { class: 'pair' }, h('span', {}, get('exercises', i.exercise_id).name), h('span', {}, `${i.sets} × ${L.range(i)}`)))),
    !active && button('Jetzt starten', () => { close(); W.start(u.template); }, 'primary')));
}
function moveSheet(u) {
  sheet(`${u.template.name} verschieben`, (close) => {
    const set = (date) => {
      const old = L.change(u.template.id, u.week);
      const normal = L.addDays(u.week, u.template.weekday - 1);
      if (date === normal) { if (old) remove('schedule_changes', old.id); } else put('schedule_changes', { ...(old ? { id: old.id } : {}), template_id: u.template.id, week: u.week, date });
      close(); go();
    };
    const from = u.week > L.today() ? u.week : L.today();
    const taken = (d) => L.units(L.monday(d)).filter((x) => x.date === d && x.template.id !== u.template.id).map((x) => x.template.name).join(', ');
    const days = Array.from({ length: 7 }, (_, i) => L.addDays(from, i));
    return h('div', { class: 'stack' },
      list(days.map((d) => rowButton(d === L.today() ? `Heute, ${L.shortDate(d)}` : L.shortDate(d), taken(d) || null, () => set(d), d === u.date ? icon('haken') : h('span')))),
      button(u.date ? 'Diese Woche auslassen' : 'Doch wieder am geplanten Tag', () => set(u.date ? null : L.addDays(u.week, u.template.weekday - 1)), 'quiet'));
  });
}

function pushCard() {
  const error = h('p', { class: 'error', role: 'alert' });
  const blocked = Notification.permission === 'denied';
  return card(cardHead('glocke', 'Mitteilungen'),
    h('p', {}, blocked ? 'Mitteilungen sind blockiert. Erlaube sie in den iPhone-Einstellungen unter Mitteilungen, Takt.' : 'Damit du das Ende der Pause auch bei gesperrtem iPhone mitbekommst.'),
    !blocked && button('Mitteilungen einschalten', async (e) => {
      e.target.disabled = true;
      try { await push.enable(); go(); } catch (err) { error.textContent = `Das hat nicht geklappt: ${err.message}`; }
      e.target.disabled = false;
    }, 'primary'), error);
}
function coachCard() {
  const seen = localStorage.getItem('coach-seen') ?? '';
  const n = all('notes').filter((x) => x.author === 'coach').sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  if (!n || n.id === seen) return null;
  return card(cardHead('notiz', 'Vom Coach'), h('p', { class: 'pre' }, n.text), button('Gelesen', () => { localStorage.setItem('coach-seen', n.id); go(); }, 'quiet'));
}

/* ---------- Vorlagen ---------- */
const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
export function templates() {
  return h('main', { class: 'page' }, backHead('Vorlagen', null, () => go('Training')),
    list(L.templates().map((t) => rowButton(t.name, [t.weekday ? DAYS[t.weekday - 1] : 'Ohne festen Tag', exCount(L.items(t.id).length)].join(', '), () => go('template', t.id))), 'Noch keine Vorlage.'),
    button('Neue Vorlage', () => go('template', put('templates', { name: 'Neue Vorlage', sort: L.templates().length + 1 }).id), 'wide'));
}
export function template(id) {
  const t = get('templates', id);
  if (!t || t.deleted) return templates();
  const items = L.items(id);
  const reorder = (i, d) => { const o = [...items]; const [x] = o.splice(i, 1); o.splice(i + d, 0, x); o.forEach((it, n) => it.sort !== n + 1 && put('template_items', { id: it.id, sort: n + 1 })); go(); };
  return h('main', { class: 'page' }, backHead(t.name, null, () => go('templates')),
    card(field('Name', input({ value: t.name, onchange: (e) => { if (e.target.value.trim()) { put('templates', { id, name: e.target.value.trim() }); go(); } } })),
      field('Trainingstag', select([['', 'Ohne festen Tag'], ...DAYS.map((d, i) => [i + 1, d])], t.weekday, (v) => put('templates', { id, weekday: v ? Number(v) : null })))),
    list(items.map((it, i) => h('div', { class: 'list-row' },
      rowButton(get('exercises', it.exercise_id).name, `${it.sets} × ${L.range(it)}, Pause ${L.restText(it.rest_s)}`, () => itemSheet(it), h('span')),
      h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Nach oben', disabled: i === 0, onclick: () => reorder(i, -1) }, icon('hoch')),
      h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Nach unten', disabled: i === items.length - 1, onclick: () => reorder(i, 1) }, icon('runter')))), 'Noch keine Übung.'),
    button('Übung hinzufügen', () => W.exercisePicker('Übung hinzufügen', (ex) => { itemSheet(put('template_items', { template_id: id, exercise_id: ex.id, sort: items.length + 1 })); go(); }), 'wide'),
    sure('Vorlage löschen', 'Wirklich löschen? Dein Verlauf bleibt', () => { items.forEach((i) => remove('template_items', i.id)); remove('templates', id); go('templates'); }));
}
function itemSheet(it) {
  sheet(get('exercises', it.exercise_id).name, (close) => {
    const n = (v) => input({ inputmode: 'numeric', value: v });
    const f = { sets: n(it.sets), rep_min: n(it.rep_min), rep_max: n(it.rep_max), rest_s: n(it.rest_s) };
    const error = h('p', { class: 'error', role: 'alert' });
    const alts = [...it.alt_ids];
    const altBox = h('div', { class: 'stack' });
    const drawAlts = () => altBox.replaceChildren(...alts.map((a, i) => h('div', { class: 'pair' }, h('span', {}, get('exercises', a)?.name), button('Entfernen', () => { alts.splice(i, 1); drawAlts(); }, 'quiet'))),
      button('Alternative hinzufügen', () => W.exercisePicker('Alternative', (ex) => { if (ex.id !== it.exercise_id && !alts.includes(ex.id)) alts.push(ex.id); drawAlts(); }), 'quiet'));
    drawAlts();
    return h('div', { class: 'stack' },
      h('div', { class: 'cols' }, field('Sätze', f.sets), field('Wdh. von', f.rep_min), field('Wdh. bis', f.rep_max)),
      field('Pause in Sekunden', f.rest_s), altBox, error,
      button('Speichern', () => {
        const v = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, /^\d+$/.test(el.value.trim()) ? Number(el.value) : NaN]));
        if (!(v.sets >= 1 && v.sets <= 20 && v.rep_min >= 1 && v.rep_max >= v.rep_min && v.rep_max <= 200 && v.rest_s >= 5 && v.rest_s <= 900)) { error.textContent = 'Bitte prüf die Zahlen.'; return; }
        put('template_items', { id: it.id, ...v, alt_ids: alts }); close(); go();
      }, 'primary'),
      sure('Aus Vorlage entfernen', 'Wirklich entfernen?', () => { remove('template_items', it.id); close(); go(); }));
  });
}

/* ---------- Übungen ---------- */
export function exercises() {
  const search = input({ type: 'search', placeholder: 'Suchen', 'aria-label': 'Übung suchen' });
  const box = h('div');
  const counts = new Map();
  for (const s of all('sets')) counts.set(s.exercise_id, (counts.get(s.exercise_id) ?? 0) + 1);
  const draw = () => {
    const q = search.value.trim().toLocaleLowerCase('de');
    box.replaceChildren(list(all('exercises').sort(L.byName).filter((e) => e.name.toLocaleLowerCase('de').includes(q))
      .map((e) => tileRow(e.kind, e.name, counts.has(e.id) ? setCount(counts.get(e.id)) : null, () => go('exercise', e.id))), 'Keine Übung gefunden.'));
  };
  search.addEventListener('input', draw); draw();
  return h('main', { class: 'page' }, head('Übungen'), search, box,
    button('Neue Übung', () => sheet('Neue Übung', (close) => W.exerciseForm(null, (e) => { close(); go('exercise', e.id); })), 'wide'));
}

/** Alle Verläufe einer Übung: je Gerät einer, bei Maschinen ohne Gerät je Gym einer */
function tracks(ex) {
  const sets = all('sets').filter((s) => s.exercise_id === ex.id);
  const map = new Map();
  for (const s of sets) {
    const w = get('workouts', s.workout_id);
    if (!w || w.deleted) continue;
    const key = s.device_id ?? (ex.kind === 'geraet' ? `gym:${w.gym_id}` : '');
    if (!map.has(key)) {
      const d = s.device_id && get('devices', s.device_id);
      map.set(key, { key, name: d ? `${d.name}, ${W.gymName(d.gym_id)}` : ex.kind === 'geraet' ? W.gymName(w.gym_id) : 'Alle Gyms', sets: [], last: '' });
    }
    const t = map.get(key); t.sets.push(s); if (w.started_at > t.last) t.last = w.started_at;
  }
  return [...map.values()].sort((a, b) => b.last.localeCompare(a.last));
}
const dateMs = (d) => L.fromIso(d).getTime();
function strengthChart(ex, sets) {
  const groups = L.groupByWorkout(sets).reverse();
  if (!groups.length) return h('p', { class: 'empty' }, 'Noch keine Sätze.');
  const reps = sets.every((s) => Number(s.kg) === 0);
  const pts = groups.map((g) => {
    const top = g.sets.reduce((a, b) => (Number(b.kg) > Number(a.kg) || (Number(b.kg) === Number(a.kg) && b.reps > a.reps) ? b : a));
    const d = L.workoutDay(g.workout);
    return { x: dateMs(d), y: reps ? top.reps : Number(top.kg), label: `${reps ? '' : `× ${top.reps} `}am ${L.tinyDate(d)}` };
  });
  return chart(pts, { unit: reps ? 'Wdh.' : 'kg', label: `${ex.name}, bester Satz`, format: L.num, first: L.tinyDate(L.iso(new Date(pts[0].x))), last: L.tinyDate(L.iso(new Date(pts.at(-1).x))) });
}
let trackKey = null, chartExercise = null;
function strength(ex) {
  const ts = tracks(ex);
  const t = ts.find((x) => x.key === trackKey) ?? ts[0];
  return [ts.length > 1 && select(ts.map((x) => [x.key, x.name]), t.key, (v) => { trackKey = v; go(); }, { 'aria-label': 'Gerät' }),
    strengthChart(ex, t?.sets ?? [])];
}
const exCount = (n) => (n === 1 ? '1 Übung' : `${n} Übungen`);
const setCount = (n) => (n === 1 ? '1 Satz' : `${n} Sätze`);
const setText = (s) => (Number(s.kg) === 0 ? `${s.reps}` : `${L.num(s.kg)} × ${s.reps}`);

export function exercise(id) {
  const ex = get('exercises', id);
  if (!ex || ex.deleted) return exercises();
  const history = L.groupByWorkout(all('sets').filter((s) => s.exercise_id === id));
  const devices = L.devicesFor(id);
  return h('main', { class: 'page' }, backHead(ex.name, null, () => go('Übungen')),
    history.length > 0 && card(h('h2', {}, 'Bester Satz'), strength(ex)),
    h('section', { class: 'stack' }, h('h2', { class: 'section' }, 'Geräte'),
      list(devices.map((d) => rowButton(d.name, W.gymName(d.gym_id), () => sheet('Gerät', (close) => [W.deviceForm(id, d.gym_id, () => { close(); go(); }, d),
        sure('Gerät löschen', 'Wirklich löschen? Dein Verlauf bleibt', () => { remove('devices', d.id); close(); go(); })]))), 'Noch kein Gerät angelegt.'),
      button('Neues Gerät', () => sheet('Neues Gerät', (close) => W.deviceForm(id, W.gymId(), () => { close(); go(); })), 'wide')),
    history.length > 0 && h('section', { class: 'stack' }, h('h2', { class: 'section' }, 'Letzte Male'),
      list(history.slice(0, 20).map((g) => rowButton(L.shortDate(L.workoutDay(g.workout)), g.sets.map(setText).join(', '), () => go('session', g.workout.id))))),
    h('section', { class: 'stack' }, h('h2', { class: 'section' }, 'Bearbeiten'), card(W.exerciseForm(ex, () => { toast('Gespeichert.'); go(); })),
      sure('Übung löschen', 'Wirklich löschen? Dein Verlauf bleibt', () => {
        if (all('template_items').some((i) => i.exercise_id === id)) return toast('Diese Übung steckt noch in einer Vorlage.');
        remove('exercises', id); go('Übungen');
      })));
}

/* ---------- Eintragen ---------- */
export function enter() {
  const day = L.today();
  const last = all('body_weights').sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))[0];
  const kg = decimal({ value: last ? L.num(last.kg, 1) : '', placeholder: 'kg', 'aria-label': 'Körpergewicht in kg', class: 'big' });
  const bump = (d) => () => { sound.play('tap'); const v = L.parse(kg.value); if (v !== null) kg.value = L.num(Math.round((v + d) * 10) / 10, 1); };
  const dateField = () => input({ type: 'date', value: day, max: day });
  const wDate = dateField(), rDate = dateField();
  const km = decimal({ placeholder: '5,0' }), time = input({ placeholder: '30:00', inputmode: 'text' }), pulse = input({ inputmode: 'numeric', placeholder: 'optional' });
  const note = h('textarea', { rows: 3, 'aria-label': 'Notiz an den Coach', placeholder: 'Was soll ich wissen?' });
  const notes = all('notes').sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 10);
  return h('main', { class: 'page' }, head('Eintragen'),
    card(cardHead('waage', 'Körpergewicht'),
      h('div', { class: 'stepper' }, button('−', bump(-0.1), '', { 'aria-label': '0,1 kg weniger' }), kg, button('+', bump(0.1), '', { 'aria-label': '0,1 kg mehr' })),
      field('Datum', wDate),
      button('Gewicht speichern', () => {
        const v = L.parse(kg.value);
        if (v === null || v < 30 || v > 300) return toast('Trag dein Gewicht in kg ein.');
        const date = wDate.value || day;
        const same = all('body_weights').find((b) => b.date === date);
        put('body_weights', { ...(same ? { id: same.id } : {}), date, kg: v }); sound.play('save'); toast('Gewicht gespeichert.');
      }, 'primary')),
    card(cardHead('lauf', 'Lauf'), h('div', { class: 'cols' }, field('Kilometer', km), field('Zeit', time), field('Puls', pulse)), field('Datum', rDate),
      button('Lauf speichern', () => {
        const k = L.parse(km.value), t = L.parseDuration(time.value), p = pulse.value.trim() ? L.parse(pulse.value) : null;
        if (!k) return toast('Trag die Kilometer ein.');
        if (!t) return toast('Trag die Zeit so ein: 30:00');
        if (pulse.value.trim() && !(p >= 40 && p <= 230)) return toast('Der Puls passt nicht.');
        put('runs', { date: rDate.value || day, km: k, seconds: t, pulse: p === null ? null : Math.round(p) });
        km.value = time.value = pulse.value = ''; sound.play('save'); toast('Lauf gespeichert.');
      }, 'primary')),
    card(cardHead('notiz', 'Notiz an den Coach'), note, button('Notiz speichern', () => {
      if (!note.value.trim()) return;
      put('notes', { text: note.value.trim() }); note.value = ''; sound.play('save'); toast('Notiz gespeichert.'); go();
    }, 'primary')),
    notes.length > 0 && h('section', { class: 'stack' }, h('h2', { class: 'section' }, 'Letzte Notizen'), list(notes.map((n) => h('div', { class: 'note' },
      h('p', { class: 'hint' }, `${n.author === 'coach' ? 'Coach' : 'Du'}, ${L.shortDate(L.iso(new Date(n.created_at)))}`), h('p', { class: 'pre' }, n.text))))));
}

/* ---------- Verlauf ---------- */
let tab = 'Kraft';
export function history() {
  const seg = h('div', { class: 'segment' }, ['Kraft', 'Gewicht', 'Läufe'].map((t) => button(t, () => { tab = t; go(); }, '', { 'aria-pressed': String(t === tab) })));
  return h('main', { class: 'page' }, head('Verlauf'), seg, { Kraft: strengthTab, Gewicht: weightTab, Läufe: runTab }[tab]());
}
function strengthTab() {
  const workouts = all('workouts').filter((w) => w.id !== W.current()?.id).sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
  const used = new Set(all('sets').map((s) => s.exercise_id));
  const options = all('exercises').filter((e) => used.has(e.id)).sort(L.byName);
  const latest = all('sets').sort((a, b) => Date.parse(b.done_at) - Date.parse(a.done_at))[0];
  const ex = options.find((e) => e.id === chartExercise) ?? options.find((e) => e.id === latest?.exercise_id) ?? options[0];
  const week = all('workouts').filter((w) => w.ended_at && L.monday(L.workoutDay(w)) === L.monday(L.today()));
  const ids = new Set(week.map((w) => w.id)), weekSets = all('sets').filter((s) => ids.has(s.workout_id));
  return [
    week.length > 0 && h('section', { class: 'stack' }, h('h2', { class: 'section' }, 'Diese Woche'),
      stats([[week.length, week.length === 1 ? 'Einheit' : 'Einheiten'], [weekSets.length, weekSets.length === 1 ? 'Satz' : 'Sätze'], [L.volumeText(L.volume(weekSets)), 'bewegt']])),
    ex ? card(select(options.map((e) => [e.id, e.name]), ex.id, (v) => { chartExercise = v; trackKey = null; go(); }, { 'aria-label': 'Übung' }), h('p', { class: 'hint' }, 'Bester Satz je Einheit'), strength(ex))
      : empty('Verlauf', 'Hier wachsen deine Kurven', 'Nach deinem ersten Training siehst du hier Bestwerte und alle Einheiten.'),
    workouts.length > 0 && h('section', { class: 'stack' }, h('h2', { class: 'section' }, 'Einheiten'), list(workouts.slice(0, 100).map((w) => {
      const n = all('sets').filter((s) => s.workout_id === w.id).length;
      const min = w.ended_at && Math.round((Date.parse(w.ended_at) - Date.parse(w.started_at)) / 60000);
      return rowButton(w.name, [L.shortDate(L.workoutDay(w)), W.gymName(w.gym_id), setCount(n), min ? `${min} min` : w.ended_at ? null : 'nicht beendet'].filter(Boolean).join(', '), () => go('session', w.id));
    }))),
  ];
}
const deletable = (title, sub, table, id) => rowButton(title, sub, () => sheet(title, (close) => h('div', { class: 'stack' }, h('p', {}, sub),
  sure('Eintrag löschen', 'Wirklich löschen?', () => { remove(table, id); close(); go(); }))), h('span'));
function weightTab() {
  const rows = all('body_weights').sort((a, b) => a.date.localeCompare(b.date));
  if (!rows.length) return empty('waage', 'Noch kein Gewicht', 'Trag es am besten morgens ein. Ab dann entsteht hier die Kurve.');
  // Tageswerte schwanken stark, deshalb zeigt die Linie den Schnitt der letzten 7 Tage.
  const avg = rows.map((r) => {
    const w = rows.filter((x) => x.date <= r.date && x.date > L.addDays(r.date, -7));
    return { x: dateMs(r.date), y: Math.round((w.reduce((a, x) => a + Number(x.kg), 0) / w.length) * 10) / 10, label: `im 7-Tage-Schnitt, ${L.tinyDate(r.date)}` };
  });
  return [card(h('h2', {}, 'Körpergewicht'), h('p', { class: 'hint' }, 'Linie: Schnitt der letzten 7 Tage. Punkte: einzelne Tage.'),
    chart(avg, { unit: 'kg', label: 'Körpergewicht im 7-Tage-Schnitt', format: (n) => L.num(n, 1), first: L.tinyDate(rows[0].date), last: L.tinyDate(rows.at(-1).date), dots: rows.map((r) => ({ x: dateMs(r.date), y: Number(r.kg) })) })),
  list([...rows].reverse().slice(0, 60).map((r) => deletable(`${L.num(r.kg, 1)} kg`, L.shortDate(r.date), 'body_weights', r.id)))];
}
function runTab() {
  const rows = all('runs').sort((a, b) => b.date.localeCompare(a.date));
  if (!rows.length) return empty('lauf', 'Noch kein Lauf', 'Unter „Eintragen“ kannst du deinen ersten Lauf speichern.');
  const first = L.monday(rows.at(-1).date), pts = [];
  for (let w = first; w <= L.monday(L.today()); w = L.addDays(w, 7)) {
    const km = rows.filter((r) => L.monday(r.date) === w).reduce((a, r) => a + Number(r.km), 0);
    pts.push({ x: dateMs(w), y: Math.round(km * 10) / 10, label: `in der Woche ab ${L.tinyDate(w)}` });
  }
  return [card(h('h2', {}, 'Kilometer pro Woche'), chart(pts, { unit: 'km', label: 'Kilometer pro Woche', format: (n) => L.num(n, 1), first: L.tinyDate(first), last: L.tinyDate(L.iso(new Date(pts.at(-1).x))), zero: true })),
    list(rows.slice(0, 60).map((r) => deletable(`${L.num(r.km)} km in ${L.durationText(r.seconds)}`, [L.shortDate(r.date), `${L.clockText(Math.round(r.seconds / r.km))} min/km`, r.pulse && `Puls ${r.pulse}`].filter(Boolean).join(', '), 'runs', r.id)))];
}
/** Abschluss direkt nach dem Training */
export function summary(id) {
  const w = get('workouts', id);
  if (!w || w.deleted) return home();
  const s = L.summary(id);
  return h('main', { class: 'page summary' },
    h('section', { class: 'hero celebrate' }, dial(), h('span', { class: 'medal' }, icon('haken', 44)),
      h('h1', {}, 'Stark gemacht'), h('p', { class: 'meta' }, `${w.name}, ${W.gymName(w.gym_id)}`),
      stats([[s.sets.length, s.sets.length === 1 ? 'Satz' : 'Sätze'], [L.volumeText(s.volume), 'bewegt'], [`${s.minutes}`, s.minutes === 1 ? 'Minute' : 'Minuten']])),
    s.records.length > 0 && h('section', { class: 'stack' }, h('h2', { class: 'section' }, s.records.length === 1 ? 'Neuer Bestwert' : `${s.records.length} neue Bestwerte`),
      list(s.records.map((r) => h('div', { class: 'record' }, h('span', { class: 'tile gold' }, icon('pokal', 22)), h('span', { class: 'grow' }, h('strong', {}, get('exercises', r.exercise_id)?.name)), h('b', {}, Number(r.kg) ? `${L.num(r.kg)} kg × ${r.reps}` : `${r.reps} Wdh.`))))),
    button('Fertig', () => go('Training'), 'primary'), button('Einheit ansehen', () => go('session', id), 'quiet'));
}
export function session(id) {
  const w = get('workouts', id);
  if (!w || w.deleted) return history();
  const sets = all('sets').filter((s) => s.workout_id === id).sort((a, b) => a.ex_index - b.ex_index || a.set_index - b.set_index);
  const blocks = [];
  for (const s of sets) { const b = blocks.at(-1); if (b && b[0].ex_index === s.ex_index && b[0].exercise_id === s.exercise_id) b.push(s); else blocks.push([s]); }
  const notes = all('notes').filter((n) => n.workout_id === id);
  const edit = (s, key) => decimal({ value: L.num(s[key]), 'aria-label': key === 'kg' ? 'Gewicht in kg' : 'Wiederholungen', onchange: (e) => {
    const v = L.parse(e.target.value);
    if (v === null || (key === 'reps' && (!Number.isInteger(v) || v < 1))) { e.target.value = L.num(s[key]); return toast('Diese Zahl passt nicht.'); }
    put('sets', { id: s.id, [key]: v }); toast('Gespeichert.');
  } });
  return h('main', { class: 'page' }, backHead(w.name, `${L.longDate(L.workoutDay(w))}, ${W.gymName(w.gym_id)}`, () => go('Verlauf')),
    notes.map((n) => card(h('p', { class: 'hint' }, 'Notiz'), h('p', { class: 'pre' }, n.text))),
    blocks.map((b) => card(h('h2', {}, get('exercises', b[0].exercise_id)?.name ?? 'Übung'), b[0].device_id && h('p', { class: 'hint' }, get('devices', b[0].device_id)?.name),
      b.map((s, i) => h('div', { class: 'edit-set' }, h('span', {}, `Satz ${i + 1}`), edit(s, 'kg'), h('span', {}, 'kg ×'), edit(s, 'reps'))))),
    !w.ended_at && W.current()?.id !== id && button('Als beendet speichern', () => { put('workouts', { id, ended_at: sets.at(-1)?.done_at ?? w.started_at }); go(); }, 'wide'),
    sure('Einheit löschen', 'Wirklich löschen?', () => { sets.forEach((s) => remove('sets', s.id)); remove('workouts', id); go('Verlauf'); }));
}

/* ---------- Einstellungen ---------- */
export function settings(logout) {
  return h('main', { class: 'page' }, backHead('Einstellungen', null, () => go('Training')),
    h('section', { class: 'stack' }, h('h2', { class: 'section' }, 'Gyms'), list(W.gyms().map((g) => rowButton(g.name, null, () => sheet('Gym umbenennen', (close) => {
      const n = input({ value: g.name });
      return h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); if (n.value.trim()) { put('gyms', { id: g.id, name: n.value.trim() }); close(); go(); } } }, field('Name', n), h('button', { class: 'primary' }, 'Speichern'));
    })))), button('Neues Gym', () => W.gymSheet(W.gymId(), (id) => { W.setGym(id); go(); }), 'wide')),
    sound.supported && card(cardHead('ton', 'Töne'), soundChoice(), h('p', { class: 'hint' }, 'Deine Musik läuft weiter. Ist das iPhone auf lautlos gestellt, bleibt auch Takt stumm.')),
    card(h('h2', {}, 'Daten'), h('p', {}, pending() ? `${pending()} Änderungen warten auf Netz.` : 'Alles ist mit Supabase abgeglichen.'),
      button('Daten exportieren', exportData), h('p', { class: 'hint' }, 'Speichert alles als Datei, zum Beispiel in iCloud. Der Gratis-Tarif von Supabase macht keine Backups.')),
    push.supported && !push.ready && pushCard(),
    button('Abmelden', logout, 'quiet'), h('p', { class: 'version' }, `Version ${VERSION}`));
}
function soundChoice() {
  const seg = h('div', { class: 'segment', role: 'group', 'aria-label': 'Lautstärke der Töne' }, sound.levels.map((l) => button(l, () => {
    sound.setLevel(l); sound.play('set', 2);
    for (const b of seg.children) b.setAttribute('aria-pressed', String(b.textContent === l));
  }, '', { 'aria-pressed': String(l === sound.level()) })));
  return seg;
}
async function exportData() {
  const file = new File([JSON.stringify(dump(), null, 1)], `takt-${L.today()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {});
  const a = h('a', { href: URL.createObjectURL(file), download: file.name }); a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
