-- Demo mode: a private room where server-side bots play alongside one visitor.
alter table public.events add column is_demo boolean not null default false;
alter table public.profiles add column is_bot boolean not null default false;

-- Same rules as lock_answer, but for a bot player. Service role only.
create function public.bot_lock_answer(p_game uuid, p_bot uuid, p_q int, p_choice int) returns void
language plpgsql security definer set search_path = public as $$
declare g games; side text; nq int; agreed boolean;
begin
  select * into g from games where id = p_game for update;
  if g.status <> 'live' then return; end if;
  if not exists (select 1 from profiles where id = p_bot and is_bot) then raise exception 'not a bot'; end if;
  if p_bot = g.a then side := 'a';
  elsif p_bot = g.b then side := 'b';
  else raise exception 'not in this game'; end if;
  nq := jsonb_array_length(g.spec -> 'questions');
  if p_q < 0 or p_q >= nq or p_choice < 0 or p_choice > 3 then raise exception 'bad answer'; end if;
  update games
    set answers = jsonb_set(answers, array[p_q::text],
      coalesce(answers -> p_q::text, '{}'::jsonb) || jsonb_build_object(side, p_choice))
    where id = p_game returning * into g;
  select bool_and((g.answers -> i::text ->> 'a') is not null
      and (g.b is null or (g.answers -> i::text ->> 'a') = (g.answers -> i::text ->> 'b')))
    into agreed from generate_series(0, nq - 1) i;
  if agreed then perform _finish(p_game); end if;
end $$;

revoke execute on function public.bot_lock_answer from public, anon, authenticated;
grant execute on function public.bot_lock_answer to service_role;
