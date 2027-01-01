import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import * as store from './store.js';
import * as timer from './timer.js';
import * as push from './push.js';
import * as W from './workout.js';
import * as V from './views.js';
import * as sound from './sound.js';
import { clockText } from './logic.js';
import { h, icon, toast } from './ui.js';

const $ = (id) => document.getElementById(id);
const { db } = store;
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const inApp = () => !$('app').hidden;
function show(view) { for (const id of ['setup', 'install', 'login', 'app']) $(id).hidden = id !== view; }
const errorIn = (form, text) => { form.querySelector('.error').textContent = text; };
async function busy(button, work) { button.disabled = true; try { await work(); } finally { button.disabled = false; } }

/* ---------- Konto ---------- */
const setupCode = new URLSearchParams(location.hash.slice(1)).get('setup');

$('setup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  errorIn(form, '');
  busy(form.querySelector('button'), async () => {
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/setup`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY },
        body: JSON.stringify({ code: setupCode, password: $('setup-pw').value }),
      });
      const data = await res.json();
      if (!res.ok) return errorIn(form, data.error || 'Das hat nicht geklappt.');
      history.replaceState(null, '', location.pathname);
      $('install-email').textContent = data.email;
      $('install-done').hidden = false;
      show('install');
    } catch { errorIn(form, 'Keine Verbindung. Versuch es noch einmal.'); }
  });
});
$('install-skip').addEventListener('click', () => { sessionStorage.setItem('skip-install', '1'); route(); });
$('login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  errorIn(form, '');
  busy(form.querySelector('button'), async () => {
    const { error } = await db.auth.signInWithPassword({ email: $('login-email').value.trim(), password: $('login-pw').value });
    if (error) return errorIn(form, error.status === 400 ? 'E-Mail oder Passwort stimmt nicht.' : 'Keine Verbindung. Versuch es noch einmal.');
    $('login-pw').value = '';
    route();
  });
});
async function logout() {
  if (W.current()) return toast('Beende zuerst dein Training.');
  timer.stop();
  await timer.sync(); await store.sync();
  if (store.pending() || timer.needsSync()) return toast('Ohne Netz würden Einträge verloren gehen. Versuch es später noch einmal.');
  await push.forget();
  await db.auth.signOut({ scope: 'local' });
  await store.clear();
  route();
}
db.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT' && inApp()) show('login'); });

function route() {
  if (setupCode && location.hash) return show('setup');
  if (isIOS && !standalone && !sessionStorage.getItem('skip-install')) return show('install');
  if (!store.hasSession()) return show('login');
  show('app');
  go(W.current() ? 'workout' : 'Training');
  refresh();
}

/* ---------- Ansichten ---------- */
const TABS = ['Training', 'Übungen', 'Eintragen', 'Verlauf'];
const VIEWS = {
  Training: V.home, Übungen: V.exercises, Eintragen: V.enter, Verlauf: V.history, workout: W.view, templates: V.templates,
  template: V.template, exercise: V.exercise, session: V.session, summary: V.summary, settings: () => V.settings(logout),
};
const PARENT = { templates: 'Training', template: 'Training', settings: 'Training', exercise: 'Übungen', session: 'Verlauf', summary: 'Training' };
let view = 'Training', arg;

/** Ohne Angabe wird die aktuelle Ansicht neu gezeichnet und behält ihre Position. */
function go(name = view, id = name === view ? arg : undefined) {
  if (name === 'workout' && !W.current()) name = 'Training';
  const same = name === view && id === arg;
  const y = scrollY;
  view = name; arg = id;
  $('view').replaceChildren(VIEWS[name](id));
  if (!same) $('view').firstElementChild.classList.add('enter');
  $('nav').hidden = name === 'workout';
  for (const b of $('nav').children) {
    if (b.dataset.tab === (PARENT[name] ?? name)) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  drawTimer();
  scrollTo(0, same ? y : 0);
}
W.onNavigate(go); V.onNavigate(go);
$('nav').append(...TABS.map((t) => h('button', { type: 'button', 'data-tab': t, onclick: () => go(t) }, icon(t), h('span', {}, t))));

/* ---------- Pausentimer ---------- */
function drawTimer() {
  const t = timer.current();
  sound.countdown(t?.endsAt);
  $('dock').hidden = !t;
  if (!t) return;
  const left = Math.max(0, t.endsAt - Date.now());
  $('time').textContent = clockText(Math.ceil(left / 1000));
  $('state').textContent = left ? 'Pause' : 'Pause vorbei';
  $('bar').style.width = `${Math.min(100, (left / t.total) * 100)}%`;
  $('dock').classList.toggle('done', !left);
  $('sync').textContent = left && !t.synced && Date.now() - (t.endsAt - t.total) > 2500 ? 'Kein Netz: Für diese Pause kommt noch keine Mitteilung.' : t.label ?? '';
}
timer.onChange(drawTimer);
$('dock').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) sound.play('tap');
  if (b?.dataset.shift) timer.shift(Number(b.dataset.shift));
  else if (b) timer.stop();
});
setInterval(() => { if (inApp()) drawTimer(); }, 250);
new ResizeObserver(() => document.documentElement.style.setProperty('--bottom', `${$('bottom').offsetHeight}px`)).observe($('bottom'));

/* ---------- Abgleich ---------- */
store.on('error', toast);
store.on('change', () => {
  // Nicht unter den Fingern neu zeichnen
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '');
  if (inApp() && !typing && !document.querySelector('dialog[open]') && !['workout', 'Eintragen', 'summary'].includes(view)) go();
});
async function refresh() {
  if (!inApp()) return;
  timer.sync(); store.sync();
  const before = push.ready;
  await push.refresh();
  if (before !== push.ready && view === 'Training' && inApp()) go();
}
setInterval(() => { if (inApp() && timer.needsSync()) timer.sync(); }, 4000);
setInterval(() => { if (inApp() && document.visibilityState === 'visible') store.sync(); }, 30000);
addEventListener('online', refresh);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return store.sync();
  if (inApp()) { drawTimer(); refresh(); if (view === 'Training') go(); }
  navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
});

/* ---------- Start ---------- */
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch((e) => console.warn(e));
  // Neue Version: sofort beim Start übernehmen, sonst erst, wenn die App im Hintergrund ist.
  const had = !!navigator.serviceWorker.controller;
  let stale = false;
  const idle = () => !document.querySelector('dialog[open]') && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '');
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) return;
    if (performance.now() < 5000 && idle()) location.reload(); else stale = true;
  });
  document.addEventListener('visibilitychange', () => { if (stale && document.visibilityState === 'hidden') location.reload(); });
}
navigator.storage?.persist?.().catch(() => {});
store.open().then(route, (e) => {
  console.error(e);
  document.body.append(h('p', { class: 'page' }, 'Takt kann den Speicher nicht öffnen. Schließe die App und öffne sie noch einmal.'));
});
