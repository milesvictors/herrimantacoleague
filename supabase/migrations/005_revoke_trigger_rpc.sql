-- Trigger functions don't need to be callable through the API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_chat_author() from public, anon, authenticated;
