import { sb, configured, ctx, esc, richText, inline, today, fmtDate, fmtRange, fmtN, initials, phase, PHASE_LABEL,
  toast, stravaInfo, stravaEmbedHtml, mountStrava, isHttp, formObj, fmtDT, timeAgo, eventIcs, nameColor, avatarHtml, squarePhoto, fitPhoto, computeStats, BADGES, METRICS, metricOf, themeOf, themeVars, fmtAmt, occurrences, recurrenceLabel, fmtEventDates, eventAllDayIcs, EVENT_CATS, toLocalInput } from './lib.js';
import { adminOverview, adminChallenge, adminMeetups, adminEvents, adminNews, adminInvite, adminEmails, adminMembers, adminModeration, adminGear, adminClub } from './admin.js';

const app = document.getElementById('app');
const navEl = document.getElementById('nav');
let tok = 0;
const loading = () => { app.innerHTML = '<div class="spinner"></div>'; };
const fail = (e) => { console.error(e); app.innerHTML = `<div class="empty">Something went wrong: ${esc(e.message || e)}</div>`; };
const av = (id, name, cls = 'sm') => avatarHtml(name, ctx.avatars?.get(id), cls);
const medal = (n) => ({ 1: '🥇', 2: '🥈', 3: '🥉' }[n] || `#${n}`);

/* ---------------- session ---------------- */
async function setSession(session) {
  ctx.user = session?.user ?? null; ctx.profile = null; ctx.isAdmin = false; ctx.avatars = new Map();
  if (ctx.user) {
    const [{ data: p }, { data: a }] = await Promise.all([
      sb.from('profiles').select('*').eq('id', ctx.user.id).maybeSingle(),
      sb.rpc('is_admin'),
    ]);
    ctx.profile = p; ctx.isAdmin = !!a;
    ctx.avatars = new Map(((await sb.rpc('get_members')).data || []).map((m) => [m.id, m.avatar_url]));
    ctx.terms = (await sb.from('league_settings').select('code_of_conduct,waiver,terms_version').eq('id', 1).maybeSingle()).data;
  }
  renderNav();
}

function renderNav() {
  const h = location.hash || '#/';
  const on = (p) => (h.startsWith(p) ? 'on' : '');
  navEl.innerHTML = ctx.user
    ? `<a href="#/" class="${h === '#/' ? 'on' : ''}">Home</a>
       <a href="#/events" class="${on('#/event')}">Events</a>
       <a href="#/members" class="${on('#/member')}">Members</a>
       <a href="#/log" class="${on('#/log')}">Log</a>
       <a href="#/gear" class="${on('#/gear')}">Gear</a>
       <a href="#/chat" class="${on('#/chat')}">Chat</a>
       ${ctx.isAdmin ? `<a href="#/admin" class="${on('#/admin')}">Admin</a>` : ''}
       <a href="#/profile" class="${on('#/profile')}" title="Profile">${avatarHtml(ctx.profile?.display_name, ctx.profile?.avatar_url)}</a>
       <a href="#/" id="signout">Sign out</a>`
    : `<a href="#/login">Sign in</a><a href="#/join" class="btn sm">Join the club</a>`;
  document.getElementById('signout')?.addEventListener('click', async (e) => {
    e.preventDefault(); await sb.auth.signOut(); await setSession(null); location.hash = '#/'; route();
  });
}

/* ---------------- router ---------------- */
let keepScroll = false, chatChannel = null;
const refresh = () => { keepScroll = true; route(); };
async function route() {
  const my = ++tok; renderNav();
  if (chatChannel) { sb.removeChannel(chatChannel); chatChannel = null; }
  app.onclick = null; app.removeAttribute('style');
  const parts = (location.hash.replace(/^#\/?/, '').split('?')[0]).split('/').filter(Boolean);
  const [a, b, c] = parts;
  if (!keepScroll) window.scrollTo(0, 0);
  keepScroll = false;
  try {
    if (a === 'login') { const up = sessionStorage.getItem('signup'); sessionStorage.removeItem('signup'); return authView(up ? 'up' : 'in'); }
    if (a === 'join') { if (ctx.user) { location.hash = '#/'; return; } return authView('up'); }
    if (a === 'reset') return resetView();
    if (a === 'terms') { loading(); return await termsPage(my); }
    if (needsTerms()) return termsGate();
    if (a === 'gear') { if (!ctx.user) return needLogin(); loading(); return await gearView(my); }
    if (a === 'log') { if (!ctx.user) return needLogin(); loading(); return await logView(my); }
    if (a === 'events') { loading(); return await eventsView(my); }
    if (a === 'event' && b) { loading(); return await eventView(b, my); }
    if (a === 'meetup' && b) { loading(); return await meetupView(b, c, my); }
    if (a === 'members') { if (!ctx.user) return needLogin(); loading(); return await membersView(my); }
    if (a === 'member' && b) { if (!ctx.user) return needLogin(); loading(); return await memberView(b, my); }
    if (a === 'chat') { if (!ctx.user) return needLogin(); loading(); return await chatView(my); }
    if (a === 'profile') { if (!ctx.user) return needLogin(); loading(); return profileView(); }
    if (a === 'challenge' && b) { loading(); return await challengeView(b, my); }
    if (a === 'admin') {
      if (!ctx.user) return needLogin();
      if (!ctx.isAdmin) { app.innerHTML = '<div class="empty">This area is for league admins.</div>'; return; }
      loading();
      const alive = () => my === tok;
      if (b === 'challenge' && c) return await adminChallenge(app, c, parts[3] || 'details', alive);
      const hq = { meetups: adminMeetups, events: adminEvents, news: adminNews, invite: adminInvite, emails: adminEmails, members: adminMembers, moderation: adminModeration, gear: adminGear, club: adminClub }[b];
      return hq ? await hq(app, alive) : await adminOverview(app, alive);
    }
    loading(); await homeView(my);
  } catch (e) { fail(e); }
}
/* deep link + pending RSVP survive sign-up, even when the confirmation email opens in another tab */
const stash = {
  set(k, v) { try { localStorage.setItem('taco_' + k, JSON.stringify({ v, t: Date.now() })); } catch {} },
  get(k) { try { const o = JSON.parse(localStorage.getItem('taco_' + k)); return o && Date.now() - o.t < 7 * 864e5 ? o.v : null; } catch { return null; } },
  del(k) { try { localStorage.removeItem('taco_' + k); } catch {} },
};
function needLogin() { stash.set('next', location.hash); location.hash = '#/login'; }
const SHARE_BASE = 'https://tacoleague.milesvictors.com';
const shareBtn = (path, title, cls = 'ghost sm') => `<button class="btn ${cls}" data-share="${esc(path)}" data-title="${esc(title)}">🔗 Share</button>`;
const signupBtn = (kind, id, date = '', cls = 'sm') => `<button class="btn ${cls}" data-signup="${kind}|${id}|${date}">Sign up to RSVP</button>`;
const signinNote = (kind, id, date = '') => `<span class="small muted">Already a member? <a href="#" data-signup="${kind}|${id}|${date}" data-mode="in">Sign in</a></span>`;
/* after signing up or in, apply the RSVP the visitor asked for before they had an account */
async function applyPendingRsvp(kind, id, date = '') {
  const p = stash.get('rsvp');
  if (!p || !ctx.user || p.kind !== kind || p.id !== id) return;
  stash.del('rsvp');
  let error;
  if (kind === 'meetup') { ({ error } = await sb.from('rsvps').insert({ meetup_id: id, occurs_on: p.date || date, user_id: ctx.user.id })); if (error?.code === '23505') error = null; }
  else if (kind === 'challenge') { ({ error } = await sb.from('challenge_participants').insert({ challenge_id: id, user_id: ctx.user.id })); if (error?.code === '23505') error = null; }
  else ({ error } = await sb.from('event_attendees').upsert({ event_id: id, user_id: ctx.user.id, status: 'going' }, { onConflict: 'event_id,user_id' }));
  if (error) { toast(error.message, 'err'); return; }
  if (kind === 'challenge') { toast("You're in the challenge! 🌮"); return; }
  toast("You're in! Check your email for details 🌮");
  sb.functions.invoke('rsvp-confirm', { body: { kind, id, date: p.date || date } }).catch(() => {});
}

/* ---------------- auth ---------------- */
function authView(mode = 'in') {
  const up = mode === 'up', forgot = mode === 'forgot';
  app.innerHTML = `<div class="authbox card">
    <div class="center" style="margin-bottom:18px"><div class="emoji">🌮</div><h2 style="margin-top:8px">${forgot ? 'Reset password' : up ? 'Join the league' : 'Welcome back'}</h2>
    <p class="muted small" style="margin-top:6px">${up ? 'Create an account to join challenges and log your loops. Come to a group run and grab a free sticker.' : forgot ? "We'll email you a reset link." : 'Sign in to see your challenges.'}</p></div>
    ${forgot ? '' : `<div class="tabs"><a href="#" data-m="in" class="${up ? '' : 'on'}">Sign in</a><a href="#" data-m="up" class="${up ? 'on' : ''}">Create account</a></div>`}
    <div id="msg"></div>
    <form id="af">
      ${up ? '<div class="field"><label>Your name</label><input name="name" required maxlength="40" placeholder="Trail name or real name" autocomplete="name"></div>' : ''}
      <div class="field"><label>Email</label><input name="email" type="email" required autocomplete="email"></div>
      ${forgot ? '' : `<div class="field"><label>Password</label><input name="password" type="password" required minlength="6" autocomplete="${up ? 'new-password' : 'current-password'}"></div>`}
      ${up ? '<p class="small muted" style="margin:0 0 12px">You\'ll be asked to agree to our <a href="#/terms">Code of Conduct &amp; Waiver</a> when you sign in.</p>' : ''}
      <button class="btn" style="width:100%">${forgot ? 'Send reset link' : up ? 'Create account' : 'Sign in'}</button>
    </form>
    ${!up && !forgot ? '<p class="center small" style="margin:16px 0 0"><a href="#" id="fg">Forgot password?</a></p>' : ''}
    ${forgot ? '<p class="center small" style="margin:16px 0 0"><a href="#" data-m="in">Back to sign in</a></p>' : ''}
  </div>`;
  app.querySelectorAll('[data-m]').forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); authView(el.dataset.m); }));
  document.getElementById('fg')?.addEventListener('click', (e) => { e.preventDefault(); authView('forgot'); });
  const msg = document.getElementById('msg');
  document.getElementById('af').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target); const btn = e.target.querySelector('button'); btn.disabled = true; msg.innerHTML = '';
    const redirect = location.origin + location.pathname;
    try {
      if (forgot) {
        const { error } = await sb.auth.resetPasswordForEmail(f.email, { redirectTo: redirect });
        if (error) throw error; msg.innerHTML = '<div class="okmsg">Check your email for a reset link.</div>';
      } else if (up) {
        const { data, error } = await sb.auth.signUp({ email: f.email, password: f.password,
          options: { data: { display_name: f.name.trim() }, emailRedirectTo: redirect } });
        if (error) throw error;
        if (!data.session) msg.innerHTML = '<div class="okmsg">Almost there! Check your email and click the confirmation link to finish signing up.</div>';
      } else {
        const { error } = await sb.auth.signInWithPassword({ email: f.email, password: f.password });
        if (error) throw error;
      }
    } catch (err) { msg.innerHTML = `<div class="err">${esc(err.message)}</div>`; }
    btn.disabled = false;
  });
}

function resetView() {
  app.innerHTML = `<div class="authbox card"><h2>Choose a new password</h2><div id="msg" style="margin-top:14px"></div>
    <form id="rf" style="margin-top:14px"><div class="field"><label>New password</label><input name="password" type="password" minlength="6" required></div><button class="btn" style="width:100%">Save password</button></form></div>`;
  document.getElementById('rf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: formObj(e.target).password });
    if (error) document.getElementById('msg').innerHTML = `<div class="err">${esc(error.message)}</div>`;
    else { toast('Password updated'); location.hash = '#/'; }
  });
}

