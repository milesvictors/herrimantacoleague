-- Log of "announce by email" sends for challenges, events and meetups (admin only).
create table if not exists public.promo_sends (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('challenge','event','meetup')),
  item_id uuid not null,
  sent_by text not null default '',
  sent_count int not null default 0,
  extra_count int not null default 0,
  sent_at timestamptz not null default now()
);
create index if not exists promo_sends_item on public.promo_sends (kind, item_id, sent_at desc);
alter table public.promo_sends enable row level security;
create policy "promo sends admin read" on public.promo_sends for select to authenticated using (public.is_admin());
