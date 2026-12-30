import { SUPABASE_URL, SUPABASE_KEY, VAPID_PUBLIC_KEY } from './config.js';

const $ = (id) => document.getElementById(id);
// keepalive: Die Anfrage läuft weiter, wenn die App direkt nach dem Abhaken geschlossen wird.
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { detectSessionInUrl: false },
  global: { fetch: (url, options) => fetch(url, { ...options, keepalive: true }) },
});
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function show(view) {
  for (const id of ['setup', 'install', 'login', 'app']) $(id).hidden = id !== view;
}
function errorIn(form, text) { form.querySelector('.error').textContent = text; }
async function busy(button, work) {
  button.disabled = true;
  try { await work(); } finally { button.disabled = false; }
}

/* ---------- Konto ---------- */

const setupCode = new URLSearchParams(location.hash.slice(1)).get('setup');

$('setup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  errorIn(form, '');
  busy(form.querySelector('button'), async () => {
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY },
        body: JSON.stringify({ code: setupCode, password: $('setup-pw').value }),
      });
      const data = await res.json();
      if (!res.ok) return errorIn(form, data.error || 'Das hat nicht geklappt.');
      history.replaceState(null, '', location.pathname);
      $('install-email').textContent = data.email;
      $('install-done').hidden = false;
      show('install');
    } catch {
      errorIn(form, 'Keine Verbindung. Versuch es noch einmal.');
    }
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

$('logout').addEventListener('click', async () => {
  if (timer) stopTimer();
  await sync();
  const sub = await subscription();
  if (sub) await db.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await db.auth.signOut({ scope: 'local' });
  route();
});

async function route() {
  if (setupCode && location.hash) return show('setup');
  if (isIOS && !standalone && !sessionStorage.getItem('skip-install')) return show('install');
  const { data } = await db.auth.getSession();
  if (!data.session) return show('login');
  show('app');
  render();
  sync();
  refreshPush();
  loadLog();
}

/* ---------- Timer ---------- */
// Die Endzeit steht im lokalen Speicher, deshalb übersteht der Timer das Schließen der App.

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
let timer = read('timer', null);
let cancels = read('cancels', []);
let syncing = null;
const saveTimer = () => write('timer', timer);

function newId() {
  return crypto.randomUUID();
}

function startTimer(seconds) {
  if (timer) stopTimer();
  timer = { id: newId(), endsAt: Date.now() + seconds * 1000, total: seconds * 1000, synced: false };
  saveTimer(); render(); sync();
}

function shiftTimer(seconds) {
  if (!timer) return;
  const now = Date.now();
  if (timer.endsAt <= now) return startTimer(seconds);
  timer.endsAt = Math.max(now, timer.endsAt + seconds * 1000);
  timer.total = Math.max(timer.total, timer.endsAt - now);
  timer.synced = false;
  saveTimer(); render(); sync();
}

function stopTimer() {
  if (timer.endsAt > Date.now()) { cancels.push(timer.id); write('cancels', cancels); }
  timer = null;
  saveTimer(); render(); sync();
}

// Gleicht mit dem Server ab, immer nur eine Anfrage zur Zeit. Bei Fehlern übernimmt der nächste Versuch.
function sync() {
  syncing ??= (async () => {
    try {
      while (true) {
        if (timer && !timer.synced) {
          const { id, endsAt } = timer;
          const left = Math.round(endsAt - Date.now());
          if (left > 0) {
            const { error } = await db.rpc('start_timer', { p_id: id, p_remaining_ms: left });
            if (error) throw error;
          } else if (!cancels.includes(id)) {
            // Während der Pause verkürzt oder offline abgelaufen: keine späte Mitteilung mehr.
            cancels.push(id); write('cancels', cancels);
          }
          if (timer?.id === id && timer.endsAt === endsAt) { timer.synced = true; saveTimer(); }
        } else if (cancels.length) {
          const id = cancels[0];
          const { error } = await db.rpc('cancel_timer', { p_id: id });
          if (error) throw error;
          cancels = cancels.filter((c) => c !== id); write('cancels', cancels);
        } else break;
      }
    } catch (e) {
      console.warn('Abgleich fehlgeschlagen', e);
    }
  })().finally(() => {
    // Erst hier zurücksetzen: Ohne Arbeit endet die Funktion oben sofort, noch vor der Zuweisung an "syncing".
    syncing = null;
    render();
  });
  return syncing;
}