/* ---------------- home / dashboard ---------------- */
function challengeCard(c, counts, mine) {
  const ph = phase(c), mt = metricOf(c), n = counts[c.id] || { runners: 0, total_loops: 0 };
  const th = themeOf(c);
  return `<a class="card hover ${th.c1 ? 'themedcard' : ''}" style="${themeVars(th)}" href="#/challenge/${c.id}">
    <div class="row between"><span class="emoji">${esc(c.emoji)}</span><span class="row" style="gap:6px"><span class="pill">${mt.icon} ${esc(mt.short)}</span><span class="pill ${ph}">${PHASE_LABEL[ph]}</span></span></div>
    <h3 style="margin-top:14px">${esc(c.title)}</h3>
    <p class="muted small" style="margin:6px 0 14px">${esc(c.tagline) || fmtRange(c.start_date, c.end_date)}</p>
    <div class="stats"><div class="stat"><b>${fmtN(n.runners)}</b><span>Runners</span></div>
    <div class="stat"><b>${fmtN(n.total_loops)}</b><span>${esc(mt.short)}</span></div>
    ${mine != null ? `<div class="stat"><b style="color:var(--taco)">${fmtN(mine)}</b><span>Your ${esc(mt.short.toLowerCase())}</span></div>` : ''}</div>
    <p class="small muted" style="margin:14px 0 0">${fmtRange(c.start_date, c.end_date)}</p></a>`;
}

/* a single dated occurrence of a meetup (recurring or one-off) */
function meetupHtml(o, rs) {
  const m = o.m, d = o.start, n = rs.names.length, rec = recurrenceLabel(m);
  const ics = eventIcs({ id: m.id + o.date, title: m.title, description: m.description, location: m.location, starts_at: d.toISOString(), duration_min: m.duration_min });
  return `<div class="event"><div class="cal"><b>${d.getDate()}</b><span>${esc(d.toLocaleDateString(undefined, { month: 'short' }))}</span></div>
    <div class="ev-body">${isHttp(m.image_url) ? `<img src="${esc(m.image_url)}" alt="" loading="lazy" style="width:100%;max-height:200px;object-fit:cover;border-radius:12px;margin-bottom:10px">` : ''}<h3>${esc(m.title)}</h3>
    <div class="muted small">${esc(fmtDT(d.toISOString()))}${m.location ? ' · 📍 ' + esc(m.location) : ''}</div>
    ${rec ? `<div class="small" style="margin-top:4px"><span class="pill">🔁 ${esc(rec)}</span></div>` : ''}
    ${m.description ? `<div class="rich small" style="margin-top:6px">${richText(m.description)}</div>` : ''}
    <div class="row" style="margin-top:10px">
      ${ctx.user ? `<button class="btn sm ${rs.going ? 'lime' : ''}" data-rsvp="${m.id}" data-date="${o.date}" data-going="${rs.going ? 1 : 0}">${rs.going ? "✓ You're in" : "I'm in"}</button>` : signupBtn('meetup', m.id, o.date)}
      ${isHttp(m.map_url) ? `<a class="btn ghost sm" href="${esc(m.map_url)}" target="_blank" rel="noopener noreferrer">Map / route ↗</a>` : ''}
      <a class="btn ghost sm" href="${ics}" download="taco-run.ics">+ Calendar</a>
      ${shareBtn('/s/meetup/' + m.id + '/' + o.date, m.title)}
      ${n ? `<span class="small muted">${n} going: ${esc(rs.names.slice(0, 6).join(', '))}${n > 6 ? '…' : ''}</span>` : ''}</div></div></div>`;
}

/* a big event (race / camp / trip) card */
function eventCardHtml(e, at) {
  const [cemoji, clabel] = EVENT_CATS[e.category] || EVENT_CATS.other;
  const going = at.filter((a) => a.status === 'going'), maybe = at.filter((a) => a.status === 'interested');
  const mine = at.find((a) => a.user_id === ctx.user?.id)?.status || '';
  const deadline = e.registration_deadline && e.registration_deadline >= today() ? `Register by ${fmtDate(e.registration_deadline, { month: 'short', day: 'numeric' })}` : '';
  return `<div class="card evcard">${isHttp(e.image_url) ? `<img src="${esc(e.image_url)}" alt="" loading="lazy" style="width:calc(100% + 44px);margin:-22px -22px 16px;max-width:none;height:150px;object-fit:cover;border-radius:var(--r) var(--r) 0 0;display:block">` : ''}<div class="row between"><span class="emoji">${esc(e.emoji || cemoji)}</span><span class="pill upcoming">${cemoji} ${clabel}</span></div>
    <h3 style="margin:12px 0 4px"><a href="#/event/${e.id}" style="color:inherit;text-decoration:none">${esc(e.title)}</a></h3>
    <div class="muted small">📅 ${esc(fmtEventDates(e.starts_on, e.ends_on))}${e.time_note ? ' · ' + esc(e.time_note) : ''}</div>
    ${e.location ? `<div class="muted small">📍 ${esc(e.location)}</div>` : ''}
    ${e.distances ? `<div class="small" style="margin-top:6px">🏃 ${esc(e.distances)}</div>` : ''}
    ${e.cost ? `<div class="small muted">💵 ${esc(e.cost)}</div>` : ''}
    ${deadline ? `<div class="small" style="color:var(--taco2);margin-top:4px">⏳ ${esc(deadline)}</div>` : ''}
    <div class="row" style="margin-top:14px">
      ${ctx.user ? `<button class="btn sm ${mine === 'going' ? 'lime' : ''}" data-att="${e.id}" data-status="going" data-cur="${mine}">${mine === 'going' ? "✓ I'm going" : "I'm going"}</button>
        <button class="btn ghost sm ${mine === 'interested' ? 'on' : ''}" data-att="${e.id}" data-status="interested" data-cur="${mine}">${mine === 'interested' ? '★ Interested' : '☆ Interested'}</button>` : signupBtn('event', e.id)}
      <a class="btn ghost sm" href="#/event/${e.id}">Details →</a>${shareBtn('/s/event/' + e.id, e.title)}</div>
    ${going.length || maybe.length ? `<div class="small muted" style="margin-top:10px">${going.length ? `${going.length} going: ${esc(going.slice(0, 5).map((a) => a.display_name).join(', '))}${going.length > 5 ? '…' : ''}` : ''}${going.length && maybe.length ? ' · ' : ''}${maybe.length ? `${maybe.length} interested` : ''}</div>` : ''}</div>`;
}

/* shared click handling for RSVP / attendance buttons */
function bindRsvp() {
  app.onclick = async (e) => {
    const r = e.target.closest('[data-rsvp]'), a = e.target.closest('[data-att]');
    if (r) {
      r.disabled = true; const id = r.dataset.rsvp, day = r.dataset.date, going = r.dataset.going === '1';
      const { error } = going ? await sb.from('rsvps').delete().eq('meetup_id', id).eq('occurs_on', day).eq('user_id', ctx.user.id)
        : await sb.from('rsvps').insert({ meetup_id: id, occurs_on: day, user_id: ctx.user.id });
      if (error) { toast(error.message, 'err'); r.disabled = false; return; }
      toast(going ? 'RSVP removed' : "You're in! See you there 🌮"); refresh();
    } else if (a) {
      a.disabled = true; const id = a.dataset.att, st = a.dataset.status, cur = a.dataset.cur;
      const { error } = cur === st ? await sb.from('event_attendees').delete().eq('event_id', id).eq('user_id', ctx.user.id)
        : await sb.from('event_attendees').upsert({ event_id: id, user_id: ctx.user.id, status: st }, { onConflict: 'event_id,user_id' });
      if (error) { toast(error.message, 'err'); a.disabled = false; return; }
      toast(cur === st ? 'Removed' : st === 'going' ? "You're going! 🏁" : 'Marked as interested ⭐'); refresh();
    }
  };
}
const rsvpMaps = (rsv, att) => {
  const rm = {}; (rsv || []).forEach((r) => { (rm[r.meetup_id + '|' + r.occurs_on] ||= []).push(r); });
  const am = {}; (att || []).forEach((r) => { (am[r.event_id] ||= []).push(r); });
  return { rsOf: (o) => { const l = rm[o.m.id + '|' + o.date] || []; return { names: l.map((r) => r.display_name), going: l.some((r) => r.user_id === ctx.user?.id) }; }, atOf: (e) => am[e.id] || [] };
};
const upcomingOccurrences = (meetups, days = 60, max = 40) => {
  const from = new Date(Date.now() - 3 * 3600e3), to = new Date(Date.now() + days * 86400e3);
  return meetups.flatMap((m) => occurrences(m, from, to)).sort((a, b) => a.start - b.start).slice(0, max);
};
const isUpcomingEvent = (e) => (e.ends_on || e.starts_on) >= today();

