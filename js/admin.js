import { avatarHtml, fitPhoto, emojiField, sb, esc, richText, today, fmtDate, fmtRange, fmtN, phase, PHASE_LABEL, toast, stravaInfo, mountStrava,
  isHttp, formObj, fmtDT, toLocalInput, timeAgo, metricOf, METRICS, THEMES, fmtAmt, EVENT_CATS, fmtEventDates, occurrences, recurrenceLabel } from './lib.js';

const hqTabs = (on) => `<div class="tabs">${[['', 'Overview'], ['meetups', 'Meetups'], ['events', 'Events'], ['news', 'News'], ['invite', 'Invite'], ['emails', 'Emails'], ['members', 'Members'], ['moderation', 'Moderation'], ['gear', 'Gear'], ['club', 'Club info']]
  .map(([k, l]) => `<a href="#/admin${k ? '/' + k : ''}" class="${k === on ? 'on' : ''}">${l}</a>`).join('')}</div>`;
const hqHead = (on, title) => `<div class="cover" style="padding-bottom:0"><div class="eyebrow">Admin</div><h1 style="font-size:clamp(34px,5vw,54px)">${title}</h1></div>${hqTabs(on)}`;

const STATUS_HELP = { draft: 'Hidden from members', published: 'Visible; members can join & log (within the dates)', completed: 'Closed, read-only' };

/* ===================== announce by email ===================== */
const SITE = 'https://tacoleague.milesvictors.com';
async function openAnnounce(kind, id) {
  const table = { challenge: 'challenges', event: 'events', meetup: 'meetups' }[kind];
  const [it, cnt, last] = await Promise.all([
    sb.from(table).select('*').eq('id', id).maybeSingle(),
    sb.from('profiles').select('id', { count: 'exact', head: true }).eq('email_opt_in', true).not('email', 'is', null),
    sb.from('promo_sends').select('sent_at,sent_count,extra_count').eq('kind', kind).eq('item_id', id).order('sent_at', { ascending: false }).limit(1),
  ]);
  const x = it.data; if (!x) return toast('Could not load that item', 'err');
  const date = kind === 'meetup' ? occurrences(x, new Date(Date.now() - 3 * 3600e3), new Date(Date.now() + 400 * 86400e3), 1)[0]?.date || '' : '';
  const link = `${SITE}/s/${kind}/${id}${date ? '/' + date : ''}`, n = cnt.count ?? 0, prev = last.data?.[0];
  const draft = (kind === 'challenge' && x.status === 'draft') || (kind === 'event' && x.published === false);
  const noun = { challenge: 'challenge', event: 'event', meetup: 'meetup' }[kind];
  const ov = document.createElement('div'); ov.className = 'modal';
  ov.innerHTML = `<div class="modalbox card"><div class="row between"><h3>✉️ Announce this ${noun}</h3><button class="btn ghost sm" data-close>Close</button></div>
    <p class="muted small" style="margin:6px 0 14px"><b>${esc(x.title)}</b>${date ? ' · next run ' + esc(fmtDate(date, { weekday: 'short', month: 'short', day: 'numeric' })) : ''}</p>
    ${draft ? `<div class="err">This ${noun} is still a draft, so the link won't work for members yet. Publish it first, or send yourself a test.</div>` : ''}
    <label>Share link (works for people who are not members yet)</label>
    <div class="row" style="flex-wrap:nowrap"><input id="alink" readonly value="${esc(link)}"><button class="btn ghost sm" id="acopy" type="button">Copy</button></div>
    <div class="field" style="margin-top:14px"><label class="check" style="margin:0"><input type="checkbox" id="amem" checked> Email all members with announcement emails on (${n})</label></div>
    <div class="field"><label>Also invite people who are not members yet (optional)</label><textarea id="aextra" placeholder="friend@example.com, another@example.com" style="min-height:70px"></textarea>
      <div class="small muted" style="margin-top:4px">One per line or separated by commas. They get a note with the link, and sign up before their RSVP is saved.</div></div>
    <div class="field"><label>Your note (optional)</label><textarea id="amsg" maxlength="1000" placeholder="Add a personal line at the top of the email"></textarea></div>
    ${prev ? `<div class="small muted" style="margin-bottom:10px">Last emailed ${esc(timeAgo(prev.sent_at))} to ${prev.sent_count} members${prev.extra_count ? ' and ' + prev.extra_count + ' others' : ''}.</div>` : ''}
    <div class="row"><button class="btn ghost" id="atest" type="button">Send me a test</button><button class="btn" id="asend" type="button">Send announcement</button></div></div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-close]')) close(); });
  ov.querySelector('#acopy').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Link copied'); } catch { ov.querySelector('#alink').select(); } };
  const call = async (test) => {
    const members = ov.querySelector('#amem').checked, extra = ov.querySelector('#aextra').value.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    if (!test) {
      if (!members && !extra.length) return toast('Pick who to send to', 'err');
      if (!confirm(`Send this ${noun} announcement to ${members ? n + ' members' : ''}${members && extra.length ? ' and ' : ''}${extra.length ? extra.length + ' other address' + (extra.length === 1 ? '' : 'es') : ''}?`)) return;
    }
    const btns = ov.querySelectorAll('button'); btns.forEach((b) => (b.disabled = true));
    const { data, error } = await sb.functions.invoke('promote', { body: { kind, id, date, message: ov.querySelector('#amsg').value.trim(), test, members, extra_emails: extra } });
    btns.forEach((b) => (b.disabled = false));
    if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch {} return toast(m, 'err'); }
    if (test) return toast('Test sent to your inbox ✓');
    toast(`Sent to ${data.members} members${data.extra ? ' and ' + data.extra + ' others' : ''} ✓${data.already_members ? ` (${data.already_members} were already members)` : ''}`); close();
  };
  ov.querySelector('#atest').onclick = () => call(true);
  ov.querySelector('#asend').onclick = () => call(false);
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-announce]'); if (b) { const [k, i] = b.dataset.announce.split('|'); openAnnounce(k, i); } });

/* ===================== overview ===================== */
export async function adminOverview(app, alive) {
  const [chs, parts, logs, members] = await Promise.all([
    sb.from('challenges').select('*').order('start_date', { ascending: false }),
    sb.from('challenge_participants').select('challenge_id'),
    sb.from('loop_logs').select('challenge_id,loops'),
    sb.from('profiles').select('*').order('created_at', { ascending: false }),
  ]);
  if (!alive()) return;
  for (const r of [chs, parts, logs, members]) if (r.error) throw r.error;
  const pc = {}, lc = {};
  parts.data.forEach((p) => { pc[p.challenge_id] = (pc[p.challenge_id] || 0) + 1; });
  logs.data.forEach((l) => { lc[l.challenge_id] = (lc[l.challenge_id] || 0) + Number(l.loops); });
  const totalEntries = logs.data.length;
  const drawList = () => {
    const f = document.getElementById('chFilter').value, dir = document.getElementById('chSort').value;
    let list = chs.data.filter((c) => f === 'archived' ? c.archived : !c.archived && (f === 'open' || phase(c) === f));
    list = [...list].sort((a, b) => dir === 'asc' ? a.start_date.localeCompare(b.start_date) : b.start_date.localeCompare(a.start_date));
    document.getElementById('chList').innerHTML = list.length ? `<div class="card" style="padding:8px 14px"><table><thead><tr><th>Challenge</th><th>Dates</th><th>Status</th><th class="num">Runners</th><th class="num">Progress</th><th></th></tr></thead><tbody>
    ${list.map((c) => `<tr><td><b>${esc(c.emoji)} ${esc(c.title)}</b></td><td class="muted small">${fmtRange(c.start_date, c.end_date)}</td>
      <td><span class="pill ${phase(c)}">${PHASE_LABEL[phase(c)]}</span>${c.archived ? ' <span class="pill">Archived</span>' : ''}</td><td class="num">${pc[c.id] || 0}</td><td class="num">${fmtAmt(lc[c.id] || 0, metricOf(c))}</td>
      <td class="num"><a class="btn ghost sm" href="#/admin/challenge/${c.id}">Manage</a> <button class="btn ghost sm" data-announce="challenge|${c.id}">✉️ Announce</button> <button class="btn ghost sm" data-arch="${c.id}" data-to="${c.archived ? 0 : 1}">${c.archived ? 'Restore' : 'Archive'}</button></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty">No challenges match this filter.</div>';
  };

  app.innerHTML = `
  ${hqHead('', 'League HQ')}
  <div class="stats" style="margin:22px 0 0">
    <div class="card stat"><b>${members.data.length}</b><span>Members</span></div>
    <div class="card stat"><b>${chs.data.length}</b><span>Challenges</span></div>
    <div class="card stat"><b>${fmtN(totalEntries)}</b><span>Entries logged</span></div></div>

  <section class="section"><div class="row between"><h2>Challenges</h2><a class="btn" href="#/admin/challenge/new">+ New challenge</a></div>
    <div class="row" style="gap:10px;margin:12px 0;flex-wrap:wrap">
      <select id="chFilter" style="max-width:190px"><option value="open">All (not archived)</option><option value="active">Live now</option><option value="upcoming">Upcoming</option><option value="ended">Finished</option><option value="draft">Draft</option><option value="archived">Archived</option></select>
      <select id="chSort" style="max-width:190px"><option value="desc">Newest first</option><option value="asc">Oldest first</option></select></div>
    <div id="chList"></div></section>

  <section class="section"><h2 style="margin-bottom:14px">Members</h2><div class="card" style="padding:8px 14px"><table><thead><tr><th>Name</th><th>Email</th><th>Joined</th><th>Emails</th><th>Terms</th></tr></thead><tbody>
    ${members.data.map((m) => `<tr><td><b>${esc(m.display_name)}</b></td><td class="muted small">${esc(m.email)}</td><td class="muted small">${fmtDate(m.created_at.slice(0, 10), { month: 'short', day: 'numeric', year: 'numeric' })}</td><td class="small">${m.email_opt_in ? '✓' : '-'}</td><td class="small" title="${esc(m.waiver_signed_name || '')}">${m.accepted_terms_version ? '✓ v' + m.accepted_terms_version : '-'}</td></tr>`).join('')}</tbody></table></div></section>`;
  drawList();
  document.getElementById('chFilter').onchange = drawList;
  document.getElementById('chSort').onchange = drawList;
  app.onclick = async (e) => {
    const b = e.target.closest('[data-arch]'); if (!b) return;
    const to = b.dataset.to === '1';
    const { error } = await sb.from('challenges').update({ archived: to }).eq('id', b.dataset.arch);
    if (error) return toast(error.message, 'error');
    chs.data.find((c) => c.id === b.dataset.arch).archived = to;
    toast(to ? 'Archived' : 'Restored'); drawList();
  };
}

