-- Code of conduct + waiver: editable text, versioned, recorded per member.
alter table public.league_settings
  add column if not exists code_of_conduct text not null default '',
  add column if not exists waiver text not null default '',
  add column if not exists terms_version int not null default 1;

alter table public.profiles
  add column if not exists accepted_terms_version int not null default 0,
  add column if not exists accepted_terms_at timestamptz,
  add column if not exists waiver_signed_name text not null default '';

create table public.terms_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  version int not null,
  signed_name text not null,
  code_of_conduct text not null,
  waiver text not null,
  accepted_at timestamptz not null default now(),
  unique (user_id, version)
);
alter table public.terms_acceptances enable row level security;
create policy "terms own or admin read" on public.terms_acceptances for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Members cannot flip their own acceptance columns; only accept_terms() can.
create function public.guard_terms_columns() returns trigger language plpgsql as $$
begin
  if current_setting('app.accepting', true) is distinct from '1' and not public.is_admin() then
    new.accepted_terms_version := old.accepted_terms_version;
    new.accepted_terms_at := old.accepted_terms_at;
    new.waiver_signed_name := old.waiver_signed_name;
  end if;
  return new;
end $$;
create trigger profiles_guard_terms before update on public.profiles
  for each row execute function public.guard_terms_columns();

create function public.accept_terms(p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.league_settings;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if char_length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Please type your full name'; end if;
  select * into s from public.league_settings where id = 1;
  perform set_config('app.accepting', '1', true);
  insert into public.terms_acceptances (user_id, version, signed_name, code_of_conduct, waiver)
    values (auth.uid(), s.terms_version, trim(p_name), s.code_of_conduct, s.waiver)
    on conflict (user_id, version) do nothing;
  update public.profiles set accepted_terms_version = s.terms_version, accepted_terms_at = now(), waiver_signed_name = trim(p_name)
    where id = auth.uid();
end $$;
revoke execute on function public.accept_terms(text) from public, anon;
grant execute on function public.accept_terms(text) to authenticated;

update public.league_settings set
 code_of_conduct = $coc$## Our promise
The Herriman Taco League is a place where every runner belongs, at any pace, any age, any background and any experience. We run, laugh, eat tacos, and look out for each other.

## Be good to people
- Treat everyone with kindness and respect, on the trail, at meetups, online and in chat.
- No harassment, bullying, discrimination, or unwelcome comments or contact of any kind.
- Back-of-the-pack runners are as welcome as front-of-the-pack runners. Nobody gets left behind on a group run.
- Keep chat and photos friendly. Ask before posting a photo of someone else.

## Be safe
- You are responsible for your own safety and for knowing your limits. Carry water, wear what the weather calls for, and tell someone where you're going.
- Respect trail closures, wildlife, other trail users and private property. Yield to uphill runners, bikers and horses as trail etiquette requires.
- Look out for one another. If someone looks hurt or lost, stop and help.

## Be honest
- Self-reported challenge results run on the honor system. Log only what you actually ran, and have fun with it.

## Take care of the trails
- Pack it in, pack it out. Stay on the trail. Leave it better than you found it.

## If something's not right
Talk to Miles or any club organizer. Concerns are taken seriously and handled privately. Anyone who makes the club unsafe or unwelcome for others may be removed from events, chat, or the club.$coc$,
 waiver = $w$## Participation waiver and release
**Please read this carefully. It is a template and should be reviewed by the club's organizers (and your Still I Run chapter, if it requires its own waiver) before it is relied upon.**

By joining the Herriman Taco League and taking part in its runs, challenges, events and activities, I agree to the following:

## Assumption of risk
I understand that trail running, hiking and related activities involve inherent risks, including falls, sprains, fractures, heat and cold illness, dehydration, wildlife, uneven terrain, weather, traffic, getting lost, and in rare cases serious injury or death. I choose to take part voluntarily and accept these risks.

## My health
I am physically able to take part. I will not run beyond my abilities, and I will stop if I feel unwell. I am responsible for my own medical needs, food, water and gear.

## Release
To the fullest extent allowed by law, I release and hold harmless the Herriman Taco League, its organizers, volunteers and any partner or host organizations from claims arising from my participation, including those caused by ordinary negligence.

## Group runs are not supervised
Meetups and group runs are informal gatherings of friends. They are not coached or supervised, and nobody is acting as a guide or medical provider.

## Photos
Photos and videos may be taken at club activities and shared on the club's website and social media. I'll tell an organizer if I'd prefer not to be featured.

## My information
The club stores the information I provide (name, email and profile details) to run the club, and emails me about club activities. I can change my email settings or ask to be removed at any time.

By typing my name and accepting, I confirm that I have read and understand this waiver and agree to the Code of Conduct.$w$
 where id = 1;