async function homeView(my) {
  const authed = !!ctx.user, none = { data: [] };
  const [chs, cnt, parts, logs, mts, evs, news, st, set, rsv, att, act, lg1, lg2, lg3, chat, hof] = await Promise.all([
    sb.from('challenges').select('*').neq('status', 'draft').eq('archived', false).order('start_date', { ascending: false }),
    sb.rpc('challenge_counts'),
    authed ? sb.from('challenge_participants').select('challenge_id').eq('user_id', ctx.user.id) : none,
    authed ? sb.from('loop_logs').select('challenge_id,loops,logged_on').eq('user_id', ctx.user.id) : none,
    sb.from('meetups').select('*').order('starts_at'),
    sb.from('events').select('*').eq('published', true).order('starts_on').order('title'),
    sb.from('announcements').select('*').is('challenge_id', null).order('created_at', { ascending: false }).limit(4),
    sb.rpc('league_stats'),
    sb.from('league_settings').select('*').eq('id', 1).maybeSingle(),
    authed ? sb.rpc('get_meetup_rsvps') : none,
    authed ? sb.rpc('get_event_attendees') : none,
    authed ? sb.rpc('get_feed', { p_limit: 6 }) : none,
    authed ? sb.rpc('alltime_leaderboard', { p_limit: 5, p_metric: 'loops' }) : none,
    authed ? sb.rpc('alltime_leaderboard', { p_limit: 3, p_metric: 'vert' }) : none,
    authed ? sb.rpc('alltime_leaderboard', { p_limit: 3, p_metric: 'distance' }) : none,
    authed ? sb.from('chat_messages').select('*').order('created_at', { ascending: false }).limit(4) : none,
    sb.from('winners').select('*, challenges(title,emoji,metric)').order('created_at', { ascending: false }).limit(9),
  ]);
  if (my !== tok) return; if (chs.error) throw chs.error;

  const list = chs.data || [], counts = Object.fromEntries((cnt.data || []).map((r) => [r.challenge_id, r]));
  const metricByCh = Object.fromEntries(list.map((c) => [c.id, c.metric || 'loops']));
  const joined = new Set((parts.data || []).map((p) => p.challenge_id));
  const myLogs = logs.data || [], myTotals = {};
  myLogs.forEach((l) => { myTotals[l.challenge_id] = (myTotals[l.challenge_id] || 0) + Number(l.loops); });
  // soonest first: live challenges, then upcoming by start date; finished ones newest first
  const byNext = (a, b) => (phase(a) === 'active' ? 0 : 1) - (phase(b) === 'active' ? 0 : 1) || a.start_date.localeCompare(b.start_date) || a.end_date.localeCompare(b.end_date);
  const mineLive = list.filter((c) => joined.has(c.id) && ['active', 'upcoming'].includes(phase(c))).sort(byNext);
  const open = list.filter((c) => !joined.has(c.id) && ['active', 'upcoming'].includes(phase(c))).sort(byNext);
  const past = list.filter((c) => phase(c) === 'ended').sort((a, b) => b.end_date.localeCompare(a.end_date));
  const S = { tagline: '', about: '', links: [], why_we_run: '', partner_note: '', ...(set.data || {}) };
  const stats = (st.data && st.data[0]) || { members: 0, total_loops: 0, total_vert: 0, total_distance: 0, challenges: 0 };
  const occs = upcomingOccurrences(mts.data || [], 60, 4);
  const bigEvents = (evs.data || []).filter(isUpcomingEvent);
  const { rsOf, atOf } = rsvpMaps(rsv.data, att.data);
  const sec = (title, inner, extra = '') => `<section class="section"><div class="row between"><h2>${title}</h2>${extra}</div>${inner}</section>`;
  const sub = S.partner_note ? `<div class="partner">🤝 ${esc(S.partner_note)}</div>` : '';
  const seeAll = '<a class="small" href="#/events">See all →</a>';

  /* hero */
  let hero;
  if (!authed) {
    hero = `<div class="hero"><div class="hero-card"><div class="eyebrow">Trail running · Herriman, UT</div>
      <h1 style="margin-top:10px">Run the loops.<br><span>Earn the tacos.</span></h1>
      <p class="lead">A trail running crew with a taco problem. Loops, vert and mileage challenges, group runs, big events, a group chat and good people. All paces welcome.</p>
      <div class="row"><a class="btn" href="#/join">Join the club</a><a class="btn ghost" href="#/login">Sign in</a></div>
      <div class="partner-badge">🤝 Unofficially partnered with <b>Still I Run</b></div></div></div>`;
  } else {
    const ms0 = computeStats(myLogs, metricByCh);
    const tot = Object.values(ms0).reduce((a, x) => a + x.total, 0);
    // spotlight the soonest challenges: live ones first, then upcoming by start date (up to 3)
    const spots = list.filter((c) => ['active', 'upcoming'].includes(phase(c)))
      .sort(byNext).slice(0, 3);
    const spot = (c) => {
      const mt = metricOf(c), act = phase(c) === 'active', mine = joined.has(c.id), pc = c.kind === 'punchcard';
      const sub = mine
        ? `${act ? `${fmtAmt(myTotals[c.id] || 0, mt)} so far${c.goal ? ` of ${fmtAmt(c.goal, mt)}` : ''} · ends ${fmtDate(c.end_date)}` : `Starts ${fmtDate(c.start_date)} · ends ${fmtDate(c.end_date)}`}`
        : (esc(c.tagline) || fmtRange(c.start_date, c.end_date));
      return `<div class="spot" style="${themeVars(themeOf(c))}"><div><div class="eyebrow">${mine ? "You're in" : act ? 'Live now' : 'Coming up'} · ${act ? 'ends ' + fmtDate(c.end_date) : 'starts ' + fmtDate(c.start_date)}</div><h3>${esc(c.emoji)} ${esc(c.title)}</h3><p class="muted small" style="margin:4px 0 0">${sub}</p></div>
        <a class="btn" href="#/challenge/${c.id}">${mine ? (act ? (pc ? 'Punch a day →' : 'Log progress →') : 'View →') : 'Join the challenge →'}</a></div>`;
    };
    const cta = spots.length ? `<div class="stack">${spots.map(spot).join('')}</div>`
      : `<div class="spot"><div><div class="eyebrow">Stay tuned</div><h3>Next challenge is brewing 🌮</h3><p class="muted small" style="margin:4px 0 0">You're registered. We'll email you when it drops. Hang out in Taco Talk until then.</p></div><a class="btn" href="#/chat">Open chat →</a></div>`;
    hero = `<div class="hero" style="padding-bottom:10px"><div class="eyebrow">Herriman Taco League</div>
      <h1 style="margin:8px 0 22px">Hey ${esc((ctx.profile?.display_name || 'runner').split(' ')[0])}, <span>let's run.</span></h1>${cta}
      ${tot ? '' : '<p class="muted small" style="margin-top:12px">Log your first entry to unlock your first badge 🌮</p>'}</div>`;
  }
  const box = (v, l) => `<div><b>${fmtN(v)}</b><span>${l}</span></div>`;
  const strip = `<div class="bigstats">${box(stats.members, 'Members')}${box(stats.total_loops, 'Loops logged')}${Number(stats.total_vert) > 0 ? box(stats.total_vert, 'Vert feet') : ''}${Number(stats.total_distance) > 0 ? box(stats.total_distance, 'Miles') : ''}${box(stats.challenges, 'Challenges')}</div>`;

  const steps = !authed ? sec('How it works', `<div class="grid g3">
    <div class="card"><div class="emoji">👟</div><h3 style="margin:12px 0 6px">1. Join up</h3><p class="muted">Make a free account in 30 seconds and jump into a challenge.</p></div>
    <div class="card"><div class="emoji">⛰️</div><h3 style="margin:12px 0 6px">2. Stack the work</h3><p class="muted">Loops, vertical feet or miles. Log your progress and watch the leaderboard move.</p></div>
    <div class="card"><div class="emoji">🌮</div><h3 style="margin:12px 0 6px">3. Earn the tacos</h3><p class="muted">Badges, bragging rights, group runs and big events that end with good food.</p></div></div>`) : '';

  const feat = !authed ? sec('Current & upcoming challenges', [...mineLive, ...open].length ? `<div class="grid g2">${[...open, ...mineLive].sort(byNext).map((c) => challengeCard(c, counts, null)).join('')}</div>` : '<div class="empty">The next challenge is coming soon. Join the club to get the email. 🌮</div>')
    : (mineLive.length ? sec('Your challenges', `<div class="grid g2">${mineLive.map((c) => challengeCard(c, counts, myTotals[c.id] || 0)).join('')}</div>`) : '')
      + (open.length ? sec('Open to join', `<div class="grid g2">${open.map((c) => challengeCard(c, counts, null)).join('')}</div>`) : '');

  const big = bigEvents.length ? sec('Races & big events', `<div class="grid g2">${bigEvents.slice(0, 4).map((e) => eventCardHtml(e, atOf(e))).join('')}</div>`, seeAll) : '';
  const meet = sec('Meetups & group runs', occs.length ? `<div class="stack">${occs.map((o) => meetupHtml(o, rsOf(o))).join('')}</div>` : '<div class="empty">No group runs scheduled yet. Stay tuned! 👀</div>', seeAll);

  const chatBox = authed ? `<div class="card"><div class="row between" style="margin-bottom:10px"><h3>Taco Talk 💬</h3><a class="btn ghost sm" href="#/chat">Open chat</a></div>
    ${(chat.data || []).length ? (chat.data || []).slice().reverse().map((m) => `<div class="mini"><b style="color:${nameColor(m.author_name)}">${esc(m.author_name)}</b> ${inline(m.body.length > 100 ? m.body.slice(0, 100).trimEnd() + '…' : m.body)} <span class="muted small">${timeAgo(m.created_at)}</span></div>`).join('') : '<p class="muted">Nobody has said anything yet. Be the first!</p>'}</div>`
    : `<div class="card center"><div class="emoji">💬</div><h3 style="margin:10px 0 6px">Taco Talk</h3><p class="muted">The crew group chat for meetup plans, trail beta, loop trash talk.</p><a class="btn" href="#/join">Join to chat</a></div>`;
  const newsBox = (news.data || []).length ? (news.data || []).map((a) => `<div class="ann"><h3>${esc(a.subject)}</h3><div class="small muted" style="margin:2px 0 8px">${timeAgo(a.created_at)}</div><div class="rich">${richText(a.body)}</div></div>`).join('') : '<div class="empty">No news yet. Stay tuned!</div>';

  const legendBlock = (mt, rows) => (rows || []).length ? `<div class="small muted" style="margin:10px 0 6px">${mt.icon} ${esc(mt.label)}</div>${rows.map((r, i) => `<div class="lbrow ${r.user_id === ctx.user.id ? 'me' : ''}"><div class="rank r${i + 1}">${['🥇', '🥈', '🥉'][i] || i + 1}</div><div class="n">${av(r.user_id, r.display_name)}<a class="plain" href="#/member/${r.user_id}">${esc(r.display_name)}</a></div><div class="tot">${fmtN(r.total_loops)}<small>${esc(mt.unit)}</small></div></div>`).join('')}` : '';
  const legends = [legendBlock(METRICS.loops, lg1.data), legendBlock(METRICS.vert, lg2.data), legendBlock(METRICS.distance, lg3.data)].join('');
  const feed = authed ? `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));align-items:start">
    <section class="section"><div class="row between" style="margin-bottom:14px"><h2>Trail Log</h2>${authed ? '<a href="#/log" style="color:var(--taco)">Share &amp; see all →</a>' : ''}</div>${(act.data || []).length ? `<div class="feed" id="homefeed">${(act.data || []).map(feedItemHtml).join('')}</div>` : '<div class="card"><p class="muted">Runs and photos will show up here as the crew shares them.</p></div>'}</section>
    <section class="section"><h2 style="margin-bottom:14px">League legends</h2><div class="lb">${legends || '<div class="empty">All-time leaders appear once progress is logged.</div>'}</div></section></div>` : '';

  const ms = computeStats(myLogs, metricByCh);
  const mbox = (k, label) => (k === 'loops' || ms[k].total > 0) ? `<div class="stat"><b style="color:var(--taco)">${fmtN(ms[k].total)}</b><span>${label}</span></div>` : '';
  const badges = authed ? sec('Your badges', `<div class="card"><div class="stats" style="margin-bottom:16px">${mbox('loops', 'Loops all-time')}${mbox('vert', 'Vertical ft')}${mbox('distance', 'Miles')}<div class="stat"><b>${Math.max(...Object.values(ms).map((x) => x.streak))}</b><span>Best streak (days)</span></div></div>
    <div class="badges">${BADGES.map((b) => `<div class="badge ${b.ok(ms[b.m]) ? 'on' : ''}" title="${esc(b.desc)}"><span>${b.icon}</span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>`).join('')}</div></div>`) : '';

  const wins = (hof.data || []).length ? sec('🏆 Hall of Fame', `<div class="grid g2">${(hof.data || []).map((w) => `<div class="winner"><div class="medal">${w.place ? ['🥇', '🥈', '🥉'][w.place - 1] || '🏅' : '🏅'}</div><div><b>${esc(w.display_name)}</b><div class="small muted">${esc(w.challenges?.emoji || '')} ${esc(w.challenges?.title || '')} · ${esc(w.category)}</div></div></div>`).join('')}</div>`) : '';

  const why = S.why_we_run ? `<section class="section"><div class="why"><div class="eyebrow">Why we run</div><h2 style="margin:8px 0 14px">Running is bigger than the miles</h2><div class="rich">${richText(S.why_we_run)}</div>${sub}</div></section>` : (sub ? `<section class="section">${sub}</section>` : '');
  const links = Array.isArray(S.links) ? S.links.filter((l) => isHttp(l.url)) : [];
  const about = (S.about || links.length) ? sec('About the club', `<div class="card rich">${S.about ? richText(S.about) : ''}${links.length ? `<div class="row" style="margin-top:8px">${links.map((l) => `<a class="linkchip" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${stravaInfo(l.url) || /strava/i.test(l.url) ? '🏃' : '🔗'} ${esc(l.label || l.url)}</a>`).join('')}</div>` : ''}</div>`) : '';
  const cta = !authed ? `<section class="section"><div class="hero-card center" style="padding:44px 24px"><h2 style="font-size:44px">Ready to run with us?</h2><p class="lead muted" style="margin:12px auto 22px;max-width:480px">Join the club, get the announcements, and show up. We'll save you a taco.</p><a class="btn" href="#/join">Join the club</a></div></section>` : '';

  app.innerHTML = '<div id="installslot">' + installCard() + '</div>' + hero + strip + steps + feat + big + `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(340px,1fr));align-items:start">${meet.replace('class="section"', 'class="section" style="margin-top:42px"')}<section class="section"><div class="row between"><h2>Taco Talk</h2></div>${chatBox}</section></div>`
    + sec('News & announcements', newsBox) + feed + badges + wins + about + why
    + (authed && past.length ? sec('Past challenges', `<div class="grid g2">${past.map((c) => challengeCard(c, counts, myTotals[c.id] || 0)).join('')}</div>`) : '') + cta;
  bindRsvp(); bindFeed(document.getElementById('homefeed'));
}