/* ===================== single challenge ===================== */
export async function adminChallenge(app, id, tab, alive) {
  let c = null;
  if (id === 'new') {
    const d = new Date(); const next = new Date(d.getFullYear() + (d.getMonth() === 11 ? 1 : 0), (d.getMonth() + 1) % 12, 1);
    const pad = (n) => String(n).padStart(2, '0'); const ymd = (x) => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
    const end = new Date(next.getFullYear(), next.getMonth() + 1, 0);
    c = { id: 'new', title: '', tagline: '', description: '', emoji: '🌮', status: 'draft', start_date: ymd(next), end_date: ymd(end), location: '', loop_distance: '', loop_elevation: '', meetup_info: '', links: [], metric: 'loops', goal: null, max_per_entry: 200, kind: 'standard', slot_count: 12, slot_mode: 'flexible', theme: 'taco', one_per_day: true };
    tab = 'details';
  } else {
    const { data, error } = await sb.from('challenges').select('*').eq('id', id).maybeSingle();
    if (error) throw error; c = data;
    if (!c) { app.innerHTML = '<div class="empty">Challenge not found.</div>'; return; }
  }
  if (!alive()) return;
  const tabs = [['details', 'Details'], ['leaderboard', 'Leaderboard & logs'], ['winners', 'Winners'], ['announce', 'Announcements']];
  const head = `<a href="#/admin" class="muted small" style="text-decoration:none;display:inline-block;margin-top:22px">← League HQ</a>
    <div class="row between" style="margin-top:10px"><h2 style="font-size:40px">${c.id === 'new' ? 'New challenge' : `${esc(c.emoji)} ${esc(c.title)}`}</h2>
    ${c.id !== 'new' ? `<div class="row"><span class="pill ${phase(c)}">${PHASE_LABEL[phase(c)]}</span><a class="btn ghost sm" href="#/challenge/${c.id}">View as member ↗</a><button class="btn sm" data-announce="challenge|${c.id}">✉️ Announce</button></div>` : ''}</div>
    ${c.id !== 'new' ? `<div class="tabs">${tabs.map(([k, l]) => `<a href="#/admin/challenge/${c.id}/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>` : '<div style="height:22px"></div>'}
    <div id="tabbody"></div>`;
  app.innerHTML = head;
  const body = document.getElementById('tabbody');
  const fn = { details: detailsTab, leaderboard: leaderboardTab, winners: winnersTab, announce: announceTab }[tab] || detailsTab;
  await fn(body, c, alive);
}

/* ---------- details ---------- */
function linkRow(l = {}) {
  return `<div class="linkrow"><input class="l-label" placeholder="Label (e.g. Loop route)" value="${esc(l.label)}">
    <input class="l-url" type="url" placeholder="https://www.strava.com/routes/…" value="${esc(l.url)}">
    <label class="check" style="margin:0"><input type="checkbox" class="l-embed" ${l.embed !== false ? 'checked' : ''}> Embed</label>
    <button type="button" class="btn danger sm l-del">✕</button></div>`;
}
async function detailsTab(body, c) {
  body.innerHTML = `<form id="cf" class="stack">
  <div class="card"><div class="fgrid" style="grid-template-columns:80px 1fr 1fr">
    <div><label>Emoji</label>${emojiField('emoji', c.emoji)}</div>
    <div style="grid-column:span 2"><label>Title</label><input name="title" required value="${esc(c.title)}" placeholder="January Loop-a-thon"></div></div>
  <div class="field" style="margin-top:14px"><label>Theme</label><div class="row"><select name="theme" id="theme" style="max-width:260px">${['Classic', 'Holidays', 'Seasons', 'Vibes'].map((g) => `<optgroup label="${g}">${Object.entries(THEMES).filter(([, t]) => t.group === g).map(([k, t]) => `<option value="${k}" ${(c.theme || 'taco') === k ? 'selected' : ''}>${t.emoji} ${esc(t.label)}</option>`).join('')}</optgroup>`).join('')}</select>
    <button type="button" class="btn ghost sm" id="themefill">Use this theme's emoji, title and tagline</button></div>
    <div id="themeprev" class="small muted" style="margin-top:8px"></div></div>
  <div class="field" style="margin-top:14px"><label>Tagline</label><input name="tagline" value="${esc(c.tagline)}" placeholder="How many loops can you stack in 31 days?"></div>
  <div class="fgrid"><div><label>Start date</label><input type="date" name="start_date" required value="${c.start_date}"></div>
    <div><label>End date</label><input type="date" name="end_date" required value="${c.end_date}"></div>
    <div><label>Status</label><select name="status">${['draft', 'published', 'completed'].map((s) => `<option value="${s}" ${c.status === s ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}: ${STATUS_HELP[s]}</option>`).join('')}</select></div></div></div>

  <div class="card"><h3 style="margin-bottom:14px">What's the challenge?</h3>
    <div class="fgrid" style="margin-bottom:14px"><div style="grid-column:1/-1"><label>Challenge style</label><select name="kind" id="kind">
      <option value="standard" ${c.kind !== 'punchcard' ? 'selected' : ''}>Standard: members log loops, vertical feet or distance</option>
      <option value="punchcard" ${c.kind === 'punchcard' ? 'selected' : ''}>Punch card: numbered days, each punched by a run of that distance</option></select></div></div>
    <div id="punchbox" class="${c.kind === 'punchcard' ? '' : 'hide'}" style="margin-bottom:14px">
      <div class="fgrid"><div><label>Days on the card</label><input name="slot_count" id="slotcount" type="number" min="2" max="62" value="${c.slot_count || 12}"></div>
        <div><label>Distance unit</label><select name="slot_unit"><option value="mi" ${c.metric !== 'distance_km' ? 'selected' : ''}>Miles</option><option value="km" ${c.metric === 'distance_km' ? 'selected' : ''}>Kilometers</option></select></div>
        <div><label>Mode</label><select name="slot_mode"><option value="flexible" ${c.slot_mode !== 'strict' ? 'selected' : ''}>Mix and match: any day can be punched on any date</option><option value="strict" ${c.slot_mode === 'strict' ? 'selected' : ''}>Strict: day N must be run on the Nth date</option></select></div></div>
      <label class="check" style="margin-top:12px"><input type="checkbox" name="one_per_day" ${c.one_per_day !== false ? 'checked' : ''}> One punch per calendar day (several runs on the same date can only punch a single day)</label>
      <div class="row" style="margin-top:8px"><button type="button" class="btn ghost sm" data-slots="12">12 days (Twelve Days of Christmas)</button><button type="button" class="btn ghost sm" data-slots="30">30 days</button><button type="button" class="btn ghost sm" data-slots="31">31 days (a long month)</button></div>
      <p class="muted small" style="margin-top:8px">A run counts for a day if it is at least that far (day 12 needs 12 or more). Each day can be punched once. In strict mode, day 1 is the start date, day 2 is the next date, and so on, so set the start date to the first of the month (or Dec 14 for the Twelve Days ending Dec 25). In mix and match mode the dates do not matter, as long as the run is inside the challenge window.</p></div>
    <div class="fgrid" id="stdbox" style="margin-bottom:14px"><div><label>What are we counting?</label><select name="metric" id="metric">${Object.values(METRICS).map((m) => `<option value="${m.key}" ${c.metric === m.key ? 'selected' : ''}>${m.icon} ${m.label}</option>`).join('')}</select></div>
      <div><label>Goal (optional)</label><input name="goal" type="number" min="0" step="any" value="${c.goal ?? ''}" placeholder="e.g. 29032 for an Everesting"></div>
      <div><label>Max per entry</label><input name="max_per_entry" id="maxper" type="number" min="1" step="any" value="${c.max_per_entry ?? 200}"></div></div>
    <div class="fgrid"><div><label>Start location</label><input name="location" value="${esc(c.location)}" placeholder="Trailhead / parking"></div>
    <div><label>Course distance (optional)</label><input name="loop_distance" value="${esc(c.loop_distance)}" placeholder="4.2 mi"></div>
    <div><label>Course elevation (optional)</label><input name="loop_elevation" value="${esc(c.loop_elevation)}" placeholder="850 ft"></div></div>
    <div class="field" style="margin-top:14px"><label>Details &amp; rules</label><textarea name="description" style="min-height:180px" placeholder="## How it works&#10;- Run the loop as many times as you can&#10;- Log each loop after you finish&#10;&#10;## Rules&#10;Must follow the official route.">${esc(c.description)}</textarea>
    <div class="small muted" style="margin-top:6px">Tip: <code>## Heading</code>, <code>- bullets</code> and pasted links are supported.</div></div>
    <div class="field"><label>Meetups &amp; group runs</label><textarea name="meetup_info" placeholder="Saturdays 7am at the trailhead…">${esc(c.meetup_info)}</textarea></div></div>

  <div class="card"><h3 style="margin-bottom:6px">Routes &amp; links</h3><p class="muted small">Strava route or activity links can be embedded right on the challenge page so runners can inspect the exact course. Everything else shows as a link button.</p>
    <div id="links">${(c.links || []).map(linkRow).join('')}</div>
    <button type="button" class="btn ghost sm" id="addlink">+ Add link</button></div>

  <div class="row between"><div>${c.id !== 'new' ? '<button type="button" class="btn danger" id="delc">Delete challenge</button>' : ''}</div><button class="btn">${c.id === 'new' ? 'Create challenge' : 'Save changes'}</button></div></form>`;

  const linksEl = body.querySelector('#links');
  const paintTheme = () => { const t = THEMES[body.querySelector('#theme').value] || THEMES.taco;
    body.querySelector('#themeprev').innerHTML = t.c1 ? `<span style="display:inline-flex;gap:6px;align-items:center">${[t.c1, t.c2, t.c3].map((x) => `<i style="width:22px;height:22px;border-radius:50%;background:${x};display:inline-block"></i>`).join('')}<span>${t.deco.join(' ')} Members will see this look on the challenge page and card.</span></span>` : 'The classic taco look.'; };
  body.querySelector('#theme').addEventListener('change', paintTheme); paintTheme();
  body.querySelector('#themefill').addEventListener('click', () => {
    const t = THEMES[body.querySelector('#theme').value]; if (!t || !t.suggest) return toast('Pick a themed look first', 'err');
    const ti = body.querySelector('[name=title]'), tg = body.querySelector('[name=tagline]');
    if ((ti.value.trim() || tg.value.trim()) && !confirm('Replace the current title and tagline with the theme suggestions?')) return;
    ti.value = t.suggest.title; tg.value = t.suggest.tagline;
    const f = body.querySelector('.emojifield'); f.querySelector('input[type=hidden]').value = t.emoji; f.querySelector('.emoji-btn').textContent = t.emoji;
  });
  const syncKind = () => { const pc = body.querySelector('#kind').value === 'punchcard'; body.querySelector('#punchbox').classList.toggle('hide', !pc); body.querySelector('#stdbox').classList.toggle('hide', pc); };
  body.querySelector('#kind').addEventListener('change', syncKind); syncKind();
  body.querySelectorAll('[data-slots]').forEach((b) => b.addEventListener('click', () => { body.querySelector('#slotcount').value = b.dataset.slots; }));
  body.querySelector('#metric').addEventListener('change', (e) => { body.querySelector('#maxper').value = METRICS[e.target.value].max; });
  body.querySelector('#addlink').onclick = () => linksEl.insertAdjacentHTML('beforeend', linkRow());
  linksEl.addEventListener('click', (e) => { if (e.target.closest('.l-del')) e.target.closest('.linkrow').remove(); });
  body.querySelector('#delc')?.addEventListener('click', async () => {
    if (!confirm(`Delete "${c.title}" and ALL its logs, winners and announcements? This cannot be undone.`)) return;
    const { error } = await sb.from('challenges').delete().eq('id', c.id);
    if (error) return toast(error.message, 'err'); toast('Challenge deleted'); location.hash = '#/admin';
  });
  body.querySelector('#cf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target);
    if (f.end_date < f.start_date) return toast('End date must be after start date', 'err');
    const links = [...linksEl.querySelectorAll('.linkrow')].map((r) => ({
      label: r.querySelector('.l-label').value.trim(), url: r.querySelector('.l-url').value.trim(), embed: r.querySelector('.l-embed').checked,
    })).filter((l) => l.url);
    if (links.some((l) => !isHttp(l.url))) return toast('Links must start with http:// or https://', 'err');
    const pc = f.kind === 'punchcard';
    if (pc && (Number(f.slot_count) < 2 || Number(f.slot_count) > 62)) return toast('A punch card needs between 2 and 62 days', 'err');
    const metric = pc ? (f.slot_unit === 'km' ? 'distance_km' : 'distance') : f.metric;
    const row = { theme: f.theme || 'taco', kind: pc ? 'punchcard' : 'standard', slot_count: pc ? Number(f.slot_count) : null, slot_mode: pc ? f.slot_mode : 'flexible', one_per_day: pc ? !!f.one_per_day : true,
      metric, goal: pc ? null : (f.goal ? Number(f.goal) : null), max_per_entry: pc ? 200 : (Number(f.max_per_entry) || METRICS[f.metric].max), title: f.title.trim(), tagline: f.tagline.trim(), emoji: f.emoji.trim() || '🌮', start_date: f.start_date, end_date: f.end_date, status: f.status,
      location: f.location.trim(), loop_distance: f.loop_distance.trim(), loop_elevation: f.loop_elevation.trim(), description: f.description, meetup_info: f.meetup_info, links };
    const q = c.id === 'new' ? sb.from('challenges').insert(row).select().single() : sb.from('challenges').update(row).eq('id', c.id).select().single();
    const { data, error } = await q; if (error) return toast(error.message, 'err');
    toast('Saved ✓'); location.hash = `#/admin/challenge/${data.id}/details`; if (c.id !== 'new') location.reload();
  });
}

