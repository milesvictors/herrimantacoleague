-- Punch-card challenges: numbered slots, each punched by a run of at least that distance.
--   kind        standard | punchcard
--   slot_count  number of slots on the card (12 for the Twelve Days, 31 for a month, ...)
--   slot_mode   flexible = any slot can be punched on any date in the window
--               strict   = slot N must be run on start_date + (N - 1)
-- A punch is a normal loop_logs row with a slot number, so feed, kudos, stats and deletes keep working.

do $$ declare r record; begin
  for r in select conname from pg_constraint where conrelid = 'public.challenges'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%metric%' loop
    execute format('alter table public.challenges drop constraint %I', r.conname);
  end loop;
end $$;
alter table public.challenges add constraint challenges_metric_check check (metric in ('loops','vert','distance','distance_km'));

alter table public.challenges
  add column if not exists kind text not null default 'standard' check (kind in ('standard','punchcard')),
  add column if not exists slot_count int check (slot_count is null or slot_count between 2 and 62),
  add column if not exists slot_mode text not null default 'flexible' check (slot_mode in ('flexible','strict'));
alter table public.challenges add constraint punchcard_needs_slots
  check (kind <> 'punchcard' or (slot_count is not null and metric in ('distance','distance_km')));

alter table public.loop_logs add column if not exists slot int check (slot is null or slot between 1 and 62);
create unique index if not exists loop_logs_one_punch_per_slot on public.loop_logs (challenge_id, user_id, slot) where slot is not null;

create or replace function public.check_punch() returns trigger
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  select kind, slot_count, slot_mode, start_date, end_date into c from public.challenges where id = new.challenge_id;
  if c.kind = 'punchcard' then
    if new.slot is null or new.slot < 1 or new.slot > c.slot_count then
      raise exception 'Pick a day on the card to punch';
    end if;
    if new.loops < new.slot then
      raise exception 'Day % needs a run of at least % (you entered %)', new.slot, new.slot, new.loops;
    end if;
    if new.logged_on < c.start_date or new.logged_on > c.end_date then
      raise exception 'That date is outside the challenge';
    end if;
    if c.slot_mode = 'strict' and new.logged_on <> c.start_date + (new.slot - 1) then
      raise exception 'Strict card: day % has to be run on %', new.slot, to_char(c.start_date + (new.slot - 1), 'Mon FMDD');
    end if;
  else
    new.slot := null;
  end if;
  return new;
end $$;
drop trigger if exists loop_logs_check_punch on public.loop_logs;
create trigger loop_logs_check_punch before insert or update on public.loop_logs for each row execute function public.check_punch();

create or replace function public.get_punch_leaderboard(p_challenge uuid)
returns table (user_id uuid, display_name text, slots bigint, total_loops numeric, last_logged date)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, count(l.slot), coalesce(sum(l.loops), 0), max(l.logged_on)
  from public.challenge_participants cp
  join public.profiles p on p.id = cp.user_id
  left join public.loop_logs l on l.challenge_id = cp.challenge_id and l.user_id = cp.user_id
  where cp.challenge_id = p_challenge
    and exists (select 1 from public.challenges c where c.id = p_challenge and (c.status <> 'draft' or public.is_admin()))
  group by p.id, p.display_name
  order by 3 desc, 4 desc, 5 asc nulls last, 2;
$$;
revoke execute on function public.get_punch_leaderboard(uuid) from public, anon;
grant execute on function public.get_punch_leaderboard(uuid) to authenticated;