/* ---------------- member-hosted group runs ---------------- */
function hostForm(m) {
  const e = m || { title: '', description: '', starts_at: '', location: '', map_url: '', recurrence: 'none', recurrence_until: '', duration_min: 90 };
  const ov = document.createElement('div'); ov.className = 'modal';
  ov.innerHTML = `<div class="modalbox card"><div class="row between"><h3>${m ? 'Edit your group run' : '🏃 Post a group run'}</h3><button class="btn ghost sm" data-close type="button">Close</button></div>
    <form id="hf" style="margin-top:12px">
      <div class="field"><label>Title</label><input name="title" required maxlength="80" value="${esc(e.title)}" placeholder="Saturday morning trail run"></div>
      <div class="fgrid"><div><label>Date &amp; time</label><input type="datetime-local" name="starts_at" required value="${e.starts_at ? toLocalInput(e.starts_at) : ''}"></div>
        <div><label>Meeting spot</label><input name="location" maxlength="120" value="${esc(e.location)}" placeholder="Trailhead, parking lot, cafe"></div></div>
      <div class="fgrid" style="margin-top:14px"><div><label>Repeats</label><select name="recurrence">${[['none', 'Does not repeat'], ['weekly', 'Every week'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Monthly (same weekday)']].map(([v, l]) => `<option value="${v}" ${e.recurrence === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div><label>Repeat until (optional)</label><input type="date" name="recurrence_until" value="${e.recurrence_until || ''}"></div>
        <div><label>Length (minutes)</label><input type="number" name="duration_min" min="15" step="15" value="${e.duration_min || 90}"></div></div>
      <div class="field" style="margin-top:14px"><label>Map or Strava route link (optional)</label><input name="map_url" type="url" value="${esc(e.map_url)}" placeholder="https://www.strava.com/routes/…"></div>
      <div class="field"><label>Details</label><textarea name="description" maxlength="1000" placeholder="Pace, distance, what to bring, where we eat after…">${esc(e.description)}</textarea></div>
      <div class="row"><button class="btn">${m ? 'Save changes' : 'Post group run'}</button>${m ? '<button type="button" class="btn danger" id="hdel">Delete</button>' : ''}</div>
      <p class="small muted" style="margin:10px 0 0">Everyone in the club will see this and can RSVP. Please keep it friendly and be at the spot on time.</p>
    </form></div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener('click', (ev) => { if (ev.target === ov || ev.target.closest('[data-close]')) close(); });
  ov.querySelector('#hdel')?.addEventListener('click', async () => {
    if (!confirm('Delete this group run and its RSVPs?')) return;
    const { error } = await sb.from('meetups').delete().eq('id', m.id);
    if (error) return toast(error.message, 'err'); toast('Deleted'); close(); location.hash = '#/events'; route();
  });
  ov.querySelector('#hf').addEventListener('submit', async (ev) => {
    ev.preventDefault(); const f = formObj(ev.target);
    if (f.map_url && !isHttp(f.map_url)) return toast('Link must start with http(s)://', 'err');
    const start = new Date(f.starts_at);
    if (f.recurrence !== 'none' && f.recurrence_until && f.recurrence_until < f.starts_at.slice(0, 10)) return toast('"Repeat until" must be after the first date', 'err');
    const row = { title: f.title.trim(), starts_at: start.toISOString(), location: f.location.trim(), map_url: f.map_url.trim(), description: f.description,
      recurrence: f.recurrence, recurrence_until: f.recurrence !== 'none' && f.recurrence_until ? f.recurrence_until : null, duration_min: Number(f.duration_min) || 90 };
    const btn = ev.target.querySelector('button.btn'); btn.disabled = true;
    const r = m ? await sb.from('meetups').update(row).eq('id', m.id).select('id').maybeSingle() : await sb.from('meetups').insert(row).select('id').single();
    btn.disabled = false;
    if (r.error) return toast(r.error.message, 'err');
    if (!r.data) return toast('You no longer have permission to change this.', 'err');
    toast(m ? 'Saved ✓' : 'Group run posted 🌮'); close(); location.hash = '#/meetup/' + r.data.id; route();
  });
}

/* ---------------- events & meetups page ---------------- */
async function eventsView(my) {
  const authed = !!ctx.user, none = { data: [] };
  const [mts, evs, rsv, att, hostOk] = await Promise.all([
    sb.from('meetups').select('*').order('starts_at'), sb.from('events').select('*').eq('published', true).order('starts_on').order('title'),
    authed ? sb.rpc('get_meetup_rsvps') : none, authed ? sb.rpc('get_event_attendees') : none, authed ? sb.rpc('can_host_meetups') : none,
  ]);
  if (my !== tok) return; if (mts.error) throw mts.error; if (evs.error) throw evs.error;
  const canHost = authed && hostOk.data === true;
  const { rsOf, atOf } = rsvpMaps(rsv.data, att.data);
  const up = (evs.data || []).filter(isUpcomingEvent), past = (evs.data || []).filter((e) => !isUpcomingEvent(e)).sort((a, b) => b.starts_on.localeCompare(a.starts_on) || a.title.localeCompare(b.title)).slice(0, 30);
  const series = (mts.data || []).filter((m) => m.recurrence !== 'none' && (!m.recurrence_until || m.recurrence_until >= today()));
  const occs = upcomingOccurrences(mts.data || [], 90, 40);
  app.innerHTML = `<div class="cover" style="padding-bottom:0"><div class="eyebrow">What's happening</div><h1 style="font-size:clamp(34px,5vw,54px)">Events &amp; meetups</h1>
    <p class="muted" style="max-width:640px;margin-top:10px">Races, camps and trips are <b>events</b>. Regular group runs and taco hangs are <b>meetups</b>.</p></div>
    <section class="section"><h2 style="margin-bottom:14px">🏁 Races &amp; big events</h2>${up.length ? `<div class="grid g2">${up.map((e) => eventCardHtml(e, atOf(e))).join('')}</div>` : '<div class="empty">No big events on the calendar yet. Stay tuned!</div>'}</section>
    ${series.length ? `<section class="section"><h2 style="margin-bottom:14px">🔁 Regular meetups</h2><div class="row">${series.map((m) => `<div class="card" style="padding:14px 18px"><b>${esc(m.title)}</b><div class="small muted">${esc(recurrenceLabel(m))} · ${esc(new Date(m.starts_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))}${m.location ? ' · ' + esc(m.location) : ''}</div></div>`).join('')}</div></section>` : ''}
    <section class="section"><div class="row between" style="margin-bottom:14px"><h2>🌮 Upcoming meetups</h2>${canHost ? '<button class="btn sm" id="hostbtn">+ Post a group run</button>' : ''}</div>${occs.length ? `<div class="stack">${occs.map((o) => meetupHtml(o, rsOf(o))).join('')}</div>` : '<div class="empty">No meetups scheduled yet.</div>'}</section>
    ${past.length ? `<section class="section"><h2 style="margin-bottom:14px">Past events</h2><div class="card" style="padding:8px 14px"><table><tbody>${past.map((e) => `<tr><td>${esc(e.emoji)} <a href="#/event/${e.id}">${esc(e.title)}</a></td><td class="muted small">${esc(fmtEventDates(e.starts_on, e.ends_on))}</td><td class="muted small">${esc(e.location)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
  document.getElementById('hostbtn')?.addEventListener('click', () => hostForm(null));
  bindRsvp();
}

async function eventView(id, my) {
  const authed = !!ctx.user;
  await applyPendingRsvp('event', id);
  const [ev, att] = await Promise.all([sb.from('events').select('*').eq('id', id).maybeSingle(), authed ? sb.rpc('get_event_attendees') : { data: [] }]);
  if (my !== tok) return; if (ev.error) throw ev.error;
  const e = ev.data; if (!e) { app.innerHTML = '<div class="empty">Event not found.</div>'; return; }
  const [cemoji, clabel] = EVENT_CATS[e.category] || EVENT_CATS.other;
  const at = (att.data || []).filter((a) => a.event_id === e.id), going = at.filter((a) => a.status === 'going'), maybe = at.filter((a) => a.status === 'interested');
  const mine = at.find((a) => a.user_id === ctx.user?.id)?.status || '';
  const fact = (k, v) => v ? `<div class="stat"><b style="font-size:20px">${v}</b><span>${k}</span></div>` : '';
  app.innerHTML = `<a href="#/events" class="muted small" style="text-decoration:none;display:inline-block;margin-top:22px">← Events &amp; meetups</a>
  ${e.published === false ? '<div class="err" style="margin-top:14px">Draft preview. Only admins can see this event until it is published.</div>' : ''}
  <div class="cover">${isHttp(e.image_url) ? `<img src="${esc(e.image_url)}" alt="" style="width:100%;max-height:340px;object-fit:cover;border-radius:16px;margin-bottom:18px">` : ''}<div class="row" style="gap:14px"><span class="emoji" style="font-size:48px">${esc(e.emoji || cemoji)}</span><span class="pill upcoming">${cemoji} ${clabel}</span></div>
    <h1 style="margin-top:12px">${esc(e.title)}</h1>
    <div class="stats" style="margin-top:22px">${fact('When', esc(fmtEventDates(e.starts_on, e.ends_on)))}${fact('Time', esc(e.time_note))}${fact('Where', esc(e.location))}${fact('Distances', esc(e.distances))}${fact('Cost', esc(e.cost))}${fact('Register by', e.registration_deadline ? esc(fmtDate(e.registration_deadline, { month: 'short', day: 'numeric', year: 'numeric' })) : '')}</div>
    <div class="row" style="margin-top:22px">
      ${authed ? `<button class="btn ${mine === 'going' ? 'lime' : ''}" data-att="${e.id}" data-status="going" data-cur="${mine}">${mine === 'going' ? "✓ I'm going" : "I'm going"}</button><button class="btn ghost" data-att="${e.id}" data-status="interested" data-cur="${mine}">${mine === 'interested' ? '★ Interested' : '☆ Interested'}</button>` : signupBtn('event', e.id, '', '') + signinNote('event', e.id)}
      ${shareBtn('/s/event/' + e.id, e.title, 'ghost')}
      ${isHttp(e.registration_url) ? `<a class="btn" href="${esc(e.registration_url)}" target="_blank" rel="noopener noreferrer">Register ↗</a>` : ''}
      ${isHttp(e.website_url) ? `<a class="btn ghost" href="${esc(e.website_url)}" target="_blank" rel="noopener noreferrer">Website ↗</a>` : ''}
      ${isHttp(e.map_url) ? `<a class="btn ghost" href="${esc(e.map_url)}" target="_blank" rel="noopener noreferrer">Map ↗</a>` : ''}
      <a class="btn ghost" href="${eventAllDayIcs(e)}" download="taco-event.ics">+ Calendar</a></div></div>
  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));margin-top:34px;align-items:start">
    <section><h2 style="margin-bottom:14px">About</h2><div class="card rich">${e.description ? richText(e.description) : '<p class="muted">Details coming soon.</p>'}${linksBlock(e) ? `<h4>Routes &amp; links</h4>${linksBlock(e)}` : ''}</div></section>
    <section><h2 style="margin-bottom:14px">Who's in</h2><div class="card">${authed ? `<div class="small muted" style="margin-bottom:8px">${going.length} going · ${maybe.length} interested</div>${going.map((a) => `<div class="mini">🏁 <b>${esc(a.display_name)}</b></div>`).join('')}${maybe.map((a) => `<div class="mini">⭐ ${esc(a.display_name)} <span class="muted small">interested</span></div>`).join('') || ''}${at.length ? '' : '<p class="muted">Nobody yet. Be the first!</p>'}` : '<p class="muted">Join the club to see who is going.</p>'}</div></section></div>`;
  mountStrava(app); bindRsvp();
}

/* a single meetup, shareable with people who are not members yet */
async function meetupView(id, date, my) {
  const authed = !!ctx.user;
  if (authed) await applyPendingRsvp('meetup', id, date);
  const [mr, rsv, hostOk] = await Promise.all([sb.from('meetups').select('*').eq('id', id).maybeSingle(), authed ? sb.rpc('get_meetup_rsvps') : { data: [] }, authed ? sb.rpc('can_host_meetups') : { data: false }]);
  if (my !== tok) return; if (mr.error) throw mr.error;
  const m = mr.data; if (!m) { app.innerHTML = '<div class="empty">Meetup not found.</div>'; return; }
  const { rsOf } = rsvpMaps(rsv.data, []);
  const occs = occurrences(m, new Date(Date.now() - 3 * 3600e3), new Date(Date.now() + 120 * 86400e3)).slice(0, 8);
  const first = occs.find((o) => o.date === date) || occs[0];
  const rest = occs.filter((o) => o !== first).slice(0, 4);
  app.innerHTML = `<a href="#/events" class="muted small" style="text-decoration:none;display:inline-block;margin-top:22px">← Events &amp; meetups</a>
  <div class="cover">${isHttp(m.image_url) ? `<img src="${esc(m.image_url)}" alt="" style="width:100%;max-height:340px;object-fit:cover;border-radius:16px;margin-bottom:18px">` : ''}<div class="eyebrow">Group run / meetup</div><h1 style="margin-top:8px">${esc(m.title)}</h1>
    <p class="muted" style="margin-top:8px">${esc(recurrenceLabel(m) || 'One-time meetup')}${m.location ? ' · 📍 ' + esc(m.location) : ''}</p>
    ${m.host_name ? `<p class="small muted" style="margin-top:4px">Hosted by ${esc(m.host_name)}</p>` : ''}
    ${authed && m.created_by === ctx.user.id && hostOk.data === true ? '<button class="btn ghost sm" id="hostedit" style="margin-top:10px">Edit or delete my group run</button>' : ''}
    ${!authed ? `<div class="card" style="margin-top:18px"><b>New here?</b> Create a free account to RSVP and join the Herriman Taco League. ${first ? signupBtn('meetup', m.id, first.date, 'sm') : ''} ${first ? signinNote('meetup', m.id, first.date) : ''}</div>` : ''}</div>
  <section class="section">${first ? `<h2 style="margin-bottom:14px">${date && first.date === date ? 'This run' : 'Next run'}</h2><div class="stack">${meetupHtml(first, rsOf(first))}</div>`
    : '<div class="empty">No upcoming dates for this meetup right now.</div>'}</section>
  ${rest.length ? `<section class="section"><h2 style="margin-bottom:14px">More dates</h2><div class="stack">${rest.map((o) => meetupHtml(o, rsOf(o))).join('')}</div></section>` : ''}`;
  document.getElementById('hostedit')?.addEventListener('click', () => hostForm(m));
  bindRsvp();
}

/* ---------------- group chat ---------------- */
async function chatView(my) {
  const { data, error } = await sb.from('chat_messages').select('*').order('created_at', { ascending: false }).limit(100);
  if (my !== tok) return; if (error) throw error;
  let msgs = (data || []).reverse(), more = (data || []).length >= 100;
  app.innerHTML = `<div class="row between" style="margin:26px 0 14px"><div><div class="eyebrow">Group chat</div><h2>Taco Talk 🌮</h2></div><a href="#/" class="muted small" style="text-decoration:none">← Home</a></div>
    <div class="card chat"><div id="msgs" class="msgs"></div>
    <form id="cf" class="chatform"><input name="body" maxlength="500" placeholder="Say something to the crew…" autocomplete="off" required><button class="btn">Send</button></form></div>
    <p class="small muted" style="margin-top:10px">Be kind, be funny. Everyone here is a member; admins can remove messages.</p>`;
  const box = document.getElementById('msgs');
  const draw = (stick = true) => {
    const older = more ? '<button class="btn ghost sm" id="older" style="align-self:center">↑ Load earlier messages</button>' : '';
    box.innerHTML = older + (msgs.length ? msgs.map((m) => `<div class="msg">${ctx.avatars?.get(m.user_id) ? `<a href="#/member/${m.user_id}" class="av"><img src="${esc(ctx.avatars.get(m.user_id))}" alt=""></a>` : `<a href="#/member/${m.user_id}" class="av" style="background:${nameColor(m.author_name)}">${esc(initials(m.author_name))}</a>`}
      <div class="mb"><div class="mh"><b style="color:${nameColor(m.author_name)}">${esc(m.author_name)}</b><span class="muted small">${timeAgo(m.created_at)}</span>
      ${m.user_id === ctx.user.id || ctx.isAdmin ? `<button class="x" data-del="${m.id}" title="Delete">✕</button>` : ''}</div><div class="mt">${inline(m.body)}</div></div></div>`).join('')
      : '<div class="empty">No messages yet. Say hi! 👋</div>');
    if (stick) box.scrollTop = box.scrollHeight;
  };
  const add = (m) => { if (msgs.some((x) => x.id === m.id)) return; const low = box.scrollHeight - box.scrollTop - box.clientHeight < 90; msgs.push(m); draw(low); };
  draw();
  chatChannel = sb.channel('taco-talk')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (p) => add(p.new))
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_messages' }, (p) => { msgs = msgs.filter((m) => m.id !== p.old.id); draw(false); })
    .subscribe();
  document.getElementById('cf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target, text = f.body.value.trim(); if (!text) return;
    f.body.value = '';
    const { data: row, error: err } = await sb.from('chat_messages').insert({ user_id: ctx.user.id, body: text }).select().single();
    if (err) { toast(ctx.profile?.muted ? 'An admin has paused your posting for now.' : err.message, 'err'); f.body.value = text; return; }
    add(row);
  });
  box.addEventListener('click', async (e) => {
    if (e.target.closest('#older')) {
      const btn = e.target.closest('#older'); btn.disabled = true;
      const { data: old, error: er } = await sb.from('chat_messages').select('*').lt('created_at', msgs[0].created_at).order('created_at', { ascending: false }).limit(50);
      if (er) { btn.disabled = false; return toast(er.message, 'err'); }
      const prevH = box.scrollHeight, prevTop = box.scrollTop;
      msgs = (old || []).reverse().concat(msgs); more = (old || []).length >= 50;
      draw(false); box.scrollTop = box.scrollHeight - prevH + prevTop; return;
    }
    const b = e.target.closest('[data-del]'); if (!b) return;
    const { error: er } = await sb.from('chat_messages').delete().eq('id', b.dataset.del);
    if (er) return toast(er.message, 'err');
    msgs = msgs.filter((m) => m.id !== b.dataset.del); draw(false);
  });
}

