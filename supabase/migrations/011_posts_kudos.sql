-- Trail Log: photo/text posts + kudos on posts and logged runs.
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 600),
  photo_url text not null default '',
  created_at timestamptz not null default now(),
  check (body <> '' or photo_url <> ''),
  check (photo_url = '' or photo_url like ('%/post-photos/' || user_id::text || '/%'))
);
create index posts_created_idx on public.posts (created_at desc);
alter table public.posts enable row level security;
create policy "posts read members" on public.posts for select to authenticated using (true);
create policy "posts insert own" on public.posts for insert to authenticated with check (user_id = auth.uid());
create policy "posts delete own or admin" on public.posts for delete to authenticated using (user_id = auth.uid() or public.is_admin());

create table public.kudos (
  target_type text not null check (target_type in ('post','log')),
  target_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (target_type, target_id, user_id)
);
alter table public.kudos enable row level security;
create policy "kudos read members" on public.kudos for select to authenticated using (true);
create policy "kudos add own" on public.kudos for insert to authenticated with check (user_id = auth.uid());
create policy "kudos remove own" on public.kudos for delete to authenticated using (user_id = auth.uid());

create function public.drop_kudos() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.kudos where target_id = old.id and target_type = tg_argv[0];
  return old;
end $$;
revoke execute on function public.drop_kudos() from public, anon, authenticated;
create trigger posts_drop_kudos after delete on public.posts for each row execute function public.drop_kudos('post');
create trigger logs_drop_kudos after delete on public.loop_logs for each row execute function public.drop_kudos('log');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-photos', 'post-photos', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
create policy "post photos select own" on storage.objects for select to authenticated
  using (bucket_id = 'post-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "post photos insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'post-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "post photos update own" on storage.objects for update to authenticated
  using (bucket_id = 'post-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "post photos delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'post-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- One feed: posts + logged runs, newest first, with kudos counts. Page with p_before.
create function public.get_feed(p_limit int default 20, p_before timestamptz default null)
returns table (kind text, id uuid, user_id uuid, display_name text, avatar_url text, created_at timestamptz,
               body text, photo_url text, amount numeric, metric text, logged_on date,
               challenge_id uuid, challenge_title text, strava_url text, kudos bigint, i_kudoed boolean)
language sql stable security definer set search_path = public as $$
  select * from (
    select 'post'::text as kind, p.id, p.user_id, pr.display_name, pr.avatar_url, p.created_at,
           p.body, p.photo_url, null::numeric as amount, null::text as metric, null::date as logged_on,
           null::uuid as challenge_id, null::text as challenge_title, ''::text as strava_url,
           (select count(*) from public.kudos k where k.target_type = 'post' and k.target_id = p.id) as kudos,
           exists (select 1 from public.kudos k where k.target_type = 'post' and k.target_id = p.id and k.user_id = auth.uid()) as i_kudoed
    from public.posts p join public.profiles pr on pr.id = p.user_id
    union all
    select 'log', l.id, l.user_id, pr.display_name, pr.avatar_url, l.created_at,
           l.note, '', l.loops, c.metric, l.logged_on, c.id, c.title, l.strava_url,
           (select count(*) from public.kudos k where k.target_type = 'log' and k.target_id = l.id),
           exists (select 1 from public.kudos k where k.target_type = 'log' and k.target_id = l.id and k.user_id = auth.uid())
    from public.loop_logs l
    join public.profiles pr on pr.id = l.user_id
    join public.challenges c on c.id = l.challenge_id
    where c.status <> 'draft'
  ) f
  where p_before is null or f.created_at < p_before
  order by f.created_at desc
  limit least(greatest(p_limit, 1), 50);
$$;
revoke execute on function public.get_feed(int, timestamptz) from public, anon;
grant execute on function public.get_feed(int, timestamptz) to authenticated;
