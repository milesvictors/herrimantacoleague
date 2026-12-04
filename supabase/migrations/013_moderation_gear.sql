-- Moderation: admins can mute a member (no chat or posts); members cannot unmute themselves.
alter table public.profiles add column if not exists muted boolean not null default false;

create or replace function public.guard_terms_columns() returns trigger language plpgsql as $$
begin
  if current_setting('app.accepting', true) is distinct from '1' and not public.is_admin() then
    new.accepted_terms_version := old.accepted_terms_version;
    new.accepted_terms_at := old.accepted_terms_at;
    new.waiver_signed_name := old.waiver_signed_name;
    new.muted := old.muted;
  end if;
  return new;
end $$;

create or replace function public.i_am_muted() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select muted from public.profiles where id = auth.uid()), false);
$$;
revoke execute on function public.i_am_muted() from public, anon;
grant execute on function public.i_am_muted() to authenticated;

drop policy "chat post own" on public.chat_messages;
create policy "chat post own" on public.chat_messages for insert to authenticated
  with check (user_id = auth.uid() and not public.i_am_muted());
drop policy "posts insert own" on public.posts;
create policy "posts insert own" on public.posts for insert to authenticated
  with check (user_id = auth.uid() and not public.i_am_muted());

-- Gear / swag: a catalog where members reserve items (sizes + quantity) for a group order.
alter table public.league_settings add column if not exists gear_note text not null default
  'Reserve what you want and we will place one group order. Payment and pickup details are sent when it is ready.';

create table public.gear_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 600),
  price numeric(8,2) check (price is null or price >= 0),
  photo_url text not null default '',
  sizes text[] not null default '{}',
  available boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.gear_items enable row level security;
create policy "gear read" on public.gear_items for select to authenticated using (available or public.is_admin());
create policy "gear admin write" on public.gear_items for all to authenticated using (public.is_admin()) with check (public.is_admin());

create table public.gear_requests (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.gear_items(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  size text not null default '',
  qty int not null default 1 check (qty between 1 and 10),
  created_at timestamptz not null default now(),
  unique (item_id, user_id, size)
);
alter table public.gear_requests enable row level security;
create policy "gear req read own or admin" on public.gear_requests for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "gear req add own" on public.gear_requests for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.gear_items g where g.id = item_id and g.available));
create policy "gear req update own" on public.gear_requests for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "gear req delete own or admin" on public.gear_requests for delete to authenticated using (user_id = auth.uid() or public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gear-photos', 'gear-photos', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
create policy "gear photos admin select" on storage.objects for select to authenticated using (bucket_id = 'gear-photos' and public.is_admin());
create policy "gear photos admin insert" on storage.objects for insert to authenticated with check (bucket_id = 'gear-photos' and public.is_admin());
create policy "gear photos admin update" on storage.objects for update to authenticated using (bucket_id = 'gear-photos' and public.is_admin());
create policy "gear photos admin delete" on storage.objects for delete to authenticated using (bucket_id = 'gear-photos' and public.is_admin());
