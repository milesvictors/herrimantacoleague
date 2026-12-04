-- Member profiles: photo, bio, pace, home trail, Strava link, directory opt-out.
alter table public.profiles
  add column if not exists bio text not null default '' check (char_length(bio) <= 500),
  add column if not exists pace text not null default '' check (char_length(pace) <= 40),
  add column if not exists home_trail text not null default '' check (char_length(home_trail) <= 80),
  add column if not exists strava_url text not null default '' check (char_length(strava_url) <= 200),
  add column if not exists avatar_url text not null default '',
  add column if not exists show_in_directory boolean not null default true;

-- Photos: public bucket, each member can only write inside their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

create policy "avatars insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars update own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Directory: members only, never exposes email.
create or replace function public.get_members()
returns table (id uuid, display_name text, bio text, pace text, home_trail text, strava_url text, avatar_url text, joined timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, p.bio, p.pace, p.home_trail, p.strava_url, p.avatar_url, p.created_at
  from public.profiles p
  where p.show_in_directory or p.id = auth.uid()
  order by lower(p.display_name);
$$;

-- Totals per challenge type for one member's public page.
create or replace function public.member_stats(p_user uuid)
returns table (metric text, total numeric, entries bigint, challenges bigint)
language sql stable security definer set search_path = public as $$
  select c.metric, coalesce(sum(l.loops), 0), count(l.id), count(distinct c.id)
  from public.challenge_participants cp
  join public.challenges c on c.id = cp.challenge_id and c.status <> 'draft'
  left join public.loop_logs l on l.challenge_id = c.id and l.user_id = cp.user_id
  where cp.user_id = p_user
    and exists (select 1 from public.profiles p where p.id = p_user and (p.show_in_directory or p.id = auth.uid()))
  group by c.metric;
$$;

revoke execute on function public.get_members() from public, anon;
revoke execute on function public.member_stats(uuid) from public, anon;
grant execute on function public.get_members() to authenticated;
grant execute on function public.member_stats(uuid) to authenticated;