/* ---------- leaderboard & logs ---------- */
async function leaderboardTab(body, c, alive) {
  const mt = metricOf(c);
  const [lb, logs] = await Promise.all([
    sb.rpc('get_leaderboard', { p_challenge: c.id }),
    sb.from('loop_logs').select('*, profiles(display_name,email)').eq('challenge_id', c.id).order('logged_on', { ascending: false }).order('created_at', { ascending: false }),
  ]);
  if (!alive()) return; if (lb.error) throw lb.error; if (logs.error) throw logs.error;
  const rows = lb.data || [];
  body.innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(340px,1fr));align-items:start">
   <section><h3 style="margin-bottom:12px">Leaderboard (${rows.length} runners)</h3>
    ${rows.length ? `<div class="card" style="padding:8px 14px"><table><thead><tr><th>#</th><th>Runner</th><th class="num">${esc(mt.short)}</th><th class="num">Entries</th><th>Last</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td class="rank r${i + 1}" style="text-align:left">${i + 1}</td><td><b>${esc(r.display_name)}</b></td><td class="num"><b>${fmtN(r.total_loops)}</b></td><td class="num muted">${r.entries}</td><td class="muted small">${r.last_logged ? fmtDate(r.last_logged) : '-'}</td></tr>`).join('')}</tbody></table></div>
      <button class="btn ghost sm" id="csv" style="margin-top:12px">⬇ Export CSV</button>` : '<div class="empty">Nobody has joined yet.</div>'}</section>
   <section><h3 style="margin-bottom:12px">Add / adjust ${esc(mt.short.toLowerCase())}</h3><form id="addlog" class="card"><div class="field"><label>Runner</label><select name="user_id" required>${rows.map((r) => `<option value="${r.user_id}">${esc(r.display_name)}</option>`).join('')}</select></div>
     <div class="fgrid"><div><label>${esc(mt.short)}</label><input name="loops" type="number" step="${mt.step}" min="${mt.min}" max="${Number(c.max_per_entry) || mt.max}" required></div><div><label>Date</label><input name="logged_on" type="date" value="${today() > c.end_date ? c.end_date : today() < c.start_date ? c.start_date : today()}" required></div></div>
     <div class="field" style="margin-top:14px"><label>Note</label><input name="note" placeholder="Added by admin"></div><button class="btn" ${rows.length ? '' : 'disabled'}>Add entry</button></form></section></div>

   <section class="section"><h3 style="margin-bottom:12px">All entries (${logs.data.length})</h3>${logs.data.length ? `<div class="card" style="padding:8px 14px"><table><thead><tr><th>Date</th><th>Runner</th><th class="num">${esc(mt.short)}</th><th>Note</th><th></th></tr></thead><tbody>
    ${logs.data.map((l) => `<tr><td>${fmtDate(l.logged_on)}</td><td>${esc(l.profiles?.display_name)}</td><td class="num"><b>${fmtN(l.loops)}</b></td><td class="muted small">${esc(l.note)}${isHttp(l.strava_url) ? ` <a href="${esc(l.strava_url)}" target="_blank" rel="noopener noreferrer">Strava ↗</a>` : ''}</td><td class="num"><button class="btn danger sm" data-del="${l.id}">Delete</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No loops logged yet.</div>'}</section>`;

  body.querySelector('#addlog').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target);
    const { error } = await sb.from('loop_logs').insert({ challenge_id: c.id, user_id: f.user_id, loops: Number(f.loops), logged_on: f.logged_on, note: f.note.trim() });
    if (error) return toast(error.message, 'err'); toast('Entry added'); location.reload();
  });
  body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Delete this entry?')) return;
    const { error } = await sb.from('loop_logs').delete().eq('id', b.dataset.del);
    if (error) return toast(error.message, 'err'); toast('Deleted'); location.reload();
  }));
  body.querySelector('#csv')?.addEventListener('click', () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Rank', 'Name', mt.short, 'Entries'].join(',')].concat(rows.map((r, i) => [i + 1, q(r.display_name), r.total_loops, r.entries].join(',')));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    a.download = `${c.title.replace(/\W+/g, '-').toLowerCase()}-leaderboard.csv`; a.click();
  });
}

/* ---------- winners ---------- */
async function winnersTab(body, c, alive) {
  const mt = metricOf(c), cat = `Most ${mt.short.toLowerCase()}`;
  const [w, lb] = await Promise.all([
    sb.from('winners').select('*').eq('challenge_id', c.id).order('place', { nullsFirst: false }),
    sb.rpc('get_leaderboard', { p_challenge: c.id }),
  ]);
  if (!alive()) return; if (w.error) throw w.error;
  const rows = lb.data || [];
  body.innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));align-items:start">
  <section><h3 style="margin-bottom:12px">Winners</h3>${w.data.length ? w.data.map((x) => `<div class="winner" style="margin-bottom:10px"><div class="medal">${{ 1: '🥇', 2: '🥈', 3: '🥉' }[x.place] || '🏅'}</div>
    <div style="flex:1"><b>${esc(x.display_name)}</b><div class="small muted">${esc(x.category)}${x.note ? ' · ' + esc(x.note) : ''}</div></div><button class="btn danger sm" data-del="${x.id}">Remove</button></div>`).join('') : '<div class="empty">No winners yet.</div>'}
    ${rows.length ? '<button class="btn lime sm" id="auto" style="margin-top:8px">🏆 Fill top 3 from leaderboard</button>' : ''}</section>
  <section><h3 style="margin-bottom:12px">Add a winner</h3><form id="wf" class="card">
    <div class="field"><label>Runner</label><select name="user_id"><option value="">Type a name instead</option>${rows.map((r) => `<option value="${r.user_id}" data-n="${esc(r.display_name)}">${esc(r.display_name)} (${fmtN(r.total_loops)} loops)</option>`).join('')}</select></div>
    <div class="field"><label>Or name</label><input name="name" placeholder="Only if not in the list"></div>
    <div class="fgrid"><div><label>Place</label><select name="place"><option value="">None (award)</option><option>1</option><option>2</option><option>3</option></select></div>
    <div><label>Category</label><input name="category" value="${esc(cat)}" required></div></div>
    <div class="field" style="margin-top:14px"><label>Note</label><input name="note" placeholder="e.g. 42 loops!"></div><button class="btn">Add winner</button></form></section></div>`;
  const done = (m) => { toast(m); location.reload(); };
  body.querySelector('#wf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target); const sel = e.target.user_id.selectedOptions[0];
    const name = (f.name || sel.dataset.n || '').trim(); if (!name) return toast('Pick a runner or type a name', 'err');
    const { error } = await sb.from('winners').insert({ challenge_id: c.id, user_id: f.user_id || null, display_name: name, place: f.place ? Number(f.place) : null, category: f.category.trim(), note: f.note.trim() });
    if (error) return toast(error.message, 'err'); done('Winner added');
  });
  body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const { error } = await sb.from('winners').delete().eq('id', b.dataset.del); if (error) return toast(error.message, 'err'); done('Removed');
  }));
  body.querySelector('#auto')?.addEventListener('click', async () => {
    if (w.data.some((x) => x.category === cat) && !confirm(`Add top 3 again? "${cat}" winners already exist.`)) return;
    const top = rows.filter((r) => Number(r.total_loops) > 0).slice(0, 3).map((r, i) => ({ challenge_id: c.id, user_id: r.user_id, display_name: r.display_name, place: i + 1, category: cat, note: fmtAmt(r.total_loops, mt) }));
    if (!top.length) return toast('Nothing logged yet', 'err');
    const { error } = await sb.from('winners').insert(top); if (error) return toast(error.message, 'err'); done('Top 3 added');
  });
}

/* ---------- announcements ---------- */
async function announceTab(body, c, alive) {
  const [a, p] = await Promise.all([
    sb.from('announcements').select('*').eq('challenge_id', c.id).order('created_at', { ascending: false }),
    sb.from('challenge_participants').select('profiles(email_opt_in)').eq('challenge_id', c.id),
  ]);
  if (!alive()) return; if (a.error) throw a.error;
  const total = (p.data || []).length, mailable = (p.data || []).filter((x) => x.profiles?.email_opt_in).length;
  body.innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(340px,1fr));align-items:start">
  <section><h3 style="margin-bottom:12px">New announcement</h3><form id="af" class="card">
    <div class="field"><label>Subject</label><input name="subject" required maxlength="120" placeholder="Saturday group run + taco meetup!"></div>
    <div class="field"><label>Message</label><textarea name="body" required style="min-height:180px" placeholder="Meet at the trailhead at 7am…"></textarea></div>
    <div class="field"><label class="check"><input type="checkbox" name="email" checked> Email it to registered runners (${mailable} of ${total} will receive it)</label></div>
    <button class="btn" id="send">Post announcement</button></form></section>
  <section><h3 style="margin-bottom:12px">Sent</h3>${a.data.length ? a.data.map((x) => `<div class="card" style="margin-bottom:12px"><div class="row between"><b>${esc(x.subject)}</b><span class="small muted">${fmtDate(x.created_at.slice(0, 10))}</span></div>
    <div class="rich small" style="margin-top:8px">${richText(x.body)}</div><div class="small muted" style="margin-top:8px">${x.emailed_at ? `✉️ Emailed to ${x.sent_count}` : x.send_email ? '⚠️ Not emailed' : 'In-app only'}
    ${!x.emailed_at && x.send_email ? ` · <a href="#" data-retry="${x.id}">Retry email</a>` : ''} · <a href="#" data-del="${x.id}">Delete</a></div></div>`).join('') : '<div class="empty">Nothing posted yet.</div>'}</section></div>`;

  const email = async (id) => {
    const { data, error } = await sb.functions.invoke('send-announcement', { body: { announcement_id: id } });
    if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch {} throw new Error(m); }
    return data.sent;
  };
  body.querySelector('#af').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target); const btn = body.querySelector('#send'); btn.disabled = true;
    const { data, error } = await sb.from('announcements').insert({ challenge_id: c.id, subject: f.subject.trim(), body: f.body.trim(), send_email: !!f.email }).select().single();
    if (error) { btn.disabled = false; return toast(error.message, 'err'); }
    if (f.email) { try { const n = await email(data.id); toast(`Posted & emailed to ${n} runner${n === 1 ? '' : 's'} ✉️`); } catch (err) { toast(`Posted, but email failed: ${err.message}`, 'err'); await new Promise((r) => setTimeout(r, 1200)); } }
    else toast('Posted');
    location.reload();
  });
  body.querySelectorAll('[data-retry]').forEach((l) => l.addEventListener('click', async (e) => {
    e.preventDefault(); try { const n = await email(l.dataset.retry); toast(`Emailed ${n}`); location.reload(); } catch (err) { toast(err.message, 'err'); }
  }));
  body.querySelectorAll('[data-del]').forEach((l) => l.addEventListener('click', async (e) => {
    e.preventDefault(); if (!confirm('Delete this announcement? (Emails already sent can\'t be recalled.)')) return;
    const { error } = await sb.from('announcements').delete().eq('id', l.dataset.del); if (error) return toast(error.message, 'err'); location.reload();
  }));
}


