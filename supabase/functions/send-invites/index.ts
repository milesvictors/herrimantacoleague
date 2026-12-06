// Emails invites to join the league. Admin only.
// Secrets: RESEND_API_KEY, FROM_EMAIL, SITE_URL (same as send-announcement).
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: isAdmin } = await asUser.rpc("is_admin");
    if (!isAdmin) return json({ error: "Admins only" }, 403);

    const body = await req.json();
    const message = String(body.message ?? "").slice(0, 1000);
    const raw: string[] = (Array.isArray(body.emails) ? body.emails : []).map((e: unknown) => String(e).trim().toLowerCase());
    const valid = [...new Set(raw.filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))].slice(0, 200);
    const invalid = raw.filter(Boolean).length - valid.length;
    if (!valid.length) return json({ error: "No valid email addresses" }, 400);

    const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("FROM_EMAIL"), site = Deno.env.get("SITE_URL") ?? "";
    if (!key || !from) return json({ error: "RESEND_API_KEY / FROM_EMAIL not configured" }, 500);

    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: existing } = await db.from("profiles").select("email").in("email", valid);
    const members = new Set((existing ?? []).map((p: any) => String(p.email).toLowerCase()));
    const targets = valid.filter((e) => !members.has(e));
    if (!targets.length) return json({ sent: 0, already_members: [...members], invalid });

    const html = `
<div style="background:#0c110e;padding:28px 12px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
 <div style="max-width:520px;margin:0 auto;background:#151d17;border:1px solid #263229;border-radius:16px;padding:32px;color:#eef2e9">
  <div style="font-size:22px;font-weight:800;letter-spacing:.04em;text-transform:uppercase">🌮 Herriman <span style="color:#ff8a1f">Taco</span> League</div>
  <div style="margin-top:22px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#c6f135">You're invited</div>
  <h1 style="margin:6px 0 14px;font-size:26px;line-height:1.2;color:#fff">Come run with us</h1>
  <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#d5ddd1">The Herriman Taco League is a trail running crew with loop challenges, group runs and a group chat. All paces welcome, and we'd love to have you.</p>
  <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#d5ddd1">Come to any group run and grab a free Taco League sticker.</p>
  ${message ? `<p style="margin:0 0 12px;padding:12px 14px;border-left:3px solid #ff8a1f;background:#0f1711;font-size:15px;line-height:1.6;color:#eef2e9">${esc(message).replace(/\n/g, "<br>")}</p>` : ""}
  <p style="margin:26px 0 8px"><a href="${esc(site)}/#/join" style="background:#ff8a1f;color:#1a1005;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:10px;display:inline-block">Join the club</a></p>
  <p style="margin:12px 0 0;font-size:12px;color:#93a08f;word-break:break-all">Or paste this link: ${esc(site)}/#/join</p>
  <p style="margin:28px 0 0;font-size:12px;color:#93a08f">Not for you? No worries, just ignore this email.</p>
 </div></div>`;

    let sent = 0;
    for (let i = 0; i < targets.length; i += 100) {
      const batch = targets.slice(i, i + 100).map((to) => ({ from, to: [to], subject: "You're invited to the Herriman Taco League 🌮", html }));
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(batch),
      });
      if (!res.ok) return json({ error: `Resend: ${await res.text()}`, sent }, 502);
      sent += batch.length;
    }
    await db.from("invites").upsert(targets.map((email) => ({ email, message, invited_at: new Date().toISOString() })), { onConflict: "email" });
    return json({ sent, already_members: [...members], invalid });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
