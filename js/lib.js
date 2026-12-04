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
export const fmtN = (n) => String(Number(n ?? 0)).replace(/\.0+$/, '');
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
