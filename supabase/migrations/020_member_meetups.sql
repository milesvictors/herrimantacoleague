-- Members can post their own group runs (meetups). On by default; admins can switch it off
-- for everyone (league_settings.member_meetups) or for one person (profiles.can_host).
alter table public.league_settings add column if not exists member_meetups boolean not null default true;
alter table public.profiles add column if not exists can_host boolean not null default true;
alter table public.meetups
  add column if not exists created_by uuid references public.profiles(id) on delete cascade default auth.uid(),
  add column if not exists host_name text not null default '';

-- Members cannot flip their own privileges.
create or replace function public.guard_terms_columns() returns trigger language plpgsql as $$
begin
  if current_setting('app.accepting', true) is distinct from '1' and not public.is_admin() then
    new.accepted_terms_version := old.accepted_terms_version;
    new.accepted_terms_at := old.accepted_terms_at;
    new.waiver_signed_name := old.waiver_signed_name;
    new.muted := old.muted;
    new.can_host := old.can_host;
  end if;
  return new;
end $$;

create or replace function public.can_host_meetups() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select s.member_meetups from public.league_settings s where s.id = 1), true)
     and coalesce((select p.can_host and not p.muted from public.profiles p where p.id = auth.uid()), false);
$$;
revoke execute on function public.can_host_meetups() from public, anon;
grant execute on function public.can_host_meetups() to authenticated;

drop policy if exists "meetups member insert" on public.meetups;
drop policy if exists "meetups member update" on public.meetups;
drop policy if exists "meetups member delete" on public.meetups;
create policy "meetups member insert" on public.meetups for insert to authenticated
  with check (created_by = auth.uid() and public.can_host_meetups());
create policy "meetups member update" on public.meetups for update to authenticated
  using (created_by = auth.uid() and public.can_host_meetups())
  with check (created_by = auth.uid() and public.can_host_meetups());
create policy "meetups member delete" on public.meetups for delete to authenticated
  using (created_by = auth.uid() and public.can_host_meetups());

-- Limits and housekeeping for non-admin hosts.
create or replace function public.meetup_member_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    select coalesce(display_name, '') into new.host_name from public.profiles where id = auth.uid();
    if (select count(*) from public.meetups where created_by = auth.uid() and created_at > now() - interval '24 hours') >= 5 then
      raise exception 'You can post up to 5 group runs per day. Try again tomorrow.';
    end if;
  else
    new.created_by := old.created_by; new.host_name := old.host_name;
  end if;
  new.image_url := case when tg_op = 'UPDATE' then old.image_url else '' end;
  if char_length(new.title) > 80 or char_length(new.description) > 1000 or char_length(new.location) > 120 then
    raise exception 'Title, details or location is too long.';
  end if;
  if new.starts_at < now() - interval '1 day' and tg_op = 'INSERT' then
    raise exception 'Pick a date in the future.';
  end if;
  return new;
end $$;
drop trigger if exists meetups_member_guard on public.meetups;
create trigger meetups_member_guard before insert or update on public.meetups
  for each row execute function public.meetup_member_guard();
