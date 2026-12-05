-- Optional photo per event, used on the event page and in shared-link previews.
alter table public.events add column if not exists image_url text not null default '';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-photos', 'event-photos', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
create policy "event photos admin select" on storage.objects for select to authenticated using (bucket_id = 'event-photos' and public.is_admin());
create policy "event photos admin insert" on storage.objects for insert to authenticated with check (bucket_id = 'event-photos' and public.is_admin());
create policy "event photos admin update" on storage.objects for update to authenticated using (bucket_id = 'event-photos' and public.is_admin());
create policy "event photos admin delete" on storage.objects for delete to authenticated using (bucket_id = 'event-photos' and public.is_admin());
