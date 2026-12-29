-- A jam is a handful of phones in one circle. Nobody signs in: the six-letter
-- jam code lets you read a jam, and a random token kept on your own phone lets
-- you act as yourself. The tables live in a private schema the Data API does
-- not serve, so the functions below are the only way in or out.
create schema private;

create table private.jams (
  code       text primary key,
  leader     bigint,
  tune       jsonb  not null,
  key        text   not null check (key in ('G','A','Bb','B','C','D','E','F')),
  bpm        int    not null check (bpm between 60 and 280),
  start_ms   bigint,
  last_ms    bigint,
  created_at timestamptz not null default now()
);

create table private.players (
  id         bigint generated always as identity primary key,
  code       text   not null references private.jams on delete cascade,
  token      uuid   not null default gen_random_uuid(),
  seat       int    not null,
  name       text   not null check (length(name) between 1 and 16),
  instrument text   not null check (instrument in ('banjo','guitar','mandolin','fiddle','bass','dobro')),
  bot        boolean not null default false,
  joined_ms  bigint not null,
  left_ms    bigint,
  unique (code, seat)
);

create table private.passes (
  id        bigint generated always as identity primary key,
  code      text   not null references private.jams on delete cascade,
  player_id bigint not null references private.players on delete cascade,
  at_ms     bigint not null
);
create index passes_code_idx on private.passes (code);

alter table private.jams    enable row level security;
alter table private.players enable row level security;
alter table private.passes  enable row level security;

-- The one clock everybody follows.
create function public.now_ms() returns bigint
language sql volatile set search_path = '' as
$$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;

create function private.me(p_code text, p_token uuid) returns private.players
language plpgsql stable set search_path = '' as $$
declare r private.players;
begin
  select * into r from private.players
   where code = upper(p_code) and token = p_token and left_ms is null;
  if r.id is null then raise exception 'not_in_jam' using errcode = 'P0001'; end if;
  return r;
end $$;

create function private.lead(p_code text, p_token uuid) returns private.players
language plpgsql stable set search_path = '' as $$
declare r private.players := private.me(p_code, p_token);
begin
  if not exists (select 1 from private.jams where code = r.code and leader = r.id) then
    raise exception 'not_leader' using errcode = 'P0001';
  end if;
  return r;
end $$;

-- A tune is a name and up to four parts of Nashville numbers, checked here
-- because every other phone in the circle is going to draw it.
create function private.check_tune(t jsonb) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(t) is distinct from 'object'
     or length(coalesce(t->>'name', '')) not between 1 and 48
     or coalesce(t->>'chart', '') !~ '^[1-7b#m_ |]+$'
     or length(t->>'chart') > 400
     or length(t::text) > 700 then
    raise exception 'bad_tune' using errcode = 'P0001';
  end if;
end $$;

create function private.seat_player(p_code text, p_name text, p_instrument text, p_bot boolean)
returns private.players language plpgsql set search_path = '' as $$
declare r private.players; n int; s int;
begin
  perform 1 from private.jams where code = p_code for update;
  if not found then raise exception 'no_jam' using errcode = 'P0001'; end if;
  select count(*) filter (where left_ms is null), coalesce(max(seat), 0) + 1
    into n, s from private.players where code = p_code;
  if n >= 12 or s > 60 then raise exception 'jam_full' using errcode = 'P0001'; end if;
  insert into private.players (code, seat, name, instrument, bot, joined_ms)
  values (p_code, s, coalesce(nullif(left(btrim(p_name), 16), ''), 'Picker'), p_instrument, p_bot, public.now_ms())
  returning * into r;
  return r;
end $$;

