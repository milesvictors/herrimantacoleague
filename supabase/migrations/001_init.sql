-- Herriman Taco League — schema, row-level security and helper functions.
-- Run this once in the Supabase SQL editor (or `supabase db push`).
-- The admin is whoever signs in with the CONFIRMED email set in is_admin() below.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null default '',
  email_opt_in boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  tagline text not null default '',
  description text not null default '',
  emoji text not null default '🌮',
  status text not null default 'draft' check (status in ('draft','published','completed')),
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  location text not null default '',
  loop_distance text not null default '',
  loop_elevation text not null default '',
  meetup_info text not null default '',
  links jsonb not null default '[]'::jsonb,   -- [{label, url, embed}]
  created_at timestamptz not null default now()
);

create table public.challenge_participants (
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (challenge_id, user_id)
);

create table public.loop_logs (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  loops numeric(6,2) not null check (loops > 0 and loops <= 100),
  logged_on date not null default current_date,
  note text not null default '',
  strava_url text not null default '',
  created_at timestamptz not null default now()
);
create index on public.loop_logs (challenge_id, user_id);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  subject text not null,
  body text not null,
  send_email boolean not null default true,
  sent_count integer not null default 0,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.winners (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  display_name text not null,
  place integer,
  category text not null default 'Most loops',
  note text not null default '',
  created_at timestamptz not null default now()
);

-- ---------- helpers ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select exists (
    select 1 from auth.users u
    where u.id = auth.uid()
      and lower(u.email) = 'milesvictors@gmail.com'
      and u.email_confirmed_at is not null
  );
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email,
    coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1)));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Leaderboard: totals only (no emails), visible to signed-in users for published challenges.
create or replace function public.get_leaderboard(p_challenge uuid)
returns table (user_id uuid, display_name text, total_loops numeric, entries bigint, last_logged date)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, coalesce(sum(l.loops), 0), count(l.id), max(l.logged_on)
  from public.challenge_participants cp
  join public.profiles p on p.id = cp.user_id
  left join public.loop_logs l on l.challenge_id = cp.challenge_id and l.user_id = cp.user_id
  where cp.challenge_id = p_challenge
    and exists (select 1 from public.challenges c
                where c.id = p_challenge and (c.status <> 'draft' or public.is_admin()))
  group by p.id, p.display_name
  order by 3 desc, 5 asc nulls last, 2;
$$;

-- Anonymous-safe counters for the challenge cards.
create or replace function public.challenge_counts()
returns table (challenge_id uuid, runners bigint, total_loops numeric)
language sql stable security definer set search_path = public as $$
  select c.id,
         (select count(*) from public.challenge_participants cp where cp.challenge_id = c.id),
         (select coalesce(sum(l.loops), 0) from public.loop_logs l where l.challenge_id = c.id)
  from public.challenges c where c.status <> 'draft';
$$;

revoke execute on function public.get_leaderboard(uuid) from public, anon;
grant execute on function public.get_leaderboard(uuid) to authenticated;
grant execute on function public.challenge_counts() to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_participants enable row level security;
alter table public.loop_logs enable row level security;
alter table public.announcements enable row level security;
alter table public.winners enable row level security;

create policy "profiles read own or admin" on public.profiles for select
  using (id = auth.uid() or public.is_admin());
create policy "profiles update own" on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());
create policy "profiles admin all" on public.profiles for all
  using (public.is_admin()) with check (public.is_admin());

create policy "challenges read published" on public.challenges for select
  using (status <> 'draft' or public.is_admin());
create policy "challenges admin write" on public.challenges for all
  using (public.is_admin()) with check (public.is_admin());

create policy "participants read own or admin" on public.challenge_participants for select
  using (user_id = auth.uid() or public.is_admin());
create policy "participants join self" on public.challenge_participants for insert
  with check (user_id = auth.uid()
    and exists (select 1 from public.challenges c where c.id = challenge_id and c.status = 'published'));
create policy "participants leave self" on public.challenge_participants for delete
  using (user_id = auth.uid());
create policy "participants admin all" on public.challenge_participants for all
  using (public.is_admin()) with check (public.is_admin());

create policy "logs read own or admin" on public.loop_logs for select
  using (user_id = auth.uid() or public.is_admin());
create policy "logs insert own while active" on public.loop_logs for insert
  with check (user_id = auth.uid()
    and exists (select 1 from public.challenge_participants cp
                where cp.challenge_id = loop_logs.challenge_id and cp.user_id = auth.uid())
    and exists (select 1 from public.challenges c
                where c.id = loop_logs.challenge_id and c.status = 'published'
                  and loop_logs.logged_on between c.start_date and c.end_date));
create policy "logs delete own while active" on public.loop_logs for delete
  using (user_id = auth.uid()
    and exists (select 1 from public.challenges c
                where c.id = loop_logs.challenge_id and c.status = 'published'));
create policy "logs admin all" on public.loop_logs for all
  using (public.is_admin()) with check (public.is_admin());

create policy "announcements read participants" on public.announcements for select
  using (public.is_admin() or exists (
    select 1 from public.challenge_participants cp
    where cp.challenge_id = announcements.challenge_id and cp.user_id = auth.uid()));
create policy "announcements admin write" on public.announcements for all
  using (public.is_admin()) with check (public.is_admin());

create policy "winners read published" on public.winners for select
  using (public.is_admin() or exists (
    select 1 from public.challenges c where c.id = winners.challenge_id and c.status <> 'draft'));
create policy "winners admin write" on public.winners for all
  using (public.is_admin()) with check (public.is_admin());