/* ===================== meetups (casual, optionally recurring) ===================== */
export async function adminMeetups(app, alive) {
  const { data, error } = await sb.from('meetups').select('*').order('starts_at', { ascending: false });
  if (!alive()) return; if (error) throw error;
  const rs = await sb.from('rsvps').select('meetup_id');
  const counts = {}; (rs.data || []).forEach((r) => { counts[r.meetup_id] = (counts[r.meetup_id] || 0) + 1; });
  const now = Date.now(); let editing = null, cancelled = [], blob = null;
  const nextOcc = (m) => occurrences(m, new Date(now - 3 * 3600e3), new Date(now + 400 * 86400e3), 1)[0];
  const draw = () => {
    const e = editing || { title: '', description: '', starts_at: '', location: '', map_url: '', recurrence: 'none', recurrence_until: '', duration_min: 120 };
    app.innerHTML = `${hqHead('meetups', 'Meetups & group runs')}
    <p class="muted" style="max-width:660px">Casual get-togethers like group runs and taco nights. Set one up once and make it repeat weekly, every other week, or monthly. Big races, camps and trips live under <a href="#/admin/events">Events</a>.</p>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(340px,1fr));align-items:start;margin-top:18px">
    <section><h3 style="margin-bottom:12px">${editing ? 'Edit meetup' : 'Add a meetup'}</h3><form id="ef" class="card">
      <div class="field"><label>Title</label><input name="title" required value="${esc(e.title)}" placeholder="Saturday Taco Loop"></div>
      <div class="fgrid"><div><label>First date &amp; time</label><input type="datetime-local" name="starts_at" required value="${e.starts_at ? toLocalInput(e.starts_at) : ''}"></div>
      <div><label>Location</label><input name="location" value="${esc(e.location)}" placeholder="Trailhead / Chungas"></div></div>
      <div class="fgrid" style="margin-top:14px"><div><label>Repeats</label><select name="recurrence" id="rec">${[['none', 'Does not repeat'], ['weekly', 'Every week'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Monthly (same weekday)']].map(([v, l]) => `<option value="${v}" ${e.recurrence === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div id="untilbox" class="${e.recurrence === 'none' ? 'hide' : ''}"><label>Repeat until (optional)</label><input type="date" name="recurrence_until" value="${e.recurrence_until || ''}"></div>
      <div><label>Length (minutes)</label><input type="number" name="duration_min" min="15" step="15" value="${e.duration_min || 120}"></div></div>
      <div class="field" style="margin-top:14px"><label>Map or Strava route link (optional)</label><input name="map_url" type="url" value="${esc(e.map_url)}" placeholder="https://www.strava.com/routes/…"></div>
      <div class="field"><label>Details</label><textarea name="description" placeholder="Pace, distance, what to bring, where we eat after…">${esc(e.description)}</textarea></div>
      <div class="field"><label>Photo (optional, shows on the meetup page and in shared-link previews)</label>
        <div class="row" style="gap:14px;flex-wrap:nowrap;align-items:center">${isHttp(e.image_url) ? `<img id="mtprev" src="${esc(e.image_url)}" alt="" style="width:120px;height:68px;object-fit:cover;border-radius:10px">` : '<img id="mtprev" alt="" hidden style="width:120px;height:68px;object-fit:cover;border-radius:10px">'}
        <label class="btn ghost sm" style="cursor:pointer">📷 ${isHttp(e.image_url) ? 'Change photo' : 'Add photo'}<input id="mtphoto" type="file" accept="image/*" hidden></label></div></div>
      ${editing && e.recurrence !== 'none' ? `<div class="field"><label>Upcoming dates (tap to cancel or restore one)</label><div class="row" id="occs"></div><div class="small muted" style="margin-top:6px">Cancelled dates are hidden from members and their RSVPs.</div></div>` : ''}
      <div class="row"><button class="btn">${editing ? 'Save changes' : 'Add meetup'}</button>${editing ? '<button type="button" class="btn ghost" id="cancel">Cancel editing</button>' : ''}</div></form></section>
    <section><h3 style="margin-bottom:12px">All meetups</h3>${data.length ? data.map((x) => { const n = nextOcc(x), rec = recurrenceLabel(x); return `<div class="card" style="margin-bottom:12px"><div class="row between"><b>${esc(x.title)}</b><span class="pill ${n ? 'active' : ''}">${n ? (rec ? 'Repeating' : 'Upcoming') : 'Past'}</span></div>
      <div class="small muted" style="margin:4px 0">${rec ? '🔁 ' + esc(rec) + '<br>' : ''}${n ? 'Next: ' + esc(fmtDT(n.start.toISOString())) : 'Last: ' + esc(fmtDT(x.starts_at))}${x.location ? ' · ' + esc(x.location) : ''}</div>
      <div class="small muted">${counts[x.id] || 0} RSVPs total${x.host_name ? ' · posted by ' + esc(x.host_name) : ''}</div>
      <div class="row" style="margin-top:8px"><button class="btn ghost sm" data-edit="${x.id}">Edit</button><button class="btn ghost sm" data-announce="meetup|${x.id}">✉️ Announce</button><button class="btn danger sm" data-del="${x.id}">Delete</button></div></div>`; }).join('') : '<div class="empty">No meetups yet.</div>'}</section></div>`;

    blob = null;
    app.querySelector('#mtphoto').onchange = async (ev3) => { const f = ev3.target.files[0]; if (!f) return; try { blob = await fitPhoto(f, 1280); const im = app.querySelector('#mtprev'); im.src = URL.createObjectURL(blob); im.hidden = false; } catch (er) { toast(er.message, 'err'); } };
    const recSel = app.querySelector('#rec');
    recSel.addEventListener('change', () => app.querySelector('#untilbox').classList.toggle('hide', recSel.value === 'none'));
    app.querySelector('#cancel')?.addEventListener('click', () => { editing = null; draw(); });
    const occBox = app.querySelector('#occs');
    if (occBox && editing) {
      const all = occurrences({ ...editing, cancelled_dates: [] }, new Date(now - 86400e3), new Date(now + 150 * 86400e3), 12);
      occBox.innerHTML = all.map((o) => `<button type="button" class="btn ghost sm ${cancelled.includes(o.date) ? 'danger' : ''}" data-d="${o.date}">${cancelled.includes(o.date) ? '✕ ' : ''}${esc(o.start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))}</button>`).join('') || '<span class="muted small">No upcoming dates.</span>';
      occBox.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-d]'); if (!b) return; const d = b.dataset.d;
        cancelled = cancelled.includes(d) ? cancelled.filter((x) => x !== d) : [...cancelled, d];
        const on = cancelled.includes(d); b.classList.toggle('danger', on); b.textContent = (on ? '✕ ' : '') + b.textContent.replace(/^✕ /, '');
      });
    }
    app.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => { editing = data.find((x) => x.id === b.dataset.edit); cancelled = [...(editing.cancelled_dates || [])]; draw(); window.scrollTo(0, 0); }));
    app.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this meetup (all its dates) and RSVPs?')) return;
      const { error: er } = await sb.from('meetups').delete().eq('id', b.dataset.del); if (er) return toast(er.message, 'err'); toast('Deleted'); adminMeetups(app, alive);
    }));
    app.querySelector('#ef').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const f = formObj(ev.target);
      if (f.map_url && !isHttp(f.map_url)) return toast('Link must start with http(s)://', 'err');
      const start = new Date(f.starts_at);
      if (f.recurrence !== 'none' && f.recurrence_until && f.recurrence_until < f.starts_at.slice(0, 10)) return toast('"Repeat until" must be after the first date', 'err');
      let image_url = editing?.image_url || '';
      if (blob) { const path = `m-${Date.now()}.jpg`; const up = await sb.storage.from('event-photos').upload(path, blob, { contentType: 'image/jpeg' }); if (up.error) return toast(up.error.message, 'err'); image_url = sb.storage.from('event-photos').getPublicUrl(path).data.publicUrl; }
      const row = { image_url, title: f.title.trim(), starts_at: start.toISOString(), location: f.location.trim(), map_url: f.map_url.trim(), description: f.description,
        recurrence: f.recurrence, recurrence_until: f.recurrence !== 'none' && f.recurrence_until ? f.recurrence_until : null, duration_min: Number(f.duration_min) || 120,
        cancelled_dates: f.recurrence === 'none' ? [] : cancelled };
      const { error: er } = editing ? await sb.from('meetups').update(row).eq('id', editing.id) : await sb.from('meetups').insert(row);
      if (er) return toast(er.message, 'err'); toast(editing ? 'Saved ✓' : 'Meetup added 🌮'); cancelled = []; adminMeetups(app, alive);
    });
  };
  draw();
}

/* ===================== events (races, camps, trips) ===================== */
export async function adminEvents(app, alive) {
  const [ev, at] = await Promise.all([sb.from('events').select('*').order('starts_on', { ascending: false }), sb.from('event_attendees').select('event_id,status')]);
  if (!alive()) return; if (ev.error) throw ev.error;
  const cnt = {}; (at.data || []).forEach((a) => { (cnt[a.event_id] ||= { going: 0, interested: 0 })[a.status]++; });
  let editing = null, blob = null; const t = today();
  const isUp = (x) => (x.ends_on || x.starts_on) >= t;
  ev.data = [...ev.data.filter(isUp).sort((a, b) => a.starts_on.localeCompare(b.starts_on) || a.title.localeCompare(b.title)), ...ev.data.filter((x) => !isUp(x)).sort((a, b) => b.starts_on.localeCompare(a.starts_on) || a.title.localeCompare(b.title))];
  const draw = () => {
    const e = editing || { title: '', category: 'race', emoji: '🏁', description: '', starts_on: '', ends_on: '', time_note: '', location: '', map_url: '', website_url: '', registration_url: '', registration_deadline: '', distances: '', cost: '', links: [], published: true };
    app.innerHTML = `${hqHead('events', 'Races, camps & big events')}
    <p class="muted" style="max-width:660px">The big stuff: the McMarathon, the Taco Bell 50k, Corre Libre Run Camp. Members can say they're going or interested, and see who else is.</p>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(360px,1fr));align-items:start;margin-top:18px">
    <section><h3 style="margin-bottom:12px">${editing ? 'Edit event' : 'Add an event'}</h3><form id="ef" class="stack">
      <div class="card"><div class="fgrid" style="grid-template-columns:80px 1fr 1fr"><div><label>Emoji</label>${emojiField('emoji', e.emoji)}</div>
        <div><label>Title</label><input name="title" required value="${esc(e.title)}" placeholder="Taco Bell 50k"></div>
        <div><label>Type</label><select name="category">${Object.entries(EVENT_CATS).map(([k, [em, l]]) => `<option value="${k}" ${e.category === k ? 'selected' : ''}>${em} ${l}</option>`).join('')}</select></div></div>
        <div class="fgrid" style="margin-top:14px"><div><label>Starts</label><input type="date" name="starts_on" required value="${e.starts_on || ''}"></div><div><label>Ends (multi-day)</label><input type="date" name="ends_on" value="${e.ends_on || ''}"></div>
        <div><label>Time note</label><input name="time_note" value="${esc(e.time_note)}" placeholder="Gun time 6:00 AM"></div></div>
        <div class="fgrid" style="margin-top:14px"><div><label>Location</label><input name="location" value="${esc(e.location)}" placeholder="Zion, UT"></div><div><label>Distances / options</label><input name="distances" value="${esc(e.distances)}" placeholder="50k / 25k / 10k"></div><div><label>Cost</label><input name="cost" value="${esc(e.cost)}" placeholder="$95"></div></div></div>
      <div class="card"><div class="fgrid"><div><label>Registration link</label><input type="url" name="registration_url" value="${esc(e.registration_url)}"></div><div><label>Register by</label><input type="date" name="registration_deadline" value="${e.registration_deadline || ''}"></div>
        <div><label>Website</label><input type="url" name="website_url" value="${esc(e.website_url)}"></div><div><label>Map link</label><input type="url" name="map_url" value="${esc(e.map_url)}"></div></div>
        <div class="field" style="margin-top:14px"><label>Details</label><textarea name="description" style="min-height:140px" placeholder="What it is, who it's for, carpool plans, packing list…">${esc(e.description)}</textarea></div></div>
      <div class="card"><h3 style="margin-bottom:6px">Event photo</h3><p class="muted small">Shows on the event page and in the preview when someone shares the link. A wide landscape photo works best.</p>
        <div class="row" style="gap:14px;flex-wrap:nowrap;align-items:center">${isHttp(e.image_url) ? `<img id="evprev" src="${esc(e.image_url)}" alt="" style="width:120px;height:68px;object-fit:cover;border-radius:10px">` : '<img id="evprev" alt="" hidden style="width:120px;height:68px;object-fit:cover;border-radius:10px">'}
        <label class="btn ghost sm" style="cursor:pointer">📷 ${isHttp(e.image_url) ? 'Change photo' : 'Add photo'}<input id="evphoto" type="file" accept="image/*" hidden></label></div></div>
      <div class="card"><h3 style="margin-bottom:6px">Routes &amp; links</h3><p class="muted small">Strava route links can be embedded on the event page.</p><div id="links">${(e.links || []).map(linkRow).join('')}</div><button type="button" class="btn ghost sm" id="addlink">+ Add link</button></div>
      <div class="row between"><label class="check" style="margin:0"><input type="checkbox" name="published" ${e.published !== false ? 'checked' : ''}> Published (visible to everyone)</label>
        <div class="row"><button class="btn">${editing ? 'Save changes' : 'Add event'}</button>${editing ? '<button type="button" class="btn ghost" id="cancel">Cancel editing</button>' : ''}</div></div></form></section>
    <section><h3 style="margin-bottom:12px">All events</h3>${ev.data.length ? ev.data.map((x) => { const n = cnt[x.id] || { going: 0, interested: 0 }, up = (x.ends_on || x.starts_on) >= t; return `<div class="card" style="margin-bottom:12px"><div class="row between"><b>${esc(x.emoji)} ${esc(x.title)}</b><span class="pill ${up ? 'active' : ''}">${x.published ? (up ? 'Upcoming' : 'Past') : 'Draft'}</span></div>
      <div class="small muted" style="margin:4px 0">${esc(fmtEventDates(x.starts_on, x.ends_on))}${x.location ? ' · ' + esc(x.location) : ''}</div><div class="small muted">${n.going} going · ${n.interested} interested</div>
      <div class="row" style="margin-top:8px"><button class="btn ghost sm" data-edit="${x.id}">Edit</button><a class="btn ghost sm" href="#/event/${x.id}">View ↗</a><button class="btn ghost sm" data-announce="event|${x.id}">✉️ Announce</button><button class="btn danger sm" data-del="${x.id}">Delete</button></div></div>`; }).join('') : '<div class="empty">No events yet.</div>'}</section></div>`;
    blob = null;
    app.querySelector('#evphoto').onchange = async (ev3) => { const f = ev3.target.files[0]; if (!f) return; try { blob = await fitPhoto(f, 1280); const im = app.querySelector('#evprev'); im.src = URL.createObjectURL(blob); im.hidden = false; } catch (er) { toast(er.message, 'err'); } };
    const linksEl = app.querySelector('#links');
    app.querySelector('#addlink').onclick = () => linksEl.insertAdjacentHTML('beforeend', linkRow());
    linksEl.addEventListener('click', (ev2) => { if (ev2.target.closest('.l-del')) ev2.target.closest('.linkrow').remove(); });
    app.querySelector('#cancel')?.addEventListener('click', () => { editing = null; draw(); });
    app.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => { editing = ev.data.find((x) => x.id === b.dataset.edit); draw(); window.scrollTo(0, 0); }));
    app.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this event and its RSVPs?')) return;
      const { error: er } = await sb.from('events').delete().eq('id', b.dataset.del); if (er) return toast(er.message, 'err'); toast('Deleted'); adminEvents(app, alive);
    }));
    app.querySelector('#ef').addEventListener('submit', async (e2) => {
      e2.preventDefault(); const f = formObj(e2.target);
      if (f.ends_on && f.ends_on < f.starts_on) return toast('End date must be on or after the start date', 'err');
      const urls = ['registration_url', 'website_url', 'map_url'];
      if (urls.some((k) => f[k] && !isHttp(f[k]))) return toast('Links must start with http(s)://', 'err');
      const links = [...linksEl.querySelectorAll('.linkrow')].map((r) => ({ label: r.querySelector('.l-label').value.trim(), url: r.querySelector('.l-url').value.trim(), embed: r.querySelector('.l-embed').checked })).filter((l) => l.url);
      if (links.some((l) => !isHttp(l.url))) return toast('Links must start with http(s)://', 'err');
      let image_url = editing?.image_url || '';
      if (blob) { const path = `${Date.now()}.jpg`; const up = await sb.storage.from('event-photos').upload(path, blob, { contentType: 'image/jpeg' }); if (up.error) return toast(up.error.message, 'err'); image_url = sb.storage.from('event-photos').getPublicUrl(path).data.publicUrl; }
      const row = { image_url, title: f.title.trim(), category: f.category, emoji: f.emoji.trim() || (EVENT_CATS[f.category] || EVENT_CATS.other)[0], starts_on: f.starts_on, ends_on: f.ends_on || null,
        time_note: f.time_note.trim(), location: f.location.trim(), distances: f.distances.trim(), cost: f.cost.trim(), registration_url: f.registration_url.trim(), registration_deadline: f.registration_deadline || null,
        website_url: f.website_url.trim(), map_url: f.map_url.trim(), description: f.description, links, published: !!f.published };
      const { error: er } = editing ? await sb.from('events').update(row).eq('id', editing.id) : await sb.from('events').insert(row);
      if (er) return toast(er.message, 'err'); toast(editing ? 'Saved ✓' : 'Event added 🏁'); adminEvents(app, alive);
    });
  };
  draw();
}



/* ===================== league news ===================== */
export async function adminNews(app, alive) {
  const [a, m] = await Promise.all([
    sb.from('announcements').select('*').is('challenge_id', null).order('created_at', { ascending: false }),
    sb.from('profiles').select('email_opt_in'),
  ]);
  if (!alive()) return; if (a.error) throw a.error;
  const total = (m.data || []).length, mailable = (m.data || []).filter((x) => x.email_opt_in).length;
  app.innerHTML = `${hqHead('news', 'League news')}
  <p class="muted" style="max-width:640px">League-wide news shows on the public homepage and can be emailed to every member. Challenge-specific announcements live inside each challenge.</p>
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(340px,1fr));align-items:start;margin-top:18px">
  <section><h3 style="margin-bottom:12px">New post</h3><form id="nf" class="card">
    <div class="field"><label>Subject</label><input name="subject" required maxlength="120" placeholder="Saturday group run + tacos!"></div>
    <div class="field"><label>Message</label><textarea name="body" required style="min-height:180px"></textarea></div>
    <div class="field"><label class="check"><input type="checkbox" name="email" checked> Also email all members (${mailable} of ${total} will receive it)</label></div>
    <button class="btn" id="send">Post</button></form></section>
  <section><h3 style="margin-bottom:12px">Posted</h3>${a.data.length ? a.data.map((x) => `<div class="card" style="margin-bottom:12px"><div class="row between"><b>${esc(x.subject)}</b><span class="small muted">${timeAgo(x.created_at)}</span></div>
    <div class="rich small" style="margin-top:8px">${richText(x.body)}</div><div class="small muted" style="margin-top:8px">${x.emailed_at ? `✉️ Emailed to ${x.sent_count}` : x.send_email ? '⚠️ Not emailed' : 'Site only'}
    ${!x.emailed_at && x.send_email ? ` · <a href="#" data-retry="${x.id}">Retry email</a>` : ''} · <a href="#" data-del="${x.id}">Delete</a></div></div>`).join('') : '<div class="empty">Nothing posted yet.</div>'}</section></div>`;
  const email = async (id) => {
    const { data, error } = await sb.functions.invoke('send-announcement', { body: { announcement_id: id } });
    if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch {} throw new Error(msg); }
    return data.sent;
  };
  app.querySelector('#nf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target); const btn = app.querySelector('#send'); btn.disabled = true;
    const { data, error } = await sb.from('announcements').insert({ challenge_id: null, subject: f.subject.trim(), body: f.body.trim(), send_email: !!f.email }).select().single();
    if (error) { btn.disabled = false; return toast(error.message, 'err'); }
    if (f.email) { try { const n = await email(data.id); toast(`Posted & emailed to ${n} ✉️`); } catch (err) { toast(`Posted, but email failed: ${err.message}`, 'err'); await new Promise((r) => setTimeout(r, 1200)); } } else toast('Posted');
    adminNews(app, alive);
  });
  app.querySelectorAll('[data-retry]').forEach((l) => l.addEventListener('click', async (e) => { e.preventDefault(); try { toast(`Emailed ${await email(l.dataset.retry)}`); adminNews(app, alive); } catch (err) { toast(err.message, 'err'); } }));
  app.querySelectorAll('[data-del]').forEach((l) => l.addEventListener('click', async (e) => {
    e.preventDefault(); if (!confirm("Delete this post? (Emails already sent can't be recalled.)")) return;
    const { error } = await sb.from('announcements').delete().eq('id', l.dataset.del); if (error) return toast(error.message, 'err'); adminNews(app, alive);
  }));
}

/* ===================== invites ===================== */
export async function adminInvite(app, alive) {
  const [inv, prof] = await Promise.all([
    sb.from('invites').select('*').order('invited_at', { ascending: false }),
    sb.from('profiles').select('email'),
  ]);
  if (!alive()) return; if (inv.error) throw inv.error;
  const members = new Set((prof.data || []).map((p) => p.email.toLowerCase()));
  const link = `${location.origin}/#/join`;
  app.innerHTML = `${hqHead('invite', 'Invite members')}
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(340px,1fr));align-items:start">
  <section class="stack"><div class="card"><h3 style="margin-bottom:6px">Share the join link</h3><p class="muted small">Drop this in your group text, Instagram bio or Strava club. Anyone with it can sign up.</p>
    <div class="row" style="flex-wrap:nowrap"><input id="jl" readonly value="${esc(link)}"><button class="btn" id="copy">Copy</button></div></div>
  <form id="if" class="card"><h3 style="margin-bottom:6px">Email invites</h3><p class="muted small">One email per line (or comma-separated). Each person gets a friendly invite with a sign-up button.</p>
    <div class="field"><label>Email addresses</label><textarea name="emails" required style="min-height:130px" placeholder="sam@example.com&#10;jordan@example.com"></textarea></div>
    <div class="field"><label>Personal note (optional)</label><textarea name="message" placeholder="Come run with us! First group run is Saturday…"></textarea></div>
    <button class="btn" id="sendinv">Send invites</button></form></section>
  <section><h3 style="margin-bottom:12px">Sent invites (${inv.data.length})</h3>${inv.data.length ? `<div class="card" style="padding:8px 14px"><table><thead><tr><th>Email</th><th>Sent</th><th>Status</th><th></th></tr></thead><tbody>
    ${inv.data.map((i) => `<tr><td>${esc(i.email)}</td><td class="muted small">${timeAgo(i.invited_at)}</td><td>${members.has(i.email.toLowerCase()) ? '<span class="pill active">Joined</span>' : '<span class="pill">Pending</span>'}</td>
    <td class="num">${members.has(i.email.toLowerCase()) ? '' : `<button class="btn ghost sm" data-re="${esc(i.email)}">Resend</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No invites sent yet.</div>'}</section></div>`;
  const send = async (emails, message) => {
    const { data, error } = await sb.functions.invoke('send-invites', { body: { emails, message } });
    if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch {} throw new Error(msg); }
    return data;
  };
  app.querySelector('#copy').onclick = async () => { await navigator.clipboard?.writeText(link); toast('Link copied'); };
  app.querySelector('#if').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target); const btn = app.querySelector('#sendinv'); btn.disabled = true;
    const emails = f.emails.split(/[\s,;]+/).filter(Boolean);
    try {
      const r = await send(emails, f.message.trim());
      toast(`Sent ${r.sent} invite${r.sent === 1 ? '' : 's'} ✉️${r.already_members?.length ? ` · ${r.already_members.length} already members` : ''}${r.invalid ? ` · ${r.invalid} invalid` : ''}`);
      adminInvite(app, alive);
    } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
  });
  app.querySelectorAll('[data-re]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true; try { await send([b.dataset.re], ''); toast('Invite resent'); adminInvite(app, alive); } catch (err) { toast(err.message, 'err'); b.disabled = false; }
  }));
}


