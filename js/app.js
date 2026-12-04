import { sb, configured, ctx, esc, richText, inline, today, fmtDate, fmtRange, fmtN, initials, phase, PHASE_LABEL,
  toast, stravaInfo, stravaEmbedHtml, mountStrava, isHttp, formObj, fmtDT, timeAgo, eventIcs, nameColor, computeStats, BADGES } from './lib.js';
import { adminOverview, adminChallenge, adminEvents, adminNews, adminInvite, adminClub } from './admin.js';

const app = document.getElementById('app');
const navEl = document.getElementById('nav');
let tok = 0;
const loading = () => { app.innerHTML = '<div class="spinner"></div>'; };
const fail = (e) => { console.error(e); app.innerHTML = `<div class="empty">Something went wrong: ${esc(e.message || e)}</div>`; };
const medal = (n) => ({ 1: '🥇', 2: '🥈', 3: '🥉' }[n] || `#${n}`);

/* ---------------- session ---------------- */
async function setSession(session) {
  ctx.user = session?.user ?? null; ctx.profile = null; ctx.isAdmin = false;
  if (ctx.user) {
    const [{ data: p }, { data: a }] = await Promise.all([
      sb.from('profiles').select('*').eq('id', ctx.user.id).maybeSingle(),
      sb.rpc('is_admin'),
    ]);
    ctx.profile = p; ctx.isAdmin = !!a;
  }
  renderNav();
}

function renderNav() {
  const h = location.hash || '#/';
  const on = (p) => (h.startsWith(p) ? 'on' : '');
  navEl.innerHTML = ctx.user
    ? `<a href="#/" class="${h === '#/' ? 'on' : ''}">Home</a>
       <a href="#/chat" class="${on('#/chat')}">Chat</a>
       ${ctx.isAdmin ? `<a href="#/admin" class="${on('#/admin')}">Admin</a>` : ''}
       <a href="#/profile" class="${on('#/profile')}" title="Profile"><span class="row" style="gap:8px"><span class="avatar">${esc(initials(ctx.profile?.display_name))}</span></span></a>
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
  app.onclick = null;
  const parts = (location.hash.replace(/^#\/?/, '').split('?')[0]).split('/').filter(Boolean);
  const [a, b, c] = parts;
  if (!keepScroll) window.scrollTo(0, 0);
  keepScroll = false;
  try {
    if (a === 'login') { const up = sessionStorage.getItem('signup'); sessionStorage.removeItem('signup'); return authView(up ? 'up' : 'in'); }
    if (a === 'join') { if (ctx.user) { location.hash = '#/'; return; } return authView('up'); }
    if (a === 'reset') return resetView();
    if (a === 'chat') { if (!ctx.user) return needLogin(); loading(); return await chatView(my); }
    if (a === 'profile') { if (!ctx.user) return needLogin(); loading(); return profileView(); }
    if (a === 'challenge' && b) { loading(); return await challengeView(b, my); }
    if (a === 'admin') {
      if (!ctx.user) return needLogin();
      if (!ctx.isAdmin) { app.innerHTML = '<div class="empty">This area is for league admins.</div>'; return; }
      loading();
      const alive = () => my === tok;
      if (b === 'challenge' && c) return await adminChallenge(app, c, parts[3] || 'details', alive);
      const hq = { events: adminEvents, news: adminNews, invite: adminInvite, club: adminClub }[b];
      return hq ? await hq(app, alive) : await adminOverview(app, alive);
    }
    loading(); await homeView(my);
  } catch (e) { fail(e); }
}
function needLogin() { sessionStorage.setItem('next', location.hash); location.hash = '#/login'; }

/* ---------------- auth ---------------- */
function authView(mode = 'in') {
  const up = mode === 'up', forgot = mode === 'forgot';
  app.innerHTML = `<div class="authbox card">
    <div class="center" style="margin-bottom:18px"><div class="emoji">🌮</div><h2 style="margin-top:8px">${forgot ? 'Reset password' : up ? 'Join the league' : 'Welcome back'}</h2>
    <p class="muted small" style="margin-top:6px">${up ? 'Create an account to join challenges and log your loops.' : forgot ? "We'll email you a reset link." : 'Sign in to see your challenges.'}</p></div>
    ${forgot ? '' : `<div class="tabs"><a href="#" data-m="in" class="${up ? '' : 'on'}">Sign in</a><a href="#" data-m="up" class="${up ? 'on' : ''}">Create account</a></div>`}
    <div id="msg"></div>
    <form id="af">
      ${up ? '<div class="field"><label>Your name</label><input name="name" required maxlength="40" placeholder="Trail name or real name" autocomplete="name"></div>' : ''}
      <div class="field"><label>Email</label><input name="email" type="email" required autocomplete="email"></div>
      ${forgot ? '' : `<div class="field"><label>Password</label><input name="password" type="password" required minlength="6" autocomplete="${up ? 'new-password' : 'current-password'}"></div>`}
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
  const ph = phase(c), n = counts[c.id] || { runners: 0, total_loops: 0 };
  return `<a class="card hover" href="#/challenge/${c.id}">
    <div class="row between"><span class="emoji">${esc(c.emoji)}</span><span class="pill ${ph}">${PHASE_LABEL[ph]}</span></div>
    <h3 style="margin-top:14px">${esc(c.title)}</h3>
    <p class="muted small" style="margin:6px 0 14px">${esc(c.tagline) || fmtRange(c.start_date, c.end_date)}</p>
    <div class="stats"><div class="stat"><b>${fmtN(n.runners)}</b><span>Runners</span></div>
    <div class="stat"><b>${fmtN(n.total_loops)}</b><span>Loops</span></div>
    ${mine != null ? `<div class="stat"><b style="color:var(--taco)">${fmtN(mine)}</b><span>Your loops</span></div>` : ''}</div>
    <p class="small muted" style="margin:14px 0 0">${fmtRange(c.start_date, c.end_date)}</p></a>`;
}

