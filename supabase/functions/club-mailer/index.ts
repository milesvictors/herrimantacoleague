// Weekly recap + RSVP reminder emails. Called by pg_cron (x-cron-secret) or by the admin (JWT).
//   { kind: "recap" }                 weekly recap to everyone with recap emails on (once per day max)
//   { kind: "recap", test: true }     send the recap only to the signed-in admin (preview)
//   { kind: "recap", force: true }    send even if one already went out today
//   { kind: "reminders" }             "you're in for tomorrow" emails (meetups ~24h out, big events the day before)
// Secrets: RESEND_API_KEY, FROM_EMAIL, SITE_URL (same as the other functions).
import { createClient } from "npm:@supabase/supabase-js@2";

const TZ = "America/Denver";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* ---------- time helpers (club time is Mountain; the function itself runs in UTC) ---------- */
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
const pad = (n: number) => String(n).padStart(2, "0");
const keyOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const addDays = (key: string, n: number) => { const [y, m, d] = key.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return keyOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };
const todayKey = (now = new Date()) => { const w = wall(now); return keyOf(w.y, w.m, w.d); };
const fmtWhen = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
const fmtDay = (key: string) => new Date(key + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

// Occurrences of a meetup whose start instant lies in [from, to]. Mirrors occurrences() in js/lib.js.
function occurrences(m: any, from: Date, to: Date) {
  const out: { start: Date; date: string }[] = [];
  const s = wall(new Date(m.starts_at));
  const cancelled = new Set<string>(m.cancelled_dates ?? []);
  const until: string | null = m.recurrence_until ?? null;
  const push = (y: number, mo: number, d: number) => {
    const k = keyOf(y, mo, d); const start = zonedToUtc(y, mo, d, s.h, s.mi);
    if (start >= from && start <= to && !cancelled.has(k) && (!until || k <= until)) out.push({ start, date: k });
  };
  const rec = m.recurrence ?? "none";
  if (rec === "none") { push(s.y, s.m, s.d); return out; }
  if (rec === "weekly" || rec === "biweekly") {
    const step = rec === "weekly" ? 7 : 14; let k = keyOf(s.y, s.m, s.d);
    for (let i = 0; i < 900; i++) {
      const [y, mo, d] = k.split("-").map(Number);
      if (zonedToUtc(y, mo, d, s.h, s.mi) > to) break;
      push(y, mo, d); k = addDays(k, step);
    }
    return out;
  }
  const n = Math.min(5, Math.ceil(s.d / 7)), wd = new Date(Date.UTC(s.y, s.m - 1, s.d)).getUTCDay();
  for (let k = 0; k < 60; k++) {
    const first = new Date(Date.UTC(s.y, s.m - 1 + k, 1));
    let day = 1 + ((wd - first.getUTCDay() + 7) % 7) + (n - 1) * 7;
    const dim = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    if (day > dim) day -= 7;
    const y = first.getUTCFullYear(), mo = first.getUTCMonth() + 1;
    if (keyOf(y, mo, day) < keyOf(s.y, s.m, s.d)) continue;
    if (zonedToUtc(y, mo, day, s.h, s.mi) > to) break;
    push(y, mo, day);
  }
  return out;
}

const METRIC: Record<string, { unit: string; dec: number }> = { loops: { unit: "loops", dec: 1 }, vert: { unit: "ft", dec: 0 }, distance: { unit: "mi", dec: 1 } };
const fmtAmt = (n: number, metric: string) => {
  const m = METRIC[metric] ?? METRIC.loops;
  const v = Number(n.toFixed(m.dec)); return `${v.toLocaleString("en-US")} ${m.unit}`;
};

/* ---------- email chrome ---------- */
const shell = (eyebrow: string, title: string, inner: string, site: string, why: string) => `
<div style="background:#0c110e;padding:28px 12px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
 <div style="max-width:560px;margin:0 auto;background:#151d17;border:1px solid #263229;border-radius:16px;padding:30px;color:#eef2e9">
  <div style="font-size:20px;font-weight:800;letter-spacing:.04em;text-transform:uppercase">🌮 Herriman <span style="color:#ff8a1f">Taco</span> League</div>
  <div style="margin-top:20px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#c6f135">${esc(eyebrow)}</div>
  <h1 style="margin:6px 0 16px;font-size:25px;line-height:1.2;color:#fff">${esc(title)}</h1>
  ${inner}
  <p style="margin:30px 0 0;font-size:12px;line-height:1.5;color:#93a08f">${esc(why)} <a href="${esc(site)}/#/profile" style="color:#93a08f">Change your email settings</a> anytime.</p>
 </div></div>`;
const h2 = (t: string) => `<div style="margin:24px 0 8px;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#c6f135">${esc(t)}</div>`;
const btn = (href: string, label: string) => `<a href="${esc(href)}" style="background:#ff8a1f;color:#1a1005;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px;display:inline-block">${esc(label)}</a>`;
const line = (html: string) => `<div style="padding:9px 0;border-top:1px solid #263229;font-size:14px;line-height:1.5;color:#d5ddd1">${html}</div>`;

async function sendBatch(key: string, from: string, msgs: { to: string; subject: string; html: string }[]) {
  let sent = 0;
  for (let i = 0; i < msgs.length; i += 100) {
    const batch = msgs.slice(i, i + 100).map((m) => ({ from, to: [m.to], subject: m.subject, html: m.html }));
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(batch),
    });
    if (!res.ok) throw new Error(`Resend: ${await res.text()}`);
    sent += batch.length;
  }
  return sent;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // who is calling? cron secret, or the admin
    let adminEmail = "";
    const secret = req.headers.get("x-cron-secret");
    let isCron = false;
    if (secret) { const { data } = await db.rpc("cron_ok", { s: secret }); isCron = data === true; }
    if (!isCron) {
      const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
      const { data: ok } = await asUser.rpc("is_admin");
      if (!ok) return json({ error: "Admins only" }, 403);
      adminEmail = (await asUser.auth.getUser()).data.user?.email ?? "";
    }

    const body = await req.json().catch(() => ({}));
    const kind = body.kind;
    const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("FROM_EMAIL"), site = (Deno.env.get("SITE_URL") ?? "").replace(/\/$/, "");
    if (!key || !from) return json({ error: "RESEND_API_KEY / FROM_EMAIL not configured" }, 500);
    const now = new Date(), today = todayKey(now);

    /* ================= weekly recap ================= */
    if (kind === "recap") {
      const test = body.test === true;
      if (test && !adminEmail) return json({ error: "Test sends need an admin sign-in" }, 400);
      if (!test && !body.force) {
        const { data: done } = await db.from("email_log").select("key").eq("kind", "recap").eq("key", today).maybeSingle();
        if (done) return json({ skipped: "A recap already went out today", sent: 0 });
      }
      const weekAgo = addDays(today, -7), weekAhead = new Date(now.getTime() + 7 * 864e5), soon = addDays(today, 45);

      const [pr, ch, mt, ev, an] = await Promise.all([
        db.from("profiles").select("id,email,display_name,recap_opt_in"),
        db.from("challenges").select("id,title,emoji,metric,start_date,end_date,status,goal,archived").neq("status", "draft").eq("archived", false),
        db.from("meetups").select("*"),
        db.from("events").select("*").eq("published", true).gte("starts_on", today).lte("starts_on", soon).order("starts_on"),
        db.from("announcements").select("subject,body,created_at,challenge_id").is("challenge_id", null).gte("created_at", new Date(now.getTime() - 7 * 864e5).toISOString()).order("created_at", { ascending: false }).limit(3),
      ]);
      for (const r of [pr, ch, mt, ev, an]) if (r.error) return json({ error: r.error.message }, 500);

      const live = (ch.data ?? []).filter((c: any) => c.status === "published" && c.start_date <= today && c.end_date >= today);
      const liveIds = live.map((c: any) => c.id);
      const [lg, pa] = liveIds.length
        ? await Promise.all([db.from("loop_logs").select("user_id,challenge_id,loops,logged_on").in("challenge_id", liveIds), db.from("challenge_participants").select("user_id,challenge_id").in("challenge_id", liveIds)])
        : [{ data: [] as any[] }, { data: [] as any[] }];
      const names = new Map((pr.data ?? []).map((p: any) => [p.id, p.display_name || "Runner"]));

      // per challenge: totals, this week's totals, standings
      const stand = live.map((c: any) => {
        const tot = new Map<string, number>(), wk = new Map<string, number>();
        (lg.data ?? []).filter((l: any) => l.challenge_id === c.id).forEach((l: any) => {
          tot.set(l.user_id, (tot.get(l.user_id) ?? 0) + Number(l.loops));
          if (l.logged_on > weekAgo) wk.set(l.user_id, (wk.get(l.user_id) ?? 0) + Number(l.loops));
        });
        const rank = [...tot.entries()].sort((a, b) => b[1] - a[1]);
        const weekTotal = [...wk.values()].reduce((a, b) => a + b, 0);
        const runners = new Set((pa.data ?? []).filter((p: any) => p.challenge_id === c.id).map((p: any) => p.user_id)).size;
        return { c, tot, wk, rank, weekTotal, runners };
      });

      const meets: { when: Date; m: any }[] = [];
      (mt.data ?? []).forEach((m: any) => occurrences(m, now, weekAhead).forEach((o) => meets.push({ when: o.start, m })));
      meets.sort((a, b) => a.when.getTime() - b.when.getTime());
      const events = ev.data ?? [], news = an.data ?? [];

      const hasContent = stand.length || meets.length || events.length || news.length;
      if (!hasContent) return json({ sent: 0, skipped: "Nothing to report this week" });

      const people = test ? [{ id: "", email: adminEmail, display_name: "you (test)" }] : (pr.data ?? []).filter((p: any) => p.recap_opt_in && p.email);
      const msgs = people.map((p: any) => {
        let inner = `<p style="margin:0 0 6px;font-size:15px;color:#d5ddd1">Hey ${esc(p.display_name || "runner")}, here's your week at the Taco League.</p>`;

        const mine = stand.filter((s: any) => s.tot.has(p.id) || s.wk.has(p.id));
        if (mine.length) {
          inner += h2("Your week");
          inner += mine.map((s: any) => {
            const pos = s.rank.findIndex(([u]: any) => u === p.id) + 1;
            return line(`<b style="color:#fff">${esc(s.c.emoji)} ${esc(s.c.title)}</b><br>${fmtAmt(s.wk.get(p.id) ?? 0, s.c.metric)} this week · ${fmtAmt(s.tot.get(p.id) ?? 0, s.c.metric)} total${pos ? ` · <b style="color:#ff8a1f">#${pos}</b> of ${s.rank.length}` : ""}`);
          }).join("");
        }
        if (stand.length) {
          inner += h2("Standings");
          inner += stand.map((s: any) => line(`<b style="color:#fff">${esc(s.c.emoji)} ${esc(s.c.title)}</b> <span style="color:#93a08f">· ${s.runners} runners · club logged ${fmtAmt(s.weekTotal, s.c.metric)} this week · ends ${esc(fmtDay(s.c.end_date))}</span>`
            + (s.rank.length ? "<br>" + s.rank.slice(0, 5).map(([u, v]: any, i: number) => `${i + 1}. ${esc(names.get(u))} — ${fmtAmt(v, s.c.metric)}`).join("<br>") : `<br><span style="color:#93a08f">No entries yet — be the first!</span>`))).join("");
        }
        if (meets.length) {
          inner += h2("This week's meetups");
          inner += meets.slice(0, 8).map(({ when, m }) => line(`<b style="color:#fff">${esc(m.title)}</b><br>${esc(fmtWhen(when))}${m.location ? ` · ${esc(m.location)}` : ""}`)).join("");
        }
        if (events.length) {
          inner += h2("Coming up");
          inner += events.slice(0, 5).map((e: any) => line(`${esc(e.emoji)} <b style="color:#fff">${esc(e.title)}</b><br>${esc(fmtDay(e.starts_on))}${e.ends_on && e.ends_on !== e.starts_on ? ` – ${esc(fmtDay(e.ends_on))}` : ""}${e.location ? ` · ${esc(e.location)}` : ""}${e.registration_deadline ? `<br><span style="color:#ff8a1f">Register by ${esc(fmtDay(e.registration_deadline))}</span>` : ""}`)).join("");
        }
        if (news.length) {
          inner += h2("News");
          inner += news.map((n: any) => line(`<b style="color:#fff">${esc(n.subject)}</b><br>${esc(String(n.body).slice(0, 220))}${String(n.body).length > 220 ? "…" : ""}`)).join("");
        }
        inner += `<p style="margin:26px 0 0">${btn(site || "#", "Open the club")}</p>`;
        return { to: p.email as string, subject: `🌮 Your Taco League week — ${fmtDay(today)}`, html: shell("Weekly recap", "The week in tacos", inner, site, "You're getting this weekly recap because you're a Herriman Taco League member.") };
      });
      if (!msgs.length) return json({ sent: 0 });
      const sent = await sendBatch(key, from, msgs);
      if (!test) await db.from("email_log").upsert({ kind: "recap", key: today, sent_count: sent, ran_at: new Date().toISOString() });
      return json({ sent, test });
    }

    /* ================= RSVP reminders ================= */
    if (kind === "reminders") {
      const out = { meetups: 0, events: 0 };
      const { data: profs } = await db.from("profiles").select("id,email,display_name,reminder_opt_in");
      const who = new Map((profs ?? []).filter((p: any) => p.reminder_opt_in && p.email).map((p: any) => [p.id, p]));
      const msgs: { to: string; subject: string; html: string }[] = [];
      const markR: { meetup_id: string; occurs_on: string; user_id: string }[] = [];
      const markE: { event_id: string; user_id: string }[] = [];

      // meetups starting 2–24 hours from now
      const { data: mt } = await db.from("meetups").select("*");
      const lo = new Date(now.getTime() + 2 * 36e5), hi = new Date(now.getTime() + 24 * 36e5);
      for (const m of mt ?? []) {
        for (const o of occurrences(m, lo, hi)) {
          const { data: rs } = await db.from("rsvps").select("user_id").eq("meetup_id", m.id).eq("occurs_on", o.date).is("reminded_at", null);
          const going = (rs ?? []).length;
          for (const r of rs ?? []) {
            const p: any = who.get(r.user_id); markR.push({ meetup_id: m.id, occurs_on: o.date, user_id: r.user_id });
            if (!p) continue;
            const details = String(m.description ?? "").slice(0, 300);
            const inner = `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#d5ddd1">Hey ${esc(p.display_name || "runner")} — you said you're in. Here's your reminder:</p>
              <div style="padding:14px 16px;background:#0f1711;border-left:3px solid #ff8a1f;border-radius:6px">
              <div style="font-size:18px;font-weight:700;color:#fff">${esc(m.title)}</div>
              <div style="margin-top:6px;font-size:15px;color:#eef2e9">🕗 ${esc(fmtWhen(o.start))}</div>
              ${m.location ? `<div style="margin-top:4px;font-size:15px;color:#eef2e9">📍 ${esc(m.location)}</div>` : ""}
              ${going > 1 ? `<div style="margin-top:4px;font-size:13px;color:#93a08f">${going} runners are in</div>` : ""}</div>
              ${details ? `<p style="margin:14px 0 0;font-size:14px;line-height:1.6;color:#d5ddd1">${esc(details).replace(/\n/g, "<br>")}</p>` : ""}
              <p style="margin:22px 0 0">${m.map_url ? btn(m.map_url, "Map / route") + "&nbsp;&nbsp;" : ""}${btn(site + "/#/events", "See all meetups")}</p>`;
            msgs.push({ to: p.email, subject: `⏰ Tomorrow: ${m.title} — ${fmtWhen(o.start)}`, html: shell("RSVP reminder", "See you out there", inner, site, "You're getting this because you RSVP'd to this meetup.") });
            out.meetups++;
          }
        }
      }

      // big events happening tomorrow (sent from 8am Mountain on)
      if (wall(now).h >= 8) {
        const tomorrow = addDays(today, 1);
        const { data: ev } = await db.from("events").select("*").eq("published", true).eq("starts_on", tomorrow);
        for (const e of ev ?? []) {
          const { data: at } = await db.from("event_attendees").select("user_id").eq("event_id", e.id).eq("status", "going").is("reminded_at", null);
          for (const a of at ?? []) {
            const p: any = who.get(a.user_id); markE.push({ event_id: e.id, user_id: a.user_id });
            if (!p) continue;
            const inner = `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#d5ddd1">Hey ${esc(p.display_name || "runner")} — <b>${esc(e.title)}</b> is tomorrow. You're on the going list!</p>
              <div style="padding:14px 16px;background:#0f1711;border-left:3px solid #ff8a1f;border-radius:6px">
              <div style="font-size:18px;font-weight:700;color:#fff">${esc(e.emoji)} ${esc(e.title)}</div>
              <div style="margin-top:6px;font-size:15px;color:#eef2e9">📅 ${esc(fmtDay(e.starts_on))}${e.ends_on && e.ends_on !== e.starts_on ? ` – ${esc(fmtDay(e.ends_on))}` : ""}${e.time_note ? ` · ${esc(e.time_note)}` : ""}</div>
              ${e.location ? `<div style="margin-top:4px;font-size:15px;color:#eef2e9">📍 ${esc(e.location)}</div>` : ""}</div>
              <p style="margin:22px 0 0">${btn(site + "/#/event/" + e.id, "Event details")}</p>`;
            msgs.push({ to: p.email, subject: `⏰ Tomorrow: ${e.title}`, html: shell("Event reminder", "Race day is almost here", inner, site, "You're getting this because you marked yourself as going.") });
            out.events++;
          }
        }
      }

      if (msgs.length) await sendBatch(key, from, msgs);
      const stamp = new Date().toISOString();
      for (const r of markR) await db.from("rsvps").update({ reminded_at: stamp }).eq("meetup_id", r.meetup_id).eq("occurs_on", r.occurs_on).eq("user_id", r.user_id);
      for (const r of markE) await db.from("event_attendees").update({ reminded_at: stamp }).eq("event_id", r.event_id).eq("user_id", r.user_id);
      return json({ sent: msgs.length, ...out });
    }

    return json({ error: "kind must be 'recap' or 'reminders'" }, 400);
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