const csvDownload = (name, rows) => {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(q).join(',')).join('\n')], { type: 'text/csv' }));
  a.download = name; a.click();
};

/* ===================== members ===================== */
export async function adminMembers(app, alive) {
  const [pr, cur, parts] = await Promise.all([
    sb.from('profiles').select('*').order('created_at', { ascending: false }),
    sb.from('league_settings').select('terms_version,member_meetups').eq('id', 1).maybeSingle(),
    sb.from('challenge_participants').select('user_id'),
  ]);
  if (!alive()) return; if (pr.error) throw pr.error;
  const ver = cur.data?.terms_version || 1, joined = {}; let hostingOn = cur.data?.member_meetups !== false;
  (parts.data || []).forEach((p) => { joined[p.user_id] = (joined[p.user_id] || 0) + 1; });
  let q = '';
  const draw = () => {
    const list = pr.data.filter((m) => !q || `${m.display_name} ${m.email}`.toLowerCase().includes(q));
    app.querySelector('#mlist').innerHTML = list.length ? `<div class="card" style="padding:8px 14px;overflow:auto"><table><thead><tr><th>Member</th><th>Joined</th><th>Challenges</th><th>Waiver</th><th></th></tr></thead><tbody>
      ${list.map((m) => `<tr><td><div class="row" style="gap:10px;flex-wrap:nowrap">${avatarHtml(m.display_name, m.avatar_url, 'sm')}<div><b>${esc(m.display_name)}</b>${m.muted ? ' <span class="pill">Muted</span>' : ''}${m.can_host === false ? ' <span class="pill">No hosting</span>' : ''}<div class="muted small">${esc(m.email)}</div></div></div></td>
        <td class="muted small">${fmtDate(m.created_at.slice(0, 10), { month: 'short', day: 'numeric', year: 'numeric' })}</td><td class="num">${joined[m.id] || 0}</td>
        <td class="small">${m.accepted_terms_version >= ver ? `<span title="${esc(m.waiver_signed_name)}">✓ ${esc(m.waiver_signed_name || '')}</span>` : '<span class="muted">Not yet</span>'}</td>
        <td class="num" style="white-space:nowrap"><button class="btn ghost sm" data-mute="${m.id}">${m.muted ? 'Unmute' : 'Mute'}</button> <button class="btn ghost sm" data-host="${m.id}">${m.can_host === false ? 'Allow hosting' : 'Stop hosting'}</button> <button class="btn danger sm" data-rm="${m.id}">Remove</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No one matches.</div>';
  };
  app.innerHTML = `${hqHead('members', 'Members')}
  <div class="card" style="margin-top:18px"><label class="check" style="margin:0"><input type="checkbox" id="hostall" ${hostingOn ? 'checked' : ''}> Members can post their own group runs</label>
    <div class="small muted" style="margin-top:6px">On by default so people can organize runs together. Switch it off to pause hosting for everyone, or use <b>Stop hosting</b> on a member below. Members can edit or delete only their own group runs, and you can always edit or delete any of them under Meetups.</div></div>
  <div class="row between" style="margin:18px 0 12px"><input id="msearch" type="search" placeholder="Search name or email…" style="max-width:340px">
    <div class="row"><span class="muted small" id="mcount">${pr.data.length} members</span><button class="btn ghost sm" id="mcsv">⬇ Export CSV</button></div></div>
  <div id="mlist"></div>
  <p class="muted small" style="margin-top:12px"><b>Mute</b> stops someone from posting in chat or the Trail Log (they can still read). <b>Remove</b> deletes their account and everything they posted. This can't be undone.</p>`;
  draw();
  app.querySelector('#hostall').onchange = async (e) => {
    const on = e.target.checked;
    const { error } = await sb.from('league_settings').update({ member_meetups: on }).eq('id', 1);
    if (error) { e.target.checked = !on; return toast(error.message, 'err'); }
    hostingOn = on; toast(on ? 'Members can post group runs' : 'Member group runs are off');
  };
  app.querySelector('#msearch').oninput = (e) => { q = e.target.value.trim().toLowerCase(); draw(); };
  app.querySelector('#mcsv').onclick = () => csvDownload('members.csv', [['Name', 'Email', 'Joined', 'Waiver version', 'Signed name', 'Weekly recap', 'Announcements'],
    ...pr.data.map((m) => [m.display_name, m.email, m.created_at.slice(0, 10), m.accepted_terms_version, m.waiver_signed_name, m.recap_opt_in ? 'yes' : 'no', m.email_opt_in ? 'yes' : 'no'])]);
  app.onclick = async (e) => {
    const hb = e.target.closest('[data-host]');
    if (hb) {
      const m = pr.data.find((x) => x.id === hb.dataset.host), to = m.can_host === false;
      const { error } = await sb.from('profiles').update({ can_host: to }).eq('id', m.id);
      if (error) return toast(error.message, 'err'); m.can_host = to; toast(to ? `${m.display_name} can host group runs` : `${m.display_name} can no longer post group runs`); draw();
    }
    const mb = e.target.closest('[data-mute]'), rb = e.target.closest('[data-rm]');
    if (mb) {
      const m = pr.data.find((x) => x.id === mb.dataset.mute), to = !m.muted;
      const { error } = await sb.from('profiles').update({ muted: to }).eq('id', m.id);
      if (error) return toast(error.message, 'err'); m.muted = to; toast(to ? `${m.display_name} muted` : `${m.display_name} unmuted`); draw();
    }
    if (rb) {
      const m = pr.data.find((x) => x.id === rb.dataset.rm);
      if (!confirm(`Permanently remove ${m.display_name} (${m.email})?\nTheir account, posts, chat messages and RSVPs will be deleted.`)) return;
      rb.disabled = true;
      const { data, error } = await sb.functions.invoke('admin-members', { body: { action: 'delete', user_id: m.id } });
      if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch {} rb.disabled = false; return toast(msg, 'err'); }
      pr.data.splice(pr.data.indexOf(m), 1); toast('Member removed'); app.querySelector('#mcount').textContent = `${pr.data.length} members`; draw();
    }
  };
}