/* ---------------- challenge page ---------------- */
export function linksBlock(c) {
  const links = Array.isArray(c.links) ? c.links.filter((l) => isHttp(l.url)) : [];
  if (!links.length) return '';
  const chips = links.map((l) => `<a class="linkchip" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${stravaInfo(l.url) ? '🏃' : '🔗'} ${esc(l.label || l.url)}</a>`).join('');
  const embeds = links.filter((l) => l.embed !== false && stravaInfo(l.url))
    .map((l) => `<div><div class="small muted" style="margin-bottom:6px">${esc(l.label || 'Strava')}</div><div class="embedbox">${stravaEmbedHtml(stravaInfo(l.url))}</div></div>`).join('');
  return `<div class="row" style="margin-top:6px">${chips}</div>${embeds ? `<div class="embeds">${embeds}</div>` : ''}`;
}

async function challengeView(id, my) {
  await applyPendingRsvp('challenge', id);
  const { data: c, error } = await sb.from('challenges').select('*').eq('id', id).maybeSingle();
  if (my !== tok) return; if (error) throw error;
  if (!c) { app.innerHTML = '<div class="empty">Challenge not found.</div>'; return; }
  const ph = phase(c), th = themeOf(c);
  app.setAttribute('style', themeVars(th));
  let joined = false, logs = [], lb = [], anns = [], winners = [];
  const reqs = [sb.from('winners').select('*').eq('challenge_id', id).order('place', { nullsFirst: false })];
  if (ctx.user) reqs.push(
    sb.from('challenge_participants').select('challenge_id').eq('challenge_id', id).eq('user_id', ctx.user.id),
    sb.from('loop_logs').select('*').eq('challenge_id', id).eq('user_id', ctx.user.id).order('logged_on', { ascending: false }).order('created_at', { ascending: false }),
    sb.rpc(c.kind === 'punchcard' ? 'get_punch_leaderboard' : 'get_leaderboard', { p_challenge: id }),
    sb.from('announcements').select('*').eq('challenge_id', id).order('created_at', { ascending: false }));
  const res = await Promise.all(reqs);
  if (my !== tok) return;
  winners = res[0].data || [];
  if (ctx.user) { joined = (res[1].data || []).length > 0; logs = res[2].data || []; lb = res[3].data || []; anns = res[4].data || []; }
  const myTotal = logs.reduce((s, l) => s + Number(l.loops), 0);
  const myRank = lb.findIndex((r) => r.user_id === ctx.user?.id) + 1;
  const isPunch = c.kind === 'punchcard', N = c.slot_count || 0, strict = c.slot_mode === 'strict';
  const val = (r) => isPunch ? Number(r.slots) : Number(r.total_loops);
  const max = Math.max(1, ...lb.map(val), isPunch ? N : 1);
  const punched = new Map(logs.filter((l) => l.slot).map((l) => [l.slot, l]));
  const dayKey = (n) => { const t = new Date(c.start_date + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n - 1); return t.toISOString().slice(0, 10); };
  const canLog = joined && ph === 'active';
  const mt = metricOf(c), mlow = mt.short.toLowerCase();
  const goalPct = c.goal ? Math.min(100, (myTotal / Number(c.goal)) * 100) : 0;
  const goalBar = c.goal && joined ? `<div style="margin-top:16px;max-width:520px"><div class="row between small"><span>🎯 Your goal</span><span class="muted">${fmtAmt(myTotal, mt)} of ${fmtAmt(c.goal, mt)} · ${Math.floor(goalPct)}%</span></div><div class="goal"><div style="width:${goalPct}%"></div></div></div>` : '';

  const facts = [['🏷 Type', `${mt.icon} ${mt.label}`], ['🎯 Goal', c.goal ? fmtAmt(c.goal, mt) : ''], [isPunch ? '🎟 Card' : '', isPunch ? `${N} days · ${strict ? 'Strict' : 'Mix & match'}` : ''], ['📍 Where', c.location], [mt.key === 'loops' ? '🔁 Loop' : '📏 Course', c.loop_distance], [mt.key === 'loops' ? '⛰ Climb' : '⛰ Elevation', c.loop_elevation]].filter((x) => x[1])
    .map(([k, v]) => `<div class="stat"><b style="font-size:22px">${esc(v)}</b><span>${k}</span></div>`).join('');

  app.innerHTML = `
  <a href="#/" class="muted small" style="text-decoration:none;display:inline-block;margin-top:22px">← All challenges</a>
  <div class="cover ${th.c1 ? 'themedcover' : ''}">${th.c1 ? `<div class="deco" aria-hidden="true">${th.deco.map((d, i) => `<span style="font-size:${i ? 30 : 58}px">${d}</span>`).join('')}</div>` : ''}<div class="row" style="gap:14px"><span class="emoji" style="font-size:48px">${esc(c.emoji)}</span><span class="pill ${ph}">${PHASE_LABEL[ph]}</span></div>
    <h1 style="margin-top:12px">${esc(c.title)}</h1>
    <p class="lead muted" style="font-size:18px;margin:10px 0 0">${esc(c.tagline)}</p>
    <div class="stats" style="margin-top:22px"><div class="stat"><b>${fmtRange(c.start_date, c.end_date).split(' – ')[0]}</b><span>Starts</span></div>
      <div class="stat"><b>${fmtDate(c.end_date)}</b><span>Ends</span></div>${facts}</div>
    ${goalBar}
    <div class="row" style="margin-top:24px" id="joinbar">${joinBar(c, ph, joined)}${c.status !== 'draft' ? shareBtn('/s/challenge/' + c.id, c.title, 'ghost sm') : ''}</div></div>

  ${isPunch ? `<section class="section"><div class="card"><div class="row between" style="margin-bottom:6px"><h3>Your punch card</h3>
      <div class="stats"><div class="stat"><b style="color:var(--taco)">${punched.size}<span style="font-size:16px;color:var(--muted)"> / ${N}</span></b><span>Days punched</span></div>${myRank ? `<div class="stat"><b>${medal(myRank)}</b><span>Rank</span></div>` : ''}</div></div>
    <p class="small muted" style="margin:0 0 14px">${strict ? `Strict card: day N is run on the Nth date, starting ${esc(fmtDate(c.start_date))}. Each run must be at least as far as its day number (${esc(mt.unit)}).${c.one_per_day ? ' One punch per calendar day, and several runs, walks or hikes that day can be added together.' : ''}`
      : `Mix and match: pick any day on the card and punch it with a run of at least that distance, on any date in the challenge. For example, a 12 ${esc(mt.unit)} run can punch day 12 or any lower day.${c.one_per_day ? ' You can only punch one day per calendar date. Several runs, walks or hikes on the same date can be added together to reach the distance.' : ''}`}</p>
    <div class="punchgrid">${Array.from({ length: N }, (_, i) => i + 1).map((n) => { const l = punched.get(n), locked = !l && strict && dayKey(n) > today();
      return `<button type="button" class="punch ${l ? 'done' : ''} ${locked ? 'locked' : ''}" data-slot="${n}" title="${l ? 'Punched' : locked ? 'Opens ' + fmtDate(dayKey(n)) : 'Punch day ' + n}"><span class="pn">${n}</span><span class="pm">${l ? fmtN(l.loops) + ' ' + esc(mt.unit) : strict ? esc(fmtDate(dayKey(n))) : esc(mt.unit)}</span></button>`; }).join('')}</div>
    <div id="punchpane" style="margin-top:16px"></div>
    ${!joined && ph === 'active' ? '<p class="small muted" style="margin:12px 0 0">Join the challenge above to start punching.</p>' : ''}</div></section>`
  : canLog ? `<section class="section"><div class="card"><div class="row between" style="margin-bottom:12px"><h3>Log your ${esc(mlow)}</h3>
      <div class="stats"><div class="stat"><b style="color:var(--taco)">${fmtN(myTotal)}</b><span>Your ${esc(mlow)}</span></div>${myRank ? `<div class="stat"><b>${medal(myRank)}</b><span>Rank</span></div>` : ''}</div></div>
    <form id="logf" class="fgrid" style="align-items:end">
      <div><label>${{ loops: 'Loops completed', vert: 'Vertical feet gained', distance: 'Miles covered' }[mt.key]}</label><input name="loops" type="number" min="${mt.min}" max="${Number(c.max_per_entry) || mt.max}" step="${mt.step}" ${mt.key === 'loops' ? 'value="1"' : 'placeholder="' + esc(mt.unit) + '"'} required></div>
      <div><label>Date</label><input name="logged_on" type="date" min="${c.start_date}" max="${c.end_date < today() ? c.end_date : today()}" value="${today() > c.end_date ? c.end_date : today()}" required></div>
      <div><label>Strava activity link (optional)</label><input name="strava_url" type="url" placeholder="https://strava.com/activities/…"></div>
      <div><label>Note (optional)</label><input name="note" maxlength="140" placeholder="Muddy but worth it"></div>
      <div><button class="btn lime" style="width:100%">+ Add ${esc(mlow)}</button></div></form></div></section>` : ''}

  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));margin-top:42px;align-items:start">
  <section><h2 style="margin-bottom:14px">The challenge</h2><div class="card rich">
    ${c.description ? richText(c.description) : '<p class="muted">Details coming soon.</p>'}
    ${c.meetup_info ? `<h4>Meetups &amp; group runs</h4>${richText(c.meetup_info)}` : ''}
    ${linksBlock(c) ? `<h4>Routes &amp; links</h4>${linksBlock(c)}` : ''}</div></section>

  <section><h2 style="margin-bottom:14px">Leaderboard</h2>
    ${!ctx.user ? '<div class="empty">Sign in to see the leaderboard.</div>'
      : !lb.length ? '<div class="empty">No runners yet. Be the first!</div>'
      : `<div class="lb">${lb.map((r, i) => `<div class="lbrow ${r.user_id === ctx.user.id ? 'me' : ''}"><div class="bar" style="width:${(val(r) / max) * 100}%"></div>
          <div class="rank r${i + 1}">${i < 3 && Number(r.total_loops) > 0 ? medal(i + 1) : i + 1}</div><div class="n">${av(r.user_id, r.display_name)}<a class="plain" href="#/member/${r.user_id}">${esc(r.display_name)}</a>${r.user_id === ctx.user.id ? ' <span class="muted small">(you)</span>' : ''}</div>
          <div class="tot">${isPunch ? `${r.slots}<small>/${N} days · ${fmtN(r.total_loops)} ${esc(mt.unit)}</small>` : `${fmtN(r.total_loops)}<small>${esc(mt.unit)}</small>`}</div></div>`).join('')}</div>`}
  </section></div>

  ${winners.length ? `<section class="section"><h2 style="margin-bottom:14px">🏆 Winners</h2><div class="grid g2">${winners.map((w) => `<div class="winner"><div class="medal">${w.place ? medal(w.place) : '🏅'}</div><div><b>${esc(w.display_name)}</b><div class="small muted">${esc(w.category)}${w.note ? ' · ' + esc(w.note) : ''}</div></div></div>`).join('')}</div></section>` : ''}

  ${joined && logs.length ? `<section class="section"><h2 style="margin-bottom:14px">Your log</h2><div class="card" style="padding:8px 14px"><table><thead><tr><th>Date</th><th class="num">${esc(mt.short)}</th><th>Note</th><th></th></tr></thead><tbody>
    ${logs.map((l) => `<tr><td>${l.slot ? `<span class="pill">Day ${l.slot}</span> ` : ''}${fmtDate(l.logged_on)}</td><td class="num"><b>${fmtN(l.loops)}</b></td><td class="muted small">${esc(l.note)}${isHttp(l.strava_url) ? ` <a href="${esc(l.strava_url)}" target="_blank" rel="noopener noreferrer">Strava ↗</a>` : ''}</td>
    <td class="num">${ph === 'active' ? `<button class="btn danger sm" data-del="${l.id}">Delete</button>` : ''}</td></tr>`).join('')}</tbody></table></div></section>` : ''}

  ${joined || ctx.isAdmin ? `<section class="section"><h2 style="margin-bottom:14px">Announcements</h2>${anns.length ? anns.map((a) => `<div class="ann"><h3>${esc(a.subject)}</h3><div class="small muted" style="margin:2px 0 8px">${fmtDate(a.created_at.slice(0, 10), { month: 'long', day: 'numeric' })}</div><div class="rich">${richText(a.body)}</div></div>`).join('') : '<div class="empty">No announcements yet.</div>'}</section>` : ''}`;

  mountStrava(app);
  document.getElementById('joinbar').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-join]'); if (!b) return;
    if (!ctx.user) { stash.set('next', location.hash); location.hash = '#/login'; return; }
    b.disabled = true;
    const leave = b.dataset.join === 'leave';
    if (leave && !confirm('Leave this challenge? Your logged loops stay on record.')) { b.disabled = false; return; }
    const { error } = leave
      ? await sb.from('challenge_participants').delete().eq('challenge_id', id).eq('user_id', ctx.user.id)
      : await sb.from('challenge_participants').insert({ challenge_id: id, user_id: ctx.user.id });
    if (error) { toast(error.message, 'err'); b.disabled = false; return; }
    toast(leave ? 'You left the challenge' : "You're in! 🌮"); route();
  });
  const pane = document.getElementById('punchpane');
  const clearSel = () => app.querySelectorAll('.punch.sel').forEach((x) => x.classList.remove('sel'));
  app.querySelectorAll('.punch').forEach((tile) => tile.addEventListener('click', () => {
    const n = Number(tile.dataset.slot), l = punched.get(n);
    clearSel(); tile.classList.add('sel');
    if (l) {
      pane.innerHTML = `<div class="card" style="background:#0f1711"><b>Day ${n} punched ✓</b><div class="small muted" style="margin:4px 0 8px">${fmtN(l.loops)} ${esc(mt.unit)} on ${esc(fmtDate(l.logged_on))}${l.note ? ' · ' + esc(l.note) : ''}${isHttp(l.strava_url) ? ` · <a href="${esc(l.strava_url)}" target="_blank" rel="noopener noreferrer">Strava ↗</a>` : ''}</div>
        ${ph === 'active' && joined ? `<button class="btn danger sm" data-unpunch="${l.id}">Un-punch this day</button>` : ''}</div>`;
      pane.querySelector('[data-unpunch]')?.addEventListener('click', async (ev) => {
        if (!confirm(`Un-punch day ${n}?`)) return;
        const { error } = await sb.from('loop_logs').delete().eq('id', ev.target.dataset.unpunch);
        if (error) return toast(error.message, 'err'); toast('Day un-punched'); refresh();
      });
      return;
    }
    if (!ctx.user) { pane.innerHTML = '<div class="empty">Sign in to punch your card.</div>'; return; }
    if (!joined || ph !== 'active') { pane.innerHTML = `<div class="empty">${ph === 'active' ? 'Join the challenge to punch days.' : ph === 'upcoming' ? 'This challenge has not started yet.' : 'This challenge has ended.'}</div>`; return; }
    if (strict && dayKey(n) > today()) { pane.innerHTML = `<div class="empty">Day ${n} opens on ${esc(fmtDate(dayKey(n)))}.</div>`; return; }
    const maxDate = c.end_date < today() ? c.end_date : today();
    pane.innerHTML = `<form id="pf" class="card" style="background:#0f1711"><h3 style="margin-bottom:10px">Punch day ${n}</h3><div class="fgrid">
      <div><label>Distance (${esc(mt.unit)}, at least ${n})</label><input name="loops" type="number" min="${n}" max="200" step="${mt.step}" value="${n}" required></div>
      <div><label>Date</label><input name="logged_on" type="date" min="${strict ? dayKey(n) : c.start_date}" max="${strict ? dayKey(n) : maxDate}" value="${strict ? dayKey(n) : maxDate}" ${strict ? 'readonly' : ''} required></div>
      <div><label>Strava activity link (optional)</label><input name="strava_url" type="url" placeholder="https://strava.com/activities/…"></div>
      <div><label>Note (optional)</label><input name="note" maxlength="140" placeholder="Cold, dark, and worth it"></div></div>
      ${c.one_per_day ? `<p class="small muted" style="margin:10px 0 0">Did more than one activity that day? Enter the combined total, like a 2 mile run plus a 1.5 mile walk. Mention it in the note if you like.</p>` : ''}
      <button class="btn lime" style="margin-top:12px">🎟 Punch day ${n}</button></form>`;
    pane.querySelector('#pf').addEventListener('submit', async (ev) => {
      ev.preventDefault(); const f = formObj(ev.target);
      if (f.strava_url && !isHttp(f.strava_url)) return toast('Strava link must start with http(s)://', 'err');
      const same = c.one_per_day && logs.find((x) => x.slot && x.logged_on === f.logged_on);
      if (same) return toast(`You already punched day ${same.slot} on ${fmtDate(f.logged_on)}. One punch per calendar day.`, 'err');
      const { error } = await sb.from('loop_logs').insert({ challenge_id: id, user_id: ctx.user.id, loops: Number(f.loops), logged_on: f.logged_on, note: f.note.trim(), strava_url: f.strava_url.trim(), slot: n });
      if (error) return toast(error.code === '23505' ? `Day ${n} is already punched` : error.message, 'err');
      toast(`Day ${n} punched! 🎟️🔥`); refresh();
    });
  }));
  document.getElementById('logf')?.addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target);
    if (f.strava_url && !isHttp(f.strava_url)) return toast('Strava link must start with http(s)://', 'err');
    const { error } = await sb.from('loop_logs').insert({ challenge_id: id, user_id: ctx.user.id, loops: Number(f.loops), logged_on: f.logged_on, note: f.note.trim(), strava_url: f.strava_url.trim() });
    if (error) return toast(error.message, 'err');
    toast(`Logged ${fmtAmt(f.loops, mt)}! 🔥`); refresh();
  });
  app.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Delete this entry?')) return;
    const { error } = await sb.from('loop_logs').delete().eq('id', b.dataset.del);
    if (error) return toast(error.message, 'err'); toast('Entry deleted'); route();
  }));
}
function joinBar(c, ph, joined) {
  if (ph === 'ended') return '<span class="muted">This challenge has finished. Thanks for running!</span>';
  if (!ctx.user) return signupBtn('challenge', c.id, '', '').replace('Sign up to RSVP', 'Sign up to join') + signinNote('challenge', c.id);
  return joined
    ? `<span class="pill active">✓ You're in</span><button class="btn ghost sm" data-join="leave">Leave</button>`
    : '<button class="btn" data-join="join">Join this challenge</button>';
}