function eventHtml(e, rs) {
  const d = new Date(e.starts_at), n = rs.names.length;
  return `<div class="event"><div class="cal"><b>${d.getDate()}</b><span>${esc(d.toLocaleDateString(undefined, { month: 'short' }))}</span></div>
    <div class="ev-body"><h3>${esc(e.title)}</h3>
    <div class="muted small">${esc(fmtDT(e.starts_at))}${e.location ? ' · 📍 ' + esc(e.location) : ''}</div>
    ${e.description ? `<div class="rich small" style="margin-top:6px">${richText(e.description)}</div>` : ''}
    <div class="row" style="margin-top:10px">
      ${ctx.user ? `<button class="btn sm ${rs.going ? 'lime' : ''}" data-rsvp="${e.id}" data-going="${rs.going ? 1 : 0}">${rs.going ? "✓ You're in" : "I'm in"}</button>` : '<a class="btn sm" href="#/join">Join to RSVP</a>'}
      ${isHttp(e.map_url) ? `<a class="btn ghost sm" href="${esc(e.map_url)}" target="_blank" rel="noopener noreferrer">Map / route ↗</a>` : ''}
      <a class="btn ghost sm" href="${eventIcs(e)}" download="taco-run.ics">+ Calendar</a>
      ${n ? `<span class="small muted">${n} going: ${esc(rs.names.slice(0, 6).join(', '))}${n > 6 ? '…' : ''}</span>` : ''}</div></div></div>`;
}