/* ===================== moderation ===================== */
export async function adminModeration(app, alive) {
  const [chat, posts, pr] = await Promise.all([
    sb.from('chat_messages').select('*').order('created_at', { ascending: false }).limit(60),
    sb.from('posts').select('*').order('created_at', { ascending: false }).limit(40),
    sb.from('profiles').select('id,display_name,muted'),
  ]);
  if (!alive()) return; for (const r of [chat, posts, pr]) if (r.error) throw r.error;
  const who = new Map(pr.data.map((p) => [p.id, p]));
  const draw = () => {
    const name = (id) => esc(who.get(id)?.display_name || 'Unknown');
    const muteBtn = (id) => who.get(id) ? `<button class="btn ghost sm" data-mute="${id}">${who.get(id).muted ? 'Unmute' : 'Mute author'}</button>` : '';
    app.querySelector('#modbody').innerHTML = `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(360px,1fr));align-items:start">
      <section><h3 style="margin-bottom:12px">Latest chat</h3>${chat.data.length ? chat.data.map((m) => `<div class="card" style="margin-bottom:10px;padding:12px 14px"><div class="row between"><b>${name(m.user_id)}</b><span class="muted small">${timeAgo(m.created_at)}</span></div>
        <div style="margin:6px 0;word-break:break-word">${esc(m.body)}</div><div class="row">${muteBtn(m.user_id)}<button class="btn danger sm" data-delchat="${m.id}">Delete</button></div></div>`).join('') : '<div class="empty">No chat yet.</div>'}</section>
      <section><h3 style="margin-bottom:12px">Latest Trail Log posts</h3>${posts.data.length ? posts.data.map((m) => `<div class="card" style="margin-bottom:10px;padding:12px 14px"><div class="row between"><b>${name(m.user_id)}</b><span class="muted small">${timeAgo(m.created_at)}</span></div>
        ${m.body ? `<div style="margin:6px 0;word-break:break-word">${esc(m.body)}</div>` : ''}${isHttp(m.photo_url) ? `<img src="${esc(m.photo_url)}" alt="" style="max-width:100%;max-height:220px;border-radius:10px;margin:6px 0" loading="lazy">` : ''}
        <div class="row">${muteBtn(m.user_id)}<button class="btn danger sm" data-delpost="${m.id}" data-photo="${esc(m.photo_url)}">Delete</button></div></div>`).join('') : '<div class="empty">No posts yet.</div>'}</section></div>`;
  };
  app.innerHTML = `${hqHead('moderation', 'Moderation')}<p class="muted" style="max-width:640px;margin-top:14px">Remove anything that doesn't belong, or mute someone so they can't post. Members can also delete their own messages.</p><div id="modbody" style="margin-top:16px"></div>`;
  draw();
  app.onclick = async (e) => {
    const d = e.target.closest('[data-delchat]'), dp = e.target.closest('[data-delpost]'), mu = e.target.closest('[data-mute]');
    if (d && confirm('Delete this message?')) {
      const { error } = await sb.from('chat_messages').delete().eq('id', d.dataset.delchat); if (error) return toast(error.message, 'err');
      chat.data.splice(chat.data.findIndex((x) => x.id === d.dataset.delchat), 1); toast('Deleted'); draw();
    }
    if (dp && confirm('Delete this post?')) {
      const { error } = await sb.from('posts').delete().eq('id', dp.dataset.delpost); if (error) return toast(error.message, 'err');
      const i = String(dp.dataset.photo).indexOf('/post-photos/'); if (i >= 0) await sb.storage.from('post-photos').remove([decodeURIComponent(dp.dataset.photo.slice(i + 13).split('?')[0])]);
      posts.data.splice(posts.data.findIndex((x) => x.id === dp.dataset.delpost), 1); toast('Deleted'); draw();
    }
    if (mu) {
      const p = who.get(mu.dataset.mute), to = !p.muted;
      const { error } = await sb.from('profiles').update({ muted: to }).eq('id', p.id); if (error) return toast(error.message, 'err');
      p.muted = to; toast(to ? `${p.display_name} muted` : `${p.display_name} unmuted`); draw();
    }
  };
}

