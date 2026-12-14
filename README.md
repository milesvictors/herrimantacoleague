# 🌮 Herriman Taco League

Challenge tracker for the Herriman Taco League trail running group. Runners sign up with an email, join challenges,
self-report loops and watch the leaderboard. The admin (milesvictors@gmail.com) manages challenges, Strava routes,
winners and announcement emails.

**Stack:** static HTML/CSS/JS (no build step) · Supabase (auth, Postgres + RLS, edge function) · Resend (email).

## Setup (~10 min)

1. **Supabase project** → SQL editor → run `supabase/migrations/001_init.sql`.
2. **Auth settings** (Authentication → Providers → Email): keep *Confirm email* **on**. Admin rights are only granted to a
   *confirmed* `milesvictors@gmail.com`. Add your site URL (e.g. `https://taco.yourdomain.com`) under
   Authentication → URL Configuration → Site URL and Redirect URLs.
3. **`js/config.js`** → paste your project URL and publishable/anon key (both are public by design; RLS protects data).
4. **Emails** (announcements): create a [Resend](https://resend.com) account and verify your domain, then deploy the function:
   ```bash
   supabase functions deploy send-announcement
   supabase secrets set RESEND_API_KEY=re_xxx FROM_EMAIL="Herriman Taco League <hello@yourdomain.com>" SITE_URL=https://taco.yourdomain.com
   ```
   Without a verified domain, Resend only delivers to your own address. Announcements still post in-app either way.
5. **Deploy** the folder to any static host (Vercel/Netlify/Cloudflare Pages) and point your subdomain at it.
6. Sign up on the site with `milesvictors@gmail.com`, confirm the email, and you'll see an **Admin** link.

## Run-club features

- **Homepage** – public landing page (stats, how it works, featured challenge, meetups, news, *Why we run*, Still I Run note, About).
- **Taco Talk** – realtime member group chat (`#/chat`); admins can delete any message.
- **Meetups** – admin adds group runs; members RSVP and add them to their calendar.
- **Trail Log, League legends, Hall of Fame, badges** – automatic from logged loops and winners.
- **Invites** – Admin → Invite: share the join link (`/#/join`) or email invites (tracks who joined).
- **News** – league-wide posts on the homepage, optionally emailed to all members.
- **Club info** – Admin → Club info edits the *Why we run* story, Still I Run note, About and links.

Migrations `001`–`019` in `supabase/migrations/`; functions `send-announcement`, `send-invites`, `club-mailer`, `admin-members`, `rsvp-confirm` and `promote` in `supabase/functions/`.

## Using it

- **Admin → New challenge**: dates, status (Draft → Published → Completed), loop distance/elevation, rules, meetups and links.
  Strava route/activity links are embedded on the challenge page (toggle *Embed* per link); any other link becomes a button.
- **Leaderboard & logs**: totals, every entry (delete bad ones), add loops on someone's behalf, CSV export.
- **Winners**: add manually or auto-fill the top 3.
- **Announcements**: posts in-app and (optionally) emails everyone registered in that challenge who hasn't opted out.
- Members can log loops only while a challenge is *Published* and the date is inside its window.

## Local preview

```bash
python3 -m http.server 8000   # then open http://localhost:8000
```

## Sharing events and meetups

Every event card, event page and meetup has a **Share** button. Links look like `https://tacoleague.milesvictors.com/s/event/ID` or `/s/meetup/ID/DATE`. They are served by `api/share.js` (a Vercel function, routed in `vercel.json`), which gives chat apps and social sites a preview card and then sends people to the site. A visitor who is not a member taps **Sign up to RSVP**, creates an account (the email confirmation can open in any browser), accepts the terms, and lands back on the event with their RSVP already recorded and a confirmation email (with a calendar file) sent by the `rsvp-confirm` function.

## Punch-card challenges

When creating a challenge, choose the **Punch card** style: a card of numbered days (12 for the Twelve Days of Christmas, 31 for a month, up to 62). A run punches a day if it is at least that many miles or km, and each day can be punched once, and by default only one day can be punched per calendar date (a checkbox turns this off). **Mix and match** lets members punch any day on any date in the challenge window. **Strict** requires day N to be run on the Nth date, counting from the start date. Punches are stored as normal log entries (with a `slot` number), so the Trail Log feed, kudos and stats keep working. The rules are enforced in the database by the `check_punch` trigger.

## Challenge themes

Each challenge can have a theme (holidays, seasons and vibes) chosen in Admin → challenge details. Themes recolor the challenge page, its punch card and its card on the home page. They are defined in `THEMES` in `js/lib.js`, so adding another is a few lines.

## Announcing and sharing

Challenges, events and meetups can all be shared with a link (`/s/challenge/ID`, `/s/event/ID`, `/s/meetup/ID/DATE`). A non-member who opens one signs up, accepts the terms, and lands back on the page with their join or RSVP applied. In Admin, the **✉️ Announce** button on a challenge, event or meetup opens a dialog that emails all members with announcement emails on, plus any extra addresses you add for people who are not members yet. It can send you a test first. The `promote` function does the sending and `promo_sends` records each send.

### Member-hosted group runs (migration 020)
Members can post their own group runs (meetups) from the Events page and edit or delete their own. It is on by default.
Admins can switch it off for everyone (checkbox at the top of Admin > Members) or for one person ("Stop hosting" on their row).
Limits for non-admins: 5 posts per rolling 24 hours, short field lengths, no photos. Admins can still edit or delete any meetup.
