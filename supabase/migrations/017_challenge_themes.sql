-- Visual theme per challenge (holidays, seasons, vibes). The look is defined in js/lib.js THEMES.
alter table public.challenges add column if not exists theme text not null default 'taco' check (char_length(theme) between 1 and 30);
