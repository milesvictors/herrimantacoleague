-- League-wide news, meetups/group runs, invites and public league stats.

-- News: announcements with no challenge are league-wide (shown publicly on the homepage).
alter table public.announcements alter column challenge_id drop not null;
drop policy if exists "announcements read participants" on public.announcements;
create policy "announcements read" on public.announcements for select
  using (challenge_id is null or public.is_admin() or exists (
    select 1 from public.challenge_participants cp
    where cp.challenge_id = announcements.challenge_id and cp.user_id = auth.uid()));

-- Meetups / group runs
create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  starts_at timestamptz not null,
  location text not null default '',
  map_url text not null default '',
  challenge_id uuid references public.challenges(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.events enable row level security;
create policy "events read all" on public.events for select using (true);
create policy "events admin write" on public.events for all
  using (public.is_admin()) with check (public.is_admin());

-- Invites (who we've emailed)
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  message text not null default '',
  invited_at timestamptz not null default now()
);
alter table public.invites enable row level security;
create policy "invites admin all" on public.invites for all
  using (public.is_admin()) with check (public.is_admin());

-- Anonymous-safe numbers for the landing page
create or replace function public.league_stats()
returns table (members bigint, total_loops numeric, challenges bigint)
language sql stable security definer set search_path = public as $$
  select (select count(*) from public.profiles),
         (select coalesce(sum(loops), 0) from public.loop_logs),
         (select count(*) from public.challenges where status <> 'draft');
$$;
grant execute on function public.league_stats() to anon, authenticated;

-- Club info (single row): tagline, about blurb, links (Strava club, Instagram, ...)
create table public.league_settings (
  id int primary key default 1 check (id = 1),
  tagline text not null default '',
  about text not null default '',
  links jsonb not null default '[]'::jsonb
);
insert into public.league_settings (id, tagline, about) values (1,
  'Run the loops. Earn the tacos.',
  E'The Herriman Taco League is a trail running crew with a taco problem.\n\nWe run loops, chase silly challenges, meet up for group runs, and eat well afterwards. All paces and abilities welcome — if you can laugh at mile 12, you belong.')
on conflict do nothing;
alter table public.league_settings enable row level security;
create policy "settings read all" on public.league_settings for select using (true);
create policy "settings admin write" on public.league_settings for all
  using (public.is_admin()) with check (public.is_admin());
