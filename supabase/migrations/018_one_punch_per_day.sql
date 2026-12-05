-- Punch cards: optionally allow only one punch per calendar date per member (default on).
alter table public.challenges add column if not exists one_per_day boolean not null default true;

create or replace function public.check_punch() returns trigger
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  select kind, slot_count, slot_mode, start_date, end_date, one_per_day into c from public.challenges where id = new.challenge_id;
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
    if c.one_per_day then
      perform pg_advisory_xact_lock(hashtext(new.challenge_id::text || new.user_id::text || new.logged_on::text));
      if exists (select 1 from public.loop_logs l
                 where l.challenge_id = new.challenge_id and l.user_id = new.user_id and l.logged_on = new.logged_on
                   and l.slot is not null and l.id is distinct from new.id) then
        raise exception 'You already punched a day for % (one punch per calendar day)', to_char(new.logged_on, 'Mon FMDD');
      end if;
    end if;
  else
    new.slot := null;
  end if;
  return new;
end $$;
