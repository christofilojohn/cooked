-- Fix: a game ended as soon as one player had answered everything, because
-- comparing an answer with a missing one yields NULL and bool_and skips NULLs.
create function public._all_agreed(g public.games) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(bool_and(
    (g.answers -> i::text ->> 'a') is not null
    and (g.b is null or coalesce((g.answers -> i::text ->> 'a') = (g.answers -> i::text ->> 'b'), false))
  ), false)
  from generate_series(0, jsonb_array_length(g.spec -> 'questions') - 1) i;
$$;

create or replace function public.lock_answer(p_game uuid, p_q int, p_choice int) returns void
language plpgsql security definer set search_path = public as $$
declare g games; side text; nq int;
begin
  select * into g from games where id = p_game for update;
  if g.status <> 'live' then return; end if;
  if auth.uid() = g.a then side := 'a';
  elsif auth.uid() = g.b then side := 'b';
  else raise exception 'not your game'; end if;
  nq := jsonb_array_length(g.spec -> 'questions');
  if p_q < 0 or p_q >= nq or p_choice < 0 or p_choice > 3 then raise exception 'bad answer'; end if;
  update games
    set answers = jsonb_set(answers, array[p_q::text],
      coalesce(answers -> p_q::text, '{}'::jsonb) || jsonb_build_object(side, p_choice))
    where id = p_game returning * into g;
  if _all_agreed(g) then perform _finish(p_game); end if;
end $$;

create or replace function public.bot_lock_answer(p_game uuid, p_bot uuid, p_q int, p_choice int) returns void
language plpgsql security definer set search_path = public as $$
declare g games; side text; nq int;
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
  if _all_agreed(g) then perform _finish(p_game); end if;
end $$;

revoke execute on function public._all_agreed from public, anon, authenticated;
