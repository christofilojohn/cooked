-- Cooked: schema, RLS, realtime and matching.
create extension if not exists vector with schema extensions;

-- ---------- tables ----------
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null,
  role text not null default 'seeker' check (role in ('seeker', 'researcher', 'hiring')),
  headline text,
  roast text,
  tags text[] not null default '{}',
  looking_for text,
  embedding extensions.vector(384),
  created_at timestamptz not null default now()
);

-- Raw inputs and contact details: owner-only, contact is released to matches via my_matches().
create table public.profile_private (
  id uuid primary key references public.profiles on delete cascade,
  raw_text text,
  portfolio_url text,
  contact text,
  enrichment jsonb
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  host uuid not null references auth.users,
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'reveal')),
  round int not null default 0,
  created_at timestamptz not null default now()
);

create table public.participants (
  event_id uuid not null references public.events on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create table public.games (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events on delete cascade,
  round int not null,
  a uuid not null references public.profiles,
  b uuid references public.profiles, -- null = odd one out plays the house
  spec jsonb,
  answers jsonb not null default '{}',
  solution jsonb, -- copied from game_secrets when the game ends
  score int,
  status text not null default 'pending' check (status in ('pending', 'live', 'done')),
  ends_at timestamptz,
  moment_a text,
  moment_b text,
  created_at timestamptz not null default now()
);
create index on public.games (event_id, round);

-- No policies: only the service role and security definer functions can read answers.
create table public.game_secrets (
  game_id uuid primary key references public.games on delete cascade,
  solution int[] not null
);

create table public.messages (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games on delete cascade,
  sender uuid not null references public.profiles,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index on public.messages (game_id, id);

create table public.votes (
  game_id uuid not null references public.games on delete cascade,
  voter uuid not null references public.profiles,
  target uuid not null references public.profiles,
  would_work boolean not null,
  kudos text not null,
  primary key (game_id, voter)
);

create table public.matches (
  event_id uuid not null references public.events on delete cascade,
  user_id uuid not null references public.profiles,
  match_id uuid not null references public.profiles,
  kind text not null check (kind in ('mutual', 'wildcard')),
  reason text not null,
  primary key (event_id, user_id, match_id)
);

create table public.seen_cards (
  event_id uuid not null references public.events on delete cascade,
  user_id uuid not null references public.profiles,
  summary text,
  kudos jsonb not null default '{}',
  moments text[] not null default '{}',
  primary key (event_id, user_id)
);

create table public.awards (
  event_id uuid not null references public.events on delete cascade,
  title text not null,
  user_id uuid not null references public.profiles,
  detail text,
  primary key (event_id, title)
);

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.profile_private enable row level security;
alter table public.events enable row level security;
alter table public.participants enable row level security;
alter table public.games enable row level security;
alter table public.game_secrets enable row level security;
alter table public.messages enable row level security;
alter table public.votes enable row level security;
alter table public.matches enable row level security;
alter table public.seen_cards enable row level security;
alter table public.awards enable row level security;

create function public.is_host(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from events where id = p_event and host = auth.uid());
$$;

create policy "public cards" on public.profiles for select to authenticated using (true);
create policy "own private" on public.profile_private for select to authenticated using (id = auth.uid());
create policy "events visible" on public.events for select to authenticated using (true);
create policy "participants visible" on public.participants for select to authenticated using (true);
create policy "own games" on public.games for select to authenticated
  using (a = auth.uid() or b = auth.uid() or public.is_host(event_id));
create policy "game chat read" on public.messages for select to authenticated
  using (exists (select 1 from public.games g where g.id = game_id and auth.uid() in (g.a, g.b)));
create policy "game chat write" on public.messages for insert to authenticated
  with check (sender = auth.uid() and exists (
    select 1 from public.games g where g.id = game_id and g.status = 'live' and auth.uid() in (g.a, g.b)));
-- Votes are only ever visible to the voter: a skip is never shown to anyone.
create policy "own votes" on public.votes for select to authenticated using (voter = auth.uid());
create policy "own matches" on public.matches for select to authenticated
  using (user_id = auth.uid() or (kind = 'mutual' and public.is_host(event_id)));
create policy "seen cards visible" on public.seen_cards for select to authenticated using (true);
create policy "awards visible" on public.awards for select to authenticated using (true);

revoke all on all tables in schema public from anon;
grant select on public.profiles, public.profile_private, public.events, public.participants, public.games,
  public.messages, public.votes, public.matches, public.seen_cards, public.awards to authenticated;
grant insert (game_id, sender, body) on public.messages to authenticated;

alter publication supabase_realtime add table public.events, public.participants, public.games,
  public.messages, public.awards, public.profiles, public.seen_cards;

-- ---------- event lifecycle ----------
create function public.create_event(p_name text) returns public.events
language plpgsql security definer set search_path = public as $$
declare v_code text; v_event events;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  loop
    select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ', (floor(random() * 23) + 1)::int, 1), '')
      into v_code from generate_series(1, 4);
    exit when not exists (select 1 from events where code = v_code);
  end loop;
  insert into events (code, name, host) values (v_code, coalesce(nullif(trim(p_name), ''), 'Cooked'), auth.uid())
    returning * into v_event;
  return v_event;
end $$;

create function public.join_event(p_code text) returns public.events
language plpgsql security definer set search_path = public as $$
declare v_event events;
begin
  select * into v_event from events where code = upper(trim(p_code));
  if v_event.id is null then raise exception 'no event with that code'; end if;
  if not exists (select 1 from profiles where id = auth.uid()) then raise exception 'create your card first'; end if;
  insert into participants (event_id, user_id) values (v_event.id, auth.uid()) on conflict do nothing;
  return v_event;
end $$;

-- Pair everyone for the next round. Never repeats a pairing if avoidable;
-- odd rounds pair similar profiles, even rounds pair complementary ones.
create function public.pair_round(p_event uuid) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare v_event events; v_round int; pool uuid[]; u uuid; v uuid;
begin
  select * into v_event from events where id = p_event for update;
  if v_event.host is distinct from auth.uid() then raise exception 'only the host can start a round'; end if;
  if v_event.status = 'reveal' then raise exception 'event is over'; end if;
  update games set status = 'done' where event_id = p_event and status <> 'done';
  v_round := v_event.round + 1;
  select array_agg(user_id order by random()) into pool from participants where event_id = p_event;
  while coalesce(array_length(pool, 1), 0) >= 2 loop
    u := pool[1];
    pool := pool[2:];
    select x into v
    from unnest(pool) x
    join profiles px on px.id = x
    join profiles pu on pu.id = u
    order by
      exists (select 1 from games g where g.event_id = p_event
              and ((g.a = u and g.b = x) or (g.a = x and g.b = u))),
      case when v_round % 2 = 1 then (px.embedding <=> pu.embedding)
           else -(px.embedding <=> pu.embedding) end nulls last,
      random()
    limit 1;
    pool := array_remove(pool, v);
    insert into games (event_id, round, a, b) values (p_event, v_round, u, v);
  end loop;
  if coalesce(array_length(pool, 1), 0) = 1 then
    insert into games (event_id, round, a, b) values (p_event, v_round, pool[1], null);
  end if;
  update events set status = 'playing', round = v_round where id = p_event;
  return v_round;
end $$;

-- ---------- gameplay ----------
create function public._finish(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g games; sol int[]; v_score int := 0; i int;
begin
  select * into g from games where id = p_game for update;
  if g.status = 'done' then return; end if;
  select solution into sol from game_secrets where game_id = p_game;
  for i in 0 .. coalesce(array_length(sol, 1), 0) - 1 loop
    if (g.answers -> i::text ->> 'a')::int = sol[i + 1]
       and (g.b is null or (g.answers -> i::text ->> 'b')::int = sol[i + 1]) then
      v_score := v_score + 1;
    end if;
  end loop;
  update games set status = 'done', score = v_score, solution = to_jsonb(sol) where id = p_game;
end $$;

create function public.lock_answer(p_game uuid, p_q int, p_choice int) returns void
language plpgsql security definer set search_path = public as $$
declare g games; side text; nq int; agreed boolean;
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
  select bool_and((g.answers -> i::text ->> 'a') is not null
      and (g.b is null or (g.answers -> i::text ->> 'a') = (g.answers -> i::text ->> 'b')))
    into agreed from generate_series(0, nq - 1) i;
  if agreed then perform _finish(p_game); end if;
end $$;

create function public.finish_game(p_game uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g games;
begin
  select * into g from games where id = p_game;
  if auth.uid() not in (g.a, g.b) and not is_host(g.event_id) then raise exception 'not your game'; end if;
  if g.status = 'live' and (now() >= g.ends_at - interval '1 second' or is_host(g.event_id)) then
    perform _finish(p_game);
  end if;
end $$;

create function public.cast_vote(p_game uuid, p_would_work boolean, p_kudos text) returns void
language plpgsql security definer set search_path = public as $$
declare g games; v_target uuid;
begin
  select * into g from games where id = p_game;
  if auth.uid() = g.a then v_target := g.b;
  elsif auth.uid() = g.b then v_target := g.a;
  else raise exception 'not your game'; end if;
  if v_target is null then return; end if;
  if g.status <> 'done' then raise exception 'finish the game first'; end if;
  insert into votes (game_id, voter, target, would_work, kudos)
    values (p_game, auth.uid(), v_target, p_would_work, left(p_kudos, 40))
    on conflict (game_id, voter) do update set would_work = excluded.would_work, kudos = excluded.kudos;
end $$;

-- ---------- the reveal ----------
create function public._shared_tags(x uuid, y uuid) returns text
language sql stable set search_path = public as $$
  select string_agg(t, ', ') from (
    select unnest(tags) t from profiles where id = x
    intersect select unnest(tags) from profiles where id = y limit 3) s;
$$;

create function public.compute_reveal(p_event uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare r record; v_pick uuid; v_shared text;
begin
  update games set status = 'done' where event_id = p_event and status <> 'done';
  delete from matches where event_id = p_event;
  delete from awards where event_id = p_event;
  delete from seen_cards where event_id = p_event;

  -- 1. Mutual opt-ins: both players said "I'd work with them".
  for r in
    select va.voter u, va.target m, va.kudos i_said, vb.kudos they_said, g.spec ->> 'title' title
    from votes va
    join votes vb on vb.game_id = va.game_id and vb.voter = va.target
    join games g on g.id = va.game_id
    where g.event_id = p_event and va.would_work and vb.would_work
  loop
    v_shared := _shared_tags(r.u, r.m);
    insert into matches (event_id, user_id, match_id, kind, reason) values (p_event, r.u, r.m, 'mutual',
      format('Mutual yes after "%s". They tagged you "%s"; you tagged them "%s".%s',
        coalesce(r.title, 'your game'), r.they_said, r.i_said,
        coalesce(' Shared ground: ' || v_shared || '.', '')))
    on conflict do nothing;
  end loop;

  -- 2. Nobody gets zero: anyone without a match gets the closest profile
  --    where neither side said no. Skips are never revealed by this.
  for r in
    select p.user_id u from participants p
    where p.event_id = p_event
      and not exists (select 1 from matches m where m.event_id = p_event and m.user_id = p.user_id)
  loop
    select c.user_id into v_pick
    from participants c
    join profiles pc on pc.id = c.user_id
    join profiles pu on pu.id = r.u
    where c.event_id = p_event and c.user_id <> r.u
      and not exists (
        select 1 from votes v join games g on g.id = v.game_id
        where g.event_id = p_event and not v.would_work
          and ((v.voter = r.u and v.target = c.user_id) or (v.voter = c.user_id and v.target = r.u)))
    order by (pc.embedding <=> pu.embedding) nulls last, random()
    limit 1;
    if v_pick is not null then
      v_shared := _shared_tags(r.u, v_pick);
      insert into matches (event_id, user_id, match_id, kind, reason) values
        (p_event, r.u, v_pick, 'wildcard', 'The algorithm''s pick: ' ||
          coalesce('you overlap on ' || v_shared || '.', 'your profiles are suspiciously compatible.')),
        (p_event, v_pick, r.u, 'wildcard', 'The algorithm''s pick: ' ||
          coalesce('you overlap on ' || v_shared || '.', 'your profiles are suspiciously compatible.'))
      on conflict do nothing;
    end if;
  end loop;

  -- 3. Seen cards: what partners noticed, never who skipped.
  insert into seen_cards (event_id, user_id, kudos, moments)
  select p_event, p.user_id,
    coalesce((select jsonb_object_agg(k, n) from (
      select v.kudos k, count(*) n from votes v join games g on g.id = v.game_id
      where g.event_id = p_event and v.target = p.user_id group by v.kudos) s), '{}'::jsonb),
    coalesce((select array_agg(m) from (
      select case when g.a = p.user_id then g.moment_a else g.moment_b end m
      from games g where g.event_id = p_event and p.user_id in (g.a, g.b)) s where m is not null), '{}')
  from participants p where p.event_id = p_event;

  -- 4. Joke awards, positives only.
  insert into awards (event_id, title, user_id, detail)
  select p_event, 'Most Wanted', v.target, count(*) || case when count(*) = 1 then ' person' else ' people' end || ' would work with them'
  from votes v join games g on g.id = v.game_id
  where g.event_id = p_event and v.would_work
  group by v.target order by count(*) desc, random() limit 1
  on conflict do nothing;

  insert into awards (event_id, title, user_id, detail)
  select p_event, 'Least Cooked', u, sum(score) || ' puzzle points'
  from (select a u, score from games where event_id = p_event
        union all select b, score from games where event_id = p_event and b is not null) s
  where score is not null group by u order by sum(score) desc, random() limit 1
  on conflict do nothing;

  insert into awards (event_id, title, user_id, detail)
  select distinct on (v.kudos) p_event,
    case v.kudos
      when 'cracked it' then 'Chief Cracking Officer'
      when 'calm under chaos' then 'Most Likely to Survive the Layoffs'
      when 'asked the right question' then 'Best Question Asked All Day'
      when 'made it fun' then 'Head of the Vibes Department'
      when 'big brain' then 'Suspiciously Employable'
      when 'great explainer' then 'Could Explain Kubernetes to a Recruiter'
      else 'Honourable Mention: ' || v.kudos end,
    v.target, count(*) || ' x "' || v.kudos || '"'
  from votes v join games g on g.id = v.game_id
  where g.event_id = p_event
  group by v.kudos, v.target
  order by v.kudos, count(*) desc, random()
  on conflict do nothing;

  update events set status = 'reveal' where id = p_event;
end $$;

-- My matches with their card and, only now, how to reach them.
create function public.my_matches(p_event uuid)
returns table (match_id uuid, kind text, reason text, name text, headline text, roast text, tags text[], contact text)
language sql stable security definer set search_path = public as $$
  select m.match_id, m.kind, m.reason, p.name, p.headline, p.roast, p.tags, pp.contact
  from matches m
  join profiles p on p.id = m.match_id
  left join profile_private pp on pp.id = m.match_id
  where m.event_id = p_event and m.user_id = auth.uid()
  order by m.kind, p.name;
$$;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.is_host, public.create_event, public.join_event, public.pair_round,
  public.lock_answer, public.finish_game, public.cast_vote, public.my_matches to authenticated;
grant execute on all functions in schema public to service_role;
