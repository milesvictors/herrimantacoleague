import { sb, configured, ctx, esc, richText, today, fmtDate, fmtRange, fmtN, initials, phase, PHASE_LABEL,
  toast, stravaInfo, stravaEmbedHtml, mountStrava, isHttp, formObj } from './lib.js';
import { adminOverview, adminChallenge } from './admin.js';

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
    ? `<a href="#/" class="${h === '#/' ? 'on' : ''}">Challenges</a>
       ${ctx.isAdmin ? `<a href="#/admin" class="${on('#/admin')}">Admin</a>` : ''}
       <a href="#/profile" class="${on('#/profile')}" title="Profile"><span class="row" style="gap:8px"><span class="avatar">${esc(initials(ctx.profile?.display_name))}</span></span></a>
       <a href="#/" id="signout">Sign out</a>`
    : `<a href="#/login" class="btn sm">Sign in</a>`;
  document.getElementById('signout')?.addEventListener('click', async (e) => {
    e.preventDefault(); await sb.auth.signOut(); await setSession(null); location.hash = '#/'; route();
  });
}

/* ---------------- router ---------------- */
async function route() {
  const my = ++tok; renderNav();
  const parts = (location.hash.replace(/^#\/?/, '').split('?')[0]).split('/').filter(Boolean);
  const [a, b, c] = parts;
  window.scrollTo(0, 0);
  try {
    if (a === 'login') { const up = sessionStorage.getItem('signup'); sessionStorage.removeItem('signup'); return authView(up ? 'up' : 'in'); }
    if (a === 'reset') return resetView();
    if (a === 'profile') { if (!ctx.user) return needLogin(); loading(); return profileView(); }
    if (a === 'challenge' && b) { loading(); return await challengeView(b, my); }
    if (a === 'admin') {
      if (!ctx.user) return needLogin();
      if (!ctx.isAdmin) { app.innerHTML = '<div class="empty">This area is for league admins.</div>'; return; }
      loading();
      return b === 'challenge' && c ? await adminChallenge(app, c, parts[3] || 'details', () => my === tok) : await adminOverview(app, () => my === tok);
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

async function homeView(my) {
  const [{ data: chs, error }, { data: cnt }, parts, logs] = await Promise.all([
    sb.from('challenges').select('*').neq('status', 'draft').order('start_date', { ascending: false }),
    sb.rpc('challenge_counts'),
    ctx.user ? sb.from('challenge_participants').select('challenge_id').eq('user_id', ctx.user.id) : { data: [] },
    ctx.user ? sb.from('loop_logs').select('challenge_id,loops').eq('user_id', ctx.user.id) : { data: [] },
  ]);
  if (my !== tok) return; if (error) throw error;
  const counts = Object.fromEntries((cnt || []).map((r) => [r.challenge_id, r]));
  const joined = new Set((parts.data || []).map((p) => p.challenge_id));
  const myTotals = {}; (logs.data || []).forEach((l) => { myTotals[l.challenge_id] = (myTotals[l.challenge_id] || 0) + Number(l.loops); });
  const list = chs || [];
  const mineLive = list.filter((c) => joined.has(c.id) && ['active', 'upcoming'].includes(phase(c)));
  const open = list.filter((c) => !joined.has(c.id) && ['active', 'upcoming'].includes(phase(c)));
  const past = list.filter((c) => phase(c) === 'ended');
  const sec = (title, arr, withMine) => arr.length ? `<section class="section"><div class="row"><h2>${title}</h2></div><div class="grid g2">${arr.map((c) => challengeCard(c, counts, withMine ? (myTotals[c.id] || 0) : null)).join('')}</div></section>` : '';

  const hero = ctx.user
    ? `<div class="hero" style="padding-bottom:0"><div class="eyebrow">Herriman Taco League</div><h1 style="margin-top:8px">Hey ${esc((ctx.profile?.display_name || 'runner').split(' ')[0])}, <span>let's run.</span></h1></div>`
    : `<div class="hero"><div class="hero-card"><div class="eyebrow">Trail running · Herriman, UT</div>
        <h1 style="margin-top:10px">Run the loops.<br><span>Earn the tacos.</span></h1>
        <p class="lead">Monthly loop challenges for our trail running crew. Join a challenge, log your loops, and chase the leaderboard.</p>
        <div class="row"><a class="btn" href="#/login" id="join">Join the league</a><a class="btn ghost" href="#/login">Sign in</a></div></div></div>`;
  app.innerHTML = hero
    + (ctx.user ? sec('Your active challenges', mineLive, true) : '')
    + sec(ctx.user ? 'Open to join' : 'Current & upcoming challenges', open, false)
    + sec('Past challenges', past, ctx.user)
    + (!list.length ? '<div class="empty" style="margin-top:34px">No challenges yet — the next one is coming in January. 🌮</div>' : '')
    + (ctx.user && !mineLive.length && !open.length && list.length ? '<div class="empty" style="margin-top:34px">Nothing live right now. Watch your email for the next one!</div>' : '');
  document.getElementById('join')?.addEventListener('click', () => sessionStorage.setItem('signup', '1'));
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
      <div><label>Loops completed</label><input name="loops" type="number" min="0.5" max="100" step="0.5" value="1" required></div>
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
