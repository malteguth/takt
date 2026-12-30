// Legt mit einem Einmal-Code das einzige Konto an oder setzt dessen Passwort neu.
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
  Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"))[0] as string;
const db = createClient(Deno.env.get("SUPABASE_URL")!, secret, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "https://malteguth.github.io",
  "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
};
const reply = (status: number, data: unknown) => Response.json(data, { status, headers: cors });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Nicht erlaubt" });
  const { code, password } = await req.json().catch(() => ({}));
  if (typeof code !== "string" || typeof password !== "string") return reply(400, { error: "Angaben fehlen" });
  // Vor dem Einlösen prüfen, damit ein zu kurzes Passwort den Code nicht verbraucht.
  if (password.length < 10 || password.length > 72) return reply(400, { error: "Das Passwort braucht 10 bis 72 Zeichen." });
  const { data: email, error } = await db.rpc("server_take_setup_code", { p_code: code });
  if (error) { console.error(error); return reply(500, { error: "Serverfehler" }); }
  if (!email) return reply(403, { error: "Dieser Link ist nicht mehr gültig." });

  const { data: list, error: listError } = await db.auth.admin.listUsers();
  if (listError) { console.error(listError); return reply(500, { error: "Serverfehler" }); }
  const user = list.users.find((u) => u.email === email);
  const { error: saveError } = user
    ? await db.auth.admin.updateUserById(user.id, { password })
    : await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (saveError) { console.error(saveError); return reply(500, { error: "Konto konnte nicht gespeichert werden." }); }
  return reply(200, { email });
});