create function public.create_jam(p_tune jsonb, p_key text, p_bpm int, p_name text, p_instrument text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c text; r private.players; abc constant text := 'ABCDEFGHJKMNPQRSTVWXYZ';
begin
  perform private.check_tune(p_tune);
  delete from private.jams where created_at < now() - interval '12 hours';
  if (select count(*) from private.jams where created_at > now() - interval '1 hour') >= 400 then
    raise exception 'busy' using errcode = 'P0001';
  end if;
  loop
    select string_agg(substr(abc, 1 + (get_byte(b, i) % length(abc)), 1), '') into c
      from (select uuid_send(gen_random_uuid()) b) x, unnest(array[0,1,2,3,4,5]) i;
    exit when not exists (select 1 from private.jams where code = c);
  end loop;
  insert into private.jams (code, tune, key, bpm) values (c, p_tune, p_key, p_bpm);
  r := private.seat_player(c, p_name, p_instrument, false);
  update private.jams set leader = r.id where code = c;
  return jsonb_build_object('code', c, 'id', r.id, 'token', r.token);
end $$;

create function public.join_jam(p_code text, p_name text, p_instrument text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r private.players := private.seat_player(upper(p_code), p_name, p_instrument, false);
begin
  return jsonb_build_object('code', r.code, 'id', r.id, 'token', r.token);
end $$;

create function public.add_bot(p_code text, p_token uuid, p_name text, p_instrument text)
returns void language plpgsql security definer set search_path = '' as $$
declare r private.players := private.lead(p_code, p_token);
begin perform private.seat_player(r.code, p_name, p_instrument, true); end $$;

-- Tokens never leave through here.
create function public.jam_state(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'code', j.code, 'leader', j.leader, 'tune', j.tune, 'key', j.key, 'bpm', j.bpm,
    'start_ms', j.start_ms, 'last_ms', j.last_ms,
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'seat', p.seat, 'name', p.name,
        'instrument', p.instrument, 'bot', p.bot, 'joined_ms', p.joined_ms, 'left_ms', p.left_ms) order by p.seat)
      from private.players p where p.code = j.code), '[]'),
    'passes', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'player_id', x.player_id, 'at_ms', x.at_ms) order by x.id)
      from private.passes x where x.code = j.code and j.start_ms is not null and x.at_ms >= j.start_ms - 20000), '[]'))
  from private.jams j where j.code = upper(p_code)
$$;

create function public.set_tune(p_code text, p_token uuid, p_tune jsonb, p_key text, p_bpm int)
returns void language plpgsql security definer set search_path = '' as $$
declare r private.players := private.lead(p_code, p_token);
begin
  perform private.check_tune(p_tune);
  update private.jams set tune = p_tune, key = p_key, bpm = p_bpm, start_ms = null, last_ms = null where code = r.code;
end $$;

create function public.start_jam(p_code text, p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r private.players := private.lead(p_code, p_token);
begin
  delete from private.passes where code = r.code;
  update private.jams set start_ms = public.now_ms() + 5000, last_ms = null where code = r.code;
end $$;

create function public.pass_break(p_code text, p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r private.players := private.me(p_code, p_token); t bigint := public.now_ms();
begin
  if (select count(*) from private.passes where code = r.code) >= 300 then return; end if;
  if exists (select 1 from private.passes where player_id = r.id and at_ms > t - 3000) then return; end if;
  insert into private.passes (code, player_id, at_ms) values (r.code, r.id, t);
end $$;

create function public.last_time(p_code text, p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r private.players := private.lead(p_code, p_token);
begin
  update private.jams set last_ms = public.now_ms() where code = r.code and start_ms is not null and last_ms is null;
end $$;

-- "Your call": the next person round the circle picks the next tune.
create function public.hand_over(p_code text, p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r private.players := private.lead(p_code, p_token); n bigint;
begin
  select id into n from private.players
   where code = r.code and left_ms is null and not bot and id <> r.id
   order by (seat > r.seat) desc, seat limit 1;
  update private.jams set leader = coalesce(n, r.id), start_ms = null, last_ms = null where code = r.code;
end $$;

create function public.leave_jam(p_code text, p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r private.players := private.me(p_code, p_token); n bigint;
begin
  update private.players set left_ms = public.now_ms() where id = r.id;
  select id into n from private.players
   where code = r.code and left_ms is null and not bot order by (seat > r.seat) desc, seat limit 1;
  if n is null then delete from private.jams where code = r.code;
  else update private.jams set leader = n where code = r.code and leader = r.id; end if;
end $$;

revoke all on schema private from public;
revoke execute on all functions in schema private from public;
revoke execute on all functions in schema public from public;
grant execute on function
  public.now_ms(), public.create_jam(jsonb, text, int, text, text), public.join_jam(text, text, text),
  public.add_bot(text, uuid, text, text), public.jam_state(text), public.set_tune(text, uuid, jsonb, text, int),
  public.start_jam(text, uuid), public.pass_break(text, uuid), public.last_time(text, uuid),
  public.hand_over(text, uuid), public.leave_jam(text, uuid)
to anon, authenticated;
