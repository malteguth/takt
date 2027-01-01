// Spielt die App im Browser gegen ein nachgebautes Supabase durch.
// Start: node test/app.test.cjs [Ordner für Bilder]   (braucht playwright)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const DOCS = path.join(__dirname, '../docs'), OUT = process.argv[2];
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
const server = http.createServer((q, r) => {
  const f = path.join(DOCS, q.url.split('?')[0].replace('/takt/', '/').replace(/\/$/, '/index.html'));
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] ?? 'text/plain' }); r.end(fs.readFileSync(f));
});
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const T = { gyms: [], exercises: [], devices: [], templates: [], template_items: [], schedule_changes: [], workouts: [], sets: [], body_weights: [], runs: [], notes: [] };
const db = Object.fromEntries(Object.keys(T).map((t) => [t, new Map()]));
let clock = Date.parse('2026-12-01'); const stamp = () => new Date(clock += 1000).toISOString();
const add = (t, r) => db[t].set(r.id, { created_at: stamp(), deleted: false, ...r, updated_at: stamp() });
const calls = []; let offline = false;

const NOW = new Date('2026-12-28T17:00:00+01:00'); // Montag
add('gyms', { id: uid(1), name: 'Mein Gym', sort: 0 });
const EX = [['Bankdrücken', 'frei', 2.5], ['Kniebeugen', 'frei', 2.5], ['Hackenschmidt', 'geraet', 5], ['Klimmzüge', 'koerper', 2.5], ['Beinpresse', 'geraet', 5]];
EX.forEach(([name, kind, step], i) => add('exercises', { id: uid(10 + i), name, kind, step, note: null }));
[['Push A', 1], ['Pull A', 2], ['Push B', 4]].forEach(([name, weekday], i) => add('templates', { id: uid(20 + i), name, weekday, sort: i }));
const item = (id, t, e, sort, sets, a, b, rest, alt = []) => add('template_items', { id: uid(id), template_id: uid(t), exercise_id: uid(e), alt_ids: alt, sort, sets, rep_min: a, rep_max: b, rest_s: rest, note: null });
item(30, 20, 10, 1, 4, 5, 8, 180); item(31, 20, 11, 2, 3, 5, 8, 180, [uid(12)]); item(32, 20, 14, 3, 3, 8, 12, 120); item(33, 21, 13, 1, 4, 6, 8, 180); item(34, 22, 14, 1, 3, 8, 12, 120);
// Verlauf: Bankdrücken 80 kg, 4 x 8 geschafft
const past = (n, day, reps, kg) => { add('workouts', { id: uid(n), template_id: uid(20), gym_id: uid(1), name: 'Push A', started_at: `${day}T17:00:00+00:00`, ended_at: `${day}T18:20:00+00:00` });
  reps.forEach((r, i) => add('sets', { id: uid(n * 10 + i), workout_id: uid(n), exercise_id: uid(10), device_id: null, ex_index: 0, set_index: i, kg, reps: r, rep_min: 5, rep_max: 8, done_at: `${day}T17:0${i}:00+00:00` })); };
past(100, '2026-12-07', [8, 8, 7, 7], 77.5); past(101, '2026-12-14', [8, 8, 8, 8], 77.5); past(102, '2026-12-21', [8, 8, 8, 8], 80);

