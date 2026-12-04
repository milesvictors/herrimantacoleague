// Sends a stored announcement by email to everyone registered in the challenge.
// Secrets needed:  RESEND_API_KEY, FROM_EMAIL (e.g. "Herriman Taco League <hello@yourdomain.com>"), SITE_URL
// SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are provided automatically.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const linkify = (s: string) =>
  esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#ff8a1f">$1</a>').replace(/\n/g, "<br>");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const auth = req.headers.get("Authorization") ?? "";
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: isAdmin } = await asUser.rpc("is_admin");
    if (!isAdmin) return json({ error: "Admins only" }, 403);

    const { announcement_id } = await req.json();
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: ann, error: e1 } = await db.from("announcements")
      .select("*, challenges(title, emoji)").eq("id", announcement_id).single();
    if (e1 || !ann) return json({ error: "Announcement not found" }, 404);

    // challenge_id null = league-wide news -> every opted-in member
    let recipients: any[] = [];
    if (ann.challenge_id) {
      const { data: rows, error: e2 } = await db.from("challenge_participants")
        .select("profiles(email, display_name, email_opt_in)").eq("challenge_id", ann.challenge_id);
      if (e2) return json({ error: e2.message }, 500);
      recipients = (rows ?? []).map((r: any) => r.profiles).filter((p: any) => p?.email && p.email_opt_in);
    } else {
      const { data: rows, error: e2 } = await db.from("profiles").select("email, display_name").eq("email_opt_in", true);
      if (e2) return json({ error: e2.message }, 500);
      recipients = (rows ?? []).filter((p: any) => p?.email);
    }
    if (!recipients.length) return json({ sent: 0 });

    const key = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("FROM_EMAIL");
    if (!key || !from) return json({ error: "RESEND_API_KEY / FROM_EMAIL not configured" }, 500);
    const site = Deno.env.get("SITE_URL") ?? "";
    const title = ann.challenge_id ? `${ann.challenges?.emoji ?? "🌮"} ${ann.challenges?.title ?? "Herriman Taco League"}` : "🌮 Herriman Taco League";
    const link = ann.challenge_id ? `${site}/#/challenge/${ann.challenge_id}` : site;

    const html = (name: string) => `
<div style="background:#0f1411;padding:24px;font-family:-apple-system,Segoe UI,Roboto,sans-serif">
 <div style="max-width:560px;margin:auto;background:#172019;border:1px solid #263229;border-radius:14px;padding:28px;color:#eef2e9">
  <div style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#c6f135">${esc(title)}</div>
  <h1 style="margin:8px 0 16px;font-size:24px;color:#fff">${esc(ann.subject)}</h1>
  <p style="margin:0 0 12px;color:#93a08f">Hey ${esc(name)},</p>
  <div style="line-height:1.6;font-size:15px">${linkify(ann.body)}</div>
  ${site ? `<p style="margin-top:24px"><a href="${esc(link)}" style="background:#ff8a1f;color:#111;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:9px;display:inline-block">${ann.challenge_id ? "Open the challenge" : "Open the club"}</a></p>` : ""}
  <p style="margin-top:28px;font-size:12px;color:#93a08f">You're getting this because you're a member of the Herriman Taco League. Turn announcement emails off anytime from your profile.</p>
 </div></div>`;

    let sent = 0;
    for (let i = 0; i < recipients.length; i += 100) {
      const batch = recipients.slice(i, i + 100).map((p: any) => ({
        from, to: [p.email], subject: ann.subject, html: html(p.display_name || "runner"),
      }));
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(batch),
      });
      if (!res.ok) return json({ error: `Resend: ${await res.text()}`, sent }, 502);
      sent += batch.length;
    }
    await db.from("announcements").update({ sent_count: sent, emailed_at: new Date().toISOString() }).eq("id", ann.id);
    return json({ sent });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
