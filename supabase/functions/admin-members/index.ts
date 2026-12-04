// Admin-only member removal (deletes the sign-in account; profile, posts, chat, RSVPs cascade).
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: ok } = await asUser.rpc("is_admin");
    if (!ok) return json({ error: "Admins only" }, 403);
    const me = (await asUser.auth.getUser()).data.user?.id;

    const { action, user_id } = await req.json();
    if (action !== "delete" || !user_id) return json({ error: "Unknown request" }, 400);
    if (user_id === me) return json({ error: "You can't remove your own account here" }, 400);

    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { error } = await db.auth.admin.deleteUser(user_id);
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