(async () => {
  await new Promise((r) => server.listen(8123, r));
  const b = await pw.chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Berlin', locale: 'de-DE', colorScheme: process.env.DARK ? 'dark' : 'light' });
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await c.route('https://*.supabase.co/**', (r) => {
    const q = r.request(), u = new URL(q.url());
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 200, headers: H });
    if (offline) return r.abort();
    const j = (d, status = 200) => r.fulfill({ status, headers: H, contentType: 'application/json', body: JSON.stringify(d) });
    const name = u.pathname.split('/').pop(), body = q.postDataJSON?.() ?? null;
    calls.push([name, body]);
    const user = { id: uid(9), email: 'a@b.c', aud: 'authenticated' };
    if (name === 'token') return j({ access_token: 'e30.' + Buffer.from(JSON.stringify({ exp: 4e9, sub: user.id })).toString('base64url') + '.x', refresh_token: 'r', expires_in: 3600, expires_at: 4e9, token_type: 'bearer', user });
    if (name === 'pull_changes') {
      const since = body.p_since ? Date.parse(body.p_since) - 10000 : 0;
      return j({ now: new Date(clock).toISOString(), ...Object.fromEntries(Object.entries(db).map(([t, m]) => [t, [...m.values()].filter((x) => Date.parse(x.updated_at) > since)])) });
    }
    if (db[name] && q.method() === 'POST') {
      const keys = new Set(body.flatMap(Object.keys));
      for (const row of body) { assert(!('user_id' in row) && !('updated_at' in row)); assert.equal(Object.keys(row).length, keys.size, `Spalten ungleich in ${name}`); add(name, { ...db[name].get(row.id), ...row }); }
      return j(null, 201);
    }
    return j(null);
  });
  const p = await c.newPage(); const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/ERR_FAILED|ERR_INTERNET/.test(m.text()) && errors.push(m.text()));
  await p.clock.install({ time: NOW });
  const tick = async (ms) => { for (let i = 0; i < 4; i++) { await p.clock.runFor(Math.ceil(ms / 4)); await new Promise((r) => setTimeout(r, 40)); } };
  const shot = async (n) => { if (OUT) await new Promise((r) => setTimeout(r, 900)); if (OUT) await p.screenshot({ path: `${OUT}/${n}.png` }); };
  const text = (s) => p.locator(s).innerText();
  const btn = (name, root = p) => root.getByRole('button', { name, exact: true });
  const rows = (t) => [...db[t].values()].filter((r) => !r.deleted);

  await p.goto('http://localhost:8123/takt/');
  await p.fill('#login-email', 'a@b.c'); await p.fill('#login-pw', 'x'); await p.click('#login-form button');
  await p.waitForSelector('#app:not([hidden])'); await tick(800);
  assert.match(await text('h1 >> nth=0') + await text('#view h1'), /Heute/); assert.match(await text('.hero'), /Push A/); await shot('01-start');
  await p.waitForFunction(() => navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => true));

  // Verschieben: Pull A auf Mittwoch und zurück
  await btn('Verschieben').nth(1).click(); await shot('02-verschieben');
  await p.locator('dialog .row-button').nth(2).click(); await tick(500);
  assert.equal(rows('schedule_changes')[0].date, '2026-12-30'); assert.match(await text('#view'), /Pull A Mittwoch/);

  // Training: Vorschlag nach geschafften 4 x 8, Vorgabe füllt vor
  await btn('Training starten').click(); await tick(300); await shot('03-training');
  const ex = p.locator('.exercise');
  assert.equal(await ex.nth(0).locator('[data-f=kg0]').inputValue(), '82,5'); assert.equal(await ex.nth(0).locator('[data-f=reps0]').inputValue(), '5');
  assert.match(await ex.nth(0).innerText(), /Heute 82,5 kg/); assert.match(await ex.nth(0).innerText(), /80 × 8/);
  await ex.nth(0).locator('[data-f=reps0]').fill('7'); await ex.nth(0).locator('.tick').nth(0).click(); await tick(600);
  assert.equal(rows('sets').filter((s) => s.kg === 82.5 && s.reps === 7).length, 1); assert.equal(rows('workouts').length, 4);
  const start = calls.filter((x) => x[0] === 'start_timer').at(-1)[1];
  assert(start.p_remaining_ms > 175000 && start.p_remaining_ms <= 180000); assert.equal(start.p_label, 'Bankdrücken, Satz 2 von 4: 82,5 kg × 5'); await shot('04-pause');

  // Leeres Gewicht: Hinweis statt Haken. Gewicht gilt für die folgenden Sätze mit.
  const squat = ex.nth(1);
  await squat.locator('.tick').nth(0).click(); await tick(100); assert.match(await text('#toast'), /Gewicht/); assert.equal(await squat.locator('.set.done').count(), 0);
  await squat.locator('[data-f=kg0]').fill('102,5'); assert.equal(await squat.locator('[data-f=kg2]').inputValue(), '102,5');
  await squat.locator('[data-f=reps0]').fill('6'); await squat.locator('.tick').nth(0).click(); await tick(500);

  // Tauschen auf die Alternative im Plan: der fertige Satz bleibt
  await btn('Tauschen', squat).click(); await shot('05-tauschen');
  await p.locator('dialog').getByRole('button', { name: 'Hackenschmidt' }).first().click(); await tick(500);
  assert.equal(await ex.count(), 4); assert.match(await ex.nth(1).innerText(), /Kniebeugen/); assert.match(await ex.nth(2).innerText(), /Hackenschmidt/); assert.equal(await ex.nth(2).locator('.tick').count(), 2);

  // Neues Gerät mitten im Training, danach offline weiter und Neustart
  const press = ex.nth(3);
  await press.locator('[data-f=kg0]').fill('160'); await btn('Tauschen', press).click(); await btn('Neues Gerät anlegen').click();
  await p.locator('dialog input').first().fill('Beinpresse 45°'); await shot('06-geraet'); await btn('Anlegen und verwenden').click(); await tick(600);
  assert.equal(rows('devices').length, 1); assert.match(await ex.nth(3).innerText(), /45°/);
  offline = true; await c.setOffline(true);
  await ex.nth(3).locator('[data-f=kg0]').fill('150'); await ex.nth(3).locator('[data-f=reps0]').fill('10'); await ex.nth(3).locator('.tick').nth(0).click(); await tick(3500);
  assert.match(await text('#sync'), /Kein Netz/); assert.equal(rows('sets').filter((s) => s.kg === 150).length, 0);
  await p.reload(); await p.waitForSelector('.workout'); await tick(300);
  assert.equal(await p.locator('.set.done').count(), 3); await shot('07-offline-neustart');
  offline = false; await c.setOffline(false); await tick(31000);
  const leg = rows('sets').find((s) => s.kg === 150); assert.equal(leg.device_id, rows('devices')[0].id); assert.equal(leg.ex_index, 3);

  // Haken zurücknehmen löscht den Satz
  await ex.nth(1).locator('.tick').first().click(); await tick(500); assert.equal(rows('sets').filter((s) => s.kg === 102.5).length, 0);
  await ex.nth(1).locator('.tick').first().click(); await tick(500); assert.equal(rows('sets').filter((s) => s.kg === 102.5).length, 1);

  // Gym wechseln: erledigte Übungen bleiben, die Maschine hat im neuen Gym keinen Verlauf
  await btn('Beenden').click(); await p.fill('dialog textarea', 'Lief gut.'); await shot('08-beenden'); await btn('Training speichern').click(); await tick(600);
  assert(rows('workouts').find((w) => w.ended_at && w.started_at.startsWith('2026-12-28'))); assert.equal(rows('notes')[0].text, 'Lief gut.');
  assert.match(await text('#view'), /Stark gemacht/); assert.match(await text('.record'), /Bankdrücken[^]*82,5 kg × 7/); assert.equal(await p.locator('.record').count(), 1); await shot('08b-abschluss'); await btn('Fertig').click(); await tick(300);
  assert.match(await text('#view'), /Erledigt/); assert.equal(await p.locator('#dock').isHidden(), true); await shot('09-fertig');
  await btn('Gym wechseln, aktuell Mein Gym').click(); await p.fill('dialog input', 'Gym West'); await btn('Neues Gym').click(); await tick(500);
  assert.equal(rows('gyms').length, 2);
  await p.locator('.list .row-button').filter({ hasText: 'Push B' }).click(); await btn('Jetzt starten').click(); await tick(300);
  assert.equal(await ex.nth(0).locator('[data-f=kg0]').inputValue(), ''); // Beinpresse im neuen Gym: leer
  await p.locator('.gym-link').click(); await p.locator('dialog .row-button').filter({ hasText: 'Mein Gym' }).click(); await tick(300);
  assert.equal(await ex.nth(0).locator('[data-f=kg0]').inputValue(), '150'); // zurück im alten Gym: Gerät und Gewicht wieder da
  await btn('Beenden').click(); await btn('Training verwerfen').click(); await p.locator('dialog .danger').click(); await tick(500);
  assert.equal(rows('workouts').length, 4);

  // Eintragen
  await btn('Eintragen').click(); await p.fill('.big', '92,8'); await btn('0,1 kg weniger').click(); await btn('Gewicht speichern').click();
  await p.getByLabel('Kilometer').fill('5,2'); await p.getByLabel('Zeit').fill('31:12'); await btn('Lauf speichern').click(); await tick(500);
  assert.equal(rows('body_weights')[0].kg, 92.7); assert.equal(rows('runs')[0].seconds, 1872); await shot('10-eintragen');
  [['2026-12-20', 93.6], ['2026-12-22', 93.1], ['2026-12-24', 93.4], ['2026-12-26', 92.9]].forEach(([date, kg], i) => add('body_weights', { id: uid(200 + i), date, kg }));
  add('runs', { id: uid(210), date: '2026-12-12', km: 6, seconds: 2200, pulse: 150, note: null }); add('notes', { id: uid(220), text: 'Stark. Nächste Woche etwas mehr Rudern.', author: 'coach', workout_id: null });
  await btn('Verlauf').click(); await tick(31000); await p.getByLabel('Übung', { exact: true }).selectOption({ label: 'Bankdrücken' }); await tick(200); await shot('11-kraft');
  assert.match(await text('.chart-value'), /82,5 kg × 7/);
  await btn('Gewicht').click(); await tick(200); await shot('12-gewicht'); assert.match(await text('.chart-value'), /kg im 7-Tage-Schnitt/);
  await btn('Läufe').click(); await tick(200); await shot('13-laeufe'); assert.match(await text('#view'), /6:00 min\/km/);
  await btn('Kraft').click(); await p.locator('.list .row-button').first().click(); await tick(200); await shot('14-einheit');
  await p.locator('.edit-set input').nth(1).fill('8'); await p.locator('.edit-set input').nth(1).blur(); await tick(500); assert.equal(rows('sets').filter((s) => s.kg === 82.5 && s.reps === 8).length, 1);

  // Übungen, Vorlagen, Einstellungen, Coach-Nachricht
  await btn('Übungen').click(); await shot('15-uebungen'); await p.locator('.list .row-button').filter({ hasText: 'Beinpresse' }).click(); await tick(200); await shot('16-uebung');
  await btn('Training').click(); assert.match(await text('#view'), /Vom Coach/); await btn('Gelesen').click(); assert.doesNotMatch(await text('#view'), /Vom Coach/);
  await btn('Vorlagen').click(); await p.locator('.list .row-button').first().click(); await tick(200); await shot('17-vorlage');
  await btn('Nach unten').first().click(); await tick(500); assert.equal(db.template_items.get(uid(30)).sort, 2);
  await p.locator('.list .row-button').first().click(); await p.getByLabel('Sätze').fill('5'); await shot('18-vorlage-uebung'); await btn('Speichern').click(); await tick(500); assert.equal(db.template_items.get(uid(31)).sets, 5);
  await btn('Training').click(); await btn('Einstellungen').click(); await tick(200); await shot('19-einstellungen');
  // Töne: abschaltbar, jeder Klang hörbar und ohne Übersteuern
  await btn('Aus').click(); assert.equal(await p.evaluate(() => localStorage.getItem('sound')), 'Aus'); await btn('Normal').click();
  const peaks = await p.evaluate(async () => {
    const m = await import('./sound.js'); const out = {};
    for (const n of Object.keys(m.SOUNDS)) out[n] = (await m.render(n)).reduce((a, v) => Math.max(a, Math.abs(v)), 0);
    return out;
  });
  for (const [n, v] of Object.entries(peaks)) assert(v > 0.05 && v < 1, `Klang ${n}: ${v}`);
  if (OUT) console.log(peaks);
  const version = (await text('.version')).match(/\d+/)[0]; assert(fs.readFileSync(DOCS + '/sw.js', 'utf8').includes(`takt-${version}'`));
  const wide = await p.evaluate(() => document.documentElement.scrollWidth); assert(wide <= 390, `zu breit: ${wide}`);
  await btn('Abmelden').click(); await tick(500); await p.waitForSelector('#login:not([hidden])');
  assert.deepEqual(errors, []);
  console.log('Alles bestanden'); await b.close(); server.close();
})().catch((e) => { console.error(e); process.exit(1); });
