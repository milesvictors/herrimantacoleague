-- Group chat, meetup RSVPs, activity feed and all-time leaderboard.

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null default '',
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index on public.chat_messages (created_at desc);

-- author name is set server-side so it can't be spoofed
create or replace function public.set_chat_author() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select display_name into new.author_name from public.profiles where id = new.user_id;
  new.body := btrim(new.body);
  return new;
end $$;
create trigger chat_set_author before insert on public.chat_messages
  for each row execute function public.set_chat_author();

alter table public.chat_messages enable row level security;
create policy "chat read members" on public.chat_messages for select to authenticated using (true);
create policy "chat post own" on public.chat_messages for insert to authenticated with check (user_id = auth.uid());
create policy "chat delete own or admin" on public.chat_messages for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());
alter publication supabase_realtime add table public.chat_messages;

-- Meetup RSVPs
create table public.rsvps (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
alter table public.rsvps enable row level security;
create policy "rsvps read own or admin" on public.rsvps for select using (user_id = auth.uid() or public.is_admin());
create policy "rsvps add own" on public.rsvps for insert to authenticated with check (user_id = auth.uid());
create policy "rsvps remove own" on public.rsvps for delete to authenticated using (user_id = auth.uid());

create or replace function public.get_event_rsvps()
returns table (event_id uuid, user_id uuid, display_name text)
language sql stable security definer set search_path = public as $$
  select r.event_id, r.user_id, p.display_name
  from public.rsvps r join public.profiles p on p.id = r.user_id
  join public.events e on e.id = r.event_id
  where e.starts_at > now() - interval '1 day'
  order by r.created_at;
$$;

-- "Trail Log": latest loops across the league
create or replace function public.recent_activity(p_limit int default 12)
returns table (display_name text, loops numeric, logged_on date, note text,
               challenge_id uuid, challenge_title text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.display_name, l.loops, l.logged_on, l.note, c.id, c.title, l.created_at
  from public.loop_logs l
  join public.profiles p on p.id = l.user_id
  join public.challenges c on c.id = l.challenge_id
  where c.status <> 'draft'
  order by l.created_at desc
  limit least(greatest(p_limit, 1), 50);
$$;

-- League legends: all-time loops
create or replace function public.alltime_leaderboard(p_limit int default 5)
returns table (user_id uuid, display_name text, total_loops numeric, entries bigint)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, sum(l.loops), count(*)
  from public.loop_logs l
  join public.profiles p on p.id = l.user_id
  join public.challenges c on c.id = l.challenge_id and c.status <> 'draft'
  group by p.id, p.display_name
  order by 3 desc
  limit least(greatest(p_limit, 1), 50);
$$;

revoke execute on function public.get_event_rsvps() from public, anon;
revoke execute on function public.recent_activity(int) from public, anon;
revoke execute on function public.alltime_leaderboard(int) from public, anon;
grant execute on function public.get_event_rsvps() to authenticated;
grant execute on function public.recent_activity(int) to authenticated;
grant execute on function public.alltime_leaderboard(int) to authenticated;
