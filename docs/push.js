import { VAPID_PUBLIC_KEY } from './config.js';
import { db } from './store.js';

export const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export let ready = false;

async function current() {
  if (!supported) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}
async function save(sub) {
  const { endpoint, keys } = sub.toJSON();
  const { error } = await db.from('push_subscriptions').upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth }, { onConflict: 'endpoint' });
  if (error) throw error;
}
async function subscribe() {
  // Ohne Zeitlimit würde der Knopf ewig warten, wenn der Service Worker nicht laden konnte.
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, no) => setTimeout(() => no(new Error('Der Hintergrunddienst startet nicht. Schließe Takt und öffne es noch einmal.')), 10000)),
  ]);
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: VAPID_PUBLIC_KEY });
}

/** 'an' | 'aus' | 'blockiert' | 'geht nicht' */
export async function refresh() {
  if (!supported) return 'geht nicht';
  if (Notification.permission === 'denied') { ready = false; return 'blockiert'; }
  if (Notification.permission !== 'granted') return 'aus';
  try { await save(await current() ?? await subscribe()); ready = true; } catch (e) { console.warn('Push-Anmeldung fehlgeschlagen', e); }
  return ready || await current().catch(() => null) ? (ready = true, 'an') : 'aus';
}
export async function enable() {
  if (await Notification.requestPermission() === 'granted') await save(await subscribe());
  return refresh();
}
export async function forget() {
  const sub = await current();
  if (sub) await db.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  ready = false;
}