/* ---------------- gear / swag ---------------- */
async function gearView(my) {
  const [it, rq, set] = await Promise.all([
    sb.from('gear_items').select('*').eq('available', true).order('sort').order('created_at', { ascending: false }),
    sb.from('gear_requests').select('*').eq('user_id', ctx.user.id),
    sb.from('league_settings').select('gear_note').eq('id', 1).maybeSingle(),
  ]);
  if (my !== tok) return; for (const r of [it, rq, set]) if (r.error) throw r.error;
  const money = (n) => (n == null ? '' : `$${Number(n).toFixed(2).replace(/\.00$/, '')}`);
  const draw = () => {
    const mine = rq.data;
    app.querySelector('#gearlist').innerHTML = it.data.length ? it.data.map((g) => {
      const my2 = mine.filter((r) => r.item_id === g.id);
      return `<div class="card gear" data-g="${g.id}">${isHttp(g.photo_url) ? `<img class="gimg" src="${esc(g.photo_url)}" alt="" loading="lazy">` : '<div class="gimg ph">🌮</div>'}
        <div class="gb"><div class="row between"><h3>${esc(g.name)}</h3>${g.price != null ? `<b class="gprice">${money(g.price)}</b>` : ''}</div>
        ${g.description ? `<p class="muted small" style="margin:6px 0 10px">${esc(g.description)}</p>` : ''}
        <div class="row" style="gap:8px;flex-wrap:nowrap">${g.sizes?.length ? `<select class="gsize" aria-label="Size">${g.sizes.map((x) => `<option>${esc(x)}</option>`).join('')}</select>` : ''}
          <select class="gqty" aria-label="Quantity" style="max-width:90px">${[1, 2, 3, 4, 5].map((n) => `<option>${n}</option>`).join('')}</select>
          <button class="btn sm" data-reserve="${g.id}">Reserve</button></div>
        ${my2.length ? `<div class="gmine">${my2.map((r) => `<div class="small">✅ You reserved ${r.size ? esc(r.size) + ' ' : ''}×${r.qty} <button class="linkbtn" data-unres="${r.id}">remove</button></div>`).join('')}</div>` : ''}</div></div>`;
    }).join('') : '<div class="empty">No gear yet. Check back soon! 🧢</div>';
  };
  app.innerHTML = `<div class="cover"><div class="eyebrow">Look the part</div><h1>Gear &amp; swag</h1>${set.data?.gear_note ? `<p class="muted" style="max-width:640px;margin-top:10px">${esc(set.data.gear_note)}</p>` : ''}</div><div id="gearlist" class="grid g3" style="margin-top:20px"></div>`;
  draw();
  app.onclick = async (e) => {
    const rs = e.target.closest('[data-reserve]'), un = e.target.closest('[data-unres]');
    if (rs) {
      const card = rs.closest('.gear'), item = rs.dataset.reserve, size = card.querySelector('.gsize')?.value || '', qty = Number(card.querySelector('.gqty').value);
      rs.disabled = true;
      const { data, error } = await sb.from('gear_requests').upsert({ item_id: item, user_id: ctx.user.id, size, qty }, { onConflict: 'item_id,user_id,size' }).select().single();
      rs.disabled = false; if (error) return toast(error.message, 'err');
      const i = rq.data.findIndex((r) => r.id === data.id); if (i >= 0) rq.data[i] = data; else rq.data.push(data);
      toast('Reserved 🧢'); draw();
    }
    if (un) {
      const { error } = await sb.from('gear_requests').delete().eq('id', un.dataset.unres); if (error) return toast(error.message, 'err');
      rq.data = rq.data.filter((r) => r.id !== un.dataset.unres); toast('Removed'); draw();
    }
  };
}