async function homeView(my) {
  const authed = !!ctx.user, none = { data: [] };
  const since = new Date(Date.now() - 3 * 3600e3).toISOString();
  const [chs, cnt, parts, logs, evs, news, st, set, rsv, act, legends, chat, hof] = await Promise.all([
    sb.from('challenges').select('*').neq('status', 'draft').order('start_date', { ascending: false }),
    sb.rpc('challenge_counts'),
    authed ? sb.from('challenge_participants').select('challenge_id').eq('user_id', ctx.user.id) : none,
    authed ? sb.from('loop_logs').select('challenge_id,loops,logged_on').eq('user_id', ctx.user.id) : none,
    sb.from('events').select('*').gte('starts_at', since).order('starts_at').limit(5),
    sb.from('announcements').select('*').is('challenge_id', null).order('created_at', { ascending: false }).limit(4),
    sb.rpc('league_stats'),
    sb.from('league_settings').select('*').eq('id', 1).maybeSingle(),
    authed ? sb.rpc('get_event_rsvps') : none,
    authed ? sb.rpc('recent_activity', { p_limit: 8 }) : none,
    authed ? sb.rpc('alltime_leaderboard', { p_limit: 5 }) : none,
    authed ? sb.from('chat_messages').select('*').order('created_at', { ascending: false }).limit(4) : none,
    sb.from('winners').select('*, challenges(title,emoji)').order('created_at', { ascending: false }).limit(9),
  ]);
  if (my !== tok) return; if (chs.error) throw chs.error;

  const list = chs.data || [], counts = Object.fromEntries((cnt.data || []).map((r) => [r.challenge_id, r]));
  const joined = new Set((parts.data || []).map((p) => p.challenge_id));
  const myLogs = logs.data || [], myTotals = {};
  myLogs.forEach((l) => { myTotals[l.challenge_id] = (myTotals[l.challenge_id] || 0) + Number(l.loops); });
  const mineLive = list.filter((c) => joined.has(c.id) && ['active', 'upcoming'].includes(phase(c)));
  const open = list.filter((c) => !joined.has(c.id) && ['active', 'upcoming'].includes(phase(c)));
  const past = list.filter((c) => phase(c) === 'ended');
  const S = { tagline: '', about: '', links: [], why_we_run: '', partner_note: '', ...(set.data || {}) };
  const stats = (st.data && st.data[0]) || { members: 0, total_loops: 0, challenges: 0 };
  const events = evs.data || [];
  const rsvMap = {}; (rsv.data || []).forEach((r) => { (rsvMap[r.event_id] ||= []).push(r); });
  const rsOf = (e) => ({ names: (rsvMap[e.id] || []).map((r) => r.display_name), going: (rsvMap[e.id] || []).some((r) => r.user_id === ctx.user?.id) });
  const sec = (title, inner, extra = '') => `<section class="section"><div class="row between"><h2>${title}</h2>${extra}</div>${inner}</section>`;
  const sub = S.partner_note ? `<div class="partner">🤝 ${esc(S.partner_note)}</div>` : '';

  /* hero */
  let hero;
  if (!authed) {
    hero = `<div class="hero"><div class="hero-card"><div class="eyebrow">Trail running · Herriman, UT</div>
      <h1 style="margin-top:10px">Run the loops.<br><span>Earn the tacos.</span></h1>
      <p class="lead">A trail running crew with a taco problem. Loop challenges, group runs, a group chat and good people — all paces welcome.</p>
      <div class="row"><a class="btn" href="#/join">Join the club</a><a class="btn ghost" href="#/login">Sign in</a></div>
      <div class="partner-badge">🤝 Unofficially partnered with <b>Still I Run</b></div></div></div>`;
  } else {
    const m = mineLive[0], o = open[0], tot = computeStats(myLogs).total;
    const cta = m ? `<div class="spot"><div><div class="eyebrow">You're in</div><h3>${esc(m.emoji)} ${esc(m.title)}</h3><p class="muted small" style="margin:4px 0 0">${fmtN(myTotals[m.id] || 0)} loops so far · ends ${fmtDate(m.end_date)}</p></div><a class="btn" href="#/challenge/${m.id}">${phase(m) === 'active' ? 'Log loops →' : 'View →'}</a></div>`
      : o ? `<div class="spot"><div><div class="eyebrow">${phase(o) === 'active' ? 'Live now' : 'Coming up'} · join in</div><h3>${esc(o.emoji)} ${esc(o.title)}</h3><p class="muted small" style="margin:4px 0 0">${esc(o.tagline) || fmtRange(o.start_date, o.end_date)}</p></div><a class="btn" href="#/challenge/${o.id}">Join the challenge →</a></div>`
      : `<div class="spot"><div><div class="eyebrow">Stay tuned</div><h3>Next challenge is brewing 🌮</h3><p class="muted small" style="margin:4px 0 0">You're registered — we'll email you when it drops. Hang out in Taco Talk until then.</p></div><a class="btn" href="#/chat">Open chat →</a></div>`;
    hero = `<div class="hero" style="padding-bottom:10px"><div class="eyebrow">Herriman Taco League</div>
      <h1 style="margin:8px 0 22px">Hey ${esc((ctx.profile?.display_name || 'runner').split(' ')[0])}, <span>let's run.</span></h1>${cta}
      ${tot ? '' : '<p class="muted small" style="margin-top:12px">Log your first loop to unlock your first badge 🌮</p>'}</div>`;
  }
  const strip = `<div class="bigstats"><div><b>${fmtN(stats.members)}</b><span>Members</span></div><div><b>${fmtN(stats.total_loops)}</b><span>Loops logged</span></div><div><b>${fmtN(stats.challenges)}</b><span>Challenges</span></div><div><b>${events.length}</b><span>Upcoming runs</span></div></div>`;

  const steps = !authed ? sec('How it works', `<div class="grid g3">
    <div class="card"><div class="emoji">👟</div><h3 style="margin:12px 0 6px">1. Join up</h3><p class="muted">Make a free account in 30 seconds and jump into a challenge.</p></div>
    <div class="card"><div class="emoji">🔁</div><h3 style="margin:12px 0 6px">2. Run the loops</h3><p class="muted">Run the course, log your loops, and watch the leaderboard move.</p></div>
    <div class="card"><div class="emoji">🌮</div><h3 style="margin:12px 0 6px">3. Earn the tacos</h3><p class="muted">Badges, bragging rights and group runs that end with good food.</p></div></div>`) : '';

  const feat = !authed ? sec('Current & upcoming challenges', [...mineLive, ...open].length ? `<div class="grid g2">${open.concat(mineLive).map((c) => challengeCard(c, counts, null)).join('')}</div>` : '<div class="empty">The next challenge is coming soon — join the club to get the email. 🌮</div>')
    : (mineLive.length ? sec('Your challenges', `<div class="grid g2">${mineLive.map((c) => challengeCard(c, counts, myTotals[c.id] || 0)).join('')}</div>`) : '')
      + (open.length ? sec('Open to join', `<div class="grid g2">${open.map((c) => challengeCard(c, counts, null)).join('')}</div>`) : '');

  const meet = sec('Meetups & group runs', events.length ? `<div class="stack">${events.map((e) => eventHtml(e, rsOf(e))).join('')}</div>` : '<div class="empty">No group runs scheduled yet — stay tuned! 👀</div>');

  const chatBox = authed ? `<div class="card"><div class="row between" style="margin-bottom:10px"><h3>Taco Talk 💬</h3><a class="btn ghost sm" href="#/chat">Open chat</a></div>
    ${(chat.data || []).length ? (chat.data || []).slice().reverse().map((m) => `<div class="mini"><b style="color:${nameColor(m.author_name)}">${esc(m.author_name)}</b> ${inline(m.body.length > 100 ? m.body.slice(0, 100).trimEnd() + '…' : m.body)} <span class="muted small">${timeAgo(m.created_at)}</span></div>`).join('') : '<p class="muted">Nobody has said anything yet. Be the first!</p>'}</div>`
    : `<div class="card center"><div class="emoji">💬</div><h3 style="margin:10px 0 6px">Taco Talk</h3><p class="muted">The crew group chat — meetup plans, trail beta, loop trash talk.</p><a class="btn" href="#/join">Join to chat</a></div>`;
  const newsBox = (news.data || []).length ? (news.data || []).map((a) => `<div class="ann"><h3>${esc(a.subject)}</h3><div class="small muted" style="margin:2px 0 8px">${timeAgo(a.created_at)}</div><div class="rich">${richText(a.body)}</div></div>`).join('') : '<div class="empty">No news yet. Stay tuned!</div>';

  const feed = authed ? `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));align-items:start">
    <section class="section"><h2 style="margin-bottom:14px">Trail Log</h2><div class="card">${(act.data || []).length ? (act.data || []).map((a) => `<div class="mini">🏃 <b>${esc(a.display_name)}</b> logged <b>${fmtN(a.loops)}</b> loop${Number(a.loops) === 1 ? '' : 's'}${a.note ? ` — <span class="muted">“${esc(a.note)}”</span>` : ''} <span class="muted small">· ${timeAgo(a.created_at)}</span></div>`).join('') : '<p class="muted">Loops will show up here as the crew logs them.</p>'}</div></section>
    <section class="section"><h2 style="margin-bottom:14px">League legends</h2><div class="lb">${(legends.data || []).length ? (legends.data || []).map((r, i) => `<div class="lbrow ${r.user_id === ctx.user.id ? 'me' : ''}"><div class="rank r${i + 1}">${['🥇', '🥈', '🥉'][i] || i + 1}</div><div class="n">${esc(r.display_name)}</div><div class="tot">${fmtN(r.total_loops)}<small>loops</small></div></div>`).join('') : '<div class="empty">All-time leaders appear once loops are logged.</div>'}</div></section></div>` : '';

  const ms = computeStats(myLogs);
  const badges = authed ? sec('Your badges', `<div class="card"><div class="stats" style="margin-bottom:16px"><div class="stat"><b style="color:var(--taco)">${fmtN(ms.total)}</b><span>Loops all-time</span></div><div class="stat"><b>${ms.streak}</b><span>Best streak (days)</span></div><div class="stat"><b>${fmtN(ms.bestDay)}</b><span>Best day</span></div></div>
    <div class="badges">${BADGES.map((b) => `<div class="badge ${b.ok(ms) ? 'on' : ''}" title="${esc(b.desc)}"><span>${b.icon}</span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>`).join('')}</div></div>`) : '';

  const wins = (hof.data || []).length ? sec('🏆 Hall of Fame', `<div class="grid g2">${(hof.data || []).map((w) => `<div class="winner"><div class="medal">${w.place ? ['🥇', '🥈', '🥉'][w.place - 1] || '🏅' : '🏅'}</div><div><b>${esc(w.display_name)}</b><div class="small muted">${esc(w.challenges?.emoji || '')} ${esc(w.challenges?.title || '')} · ${esc(w.category)}</div></div></div>`).join('')}</div>`) : '';

  const why = S.why_we_run ? `<section class="section"><div class="why"><div class="eyebrow">Why we run</div><h2 style="margin:8px 0 14px">Running is bigger than the miles</h2><div class="rich">${richText(S.why_we_run)}</div>${sub}</div></section>` : (sub ? `<section class="section">${sub}</section>` : '');
  const links = Array.isArray(S.links) ? S.links.filter((l) => isHttp(l.url)) : [];
  const about = (S.about || links.length) ? sec('About the club', `<div class="card rich">${S.about ? richText(S.about) : ''}${links.length ? `<div class="row" style="margin-top:8px">${links.map((l) => `<a class="linkchip" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${stravaInfo(l.url) || /strava/i.test(l.url) ? '🏃' : '🔗'} ${esc(l.label || l.url)}</a>`).join('')}</div>` : ''}</div>`) : '';
  const cta = !authed ? `<section class="section"><div class="hero-card center" style="padding:44px 24px"><h2 style="font-size:44px">Ready to run with us?</h2><p class="lead muted" style="margin:12px auto 22px;max-width:480px">Join the club, get the announcements, and show up. We'll save you a taco.</p><a class="btn" href="#/join">Join the club</a></div></section>` : '';

  app.innerHTML = hero + strip + steps + feat + `<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(340px,1fr));align-items:start">${meet.replace('class="section"', 'class="section" style="margin-top:42px"')}<section class="section"><div class="row between"><h2>Taco Talk</h2></div>${chatBox}</section></div>`
    + sec('News & announcements', newsBox) + feed + badges + wins + about + why
    + (authed && past.length ? sec('Past challenges', `<div class="grid g2">${past.map((c) => challengeCard(c, counts, myTotals[c.id] || 0)).join('')}</div>`) : '') + cta;

  app.onclick = async (e) => {
    const b = e.target.closest('[data-rsvp]'); if (!b) return;
    b.disabled = true; const id = b.dataset.rsvp, going = b.dataset.going === '1';
    const { error } = going ? await sb.from('rsvps').delete().eq('event_id', id).eq('user_id', ctx.user.id)
      : await sb.from('rsvps').insert({ event_id: id, user_id: ctx.user.id });
    if (error) { toast(error.message, 'err'); b.disabled = false; return; }
    toast(going ? 'RSVP removed' : "You're in! See you there 🌮"); refresh();
  };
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
    box.innerHTML = older + (msgs.length ? msgs.map((m) => `<div class="msg"><div class="av" style="background:${nameColor(m.author_name)}">${esc(initials(m.author_name))}</div>
      <div class="mb"><div class="mh"><b style="color:${nameColor(m.author_name)}">${esc(m.author_name)}</b><span class="muted small">${timeAgo(m.created_at)}</span>
      ${m.user_id === ctx.user.id || ctx.isAdmin ? `<button class="x" data-del="${m.id}" title="Delete">✕</button>` : ''}</div><div class="mt">${inline(m.body)}</div></div></div>`).join('')
      : '<div class="empty">No messages yet — say hi! 👋</div>');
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
    if (err) { toast(err.message, 'err'); f.body.value = text; return; }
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
  const { data: c, error } = await sb.from('challenges').select('*').eq('id', id).maybeSingle();
  if (my !== tok) return; if (error) throw error;
  if (!c) { app.innerHTML = '<div class="empty">Challenge not found.</div>'; return; }
  const ph = phase(c);
  let joined = false, logs = [], lb = [], anns = [], winners = [];
  const reqs = [sb.from('winners').select('*').eq('challenge_id', id).order('place', { nullsFirst: false })];
  if (ctx.user) reqs.push(
    sb.from('challenge_participants').select('challenge_id').eq('challenge_id', id).eq('user_id', ctx.user.id),
    sb.from('loop_logs').select('*').eq('challenge_id', id).eq('user_id', ctx.user.id).order('logged_on', { ascending: false }).order('created_at', { ascending: false }),
    sb.rpc('get_leaderboard', { p_challenge: id }),
    sb.from('announcements').select('*').eq('challenge_id', id).order('created_at', { ascending: false }));
  const res = await Promise.all(reqs);
  if (my !== tok) return;
  winners = res[0].data || [];
  if (ctx.user) { joined = (res[1].data || []).length > 0; logs = res[2].data || []; lb = res[3].data || []; anns = res[4].data || []; }
  const myTotal = logs.reduce((s, l) => s + Number(l.loops), 0);
  const myRank = lb.findIndex((r) => r.user_id === ctx.user?.id) + 1;
  const max = Math.max(1, ...lb.map((r) => Number(r.total_loops)));
  const canLog = joined && ph === 'active';

  const facts = [['📍 Where', c.location], ['🔁 Loop', c.loop_distance], ['⛰ Climb', c.loop_elevation]].filter((x) => x[1])
    .map(([k, v]) => `<div class="stat"><b style="font-size:22px">${esc(v)}</b><span>${k}</span></div>`).join('');

  app.innerHTML = `
  <a href="#/" class="muted small" style="text-decoration:none;display:inline-block;margin-top:22px">← All challenges</a>
  <div class="cover"><div class="row" style="gap:14px"><span class="emoji" style="font-size:48px">${esc(c.emoji)}</span><span class="pill ${ph}">${PHASE_LABEL[ph]}</span></div>
    <h1 style="margin-top:12px">${esc(c.title)}</h1>
    <p class="lead muted" style="font-size:18px;margin:10px 0 0">${esc(c.tagline)}</p>
    <div class="stats" style="margin-top:22px"><div class="stat"><b>${fmtRange(c.start_date, c.end_date).split(' – ')[0]}</b><span>Starts</span></div>
      <div class="stat"><b>${fmtDate(c.end_date)}</b><span>Ends</span></div>${facts}</div>
    <div class="row" style="margin-top:24px" id="joinbar">${joinBar(c, ph, joined)}</div></div>

  ${canLog ? `<section class="section"><div class="card"><div class="row between" style="margin-bottom:12px"><h3>Log your loops</h3>
      <div class="stats"><div class="stat"><b style="color:var(--taco)">${fmtN(myTotal)}</b><span>Your loops</span></div>${myRank ? `<div class="stat"><b>${medal(myRank)}</b><span>Rank</span></div>` : ''}</div></div>
    <form id="logf" class="fgrid" style="align-items:end">
      <div><label>Loops completed</label><input name="loops" type="number" min="0.5" max="200" step="0.5" value="1" required></div>
      <div><label>Date</label><input name="logged_on" type="date" min="${c.start_date}" max="${c.end_date < today() ? c.end_date : today()}" value="${today() > c.end_date ? c.end_date : today()}" required></div>
      <div><label>Strava activity link (optional)</label><input name="strava_url" type="url" placeholder="https://strava.com/activities/…"></div>
      <div><label>Note (optional)</label><input name="note" maxlength="140" placeholder="Muddy but worth it"></div>
      <div><button class="btn lime" style="width:100%">+ Add loops</button></div></form></div></section>` : ''}

  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));margin-top:42px;align-items:start">
  <section><h2 style="margin-bottom:14px">The challenge</h2><div class="card rich">
    ${c.description ? richText(c.description) : '<p class="muted">Details coming soon.</p>'}
    ${c.meetup_info ? `<h4>Meetups &amp; group runs</h4>${richText(c.meetup_info)}` : ''}
    ${linksBlock(c) ? `<h4>Routes &amp; links</h4>${linksBlock(c)}` : ''}</div></section>

  <section><h2 style="margin-bottom:14px">Leaderboard</h2>
    ${!ctx.user ? '<div class="empty">Sign in to see the leaderboard.</div>'
      : !lb.length ? '<div class="empty">No runners yet. Be the first!</div>'
      : `<div class="lb">${lb.map((r, i) => `<div class="lbrow ${r.user_id === ctx.user.id ? 'me' : ''}"><div class="bar" style="width:${(Number(r.total_loops) / max) * 100}%"></div>
          <div class="rank r${i + 1}">${i < 3 && Number(r.total_loops) > 0 ? medal(i + 1) : i + 1}</div><div class="n">${esc(r.display_name)}${r.user_id === ctx.user.id ? ' <span class="muted small">(you)</span>' : ''}</div>
          <div class="tot">${fmtN(r.total_loops)}<small>loops</small></div></div>`).join('')}</div>`}
  </section></div>

  ${winners.length ? `<section class="section"><h2 style="margin-bottom:14px">🏆 Winners</h2><div class="grid g2">${winners.map((w) => `<div class="winner"><div class="medal">${w.place ? medal(w.place) : '🏅'}</div><div><b>${esc(w.display_name)}</b><div class="small muted">${esc(w.category)}${w.note ? ' · ' + esc(w.note) : ''}</div></div></div>`).join('')}</div></section>` : ''}

  ${joined && logs.length ? `<section class="section"><h2 style="margin-bottom:14px">Your log</h2><div class="card" style="padding:8px 14px"><table><thead><tr><th>Date</th><th class="num">Loops</th><th>Note</th><th></th></tr></thead><tbody>
    ${logs.map((l) => `<tr><td>${fmtDate(l.logged_on)}</td><td class="num"><b>${fmtN(l.loops)}</b></td><td class="muted small">${esc(l.note)}${isHttp(l.strava_url) ? ` <a href="${esc(l.strava_url)}" target="_blank" rel="noopener noreferrer">Strava ↗</a>` : ''}</td>
    <td class="num">${ph === 'active' ? `<button class="btn danger sm" data-del="${l.id}">Delete</button>` : ''}</td></tr>`).join('')}</tbody></table></div></section>` : ''}

  ${joined || ctx.isAdmin ? `<section class="section"><h2 style="margin-bottom:14px">Announcements</h2>${anns.length ? anns.map((a) => `<div class="ann"><h3>${esc(a.subject)}</h3><div class="small muted" style="margin:2px 0 8px">${fmtDate(a.created_at.slice(0, 10), { month: 'long', day: 'numeric' })}</div><div class="rich">${richText(a.body)}</div></div>`).join('') : '<div class="empty">No announcements yet.</div>'}</section>` : ''}`;

  mountStrava(app);
  document.getElementById('joinbar').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-join]'); if (!b) return;
    if (!ctx.user) { sessionStorage.setItem('next', location.hash); location.hash = '#/login'; return; }
    b.disabled = true;
    const leave = b.dataset.join === 'leave';
    if (leave && !confirm('Leave this challenge? Your logged loops stay on record.')) { b.disabled = false; return; }
    const { error } = leave
      ? await sb.from('challenge_participants').delete().eq('challenge_id', id).eq('user_id', ctx.user.id)
      : await sb.from('challenge_participants').insert({ challenge_id: id, user_id: ctx.user.id });
    if (error) { toast(error.message, 'err'); b.disabled = false; return; }
    toast(leave ? 'You left the challenge' : "You're in! 🌮"); route();
  });
  document.getElementById('logf')?.addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target);
    if (f.strava_url && !isHttp(f.strava_url)) return toast('Strava link must start with http(s)://', 'err');
    const { error } = await sb.from('loop_logs').insert({ challenge_id: id, user_id: ctx.user.id, loops: Number(f.loops), logged_on: f.logged_on, note: f.note.trim(), strava_url: f.strava_url.trim() });
    if (error) return toast(error.message, 'err');
    toast(`Logged ${fmtN(f.loops)} loop${Number(f.loops) === 1 ? '' : 's'}! 🔥`); route();
  });
  app.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Delete this entry?')) return;
    const { error } = await sb.from('loop_logs').delete().eq('id', b.dataset.del);
    if (error) return toast(error.message, 'err'); toast('Entry deleted'); route();
  }));
}
function joinBar(c, ph, joined) {
  if (ph === 'ended') return '<span class="muted">This challenge has finished. Thanks for running!</span>';
  if (!ctx.user) return '<button class="btn" data-join="join">Sign in to join</button>';
  return joined
    ? `<span class="pill active">✓ You're in</span><button class="btn ghost sm" data-join="leave">Leave</button>`
    : '<button class="btn" data-join="join">Join this challenge</button>';
}

