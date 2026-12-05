// Announce a challenge, event or meetup by email. Admin only.
//   { kind: "challenge"|"event"|"meetup", id, date?: "YYYY-MM-DD" (meetups), message?: string,
//     test?: true (send only to the admin), members?: boolean (default true), extra_emails?: string[] }
// Members are everyone with announcement emails on. Extra emails are people who are not members yet.
// Secrets: RESEND_API_KEY, FROM_EMAIL, SITE_URL.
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
const fmtDay = (key: string) => new Date(key + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "long", day: "numeric", year: "numeric" });
const fmtShort = (key: string) => new Date(key + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const range = (a: string, b?: string | null) => (b && b !== a ? `${fmtDay(a)} to ${fmtDay(b)}` : fmtDay(a));
const plain = (s: string, n: number) => {
  const t = String(s ?? "").replace(/^#+\s*/gm, "").replace(/^[-*]\s+/gm, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s*\n+\s*/g, " ").trim();
  return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, "") + "..." : t;
};
const REC: Record<string, string> = { weekly: "Every week", biweekly: "Every 2 weeks", monthly: "Monthly" };
const METRIC_LABEL: Record<string, string> = { loops: "Loops", vert: "Vertical feet", distance: "Miles", distance_km: "Kilometers" };

const shell = (eyebrow: string, title: string, inner: string, why: string) => `
<div style="background:#0c110e;padding:28px 12px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
 <div style="max-width:560px;margin:0 auto;background:#151d17;border:1px solid #263229;border-radius:16px;padding:30px;color:#eef2e9">
  <div style="font-size:20px;font-weight:800;letter-spacing:.04em;text-transform:uppercase">🌮 Herriman <span style="color:#ff8a1f">Taco</span> League</div>
  <div style="margin-top:20px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#c6f135">${esc(eyebrow)}</div>
  <h1 style="margin:6px 0 16px;font-size:25px;line-height:1.2;color:#fff">${esc(title)}</h1>
  ${inner}
  <p style="margin:30px 0 0;font-size:12px;line-height:1.5;color:#93a08f">${esc(why)}</p>
 </div></div>`;
const btn = (href: string, label: string) => `<a href="${esc(href)}" style="background:#ff8a1f;color:#1a1005;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:10px;display:inline-block">${esc(label)}</a>`;
const row = (t: string) => `<div style="margin-top:6px;font-size:15px;color:#eef2e9">${t}</div>`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: isAdmin } = await asUser.rpc("is_admin");
    if (!isAdmin) return json({ error: "Admins only" }, 403);
    const adminEmail = (await asUser.auth.getUser()).data.user?.email ?? "";

    const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("FROM_EMAIL"), site = (Deno.env.get("SITE_URL") ?? "").replace(/\/$/, "");
    if (!key || !from) return json({ error: "RESEND_API_KEY / FROM_EMAIL not configured" }, 500);

    const body = await req.json();
    const kind = String(body.kind ?? ""), id = String(body.id ?? ""), date = String(body.date ?? "");
    const message = String(body.message ?? "").slice(0, 1000);
    const test = body.test === true, toMembers = body.members !== false;
    if (!UUID.test(id) || !["challenge", "event", "meetup"].includes(kind)) return json({ error: "Bad request" }, 400);

    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    let subject = "", eyebrow = "", title = "", inner = "", link = "", cta = "";
    const intro = (who: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#d5ddd1">${who}</p>`;
    const note = message ? `<p style="margin:0 0 16px;padding:12px 14px;border-left:3px solid #ff8a1f;background:#0f1711;font-size:15px;line-height:1.6;color:#eef2e9">${esc(message).replace(/\n/g, "<br>")}</p>` : "";
    const card = (name: string, rows: string[], img = "") => `<div style="padding:14px 16px;background:#0f1711;border-left:3px solid #ff8a1f;border-radius:6px">
      ${img ? `<img src="${esc(img)}" alt="" style="width:100%;max-height:220px;object-fit:cover;border-radius:8px;margin-bottom:12px;display:block">` : ""}
      <div style="font-size:18px;font-weight:700;color:#fff">${esc(name)}</div>${rows.join("")}</div>`;

    if (kind === "challenge") {
      const { data: c } = await db.from("challenges").select("*").eq("id", id).maybeSingle();
      if (!c) return json({ error: "Challenge not found" }, 404);
      if (c.status === "draft" && !test) return json({ error: "Publish the challenge before announcing it" }, 400);
      const what = c.kind === "punchcard" ? `${c.slot_count} day punch card (${c.metric === "distance_km" ? "km" : "miles"})` : (METRIC_LABEL[c.metric] ?? "Loops");
      subject = `${c.emoji} New challenge: ${c.title}`; eyebrow = "New challenge"; title = `${c.emoji} ${c.title}`;
      link = `${site}/s/challenge/${id}`; cta = "See the challenge and join";
      inner = (c.tagline ? `<p style="margin:0 0 14px;font-size:16px;color:#d5ddd1">${esc(c.tagline)}</p>` : "") + note +
        card(c.title, [row(`📅 ${esc(range(c.start_date, c.end_date))}`), row(`🏷 ${esc(what)}`), ...(c.location ? [row(`📍 ${esc(c.location)}`)] : [])]) +
        (c.description ? `<p style="margin:14px 0 0;font-size:14px;line-height:1.6;color:#d5ddd1">${esc(plain(c.description, 420))}</p>` : "");
    } else if (kind === "event") {
      const { data: e } = await db.from("events").select("*").eq("id", id).maybeSingle();
      if (!e) return json({ error: "Event not found" }, 404);
      if (e.published === false && !test) return json({ error: "Publish the event before announcing it" }, 400);
      subject = `${e.emoji || "🏁"} ${e.title} (${fmtShort(e.starts_on)})`; eyebrow = "On the calendar"; title = `${e.emoji || "🏁"} ${e.title}`;
      link = `${site}/s/event/${id}`; cta = "See the event and RSVP";
      inner = note + card(e.title, [row(`📅 ${esc(range(e.starts_on, e.ends_on))}${e.time_note ? " · " + esc(e.time_note) : ""}`),
        ...(e.location ? [row(`📍 ${esc(e.location)}`)] : []), ...(e.distances ? [row(`🏃 ${esc(e.distances)}`)] : []), ...(e.cost ? [row(`💵 ${esc(e.cost)}`)] : []),
        ...(e.registration_deadline ? [`<div style="margin-top:6px;font-size:14px;color:#ff8a1f">⏳ Register by ${esc(fmtDay(e.registration_deadline))}</div>`] : [])],
        /^https:\/\//.test(e.image_url || "") ? e.image_url : "") +
        (e.description ? `<p style="margin:14px 0 0;font-size:14px;line-height:1.6;color:#d5ddd1">${esc(plain(e.description, 420))}</p>` : "");
    } else {
      const { data: m } = await db.from("meetups").select("*").eq("id", id).maybeSingle();
      if (!m) return json({ error: "Meetup not found" }, 404);
      const w = wall(new Date(m.starts_at));
      const useDate = DAY.test(date) ? date : `${w.y}-${String(w.m).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;
      const [y, mo, d] = useDate.split("-").map(Number);
      const start = zonedToUtc(y, mo, d, w.h, w.mi);
      const rec = REC[m.recurrence] ?? "";
      subject = `🏃 Group run: ${m.title} (${new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" }).format(start)})`;
      eyebrow = "Group run"; title = m.title;
      link = `${site}/s/meetup/${id}/${useDate}`; cta = "See the run and RSVP";
      inner = note + card(m.title, [row(`🕗 ${esc(fmtWhen(start))}`), ...(m.location ? [row(`📍 ${esc(m.location)}`)] : []), ...(rec ? [row(`🔁 ${esc(rec)}`)] : [])],
        /^https:\/\//.test(m.image_url || "") ? m.image_url : "") +
        (m.description ? `<p style="margin:14px 0 0;font-size:14px;line-height:1.6;color:#d5ddd1">${esc(plain(m.description, 420))}</p>` : "");
    }

    const build = (who: string, why: string, extra: boolean) => ({
      html: shell(eyebrow, title, intro(who) + inner + `<p style="margin:24px 0 0">${btn(link, cta)}</p>` +
        (extra ? `<p style="margin:12px 0 0;font-size:13px;color:#93a08f">New to the club? Joining is free. You will make an account first, then your RSVP is saved.</p>` : "") +
        `<p style="margin:14px 0 0;font-size:12px;color:#93a08f;word-break:break-all">Link: ${esc(link)}</p>`, why),
    });
    const memberWhy = "You're getting this because you're a Herriman Taco League member with announcement emails turned on. You can change that in your profile.";
    const guestWhy = "A friend at the Herriman Taco League thought you would enjoy this. This is a one-time note. If it's not for you, just ignore it.";

    type Msg = { from: string; to: string[]; subject: string; html: string };
    const msgs: Msg[] = [];
    let memberCount = 0, extraCount = 0, alreadyMembers = 0;
    const subj = (s: string) => (test ? `[Test] ${s}` : s);

    if (test) {
      if (!adminEmail) return json({ error: "No admin email" }, 400);
      msgs.push({ from, to: [adminEmail], subject: subj(subject), html: build("Hey, here is how the announcement will look.", memberWhy, false).html });
    } else {
      const { data: all } = await db.from("profiles").select("email,display_name,email_opt_in");
      const known = new Set((all ?? []).map((p: any) => String(p.email ?? "").toLowerCase()));
      if (toMembers) {
        for (const p of (all ?? []).filter((p: any) => p.email_opt_in && p.email)) {
          msgs.push({ from, to: [p.email], subject, html: build(`Hey ${esc(p.display_name || "runner")}, new from the club:`, memberWhy, false).html }); memberCount++;
        }
      }
      const raw: string[] = (Array.isArray(body.extra_emails) ? body.extra_emails : []).map((e: unknown) => String(e).trim().toLowerCase());
      const valid = [...new Set(raw.filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))].slice(0, 200);
      for (const e of valid) {
        if (known.has(e)) { alreadyMembers++; continue; }
        msgs.push({ from, to: [e], subject, html: build("Hi there, you're invited:", guestWhy, true).html }); extraCount++;
      }
      if (!msgs.length) return json({ error: "No one to send to", sent: 0, already_members: alreadyMembers }, 400);
    }

    let sent = 0;
    for (let i = 0; i < msgs.length; i += 100) {
      const batch = msgs.slice(i, i + 100);
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(batch),
      });
      if (!res.ok) return json({ error: "Email provider error: " + (await res.text()).slice(0, 200), sent }, 502);
      sent += batch.length;
    }
    if (!test) await db.from("promo_sends").insert({ kind, item_id: id, sent_by: adminEmail, sent_count: memberCount, extra_count: extraCount });
    return json({ sent, members: memberCount, extra: extraCount, already_members: alreadyMembers, test });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