/* ---------------- install to phone (PWA) ---------------- */
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function installCard(force = false) {
  if (!ctx.user || standalone() || (!force && localStorage.getItem('hideInstall'))) return '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const body = (txt, btns) => `<div class="card installbar"><div>📲 <b>Add the club to your home screen</b><div class="muted small">${txt}</div></div><div class="row">${btns}</div></div>`;
  const hide = force ? '' : '<button class="btn ghost sm" data-hideinstall>Not now</button>';
  if (ctx.installEvt) return body('Opens like an app, one tap from your phone.', `<button class="btn sm" data-install>Install</button>${hide}`);
  if (ios) return body('In Safari, tap the Share button, then <b>Add to Home Screen</b>.', hide);
  return force ? body('In your browser menu, choose <b>Install app</b> or <b>Add to Home screen</b>.', '') : '';
}
const fillInstall = () => { const el = document.getElementById('installslot'); if (el) el.innerHTML = installCard(el.closest('.authbox') !== null); };
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ctx.installEvt = e; fillInstall(); });
window.addEventListener('appinstalled', () => { ctx.installEvt = null; fillInstall(); toast('Installed! 🌮'); });
document.addEventListener('click', async (e) => {
  const sh = e.target.closest('[data-share]');
  if (sh) {
    const url = SHARE_BASE + sh.dataset.share, title = sh.dataset.title || 'Herriman Taco League';
    if (navigator.share) { try { await navigator.share({ title, text: title + ' with the Herriman Taco League', url }); return; } catch (err) { if (err?.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(url); toast('Link copied. Send it to a friend 🌮'); } catch { window.prompt('Copy this link', url); }
    return;
  }
  const su = e.target.closest('[data-signup]');
  if (su) {
    e.preventDefault();
    const [kind, id, date] = su.dataset.signup.split('|');
    stash.set('next', kind === 'meetup' ? `#/meetup/${id}${date ? '/' + date : ''}` : kind === 'challenge' ? `#/challenge/${id}` : `#/event/${id}`);
    stash.set('rsvp', { kind, id, date });
    if (su.dataset.mode === 'in') sessionStorage.removeItem('signup'); else sessionStorage.setItem('signup', '1');
    location.hash = '#/login';
    return;
  }
  if (e.target.closest('[data-install]') && ctx.installEvt) { ctx.installEvt.prompt(); await ctx.installEvt.userChoice; ctx.installEvt = null; fillInstall(); }
  if (e.target.closest('[data-hideinstall]')) { localStorage.setItem('hideInstall', '1'); fillInstall(); }
});
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

/* ---------------- trail log: photo posts + kudos ---------------- */
const photoPath = (u) => { const i = String(u).indexOf('/post-photos/'); return i < 0 ? null : decodeURIComponent(u.slice(i + 13).split('?')[0]); };
function feedItemHtml(it) {
  const mine = it.user_id === ctx.user?.id, canDel = it.kind === 'post' && (mine || ctx.isAdmin);
  const mt = METRICS[it.metric] || METRICS.loops;
  const body = it.kind === 'post'
    ? `${it.body ? `<div class="fbody">${esc(it.body).replace(/\n/g, '<br>')}</div>` : ''}${isHttp(it.photo_url) ? `<a href="${esc(it.photo_url)}" target="_blank" rel="noopener noreferrer"><img class="fphoto" src="${esc(it.photo_url)}" alt="" loading="lazy"></a>` : ''}`
    : `<div class="fbody">🏃 Logged <b>${esc(fmtAmt(it.amount, mt))}</b> in <a href="#/challenge/${it.challenge_id}">${esc(it.challenge_title)}</a>${it.note || it.body ? `  <span class="muted">“${esc(it.body)}”</span>` : ''}${isHttp(it.strava_url) ? ` <a href="${esc(it.strava_url)}" target="_blank" rel="noopener noreferrer">Strava ↗</a>` : ''}</div>`;
  return `<div class="fitem card" data-fid="${it.kind}:${it.id}"><div class="fh">${avatarHtml(it.display_name, it.avatar_url)}<div class="fw"><a class="plain" href="#/member/${it.user_id}"><b>${esc(it.display_name)}</b></a><div class="muted small">${timeAgo(it.created_at)}</div></div>${canDel ? `<button class="btn danger sm" data-delpost="${it.id}" data-photo="${esc(it.photo_url)}">Delete</button>` : ''}</div>
    ${body}<div class="fa"><button class="kudo ${it.i_kudoed ? 'on' : ''}" data-kudo="${it.kind}:${it.id}" data-n="${it.kudos}">👏 <span class="kn">${Number(it.kudos) || ''}</span> <small>${it.i_kudoed ? 'Kudos!' : 'Kudos'}</small></button></div></div>`;
}
function bindFeed(el) {
  if (!el) return;
  el.onclick = async (e) => {
    const k = e.target.closest('[data-kudo]');
    if (k) {
      const [type, id] = k.dataset.kudo.split(':'), on = !k.classList.contains('on');
      const paint = (v, n) => { k.classList.toggle('on', v); k.dataset.n = n; k.querySelector('.kn').textContent = n > 0 ? n : ''; k.querySelector('small').textContent = v ? 'Kudos!' : 'Kudos'; };
      const n0 = Number(k.dataset.n) || 0; paint(on, n0 + (on ? 1 : -1));
      const { error } = on ? await sb.from('kudos').insert({ target_type: type, target_id: id, user_id: ctx.user.id })
        : await sb.from('kudos').delete().eq('target_type', type).eq('target_id', id).eq('user_id', ctx.user.id);
      if (error) { paint(!on, n0); toast(error.message, 'err'); }
      return;
    }
    const d = e.target.closest('[data-delpost]');
    if (d && confirm('Delete this post?')) {
      const { error } = await sb.from('posts').delete().eq('id', d.dataset.delpost);
      if (error) return toast(error.message, 'err');
      const path = photoPath(d.dataset.photo); if (path) await sb.storage.from('post-photos').remove([path]);
      d.closest('.fitem').remove(); toast('Deleted');
    }
  };
}

async function logView(my) {
  const PAGE = 15;
  const { data, error } = await sb.rpc('get_feed', { p_limit: PAGE });
  if (my !== tok) return; if (error) throw error;
  let items = data || [];
  app.innerHTML = `<div class="cover"><div class="eyebrow">What the crew is up to</div><h1>Trail Log</h1></div>
   <form id="pform" class="card composer"><div class="row" style="gap:12px;align-items:flex-start;flex-wrap:nowrap">${avatarHtml(ctx.profile?.display_name, ctx.profile?.avatar_url)}
     <textarea name="body" maxlength="600" placeholder="Share a run, a trail photo, a taco… 🌮"></textarea></div>
     <img id="ppreview" class="fphoto" hidden alt="">
     <div class="row between" style="margin-top:10px"><label class="btn ghost sm" style="cursor:pointer">📷 Add photo<input id="pphoto" type="file" accept="image/*" hidden></label>
     <div class="row"><button type="button" class="btn ghost sm" id="pclear" hidden>Remove photo</button><button class="btn sm" id="ppost">Post</button></div></div></form>
   <div class="feed" id="feed" style="margin-top:18px"></div><div class="center" style="margin:18px 0"><button class="btn ghost" id="more" ${items.length < PAGE ? 'hidden' : ''}>Load more</button></div>`;
  const feed = document.getElementById('feed');
  const draw = () => { feed.innerHTML = items.length ? items.map(feedItemHtml).join('') : '<div class="empty">Nothing here yet. Be the first to post!</div>'; };
  draw(); bindFeed(feed);
  let blob = null;
  const form = document.getElementById('pform'), prev = document.getElementById('ppreview'), clr = document.getElementById('pclear');
  const clearPhoto = () => { blob = null; prev.hidden = true; clr.hidden = true; document.getElementById('pphoto').value = ''; };
  clr.onclick = clearPhoto;
  document.getElementById('pphoto').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { blob = await fitPhoto(f); prev.src = URL.createObjectURL(blob); prev.hidden = false; clr.hidden = false; } catch (err) { toast(err.message, 'err'); }
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); const body = form.elements.body.value.trim();
    if (!body && !blob) return toast('Add some words or a photo first', 'err');
    const btn = document.getElementById('ppost'); btn.disabled = true;
    try {
      let photo_url = '';
      if (blob) {
        const path = `${ctx.user.id}/${Date.now()}.jpg`;
        const up = await sb.storage.from('post-photos').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
        if (up.error) throw up.error;
        photo_url = sb.storage.from('post-photos').getPublicUrl(path).data.publicUrl;
      }
      const { error: er } = await sb.from('posts').insert({ user_id: ctx.user.id, body, photo_url });
      if (er) throw er;
      form.reset(); clearPhoto();
      const r = await sb.rpc('get_feed', { p_limit: PAGE }); items = r.data || items; draw(); toast('Posted 🌮');
    } catch (err) { toast(ctx.profile?.muted ? 'An admin has paused your posting for now.' : err.message, 'err'); }
    btn.disabled = false;
  });
  document.getElementById('more').onclick = async (e) => {
    const r = await sb.rpc('get_feed', { p_limit: PAGE, p_before: items[items.length - 1].created_at });
    if (r.error) return toast(r.error.message, 'err');
    items = items.concat(r.data || []); draw(); if ((r.data || []).length < PAGE) e.target.hidden = true;
  };
}

/* ---------------- code of conduct & waiver ---------------- */
const needsTerms = () => !!(ctx.user && ctx.profile && ctx.terms && (ctx.terms.waiver || ctx.terms.code_of_conduct)
  && (ctx.profile.accepted_terms_version || 0) < ctx.terms.terms_version);

