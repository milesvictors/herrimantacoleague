import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { CONFIG } from './config.js';

export const configured = !!CONFIG.SUPABASE_URL && !CONFIG.SUPABASE_URL.includes('YOUR-PROJECT');
export const sb = configured
  ? createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, { auth: { flowType: 'pkce' } })
  : null;

// shared session context
export const ctx = { user: null, profile: null, isAdmin: false };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const linkifyEsc = (s) => esc(s).replace(/(https?:\/\/[^\s<]+)/g,
  (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);

// tiny safe formatter: "## Heading", "- bullet", blank-line paragraphs, auto-links
export function richText(text) {
  const out = []; let list = false;
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trimEnd();
    if (/^\s*[-*] /.test(line)) {
      if (!list) { out.push('<ul>'); list = true; }
      out.push(`<li>${linkifyEsc(line.replace(/^\s*[-*] /, ''))}</li>`); continue;
    }
    if (list) { out.push('</ul>'); list = false; }
    if (/^##\s+/.test(line)) out.push(`<h4>${linkifyEsc(line.replace(/^##\s+/, ''))}</h4>`);
    else if (line.trim()) out.push(`<p>${linkifyEsc(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('');
}

const pad = (n) => String(n).padStart(2, '0');
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const fmtDate = (s, opts = { month: 'short', day: 'numeric' }) =>
  s ? new Date(s + 'T12:00:00').toLocaleDateString(undefined, opts) : '';
export const fmtRange = (a, b) =>
  `${fmtDate(a)} – ${fmtDate(b, { month: 'short', day: 'numeric', year: 'numeric' })}`;
export const fmtN = (n) => Number(n ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
export const avatarHtml = (name, url, cls = '') => url
  ? `<span class="avatar ${cls}"><img src="${String(url).replace(/"/g, '&quot;')}" alt="" loading="lazy"></span>`
  : `<span class="avatar ${cls}">${initials(name).replace(/[<>&]/g, '')}</span>`;
// Center-crop a photo to a small square JPEG so uploads stay tiny.
export async function squarePhoto(file, size = 320) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height), c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, size, size);
  return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not read that image'))), 'image/jpeg', 0.86));
}
// Scale a photo so its longest side is at most `max` px (JPEG), for feed posts.
export async function fitPhoto(file, max = 1280) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not read that image'))), 'image/jpeg', 0.82));
}
export const initials = (n) => (n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

// upcoming | active | ended | draft
export function phase(c) {
  if (c.status === 'draft') return 'draft';
  const t = today();
  if (c.status === 'completed' || t > c.end_date) return 'ended';
  if (t < c.start_date) return 'upcoming';
  return 'active';
}
export const PHASE_LABEL = { upcoming: 'Upcoming', active: 'Live now', ended: 'Finished', draft: 'Draft' };

export function toast(msg, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`; el.textContent = msg;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3700);
}

export function stravaInfo(url) {
  try {
    const u = new URL(url);
    if (!/(^|\.)strava\.com$/.test(u.hostname)) return null;
    const m = u.pathname.match(/\/(routes|activities)\/(\d+)/);
    return m ? { type: m[1] === 'routes' ? 'route' : 'activity', id: m[2] } : null;
  } catch { return null; }
}
export const stravaEmbedHtml = (i) =>
  `<div class="strava-embed-placeholder" data-embed-type="${i.type}" data-embed-id="${i.id}" data-style="standard" data-from-embed="false"></div>`;

// Strava's embed script only scans on load, so re-inject it after rendering placeholders.
export function mountStrava(root) {
  if (!root.querySelector('.strava-embed-placeholder')) return;
  document.querySelectorAll('script[data-strava]').forEach((s) => s.remove());
  const s = document.createElement('script');
  s.src = 'https://strava-embeds.com/embed.js'; s.async = true; s.dataset.strava = '1';
  document.body.appendChild(s);
}

export const isHttp = (u) => /^https?:\/\//i.test(u || '');
export const formObj = (form) => Object.fromEntries(new FormData(form).entries());

/* ---------- run-club helpers ---------- */
export const inline = (t) => linkifyEsc(t).replace(/\n/g, '<br>');
export const fmtDT = (iso) => new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const timeAgo = (iso) => {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso)) / 1000));
  if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`; if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};
export function toLocalInput(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function eventIcs(e) {
  const z = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const t = (s) => String(s || '').replace(/[\\;,]/g, (m) => '\\' + m).replace(/\n/g, '\\n');
  const end = new Date(new Date(e.starts_at).getTime() + (e.duration_min || 120) * 60000);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Herriman Taco League//EN', 'BEGIN:VEVENT', `UID:${e.id}@tacoleague`,
    `DTSTAMP:${z(new Date())}`, `DTSTART:${z(e.starts_at)}`, `DTEND:${z(end)}`, `SUMMARY:${t(e.title)}`,
    `LOCATION:${t(e.location)}`, `DESCRIPTION:${t(e.description)}`, 'END:VEVENT', 'END:VCALENDAR'];
  return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(lines.join('\r\n'));
}
export const nameColor = (n) => { let h = 0; for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 70% 62%)`; };

export const METRICS = {
  loops: { key: 'loops', label: 'Loops', unit: 'loops', one: 'loop', step: 0.5, min: 0.5, max: 200, icon: '🔁', short: 'Loops' },
  vert: { key: 'vert', label: 'Vertical feet', unit: 'ft', one: 'ft', step: 1, min: 1, max: 35000, icon: '⛰️', short: 'Vert ft' },
  distance: { key: 'distance', label: 'Distance (miles)', unit: 'mi', one: 'mi', step: 0.1, min: 0.1, max: 200, icon: '📏', short: 'Miles' },
  distance_km: { key: 'distance_km', label: 'Distance (km)', unit: 'km', one: 'km', step: 0.1, min: 0.1, max: 200, icon: '📏', short: 'Km' },
};
/* ---------- challenge themes ---------- */
// c1 = main accent, c2 = lighter accent, c3 = second accent, glow = soft background wash
const T = (group, label, emoji, c1, c2, c3, glow, deco, title, tagline) => ({ group, label, emoji, c1, c2, c3, glow, deco, suggest: { title, tagline } });
export const THEMES = {
  taco: { group: 'Classic', label: 'Taco League', emoji: '🌮', c1: '', c2: '', c3: '', glow: '', deco: [], suggest: null },
  newyear: T('Holidays', "New Year's", '🎆', '#f5c542', '#ffe08a', '#8ec5ff', 'rgba(245,197,66,.22)', ['🎆', '🥂', '✨'], "New Year's Kickoff", 'Start the year on your feet'),
  valentines: T('Holidays', "Valentine's Day", '💘', '#ff5d8f', '#ff9bb8', '#ffc2d4', 'rgba(255,93,143,.22)', ['💘', '💌', '🌹'], "Valentine's Day Run", 'Fall in love with the miles'),
  stpatricks: T('Holidays', "St. Patrick's Day", '☘️', '#3fcf5f', '#8ae28f', '#f5c542', 'rgba(63,207,95,.22)', ['☘️', '🍀', '🌈'], 'Lucky Miles', 'Chase the rainbow, find the gold'),
  easter: T('Holidays', 'Easter', '🐰', '#b79cff', '#ffd36e', '#8fe3c0', 'rgba(183,156,255,.22)', ['🐰', '🥚', '🌷'], 'Egg-stra Miles', 'Hop to it'),
  cinco: T('Holidays', 'Cinco de Mayo', '🌶️', '#ff5d5d', '#ff9a9a', '#3fcf5f', 'rgba(255,93,93,.2)', ['🌮', '🌶️', '🎉'], 'Cinco de Miles', 'Fiesta on the trails'),
  fourth: T('Holidays', '4th of July', '🎇', '#ff5d5d', '#ff9a9a', '#6fb1ff', 'rgba(111,177,255,.22)', ['🎇', '🇺🇸', '⭐'], 'Fourth of July Firecracker', 'Light up the trails'),
  halloween: T('Holidays', 'Halloween', '🎃', '#ff7518', '#ffa24d', '#a56bff', 'rgba(165,107,255,.22)', ['🎃', '👻', '🦇'], 'Spooky Miles', 'Run before the sun goes down'),
  thanksgiving: T('Holidays', 'Thanksgiving', '🦃', '#e0842f', '#f0b25b', '#d9a15b', 'rgba(224,132,47,.22)', ['🦃', '🍂', '🥧'], 'Gratitude Miles', 'Earn the pie'),
  hanukkah: T('Holidays', 'Hanukkah', '🕎', '#5aa9ff', '#a8d1ff', '#f5c542', 'rgba(90,169,255,.22)', ['🕎', '✨', '💙'], 'Eight Nights of Running', 'One run for every night'),
  christmas: T('Holidays', 'Christmas', '🎄', '#ff5d5d', '#ff9a9a', '#5fd37a', 'rgba(95,211,122,.2)', ['🎄', '⛄', '🎁'], 'Twelve Days of Running', 'Punch your way to Christmas'),
  spring: T('Seasons', 'Spring', '🌷', '#ff8fc1', '#ffc2de', '#8ae28f', 'rgba(255,143,193,.2)', ['🌷', '🌼', '🦋'], 'Spring Into Miles', 'The trails are waking up'),
  summer: T('Seasons', 'Summer', '☀️', '#ffb020', '#ffd36e', '#4fd1e8', 'rgba(255,176,32,.22)', ['☀️', '🌻', '🍉'], 'Summer Sizzle', 'Early starts, long days'),
  autumn: T('Seasons', 'Autumn', '🍂', '#e0842f', '#f0b25b', '#c9622f', 'rgba(224,132,47,.22)', ['🍂', '🍁', '🍄'], 'Fall Color Miles', 'Crisp air and golden trails'),
  winter: T('Seasons', 'Winter', '❄️', '#7cc8ff', '#bfe3ff', '#e8f4ff', 'rgba(124,200,255,.22)', ['❄️', '⛄', '🧣'], 'Winter Warriors', 'Cold toes, warm hearts'),
  redrock: T('Vibes', 'Red Rock Desert', '🏜️', '#e5703a', '#f2a273', '#f5c542', 'rgba(229,112,58,.24)', ['🏜️', '🌵', '🪨'], 'Red Rock Run', 'Slickrock and sunshine'),
  mountain: T('Vibes', 'Mountain', '🏔️', '#6fa8dc', '#a9cdee', '#c6f135', 'rgba(111,168,220,.22)', ['🏔️', '🌲', '🦅'], 'Summit Seekers', 'Climb every ridge'),
  forest: T('Vibes', 'Forest', '🌲', '#58c26a', '#9ae0a5', '#d9a15b', 'rgba(88,194,106,.2)', ['🌲', '🍄', '🦌'], 'Into the Woods', 'Singletrack and pine'),
  sunrise: T('Vibes', 'Sunrise', '🌅', '#ff8a5c', '#ffb48f', '#ffd36e', 'rgba(255,138,92,.24)', ['🌅', '☕', '🐓'], 'Dawn Patrol', 'Beat the sun to the trailhead'),
  night: T('Vibes', 'Night Run', '🌙', '#36e2ff', '#8aefff', '#a56bff', 'rgba(54,226,255,.18)', ['🌙', '🔦', '⭐'], 'Night Shift', 'Headlamps on'),
  mud: T('Vibes', 'Mud & Rain', '🌧️', '#8fa86a', '#b9cc95', '#7cc8ff', 'rgba(143,168,106,.22)', ['🌧️', '🥾', '🐸'], 'Mud Season', 'Wet feet, big smiles'),
};
export const themeOf = (c) => THEMES[c?.theme] || THEMES.taco;
// CSS variable overrides for a themed element (empty for the classic look)
export const themeVars = (t) => (t && t.c1 ? `--taco:${t.c1};--taco2:${t.c2};--lime:${t.c3};--tglow:${t.glow};` : '');
export const metricOf = (c) => METRICS[c?.metric] || METRICS.loops;
export const fmtAmt = (n, m) => `${fmtN(n)} ${Number(n) === 1 ? m.one : m.unit}`;

// per-metric stats: { loops:{total,bestDay,streak}, vert:{...}, distance:{...} }
export function computeStats(logs, metricByChallenge = {}) {
  const out = {};
  for (const k of Object.keys(METRICS)) {
    const byDay = {}; let total = 0;
    for (const l of logs) {
      if ((metricByChallenge[l.challenge_id] || 'loops') !== k) continue;
      total += Number(l.loops); byDay[l.logged_on] = (byDay[l.logged_on] || 0) + Number(l.loops);
    }
    const days = Object.keys(byDay).sort(); let streak = 0, run = 0, prev = null;
    for (const d of days) {
      const ms = new Date(d + 'T12:00:00').getTime();
      run = prev !== null && Math.round((ms - prev) / 86400000) === 1 ? run + 1 : 1; prev = ms; streak = Math.max(streak, run);
    }
    out[k] = { total, bestDay: Math.max(0, ...Object.values(byDay)), streak, days: days.length };
  }
  return out;
}
export const BADGES = [
  { m: 'loops', icon: '🌮', name: 'First Loop', desc: 'Log your first loop', ok: (s) => s.total >= 1 },
  { m: 'loops', icon: '🔟', name: 'Ten Down', desc: '10 loops total', ok: (s) => s.total >= 10 },
  { m: 'loops', icon: '⛰️', name: 'Half Century', desc: '50 loops total', ok: (s) => s.total >= 50 },
  { m: 'loops', icon: '💯', name: 'Centurion', desc: '100 loops total', ok: (s) => s.total >= 100 },
  { m: 'loops', icon: '🔥', name: 'On a Roll', desc: 'Log 3 days in a row', ok: (s) => s.streak >= 3 },
  { m: 'loops', icon: '🗓️', name: 'Week Warrior', desc: 'Log 7 days in a row', ok: (s) => s.streak >= 7 },
  { m: 'loops', icon: '🦵', name: 'Big Day', desc: '10+ loops in one day', ok: (s) => s.bestDay >= 10 },
  { m: 'loops', icon: '🦄', name: 'Absolute Unit', desc: '25+ loops in one day', ok: (s) => s.bestDay >= 25 },
  { m: 'vert', icon: '🐐', name: 'Hill Hunter', desc: '5,000 vertical ft total', ok: (s) => s.total >= 5000 },
  { m: 'vert', icon: '🏔️', name: 'Mountain Goat', desc: '10,000 vertical ft total', ok: (s) => s.total >= 10000 },
  { m: 'vert', icon: '🗻', name: 'Everester', desc: '29,032 vertical ft total', ok: (s) => s.total >= 29032 },
  { m: 'distance', icon: '🏃', name: 'Marathoner', desc: '26.2 miles total', ok: (s) => s.total >= 26.2 },
  { m: 'distance', icon: '🥾', name: 'Fifty Miler', desc: '50 miles total', ok: (s) => s.total >= 50 },
  { m: 'distance', icon: '🛣️', name: 'Century Miler', desc: '100 miles total', ok: (s) => s.total >= 100 },
];

/* ---------- recurring meetups ---------- */
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ord = (n) => ['', '1st', '2nd', '3rd', '4th', 'last'][n] || `${n}th`;
export function occurrences(m, from, to, max = 30) {
  const out = [], start = new Date(m.starts_at), cancelled = new Set(m.cancelled_dates || []);
  const until = m.recurrence_until ? new Date(m.recurrence_until + 'T23:59:59') : null;
  const push = (d) => { const k = ymd(d); if (d >= from && d <= to && !cancelled.has(k)) out.push({ start: new Date(d), date: k, m }); };
  if (!m.recurrence || m.recurrence === 'none') { push(start); return out; }
  if (m.recurrence === 'weekly' || m.recurrence === 'biweekly') {
    const step = m.recurrence === 'weekly' ? 7 : 14; let d = new Date(start);
    for (let i = 0; i < 800 && d <= to && (!until || d <= until) && out.length < max; i++) { push(d); d = new Date(d); d.setDate(d.getDate() + step); }
    return out;
  }
  const n = Math.min(5, Math.ceil(start.getDate() / 7)), wd = start.getDay();
  for (let k = 0; k < 60 && out.length < max; k++) {
    const first = new Date(start.getFullYear(), start.getMonth() + k, 1, start.getHours(), start.getMinutes());
    let day = 1 + ((wd - first.getDay() + 7) % 7) + (n - 1) * 7;
    if (day > new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()) day -= 7;
    const d = new Date(first.getFullYear(), first.getMonth(), day, start.getHours(), start.getMinutes());
    if (d < start) continue; if (d > to || (until && d > until)) break;
    push(d);
  }
  return out;
}
export function recurrenceLabel(m) {
  if (!m.recurrence || m.recurrence === 'none') return '';
  const d = new Date(m.starts_at), wd = WD[d.getDay()];
  const base = m.recurrence === 'weekly' ? `Every ${wd}` : m.recurrence === 'biweekly' ? `Every other ${wd}` : `${ord(Math.min(5, Math.ceil(d.getDate() / 7)))} ${wd} of the month`;
  return base + (m.recurrence_until ? ` · through ${fmtDate(m.recurrence_until, { month: 'short', day: 'numeric' })}` : '');
}

/* ---------- big events ---------- */
export function fmtEventDates(a, b) {
  const o = { month: 'short', day: 'numeric', year: 'numeric' };
  if (!b || b === a) return new Date(a + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', ...o });
  const A = new Date(a + 'T12:00:00'), B = new Date(b + 'T12:00:00');
  return A.getMonth() === B.getMonth() && A.getFullYear() === B.getFullYear()
    ? `${A.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${B.getDate()}, ${B.getFullYear()}`
    : `${A.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${B.toLocaleDateString(undefined, o)}`;
}
export function eventAllDayIcs(e) {
  const d = (s, add = 0) => { const x = new Date(s + 'T12:00:00'); x.setDate(x.getDate() + add); return `${x.getFullYear()}${pad(x.getMonth() + 1)}${pad(x.getDate())}`; };
  const t = (v) => String(v || '').replace(/[\\;,]/g, (m) => '\\' + m).replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Herriman Taco League//EN', 'BEGIN:VEVENT', `UID:${e.id}@tacoleague`,
    `DTSTART;VALUE=DATE:${d(e.starts_on)}`, `DTEND;VALUE=DATE:${d(e.ends_on || e.starts_on, 1)}`, `SUMMARY:${t(e.title)}`,
    `LOCATION:${t(e.location)}`, `DESCRIPTION:${t(e.description)}`, 'END:VEVENT', 'END:VCALENDAR'];
  return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(lines.join('\r\n'));
}
export const EVENT_CATS = { race: ['🏁', 'Race'], camp: ['⛺', 'Camp'], trip: ['🚐', 'Trip'], social: ['🎉', 'Social'], other: ['⭐', 'Event'] };

/* ---------- emoji picker (admin forms) ---------- */
const EMOJI_SETS = [
  ['Tacos & treats', '🌮 🌯 🥑 🌶️ 🍺 🍻 🍕 🍔 🥤 ☕ 🍩 🍪'],
  ['Running', '🏃 🏃‍♀️ 🏃‍♂️ 👟 🥾 🏅 🥇 🏆 🎖️ 🏁 🔁 ♾️ ⏱️ 📏 🧭 🗺️'],
  ['Trail & weather', '⛰️ 🏔️ 🗻 🌄 🌅 🌲 🌳 🌵 🏜️ 🏞️ 🪨 🌊 🌙 ☀️ ❄️ 🔥 ⚡ 🌧️'],
  ['Critters', '🐻 🦅 🦌 🐍 🦎 🐺 🦄 🐢'],
  ['Fun', '🎉 🎊 💪 🧗 🚐 ⛺ 🔔 🎯 🚀 ⭐ 💥 🤘 😎 🥳 💀 👽 🌈 ❤️'],
];
export const emojiField = (name, value = '🌮') => `<span class="emojifield"><input type="hidden" name="${name}" value="${esc(value)}">
  <button type="button" class="emoji-btn" title="Pick an emoji">${esc(value) || '🌮'}</button>
  <div class="emoji-pop" hidden>${EMOJI_SETS.map(([t, list]) => `<div class="eh">${t}</div><div class="eg">${list.split(' ').map((e) => `<button type="button" class="emo">${e}</button>`).join('')}</div>`).join('')}
  <div class="eh">Or use your own</div><input class="emoji-own" maxlength="8" placeholder="Type or paste any emoji"></div></span>`;
if (typeof document !== 'undefined' && !window.__emojiBound) {
  window.__emojiBound = true;
  const closeAll = (except) => document.querySelectorAll('.emoji-pop:not([hidden])').forEach((p) => { if (p !== except) p.hidden = true; });
  const pick = (field, v) => { v = v.trim(); if (!v) return; field.querySelector('input[type=hidden]').value = v; field.querySelector('.emoji-btn').textContent = v; field.querySelector('.emoji-pop').hidden = true; };
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.emoji-btn'), field = e.target.closest('.emojifield');
    if (btn) {
      const pop = field.querySelector('.emoji-pop'); closeAll(pop); pop.hidden = !pop.hidden;
      if (!pop.hidden) { const r = btn.getBoundingClientRect(); pop.style.top = Math.min(r.bottom + 6, innerHeight - 330) + 'px'; pop.style.left = Math.max(8, Math.min(r.left, innerWidth - 328)) + 'px'; }
      return;
    }
    const emo = e.target.closest('.emo'); if (emo) return pick(field, emo.textContent);
    if (!e.target.closest('.emoji-pop')) closeAll();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAll();
    if (e.key === 'Enter' && e.target.matches?.('.emoji-own')) { e.preventDefault(); pick(e.target.closest('.emojifield'), e.target.value); }
  });
  document.addEventListener('change', (e) => { if (e.target.matches?.('.emoji-own')) pick(e.target.closest('.emojifield'), e.target.value); });
}
