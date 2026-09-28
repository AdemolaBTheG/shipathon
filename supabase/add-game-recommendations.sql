-- Run after joylogue-schema.sql in the Supabase SQL Editor.
begin;

create table if not exists public.game_recommendations (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  receiver_id uuid not null references public.profiles (id) on delete cascade,
  igdb_id bigint not null check (igdb_id > 0),
  game_name text not null check (char_length(btrim(game_name)) between 1 and 200),
  slug text,
  cover_url text check (cover_url is null or cover_url like 'https://images.igdb.com/%'),
  release_date date,
  platforms text[] not null default '{}',
  genres text[] not null default '{}',
  game_modes text[] not null default '{}',
  note text not null default '' check (char_length(note) <= 280),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'dismissed')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (sender_id <> receiver_id),
  unique (sender_id, receiver_id, igdb_id)
);

create index if not exists game_recommendations_receiver_status_idx
  on public.game_recommendations (receiver_id, status, created_at desc);

alter table public.game_recommendations enable row level security;

drop policy if exists game_recommendations_select_participant on public.game_recommendations;
create policy game_recommendations_select_participant
on public.game_recommendations for select to authenticated
using (
  (sender_id = auth.uid() and public.is_friend(receiver_id))
  or (receiver_id = auth.uid() and public.is_friend(sender_id))
);

drop policy if exists game_recommendations_send_to_friend on public.game_recommendations;
create policy game_recommendations_send_to_friend
on public.game_recommendations for insert to authenticated
with check (
  sender_id = auth.uid()
  and public.is_friend(receiver_id)
  and status = 'pending'
  and responded_at is null
  and not exists (
    select 1 from public.shared_library_items as item
    where item.owner_id = receiver_id and item.igdb_id = game_recommendations.igdb_id
      and item.is_visible
  )
);

drop policy if exists game_recommendations_respond_as_receiver on public.game_recommendations;
create policy game_recommendations_respond_as_receiver
on public.game_recommendations for update to authenticated
using (receiver_id = auth.uid() and public.is_friend(sender_id) and status = 'pending')
with check (receiver_id = auth.uid() and public.is_friend(sender_id) and status in ('accepted', 'dismissed'));

create or replace function public.set_game_recommendation_response_time()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.responded_at = now();
  return new;
end;
$$;

drop trigger if exists game_recommendations_response_time on public.game_recommendations;
create trigger game_recommendations_response_time
before update on public.game_recommendations
for each row execute function public.set_game_recommendation_response_time();

revoke all on public.game_recommendations from public, anon, authenticated;
grant select on public.game_recommendations to authenticated;
grant insert (sender_id, receiver_id, igdb_id, game_name, slug, cover_url,
  release_date, platforms, genres, game_modes, note)
  on public.game_recommendations to authenticated;
grant update (status) on public.game_recommendations to authenticated;
revoke all on function public.set_game_recommendation_response_time() from public;

commit;