/* ===================== gear / swag ===================== */
export async function adminGear(app, alive) {
  const [it, rq, set] = await Promise.all([
    sb.from('gear_items').select('*').order('sort').order('created_at', { ascending: false }),
    sb.from('gear_requests').select('*, profiles(display_name,email)').order('created_at'),
    sb.from('league_settings').select('gear_note').eq('id', 1).maybeSingle(),
  ]);
  if (!alive()) return; for (const r of [it, rq, set]) if (r.error) throw r.error;
  let editing = null, blob = null;
  const money = (n) => (n == null ? '' : `$${Number(n).toFixed(2).replace(/\.00$/, '')}`);
  const draw = () => {
    const e = editing || { name: '', description: '', price: '', sizes: [], available: true, photo_url: '' };
    app.innerHTML = `${hqHead('gear', 'Gear & swag')}
    <p class="muted" style="max-width:680px;margin-top:14px">List shirts, stickers, hats. Members reserve what they want with a size, you see the totals, then place one group order.</p>
    <form id="gnote" class="card" style="margin-top:14px"><div class="field"><label>Note shown above the gear page (payment, pickup, timing)</label><textarea name="gear_note" style="min-height:70px">${esc(set.data?.gear_note || '')}</textarea></div><button class="btn ghost sm">Save note</button></form>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(360px,1fr));align-items:start;margin-top:18px">
    <section><h3 style="margin-bottom:12px">${editing ? 'Edit item' : 'Add an item'}</h3><form id="gf" class="card stack">
      <div class="field"><label>Name</label><input name="name" required maxlength="80" value="${esc(e.name)}" placeholder="Taco League trucker hat"></div>
      <div class="fgrid"><div><label>Price (optional)</label><input name="price" type="number" step="0.01" min="0" value="${e.price ?? ''}" placeholder="25"></div>
        <div><label>Sizes (comma separated)</label><input name="sizes" value="${esc((e.sizes || []).join(', '))}" placeholder="S, M, L, XL (blank if one size)"></div></div>
      <div class="field"><label>Description</label><textarea name="description" maxlength="600" style="min-height:90px">${esc(e.description)}</textarea></div>
      <div class="row" style="gap:14px;flex-wrap:nowrap;align-items:center">${isHttp(e.photo_url) ? `<img id="gprev" src="${esc(e.photo_url)}" alt="" style="width:84px;height:84px;object-fit:cover;border-radius:12px">` : '<img id="gprev" alt="" hidden style="width:84px;height:84px;object-fit:cover;border-radius:12px">'}
        <label class="btn ghost sm" style="cursor:pointer">📷 ${isHttp(e.photo_url) ? 'Change photo' : 'Add photo'}<input id="gphoto" type="file" accept="image/*" hidden></label></div>
      <label class="check"><input type="checkbox" name="available" ${e.available ? 'checked' : ''}> Available to reserve</label>
      <div class="row"><button class="btn">${editing ? 'Save changes' : 'Add item'}</button>${editing ? '<button type="button" class="btn ghost" id="gcancel">Cancel</button>' : ''}</div></form></section>
    <section><div class="row between" style="margin-bottom:12px"><h3>Items &amp; reservations</h3>${rq.data.length ? '<button class="btn ghost sm" id="gcsv">⬇ Export reservations</button>' : ''}</div>
      ${it.data.length ? it.data.map((g) => { const reqs = rq.data.filter((r) => r.item_id === g.id), total = reqs.reduce((n, r) => n + r.qty, 0), bySize = {};
        reqs.forEach((r) => { const k = r.size || 'One size'; bySize[k] = (bySize[k] || 0) + r.qty; });
        return `<div class="card" style="margin-bottom:12px"><div class="row between" style="flex-wrap:nowrap;align-items:flex-start"><div><b>${esc(g.name)}</b> ${g.price != null ? `<span class="muted">${money(g.price)}</span>` : ''} ${g.available ? '' : '<span class="pill">Hidden</span>'}
          <div class="small muted" style="margin-top:4px">${total} reserved${total ? ': ' + Object.entries(bySize).map(([k, n]) => `${esc(k)} ×${n}`).join(', ') : ''}</div></div>${isHttp(g.photo_url) ? `<img src="${esc(g.photo_url)}" alt="" style="width:56px;height:56px;object-fit:cover;border-radius:10px">` : ''}</div>
          ${reqs.length ? `<details style="margin-top:8px"><summary class="small muted" style="cursor:pointer">Who</summary>${reqs.map((r) => `<div class="small" style="padding:3px 0">${esc(r.profiles?.display_name || '?')} · ${esc(r.size || 'One size')} ×${r.qty} <span class="muted">${esc(r.profiles?.email || '')}</span></div>`).join('')}</details>` : ''}
          <div class="row" style="margin-top:10px"><button class="btn ghost sm" data-gedit="${g.id}">Edit</button><button class="btn ghost sm" data-gtoggle="${g.id}">${g.available ? 'Hide' : 'Show'}</button><button class="btn danger sm" data-gdel="${g.id}">Delete</button></div></div>`; }).join('') : '<div class="empty">No items yet. Add your first one.</div>'}</section></div>`;
    blob = null;
    app.querySelector('#gphoto').onchange = async (ev) => { const f = ev.target.files[0]; if (!f) return; try { blob = await fitPhoto(f, 900); const im = app.querySelector('#gprev'); im.src = URL.createObjectURL(blob); im.hidden = false; } catch (er) { toast(er.message, 'err'); } };
    app.querySelector('#gcancel')?.addEventListener('click', () => { editing = null; draw(); });
    app.querySelector('#gnote').addEventListener('submit', async (ev) => { ev.preventDefault();
      const { error } = await sb.from('league_settings').update({ gear_note: formObj(ev.target).gear_note.trim() }).eq('id', 1); if (error) return toast(error.message, 'err'); set.data.gear_note = formObj(ev.target).gear_note.trim(); toast('Saved'); });
    app.querySelector('#gf').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const f = formObj(ev.target), btn = ev.target.querySelector('button'); btn.disabled = true;
      try {
        let photo_url = e.photo_url || '';
        if (blob) { const path = `${Date.now()}.jpg`; const up = await sb.storage.from('gear-photos').upload(path, blob, { contentType: 'image/jpeg' }); if (up.error) throw up.error; photo_url = sb.storage.from('gear-photos').getPublicUrl(path).data.publicUrl; }
        const row = { name: f.name.trim(), description: f.description.trim(), price: f.price === '' ? null : Number(f.price), photo_url, available: !!f.available,
          sizes: f.sizes.split(',').map((x) => x.trim()).filter(Boolean) };
        const { error } = editing ? await sb.from('gear_items').update(row).eq('id', editing.id) : await sb.from('gear_items').insert(row);
        if (error) throw error; toast(editing ? 'Saved' : 'Item added'); editing = null; adminGear(app, alive);
      } catch (er) { toast(er.message, 'err'); btn.disabled = false; }
    });
    app.querySelector('#gcsv')?.addEventListener('click', () => csvDownload('gear-reservations.csv', [['Item', 'Size', 'Qty', 'Name', 'Email', 'Reserved'],
      ...rq.data.map((r) => [it.data.find((g) => g.id === r.item_id)?.name, r.size || 'One size', r.qty, r.profiles?.display_name, r.profiles?.email, r.created_at.slice(0, 10)])]));
  };
  draw();
  app.onclick = async (e) => {
    const ed = e.target.closest('[data-gedit]'), tg = e.target.closest('[data-gtoggle]'), dl = e.target.closest('[data-gdel]');
    if (ed) { editing = it.data.find((g) => g.id === ed.dataset.gedit); draw(); window.scrollTo(0, 0); }
    if (tg) { const g = it.data.find((x) => x.id === tg.dataset.gtoggle); const { error } = await sb.from('gear_items').update({ available: !g.available }).eq('id', g.id); if (error) return toast(error.message, 'err'); g.available = !g.available; draw(); }
    if (dl && confirm('Delete this item and its reservations?')) { const { error } = await sb.from('gear_items').delete().eq('id', dl.dataset.gdel); if (error) return toast(error.message, 'err'); toast('Deleted'); adminGear(app, alive); }
  };
}