let wasRunning = false;
function render() {
  $('dock').hidden = !timer;
  if (!timer) { wasRunning = false; return; }
  const left = Math.max(0, timer.endsAt - Date.now());
  const s = Math.ceil(left / 1000);
  $('time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  $('state').textContent = left ? 'Pause' : 'Pause vorbei';
  $('bar').style.width = `${Math.min(100, (left / timer.total) * 100)}%`;
  $('dock').classList.toggle('done', !left);
  $('sync').textContent = !left ? '' : !timer.synced ? 'Noch nicht beim Server. Ohne Netz kommt keine Mitteilung.'
    : pushReady ? 'Mitteilung ist geplant. Du kannst das iPhone sperren.' : 'Mitteilungen sind noch aus.';
  if (wasRunning && !left) setTimeout(loadLog, 6000);
  wasRunning = left > 0;
}

document.querySelectorAll('[data-seconds]').forEach((b) => b.addEventListener('click', () => startTimer(Number(b.dataset.seconds))));
document.querySelectorAll('[data-shift]').forEach((b) => b.addEventListener('click', () => shiftTimer(Number(b.dataset.shift))));
$('stop').addEventListener('click', stopTimer);
setInterval(() => { if (!$('app').hidden) render(); }, 250);
setInterval(() => { if (!$('app').hidden && ((timer && !timer.synced) || cancels.length)) sync(); }, 4000);
addEventListener('online', () => { if (!$('app').hidden) sync(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !$('app').hidden) { render(); sync(); refreshPush(); loadLog(); }
});

/* ---------- Mitteilungen ---------- */

let pushReady = false;
const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function subscription() {
  if (!pushSupported) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

async function saveSubscription(sub) {
  const { endpoint, keys } = sub.toJSON();
  const { error } = await db.from('push_subscriptions').upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: 'endpoint' });
  if (error) throw error;
}

async function subscribe() {
  // Ohne Zeitlimit würde der Knopf ewig warten, wenn der Service Worker nicht laden konnte.
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Der Hintergrunddienst startet nicht. Schließe Takt und öffne es noch einmal.')), 10000)),
  ]);
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID_PUBLIC_KEY });
}

async function refreshPush() {
  const card = $('push-card');
  if (!pushSupported) {
    card.hidden = false; $('push-on').hidden = true;
    $('push-text').textContent = 'Dieser Browser kann hier keine Mitteilungen empfangen. Öffne Takt auf dem iPhone über das Symbol auf dem Homescreen.';
    return;
  }
  if (Notification.permission === 'granted') {
    try {
      await saveSubscription(await subscription() ?? await subscribe());
      pushReady = true;
    } catch (e) { console.warn('Push-Anmeldung fehlgeschlagen', e); }
  }
  card.hidden = pushReady;
  $('push-on').hidden = Notification.permission === 'denied';
  $('push-text').textContent = Notification.permission === 'denied'
    ? 'Mitteilungen sind blockiert. Erlaube sie in den iPhone-Einstellungen unter Mitteilungen, Takt.'
    : 'Damit du das Ende der Pause auch bei gesperrtem iPhone mitbekommst.';
  render();
}

$('push-on').addEventListener('click', (e) => {
  const card = $('push-card');
  errorIn(card, '');
  busy(e.currentTarget, async () => {
    try {
      if (await Notification.requestPermission() === 'granted') await saveSubscription(await subscribe());
    } catch (err) {
      errorIn(card, `Das hat nicht geklappt: ${err.message}`);
    }
    await refreshPush();
  });
});

/* ---------- Protokoll für den Test ---------- */

const clock = (t) => new Date(t).toLocaleTimeString('de-DE');
async function loadLog() {
  const { data, error } = await db.from('rest_timers').select('id,ends_at,state,sent_at,received_at,push_status')
    .order('created_at', { ascending: false }).limit(8);
  if (error || !data?.length) return;
  $('log').replaceChildren(...data.map((t) => {
    const li = document.createElement('li');
    const head = document.createElement('strong');
    head.textContent = `Ende ${clock(t.ends_at)}`;
    let text = { pending: 'Läuft noch', sending: 'Wird gerade gesendet', cancelled: 'Vorher beendet', missed: 'Vom Server verpasst' }[t.state];
    if (t.state === 'sent') {
      const ok = t.push_status >= 200 && t.push_status < 300;
      text = ok ? `Gesendet ${clock(t.sent_at)}` : t.push_status ? `Senden fehlgeschlagen (${t.push_status})` : 'Kein Gerät angemeldet';
      if (ok) text += t.received_at ? `, angekommen ${clock(t.received_at)}` : ', Ankunft nicht bestätigt';
    }
    li.append(head, text);
    return li;
  }));
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn(e));
route();
