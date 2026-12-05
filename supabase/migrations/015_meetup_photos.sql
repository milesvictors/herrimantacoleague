-- Optional photo per meetup (uses the event-photos bucket from 014).
alter table public.meetups add column if not exists image_url text not null default '';