/* ===================== recap & reminder emails ===================== */
export async function adminEmails(app, alive) {
  const [log, prof] = await Promise.all([
    sb.from('email_log').select('*').eq('kind', 'recap').order('ran_at', { ascending: false }).limit(8),
    sb.from('profiles').select('recap_opt_in,reminder_opt_in'),
  ]);
  if (!alive()) return; if (log.error) throw log.error;
  const n = (prof.data || []).length, recap = (prof.data || []).filter((x) => x.recap_opt_in).length, rem = (prof.data || []).filter((x) => x.reminder_opt_in).length;
  app.innerHTML = `${hqHead('emails', 'Recap & reminders')}
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(340px,1fr));align-items:start;margin-top:22px">
  <section class="stack">
    <div class="card"><h3 style="margin-bottom:6px">Weekly recap</h3>
      <p class="muted small">Goes out automatically <b>every Monday morning</b>: each member's own week and rank, standings for live challenges, this week's meetups, upcoming events and recent news. ${recap} of ${n} members have it on.</p>
      <div class="row" style="margin-top:12px"><button class="btn ghost" id="rtest">Send me a test</button><button class="btn" id="rnow">Send to everyone now</button></div></div>
    <div class="card"><h3 style="margin-bottom:6px">RSVP reminders</h3>
      <p class="muted small">Checked <b>every hour</b>. Members who RSVP'd get one email about a day before a meetup, and "Going" members get one the morning before a big event. ${rem} of ${n} members have reminders on.</p>
      <div class="row" style="margin-top:12px"><button class="btn ghost" id="rrun">Run reminders now</button></div></div></section>
  <section><h3 style="margin-bottom:12px">Recent recaps</h3>${log.data.length ? `<div class="card" style="padding:8px 14px"><table><thead><tr><th>Date</th><th class="num">Sent</th></tr></thead><tbody>${log.data.map((l) => `<tr><td>${esc(l.key)}</td><td class="num">${l.sent_count}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No recap has gone out yet.</div>'}
    <p class="muted small" style="margin-top:10px">Members can switch these off on their profile page.</p></section></div>`;
  const call = async (body, btn, ok) => {
    btn.disabled = true;
    try {
      const { data, error } = await sb.functions.invoke('club-mailer', { body });
      if (error) { let msg = error.message; try { msg = (await error.context.json()).error || msg; } catch {} throw new Error(msg); }
      toast(data.skipped ? data.skipped : ok(data));
    } catch (e) { toast(e.message, 'err'); }
    btn.disabled = false;
  };
  app.querySelector('#rtest').onclick = (e) => call({ kind: 'recap', test: true }, e.target, () => 'Test recap sent to your inbox ✉️');
  app.querySelector('#rnow').onclick = async (e) => {
    if (!confirm(`Send the weekly recap to ${recap} members right now?`)) return;
    await call({ kind: 'recap', force: true }, e.target, (d) => `Recap sent to ${d.sent} members ✉️`); adminEmails(app, alive);
  };
  app.querySelector('#rrun').onclick = (e) => call({ kind: 'reminders' }, e.target, (d) => d.sent ? `Sent ${d.sent} reminder${d.sent === 1 ? '' : 's'} ⏰` : 'No reminders due right now');
}

/* ===================== club info ===================== */
export async function adminClub(app, alive) {
  const { data, error } = await sb.from('league_settings').select('*').eq('id', 1).maybeSingle();
  if (!alive()) return; if (error) throw error;
  const S = { tagline: '', about: '', links: [], why_we_run: '', partner_note: '', code_of_conduct: '', waiver: '', terms_version: 1, ...(data || {}) };
  const pr = await sb.from('profiles').select('accepted_terms_version'); if (!alive()) return;
  const acc = (pr.data || []).filter((x) => x.accepted_terms_version >= S.terms_version).length, tot = (pr.data || []).length;
  const row = (l = {}) => `<div class="linkrow" style="grid-template-columns:1fr 2fr auto"><input class="l-label" placeholder="Label (e.g. Strava club)" value="${esc(l.label)}"><input class="l-url" type="url" placeholder="https://…" value="${esc(l.url)}"><button type="button" class="btn danger sm l-del">✕</button></div>`;
  app.innerHTML = `${hqHead('club', 'Club info')}
  <p class="muted" style="max-width:660px">This is the story shown on your public homepage. Make it yours. These are starter drafts.</p>
  <form id="cf" class="stack" style="margin-top:16px">
   <div class="card"><div class="field"><label>Why we run (mental, emotional &amp; physical health)</label><textarea name="why_we_run" style="min-height:220px">${esc(S.why_we_run)}</textarea>
     <div class="small muted" style="margin-top:6px">Your story, in your voice. Blank lines make paragraphs.</div></div>
     <div class="field"><label>Still I Run partnership note</label><textarea name="partner_note" style="min-height:80px">${esc(S.partner_note)}</textarea></div></div>
   <div class="card"><div class="field"><label>About the club</label><textarea name="about" style="min-height:150px">${esc(S.about)}</textarea></div>
     <h3 style="margin:6px 0">Find us online</h3><p class="muted small">Strava club, Instagram, Still I Run chapter page, etc.</p>
     <div id="links">${(S.links || []).map(row).join('')}</div><button type="button" class="btn ghost sm" id="addl">+ Add link</button></div>
   <div class="card"><h3 style="margin-bottom:4px">Code of conduct &amp; waiver</h3>
     <p class="muted small" style="margin-bottom:12px">Every member must agree to these (typing their name) before they can use the site. Currently version ${S.terms_version}. ${acc} of ${tot} members have accepted it. <b>The waiver text is a starting template, not legal advice, so have it reviewed</b> (and check whether Still I Run requires its own). Use <code>## Heading</code> and <code>- bullets</code>.</p>
     <div class="field"><label>Code of conduct</label><textarea name="code_of_conduct" style="min-height:220px">${esc(S.code_of_conduct)}</textarea></div>
     <div class="field"><label>Participation waiver</label><textarea name="waiver" style="min-height:280px">${esc(S.waiver)}</textarea></div>
     <div class="field"><label class="check"><input type="checkbox" name="bump"> I changed this in a way that matters, so make everyone accept it again</label></div>
     <div class="small muted">Public copy: <a href="#/terms" target="_blank">#/terms</a>. Signed names and the exact text each person accepted are stored.</div></div>
   <div class="row" style="justify-content:flex-end"><button class="btn">Save club info</button></div></form>`;
  const box = app.querySelector('#links');
  app.querySelector('#addl').onclick = () => box.insertAdjacentHTML('beforeend', row());
  box.addEventListener('click', (e) => e.target.closest('.l-del')?.closest('.linkrow').remove());
  app.querySelector('#cf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target);
    const links = [...box.querySelectorAll('.linkrow')].map((r) => ({ label: r.querySelector('.l-label').value.trim(), url: r.querySelector('.l-url').value.trim() })).filter((l) => l.url);
    if (links.some((l) => !isHttp(l.url))) return toast('Links must start with http(s)://', 'err');
    const { error: er } = await sb.from('league_settings').update({ why_we_run: f.why_we_run, partner_note: f.partner_note.trim(), about: f.about, links, code_of_conduct: f.code_of_conduct, waiver: f.waiver, ...(f.bump ? { terms_version: S.terms_version + 1 } : {}) }).eq('id', 1);
    if (er) return toast(er.message, 'err'); toast(f.bump ? 'Saved. Everyone will be asked to accept again' : 'Saved ✓'); if (f.bump) adminClub(app, alive);
  });
}