async function termsPage(my) {
  const { data, error } = await sb.from('league_settings').select('code_of_conduct,waiver').eq('id', 1).maybeSingle();
  if (my !== tok) return; if (error) throw error;
  app.innerHTML = `<div class="cover"><div class="eyebrow">How we do things</div><h1>Code of Conduct &amp; Waiver</h1></div>
   <div class="card rich" style="margin-top:18px"><h2 style="margin-bottom:8px">Code of conduct</h2>${richText(data?.code_of_conduct)}</div>
   <div class="card rich" style="margin-top:18px"><h2 style="margin-bottom:8px">Participation waiver</h2>${richText(data?.waiver)}</div>`;
}

function termsGate() {
  const t = ctx.terms, upd = (ctx.profile.accepted_terms_version || 0) > 0;
  app.innerHTML = `<div class="authbox card" style="max-width:720px"><div class="center"><div class="emoji">📜</div><h2 style="margin-top:8px">${upd ? 'We updated our terms' : 'Before you join in'}</h2>
    <p class="muted small" style="margin:6px 0 18px">Please read and accept the club's code of conduct and waiver. It takes a minute and keeps everyone safe.</p></div>
    <h3 style="margin-bottom:8px">Code of conduct</h3><div class="termsbox rich">${richText(t.code_of_conduct)}</div>
    <h3 style="margin:18px 0 8px">Participation waiver</h3><div class="termsbox rich">${richText(t.waiver)}</div>
    <form id="tf" style="margin-top:18px"><div class="field"><label class="check"><input type="checkbox" name="ok" required> I have read and agree to the Code of Conduct and the Participation Waiver</label></div>
    <div class="field"><label>Type your full name as your signature</label><input name="name" required minlength="2" maxlength="80" autocomplete="name" value="${esc(ctx.profile.waiver_signed_name || '')}"></div>
    <button class="btn" style="width:100%">I agree, let's run 🌮</button></form>
    <p class="center small muted" style="margin-top:14px"><a href="#" id="tsignout">Sign out instead</a></p></div>`;
  document.getElementById('tsignout').onclick = async (e) => { e.preventDefault(); await sb.auth.signOut(); await setSession(null); location.hash = '#/'; route(); };
  document.getElementById('tf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target);
    const { error } = await sb.rpc('accept_terms', { p_name: f.name.trim() });
    if (error) return toast(error.message, 'err');
    await setSession((await sb.auth.getSession()).data.session); toast('Thanks, welcome! 🌮');
    route();
  });
}

/* ---------------- profile (edit own) ---------------- */
function profileView() {
  const p = ctx.profile || {};
  app.innerHTML = `<div class="authbox card" style="max-width:520px"><div id="installslot" style="margin-bottom:16px">${installCard(true)}</div><div class="row between"><h2>Your profile</h2><a class="btn ghost sm" href="#/member/${ctx.user.id}">View public page</a></div>
   <p class="muted small" style="margin:6px 0 18px">${esc(ctx.user.email)} <span title="Only you and club admins see your email">🔒</span></p>
   <div class="row" style="gap:16px;margin-bottom:18px;flex-wrap:nowrap"><span id="avbox">${avatarHtml(p.display_name, p.avatar_url, 'xl')}</span>
     <div><label class="btn ghost sm" style="cursor:pointer">Upload photo<input id="photo" type="file" accept="image/*" hidden></label>
     ${p.avatar_url ? ' <button type="button" class="btn danger sm" id="rmphoto">Remove</button>' : ''}<div class="muted small" style="margin-top:6px">Square works best. We shrink it for you.</div></div></div>
   <form id="pf"><div class="field"><label>Display name</label><input name="display_name" required maxlength="40" value="${esc(p.display_name)}"></div>
   <div class="field"><label>About you</label><textarea name="bio" maxlength="500" placeholder="Why you run, what you're training for, favorite taco…">${esc(p.bio)}</textarea></div>
   <div class="grid g2" style="gap:12px"><div class="field"><label>Usual pace</label><input name="pace" maxlength="40" placeholder="e.g. 10:30/mi, all paces" value="${esc(p.pace)}"></div>
   <div class="field"><label>Home trail</label><input name="home_trail" maxlength="80" placeholder="e.g. Rose Canyon" value="${esc(p.home_trail)}"></div></div>
   <div class="field"><label>Strava profile link</label><input name="strava_url" type="url" maxlength="200" placeholder="https://www.strava.com/athletes/…" value="${esc(p.strava_url)}"></div>
   <div class="field"><label class="check"><input type="checkbox" name="dir" ${p.show_in_directory !== false ? 'checked' : ''}> Show me in the member directory</label></div>
   <h3 style="margin:22px 0 10px">Emails</h3>
   <div class="field"><label class="check"><input type="checkbox" name="opt" ${p.email_opt_in !== false ? 'checked' : ''}> Email me challenge announcements</label></div>
   <div class="field"><label class="check"><input type="checkbox" name="recap" ${p.recap_opt_in !== false ? 'checked' : ''}> Weekly recap email (Monday mornings)</label></div>
   <div class="field"><label class="check"><input type="checkbox" name="remind" ${p.reminder_opt_in !== false ? 'checked' : ''}> Reminders for meetups &amp; events I RSVP to</label></div>
   <button class="btn" style="width:100%">Save</button></form></div>`;
  const setAvatar = async (url) => {
    const { error } = await sb.from('profiles').update({ avatar_url: url }).eq('id', ctx.user.id);
    if (error) throw error;
    await setSession((await sb.auth.getSession()).data.session); profileView();
  };
  document.getElementById('photo').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      toast('Uploading…');
      const blob = await squarePhoto(file), path = `${ctx.user.id}/avatar.jpg`;
      const { error } = await sb.storage.from('avatars').upload(path, blob, { upsert: true, contentType: 'image/jpeg', cacheControl: '3600' });
      if (error) throw error;
      await setAvatar(sb.storage.from('avatars').getPublicUrl(path).data.publicUrl + '?v=' + Date.now());
      toast('Photo updated 📸');
    } catch (err) { toast(err.message, 'err'); }
  });
  document.getElementById('rmphoto')?.addEventListener('click', async () => {
    try { await sb.storage.from('avatars').remove([`${ctx.user.id}/avatar.jpg`]); await setAvatar(''); toast('Photo removed'); } catch (err) { toast(err.message, 'err'); }
  });
  document.getElementById('pf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target);
    const strava = f.strava_url.trim();
    if (strava && !isHttp(strava)) return toast('Strava link should start with https://', 'err');
    const { error } = await sb.from('profiles').update({ display_name: f.display_name.trim(), bio: f.bio.trim(), pace: f.pace.trim(), home_trail: f.home_trail.trim(), strava_url: strava,
      show_in_directory: !!f.dir, email_opt_in: !!f.opt, recap_opt_in: !!f.recap, reminder_opt_in: !!f.remind }).eq('id', ctx.user.id);
    if (error) return toast(error.message, 'err');
    await setSession((await sb.auth.getSession()).data.session); toast('Saved');
  });
}

/* ---------------- member directory ---------------- */
async function membersView(my) {
  const { data, error } = await sb.rpc('get_members');
  if (my !== tok) return; if (error) throw error;
  const card = (m) => `<a class="card member" href="#/member/${m.id}">${avatarHtml(m.display_name, m.avatar_url, 'lg')}
    <div class="mi"><b>${esc(m.display_name)}${m.id === ctx.user.id ? ' <span class="muted small">(you)</span>' : ''}</b>
    <div class="muted small">${[m.pace, m.home_trail].filter(Boolean).map(esc).join(' · ') || 'Taco Leaguer'}</div>
    ${m.bio ? `<div class="small bio">${esc(m.bio.length > 90 ? m.bio.slice(0, 90) + '…' : m.bio)}</div>` : ''}</div></a>`;
  app.innerHTML = `<div class="cover"><div class="eyebrow">The crew</div><h1>Members</h1><p class="muted">${data.length} runner${data.length === 1 ? '' : 's'} and counting. Find a running partner.</p></div>
    <div class="field" style="max-width:420px;margin-top:18px"><input id="msearch" type="search" placeholder="Search by name, pace or trail…"></div>
    <div id="mgrid" class="grid g3" style="margin-top:14px"></div>
    ${data.some((m) => m.id === ctx.user.id) && !ctx.profile?.bio ? '<p class="muted small" style="margin-top:18px">👋 Your card looks empty. <a href="#/profile">Add a photo and a bio</a> so people can say hi.</p>' : ''}`;
  const draw = () => {
    const q = document.getElementById('msearch').value.trim().toLowerCase();
    const list = data.filter((m) => !q || [m.display_name, m.pace, m.home_trail, m.bio].join(' ').toLowerCase().includes(q));
    document.getElementById('mgrid').innerHTML = list.length ? list.map(card).join('') : '<div class="empty">No one matches that.</div>';
  };
  document.getElementById('msearch').oninput = draw; draw();
}

async function memberView(id, my) {
  const [{ data: ms, error }, st] = await Promise.all([sb.rpc('get_members'), sb.rpc('member_stats', { p_user: id })]);
  if (my !== tok) return; if (error) throw error;
  const m = (ms || []).find((x) => x.id === id);
  if (!m) { app.innerHTML = '<div class="empty">This member isn\'t listed. <a href="#/members">Back to members</a></div>'; return; }
  const me = m.id === ctx.user.id, stats = st.data || [];
  app.innerHTML = `<a href="#/members" class="muted small" style="text-decoration:none;display:inline-block;margin-top:22px">← Members</a>
  <div class="card mprofile">${avatarHtml(m.display_name, m.avatar_url, 'xxl')}
    <div style="min-width:0"><div class="row between"><h2 style="font-size:38px">${esc(m.display_name)}</h2>${me ? '<a class="btn ghost sm" href="#/profile">Edit profile</a>' : ''}</div>
    <div class="row" style="gap:8px;margin:8px 0">${m.pace ? `<span class="pill">🏃 ${esc(m.pace)}</span>` : ''}${m.home_trail ? `<span class="pill">📍 ${esc(m.home_trail)}</span>` : ''}<span class="pill">Joined ${fmtDate(m.joined.slice(0, 10), { month: 'short', year: 'numeric' })}</span></div>
    ${m.bio ? `<p style="white-space:pre-wrap;margin:10px 0">${esc(m.bio)}</p>` : me ? '<p class="muted">Add a bio so people know who you are (<a href="#/profile">edit profile</a>).</p>' : ''}
    ${isHttp(m.strava_url) ? `<a class="btn ghost sm" href="${esc(m.strava_url)}" target="_blank" rel="noopener noreferrer">Strava ↗</a>` : ''}</div></div>
  ${stats.length ? `<section class="section"><h2 style="margin-bottom:14px">In the league</h2><div class="stats">${stats.map((x) => { const mt = METRICS[x.metric] || METRICS.loops;
    return `<div class="card stat"><b>${fmtAmt(Number(x.total), x.metric).replace(/ \S+$/, '')}</b><span>${esc(mt.label)} · ${x.challenges} challenge${Number(x.challenges) === 1 ? '' : 's'}</span></div>`; }).join('')}</div></section>` : '<p class="muted" style="margin-top:20px">No challenges yet.</p>'}`;
}

/* ---------------- boot ---------------- */
function setupView() {
  app.innerHTML = `<div class="authbox card" style="max-width:600px"><h2>Almost ready</h2>
   <p class="muted" style="margin-top:10px">Add your Supabase URL and publishable key to <code>js/config.js</code>, then run <code>supabase/migrations/001_init.sql</code>. See the README for the 5-minute setup.</p></div>`;
}
async function boot() {
  if (!configured) return setupView();
  await setSession((await sb.auth.getSession()).data.session);
  /* email confirmation can complete the session before the listener below exists */
  if (ctx.user) { const nx = stash.get('next'); if (nx) { stash.del('next'); location.hash = nx; } }
  sb.auth.onAuthStateChange((ev, s) => setTimeout(async () => {
    if (ev === 'PASSWORD_RECOVERY') { await setSession(s); location.hash = '#/reset'; return; }
    if ((s?.user?.id ?? null) !== (ctx.user?.id ?? null)) {
      await setSession(s);
      if (s) { const nx = stash.get('next'); stash.del('next'); location.hash = nx || '#/'; }
      route();
    }
  }, 0));
  window.addEventListener('hashchange', route);
  route();
}
boot();
