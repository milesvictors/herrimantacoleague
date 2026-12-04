-- Weekly recap + RSVP reminders: preferences, dedupe, and a cron secret check.
alter table public.profiles
  add column if not exists recap_opt_in boolean not null default true,
  add column if not exists reminder_opt_in boolean not null default true;

alter table public.rsvps add column if not exists reminded_at timestamptz;
alter table public.event_attendees add column if not exists reminded_at timestamptz;

-- One row per automatic send so a retry never double-emails everyone.
create table if not exists public.email_log (
  kind text not null,
  key text not null,
  sent_count int not null default 0,
  ran_at timestamptz not null default now(),
  primary key (kind, key)
);
alter table public.email_log enable row level security;
create policy "email_log admin read" on public.email_log for select using (public.is_admin());

-- Secret shared between pg_cron and the club-mailer function (kept in Vault).
create extension if not exists supabase_vault with schema vault;
select vault.create_secret(gen_random_uuid()::text, 'cron_secret', 'club-mailer cron auth')
 where not exists (select 1 from vault.secrets where name = 'cron_secret');

create or replace function public.cron_ok(s text)
returns boolean language sql stable security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'cron_secret' and decrypted_secret = s);
$$;
revoke execute on function public.cron_ok(text) from public, anon, authenticated;
grant execute on function public.cron_ok(text) to service_role;
