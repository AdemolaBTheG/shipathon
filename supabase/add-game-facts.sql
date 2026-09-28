-- Shared editorial content, not personal backlog data. Apply in supabasee SQL Editor.
begin;

create table if not exists public.game_fact_sets (
  game_id bigint not null check (game_id between 1 and 2147483647),
  locale text not null check (locale in ('en', 'de', 'fr', 'es')),
  content_version integer not null check (content_version > 0),
  status text not null check (status in ('pending', 'ready', 'empty', 'failed')),
  facts jsonb not null default '[]'::jsonb check (jsonb_typeof(facts) = 'array' and jsonb_array_length(facts) <= 3),
  review_status text not null default 'unreviewed' check (review_status in ('unreviewed', 'ai-reviewed', 'human-reviewed', 'rejected')),
  model text,
  generated_at timestamptz,
  updated_at timestamptz not null default now(),
  lease_id uuid,
  lease_until timestamptz,
  attempts integer not null default 0,
  retry_after timestamptz,
  error_code text,
  primary key (game_id, locale, content_version)
);

create table if not exists public.game_fact_budget (
  singleton boolean primary key default true check (singleton),
  daily_limit integer not null default 100 check (daily_limit between 0 and 10000),
  user_daily_limit integer not null default 5 check (user_daily_limit between 0 and 100)
);
insert into public.game_fact_budget (singleton) values (true) on conflict do nothing;

create table if not exists public.game_fact_usage (
  day date not null,
  subject text not null,
  generations integer not null default 0,
  primary key (day, subject)
);

alter table public.game_fact_sets enable row level security;
alter table public.game_fact_budget enable row level security;
alter table public.game_fact_usage enable row level security;
revoke all on public.game_fact_sets, public.game_fact_budget, public.game_fact_usage from public, anon, authenticated;
grant all on public.game_fact_sets, public.game_fact_budget, public.game_fact_usage to service_role;

create or replace function public.claim_game_facts(p_game_id bigint, p_locale text, p_version integer, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  existing public.game_fact_sets%rowtype;
  budget public.game_fact_budget%rowtype;
  today date := (now() at time zone 'UTC')::date;
  token uuid := gen_random_uuid();
begin
  if p_user_id is null or p_game_id not between 1 and 2147483647 or p_locale not in ('en','de','fr','es') or p_version < 1 then
    raise exception 'Invalid facts request';
  end if;
  -- A short transaction serializes claims AND quota increments across server instances.
  perform pg_advisory_xact_lock(740021);
  select * into existing from public.game_fact_sets where game_id=p_game_id and locale=p_locale and content_version=p_version;
  if found then
    if existing.status in ('ready', 'empty') then return jsonb_build_object('status', existing.status); end if;
    if existing.status='pending' and existing.lease_until > now() then return jsonb_build_object('status','pending'); end if;
    if existing.attempts >= 3 or existing.retry_after > now() then return jsonb_build_object('status','unavailable'); end if;
  end if;
  select * into budget from public.game_fact_budget where singleton;
  if budget.daily_limit is null or budget.daily_limit = 0 or budget.user_daily_limit = 0 then
    return jsonb_build_object('status','unavailable');
  end if;
  if coalesce((select generations from public.game_fact_usage where day=today and subject='global'),0) >= budget.daily_limit
    or coalesce((select generations from public.game_fact_usage where day=today and subject=p_user_id::text),0) >= budget.user_daily_limit then
    return jsonb_build_object('status','unavailable');
  end if;
  insert into public.game_fact_usage(day,subject,generations) values(today,'global',1),(today,p_user_id::text,1)
    on conflict(day,subject) do update set generations=public.game_fact_usage.generations+1;
  insert into public.game_fact_sets(game_id,locale,content_version,status,lease_id,lease_until,attempts)
    values(p_game_id,p_locale,p_version,'pending',token,now()+interval '90 seconds',1)
    on conflict(game_id,locale,content_version) do update set status='pending',lease_id=token,lease_until=now()+interval '90 seconds',
      attempts=public.game_fact_sets.attempts+1,retry_after=null,error_code=null,updated_at=now();
  return jsonb_build_object('status','claimed','leaseId',token);
end;
$$;
revoke all on function public.claim_game_facts(bigint,text,integer,uuid) from public, anon, authenticated;
grant execute on function public.claim_game_facts(bigint,text,integer,uuid) to service_role;

commit;
