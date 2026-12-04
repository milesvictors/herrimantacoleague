-- Editable "Why we run" story and Still I Run partner note (Admin → Club).
alter table public.league_settings
  add column why_we_run text not null default '',
  add column partner_note text not null default '';
update public.league_settings set
  why_we_run = E'Running is how we show up for ourselves — and for each other.\n\nThis club is about more than miles and tacos. Running changes how we feel: it clears the head, steadies the mood, builds confidence, and gives us a reason to get out the door on the days we least want to. We believe in using running as a vehicle for better mental and emotional health, not just physical fitness.\n\nYou don''t need to be fast. You don''t need to have it all figured out. You just need to show up — we''ll run with you.',
  partner_note = 'The Herriman Taco League is a Still I Run chapter and is unofficially partnered with Still I Run. We''re a community first — everyone is welcome.'
where id = 1;
