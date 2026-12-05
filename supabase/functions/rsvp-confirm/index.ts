// Confirmation email for a member's own RSVP (used right after someone signs up from a shared link).
//   { kind: "meetup", id, date: "YYYY-MM-DD" }   or   { kind: "event", id }
// Caller must be signed in, and the RSVP must exist and be recent. Secrets: RESEND_API_KEY, FROM_EMAIL, SITE_URL.
import { createClient } from "npm:@supabase/supabase-js@2";

const TZ = "America/Denver";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const UUID = /^[0-9a-f-]{36}$/i, DAY = /^\d{4}-\d{2}-\d{2}$/;
const RECENT_MS = 30 * 60 * 1000;

function wall(d: Date) {
  const o: Record<string, string> = {};
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })
    .formatToParts(d).forEach((p) => (o[p.type] = p.value));
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, mi: +o.minute };
}
function zonedToUtc(y: number, m: number, d: number, h: number, mi: number) {
  const want = Date.UTC(y, m - 1, d, h, mi);
  let t = want;
  for (let i = 0; i < 3; i++) { const w = wall(new Date(t)); t += want - Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi); }
  return new Date(t);
}
const fmtWhen = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
const fmtDay = (key: string) => new Date(key + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
const icsStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
const icsText = (s: unknown) => String(s ?? "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (c) => "\\" + c);
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const ics = (uid: string, title: string, loc: string, dtLines: string) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Herriman Taco League//EN", "BEGIN:VEVENT", `UID:${uid}@tacoleague`, `DTSTAMP:${icsStamp(new Date())}`,
    dtLines, `SUMMARY:${icsText(title)}`, loc ? `LOCATION:${icsText(loc)}` : "", "END:VEVENT", "END:VCALENDAR"].filter(Boolean).join("\r\n");

const shell = (inner: string, site: string) => `
<div style="background:#0c110e;padding:28px 12px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
 <div style="max-width:560px;margin:0 auto;background:#151d17;border:1px solid #263229;border-radius:16px;padding:30px;color:#eef2e9">
  <div style="font-size:20px;font-weight:800;letter-spacing:.04em;text-transform:uppercase">🌮 Herriman <span style="color:#ff8a1f">Taco</span> League</div>
  <div style="margin-top:20px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#c6f135">RSVP confirmed</div>
  <h1 style="margin:6px 0 16px;font-size:25px;line-height:1.2;color:#fff">You're in!</h1>
  ${inner}
  <p style="margin:30px 0 0;font-size:12px;line-height:1.5;color:#93a08f">You're getting this because you RSVP'd on the Herriman Taco League site. You can change your RSVP anytime at <a href="${esc(site)}" style="color:#93a08f">${esc(site.replace(/^https?:\/\//, ""))}</a>.</p>
 </div></div>`;
const btn = (href: string, label: string) => `<a href="${esc(href)}" style="background:#ff8a1f;color:#1a1005;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px;display:inline-block">${esc(label)}</a>`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: u } = await asUser.auth.getUser();
    const uid = u?.user?.id;
    if (!uid) return json({ error: "Sign in required" }, 401);

    const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("FROM_EMAIL"), site = (Deno.env.get("SITE_URL") ?? "").replace(/\/$/, "");
    if (!key || !from) return json({ error: "RESEND_API_KEY / FROM_EMAIL not configured" }, 500);

    const body = await req.json();
    const kind = String(body.kind ?? ""), id = String(body.id ?? ""), date = String(body.date ?? "");
    if (!UUID.test(id) || (kind !== "meetup" && kind !== "event")) return json({ error: "Bad request" }, 400);

    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: p } = await db.from("profiles").select("email,display_name").eq("id", uid).maybeSingle();
    if (!p?.email) return json({ error: "No email on file" }, 400);
    const fresh = (t: string) => Date.now() - new Date(t).getTime() < RECENT_MS;

    let subject = "", inner = "", att: { filename: string; content: string } | null = null;
    const hi = `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#d5ddd1">Hey ${esc(p.display_name || "runner")}, thanks for joining us. Here are your details:</p>`;
    const card = (title: string, rows: string[]) => `<div style="padding:14px 16px;background:#0f1711;border-left:3px solid #ff8a1f;border-radius:6px">
      <div style="font-size:18px;font-weight:700;color:#fff">${esc(title)}</div>${rows.map((r) => `<div style="margin-top:6px;font-size:15px;color:#eef2e9">${r}</div>`).join("")}</div>`;

    if (kind === "meetup") {
      if (!DAY.test(date)) return json({ error: "Bad date" }, 400);
      const { data: r } = await db.from("rsvps").select("created_at").eq("meetup_id", id).eq("occurs_on", date).eq("user_id", uid).maybeSingle();
      if (!r || !fresh(r.created_at)) return json({ sent: false, reason: "No recent RSVP" });
      const { data: m } = await db.from("meetups").select("*").eq("id", id).maybeSingle();
      if (!m) return json({ error: "Meetup not found" }, 404);
      const w = wall(new Date(m.starts_at)), [y, mo, d] = date.split("-").map(Number);
      const start = zonedToUtc(y, mo, d, w.h, w.mi), end = new Date(start.getTime() + (m.duration_min || 90) * 60000);
      subject = `You're in: ${m.title} (${fmtWhen(start)})`;
      inner = hi + card(m.title, [`🕗 ${esc(fmtWhen(start))}`, ...(m.location ? [`📍 ${esc(m.location)}`] : [])]) +
        (m.description ? `<p style="margin:14px 0 0;font-size:14px;line-height:1.6;color:#d5ddd1">${esc(m.description).replace(/\n/g, "<br>")}</p>` : "") +
        `<p style="margin:22px 0 0">${/^https?:\/\//.test(m.map_url || "") ? btn(m.map_url, "Map / route") + "&nbsp;&nbsp;" : ""}${btn(site + `/#/meetup/${id}/${date}`, "View meetup")}</p>
         <p style="margin:16px 0 0;font-size:13px;color:#93a08f">We'll send a reminder the day before. A calendar file is attached.</p>`;
      att = { filename: "taco-run.ics", content: b64(ics(id + date, m.title, m.location, `DTSTART:${icsStamp(start)}\r\nDTEND:${icsStamp(end)}`)) };
    } else {
      const { data: r } = await db.from("event_attendees").select("created_at,status").eq("event_id", id).eq("user_id", uid).maybeSingle();
      if (!r || r.status !== "going" || !fresh(r.created_at)) return json({ sent: false, reason: "No recent RSVP" });
      const { data: e } = await db.from("events").select("*").eq("id", id).maybeSingle();
      if (!e) return json({ error: "Event not found" }, 404);
      const last = e.ends_on || e.starts_on, endEx = new Date(new Date(last + "T00:00:00Z").getTime() + 864e5).toISOString().slice(0, 10).replace(/-/g, "");
      const when = e.ends_on && e.ends_on !== e.starts_on ? `${fmtDay(e.starts_on)} to ${fmtDay(e.ends_on)}` : fmtDay(e.starts_on);
      subject = `You're in: ${e.title}`;
      inner = hi + card(`${e.emoji || "🏁"} ${e.title}`, [`📅 ${esc(when)}${e.time_note ? " · " + esc(e.time_note) : ""}`, ...(e.location ? [`📍 ${esc(e.location)}`] : []), ...(e.distances ? [`🏃 ${esc(e.distances)}`] : [])]) +
        `<p style="margin:22px 0 0">${/^https?:\/\//.test(e.registration_url || "") ? btn(e.registration_url, "Register for the race") + "&nbsp;&nbsp;" : ""}${btn(site + `/#/event/${id}`, "View event")}</p>
         <p style="margin:16px 0 0;font-size:13px;color:#93a08f">${e.registration_url ? "Remember to register on the official site too, since RSVPing here only tells the club you're coming." : "We'll send a reminder the day before."} A calendar file is attached.</p>`;
      att = { filename: "taco-event.ics", content: b64(ics(id, e.title, e.location, `DTSTART;VALUE=DATE:${e.starts_on.replace(/-/g, "")}\r\nDTEND;VALUE=DATE:${endEx}`)) };
    }

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [p.email], subject, html: shell(inner, site), attachments: att ? [att] : [] }),
    });
    if (!res.ok) return json({ error: "Email provider error: " + (await res.text()).slice(0, 200) }, 502);
    return json({ sent: true });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