/* ---------------- profile ---------------- */
function profileView() {
  const p = ctx.profile || {};
  app.innerHTML = `<div class="authbox card"><h2>Your profile</h2><p class="muted small" style="margin:6px 0 18px">${esc(ctx.user.email)}</p>
   <form id="pf"><div class="field"><label>Display name</label><input name="display_name" required maxlength="40" value="${esc(p.display_name)}"></div>
   <div class="field"><label class="check"><input type="checkbox" name="opt" ${p.email_opt_in !== false ? 'checked' : ''}> Email me challenge announcements</label></div>
   <button class="btn" style="width:100%">Save</button></form></div>`;
  document.getElementById('pf').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = formObj(e.target);
    const { error } = await sb.from('profiles').update({ display_name: f.display_name.trim(), email_opt_in: !!f.opt }).eq('id', ctx.user.id);
    if (error) return toast(error.message, 'err');
    await setSession((await sb.auth.getSession()).data.session); toast('Saved');
  });
}

/* ---------------- boot ---------------- */
function setupView() {
  app.innerHTML = `<div class="authbox card" style="max-width:600px"><h2>Almost ready</h2>
   <p class="muted" style="margin-top:10px">Add your Supabase URL and publishable key to <code>js/config.js</code>, then run <code>supabase/migrations/001_init.sql</code>. See the README for the 5-minute setup.</p></div>`;
}
async function boot() {
  if (!configured) return setupView();
  await setSession((await sb.auth.getSession()).data.session);
  sb.auth.onAuthStateChange((ev, s) => setTimeout(async () => {
    if (ev === 'PASSWORD_RECOVERY') { await setSession(s); location.hash = '#/reset'; return; }
    if ((s?.user?.id ?? null) !== (ctx.user?.id ?? null)) {
      await setSession(s);
      if (s) { const nx = sessionStorage.getItem('next'); sessionStorage.removeItem('next'); location.hash = nx || '#/'; }
      route();
    }
  }, 0));
  window.addEventListener('hashchange', route);
  route();
}
boot();
