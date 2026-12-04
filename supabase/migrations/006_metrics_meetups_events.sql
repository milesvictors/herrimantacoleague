-- 1) Challenge types: loops | vert (vertical feet) | distance (miles).
--    The loop_logs.loops column now means "amount" in the challenge's unit.
alter table public.challenges
  add column metric text not null default 'loops' check (metric in ('loops','vert','distance')),
  add column goal numeric check (goal is null or goal > 0),
  add column max_per_entry numeric not null default 200 check (max_per_entry > 0);

alter table public.loop_logs drop constraint loop_logs_loops_check;
alter table public.loop_logs add constraint loop_logs_loops_check check (loops > 0 and loops <= 100000);

drop policy "logs insert own while active" on public.loop_logs;
create policy "logs insert own while active" on public.loop_logs for insert
  with check (user_id = auth.uid()
    and exists (select 1 from public.challenge_participants cp
                where cp.challenge_id = loop_logs.challenge_id and cp.user_id = auth.uid())
    and exists (select 1 from public.challenges c
                where c.id = loop_logs.challenge_id and c.status = 'published'
                  and loop_logs.logged_on between c.start_date and c.end_date
                  and loop_logs.loops <= c.max_per_entry));

-- 2) Meetups = casual, optionally recurring (the old "events" table).
alter table public.events rename to meetups;
alter policy "events read all" on public.meetups rename to "meetups read all";
alter policy "events admin write" on public.meetups rename to "meetups admin write";
alter table public.meetups
  add column recurrence text not null default 'none' check (recurrence in ('none','weekly','biweekly','monthly')),
  add column recurrence_until date,
  add column duration_min int not null default 120,
  add column cancelled_dates date[] not null default '{}';

-- RSVPs are per occurrence of a meetup.
alter table public.rsvps rename column event_id to meetup_id;
alter table public.rsvps add column occurs_on date;
update public.rsvps r set occurs_on =
  (select (m.starts_at at time zone 'America/Denver')::date from public.meetups m where m.id = r.meetup_id);
alter table public.rsvps alter column occurs_on set not null;
alter table public.rsvps drop constraint rsvps_pkey;
alter table public.rsvps add primary key (meetup_id, occurs_on, user_id);

drop function public.get_event_rsvps();
create function public.get_meetup_rsvps()
returns table (meetup_id uuid, occurs_on date, user_id uuid, display_name text)
language sql stable security definer set search_path = public as $$
  select r.meetup_id, r.occurs_on, r.user_id, p.display_name
  from public.rsvps r join public.profiles p on p.id = r.user_id
  where r.occurs_on >= current_date - 1
  order by r.created_at;
$$;

-- 3) Events = bigger things: races, camps, trips.
create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'race' check (category in ('race','camp','trip','social','other')),
  emoji text not null default '🏁',
  description text not null default '',
  starts_on date not null,
  ends_on date,
  time_note text not null default '',
  location text not null default '',
  map_url text not null default '',
  website_url text not null default '',
  registration_url text not null default '',
  registration_deadline date,
  distances text not null default '',
  cost text not null default '',
  links jsonb not null default '[]'::jsonb,
  published boolean not null default true,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
alter table public.events enable row level security;
create policy "events read published" on public.events for select using (published or public.is_admin());
create policy "events admin write" on public.events for all using (public.is_admin()) with check (public.is_admin());

create table public.event_attendees (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'going' check (status in ('going','interested')),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
alter table public.event_attendees enable row level security;
create policy "attendees read own or admin" on public.event_attendees for select using (user_id = auth.uid() or public.is_admin());
create policy "attendees add own" on public.event_attendees for insert to authenticated with check (user_id = auth.uid());
create policy "attendees update own" on public.event_attendees for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "attendees remove own" on public.event_attendees for delete to authenticated using (user_id = auth.uid());

create function public.get_event_attendees()
returns table (event_id uuid, user_id uuid, display_name text, status text)
language sql stable security definer set search_path = public as $$
  select a.event_id, a.user_id, p.display_name, a.status
  from public.event_attendees a join public.profiles p on p.id = a.user_id
  join public.events e on e.id = a.event_id
  where e.published and coalesce(e.ends_on, e.starts_on) >= current_date - 1
  order by a.created_at;
$$;

-- 4) League-wide numbers and feeds that respect units.
drop function public.league_stats();
create function public.league_stats()
returns table (members bigint, total_loops numeric, total_vert numeric, total_distance numeric, challenges bigint)
language sql stable security definer set search_path = public as $$
  select (select count(*) from public.profiles),
         coalesce((select sum(l.loops) from public.loop_logs l join public.challenges c on c.id = l.challenge_id where c.metric = 'loops'), 0),
         coalesce((select sum(l.loops) from public.loop_logs l join public.challenges c on c.id = l.challenge_id where c.metric = 'vert'), 0),
         coalesce((select sum(l.loops) from public.loop_logs l join public.challenges c on c.id = l.challenge_id where c.metric = 'distance'), 0),
         (select count(*) from public.challenges where status <> 'draft');
$$;
grant execute on function public.league_stats() to anon, authenticated;

drop function public.recent_activity(int);
create function public.recent_activity(p_limit int default 12)
returns table (display_name text, loops numeric, metric text, logged_on date, note text,
               challenge_id uuid, challenge_title text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.display_name, l.loops, c.metric, l.logged_on, l.note, c.id, c.title, l.created_at
  from public.loop_logs l
  join public.profiles p on p.id = l.user_id
  join public.challenges c on c.id = l.challenge_id
  where c.status <> 'draft'
  order by l.created_at desc
  limit least(greatest(p_limit, 1), 50);
$$;

drop function public.alltime_leaderboard(int);
create function public.alltime_leaderboard(p_limit int default 5, p_metric text default 'loops')
returns table (user_id uuid, display_name text, total_loops numeric, entries bigint)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, sum(l.loops), count(*)
  from public.loop_logs l
  join public.profiles p on p.id = l.user_id
  join public.challenges c on c.id = l.challenge_id and c.status <> 'draft' and c.metric = p_metric
  group by p.id, p.display_name
  order by 3 desc
  limit least(greatest(p_limit, 1), 50);
$$;

revoke execute on function public.get_meetup_rsvps() from public, anon;
revoke execute on function public.get_event_attendees() from public, anon;
revoke execute on function public.recent_activity(int) from public, anon;
revoke execute on function public.alltime_leaderboard(int, text) from public, anon;
grant execute on function public.get_meetup_rsvps() to authenticated;
grant execute on function public.get_event_attendees() to authenticated;
grant execute on function public.recent_activity(int) to authenticated;
grant execute on function public.alltime_leaderboard(int, text) to authenticated;
