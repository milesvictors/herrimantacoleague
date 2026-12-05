/* Link-preview page for shared events and meetups.
   /s/event/ID and /s/meetup/ID[/YYYY-MM-DD] land here. Crawlers (iMessage, Facebook, Slack...)
   read the Open Graph tags; people are sent straight on to the site. */
const URL_ = 'https://dzgewtcpgwltavlaogru.supabase.co';
const KEY = 'sb_publishable_eY1wCoobUp_sF385GddXkA_49Rk_WR5';
const SITE = 'https://tacoleague.milesvictors.com';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const UUID = /^[0-9a-f-]{36}$/i, DAY = /^\d{4}-\d{2}-\d{2}$/;

async function row(table, id) {
  const r = await fetch(`${URL_}/rest/v1/${table}?id=eq.${id}&select=*`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
  if (!r.ok) return null;
  return (await r.json())[0] || null;
}
const fmt = (d, o) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', ...o }).format(d);

module.exports = async (req, res) => {
  const { type, id, date } = req.query;
  let image = '', title = 'Herriman Taco League', desc = 'Trail running challenges, group runs and tacos in Herriman, Utah. Join the club.', hash = '#/';
  try {
    if (UUID.test(id || '') && type === 'event') {
      const e = await row('events', id);
      if (e) {
        const when = e.starts_on ? fmt(new Date(e.starts_on + 'T12:00:00Z'), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '';
        title = e.title; desc = [when, e.location, 'Sign up free and RSVP with the Herriman Taco League.'].filter(Boolean).join(' · ');
        hash = `#/event/${id}`; if (/^https:\/\//.test(e.image_url || '')) image = e.image_url;
      }
    } else if (UUID.test(id || '') && type === 'challenge') {
      const c = await row('challenges', id);
      if (c && c.status !== 'draft') {
        const a = fmt(new Date(c.start_date + 'T12:00:00Z'), { month: 'short', day: 'numeric' }), b = fmt(new Date(c.end_date + 'T12:00:00Z'), { month: 'short', day: 'numeric' });
        title = c.title; desc = [`${a} to ${b}`, c.tagline, 'Join free with the Herriman Taco League.'].filter(Boolean).join(' · ');
        hash = `#/challenge/${id}`;
      }
    } else if (UUID.test(id || '') && type === 'meetup') {
      const m = await row('meetups', id);
      if (m) {
        const d = new Date(m.starts_at);
        const when = fmt(d, { weekday: 'short', month: 'short', day: 'numeric' }) + ' at ' + fmt(d, { hour: 'numeric', minute: '2-digit' });
        title = m.title; desc = [m.recurrence && m.recurrence !== 'none' ? 'Recurring group run' : when, m.location, 'Sign up free and RSVP with the Herriman Taco League.'].filter(Boolean).join(' · ');
        hash = `#/meetup/${id}${DAY.test(date || '') ? '/' + date : ''}`; if (/^https:\/\//.test(m.image_url || '')) image = m.image_url;
      }
    }
  } catch (e) { /* fall back to the generic card */ }
  const url = `${SITE}/${hash}`, img = image || `${SITE}/icons/icon-512.png`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
  res.status(200).send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)} | Herriman Taco League</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Herriman Taco League"><meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${img}">
<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${img}">
<meta http-equiv="refresh" content="0;url=${esc(url)}"><link rel="canonical" href="${esc(url)}"></head>
<body style="font-family:system-ui;background:#16110d;color:#f4ede4;text-align:center;padding:60px 20px"><p>Taking you to <a style="color:#f5a524" href="${esc(url)}">${esc(title)}</a>...</p>
<script>location.replace(${JSON.stringify(url)})</script></body></html>`);
};
