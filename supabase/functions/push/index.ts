// Schickt die Mitteilung am Ende der Pause. Wird nur von der Datenbank (pg_cron) aufgerufen.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import * as webpush from "npm:web-push@4.0.0";

const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
  Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"))[0] as string;
const db = createClient(Deno.env.get("SUPABASE_URL")!, secret, { auth: { persistSession: false } });
const APP_URL = "https://malteguth.github.io/takt/";

async function config(key: string): Promise<string | null> {
  const { data, error } = await db.rpc("server_config", { p_key: key });
  if (error) throw error;
  return data;
}

async function vapid(): Promise<{ publicKey: string; privateKey: string }> {
  const saved = await config("vapid");
  if (saved) return JSON.parse(saved);
  const { data, error } = await db.rpc("server_config_init", {
    p_key: "vapid", p_value: JSON.stringify(webpush.generateVAPIDKeys()),
  });
  if (error) throw error;
  return JSON.parse(data);
}

Deno.serve(async (req) => {
  const key = req.headers.get("x-takt-key");
  if (!key || key !== await config("dispatch_key")) return new Response("nein", { status: 401 });
  const body = await req.json();
  const keys = await vapid();
  if (body.action === "public_key") return Response.json({ publicKey: keys.publicKey });

  await new Promise((r) => setTimeout(r, Math.min(Math.max(0, Date.parse(body.ends_at) - Date.now()), 10000)));
  // Erst jetzt beanspruchen: Wurde die Pause inzwischen verlängert oder beendet, passiert nichts.
  const { data: userId, error } = await db.rpc("server_claim_timer", { p_id: body.id, p_ends_at: body.ends_at });
  if (error) throw error;
  if (!userId) return Response.json({ skipped: true });

  const { data: subs, error: subError } = await db.from("push_subscriptions").select("*").eq("user_id", userId);
  if (subError) throw subError;
  const payload = JSON.stringify({
    web_push: 8030,
    notification: {
      title: "Pause vorbei",
      body: body.label || "Weiter mit dem nächsten Satz.",
      navigate: APP_URL,
      tag: "pause",
      data: { id: body.id },
    },
  });
  const results = await Promise.all((subs ?? []).map(async (s) => {
    let status = 0;
    try {
      const d = webpush.generateRequestDetails(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
        { TTL: 120, urgency: "high", vapidDetails: { subject: APP_URL, ...keys } },
      );
      const res = await fetch(d.endpoint, { method: "POST", headers: d.headers as HeadersInit, body: d.body });
      status = res.status;
      if (!res.ok) console.error("push", status, await res.text());
      else await res.body?.cancel();
    } catch (e) {
      console.error("push", e);
    }
    if (status === 404 || status === 410) {
      await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
    } else {
      await db.from("push_subscriptions").update({ last_status: status, last_sent_at: new Date().toISOString() }).eq("endpoint", s.endpoint);
    }
    return status;
  }));
  await db.from("rest_timers").update({ push_status: results.find((s) => s >= 200 && s < 300) ?? results[0] ?? 0 }).eq("id", body.id);
  return Response.json({ results });
});
