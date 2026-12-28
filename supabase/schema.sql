-- Run in the Supabase SQL Editor before starting the app.
begin;

create table if not exists public.loadouts (
  id text primary key check (
    char_length(id) <= 64 and id ~ '^(seed-[a-z0-9]+(-[a-z0-9]+)*|bld-[a-z0-9]+-[a-f0-9]{8})$'
  ),
  weapon_slug text not null check (char_length(weapon_slug) between 1 and 48),
  weapon_name text not null check (char_length(weapon_name) between 1 and 48),
  weapon_class text not null check (weapon_class in ('AR', 'SMG', 'Sniper', 'LMG', 'Shotgun', 'Marksman', 'Pistol')),
  title text not null check (char_length(title) between 1 and 64),
  mode text not null check (mode in ('MP', 'BR')),
  playstyle text not null check (playstyle in ('Aggressive', 'Balanced', 'Long Range', 'Sniper Support', 'Hipfire')),
  attachments jsonb not null,
  stats jsonb not null check (jsonb_typeof(stats) = 'object'),
  gunsmith_code text not null default '' check (char_length(gunsmith_code) <= 48),
  creator_name text not null default 'Anonymous' check (char_length(creator_name) between 1 and 32),
  image_url text,
  thumbnail_url text,
  upvotes integer not null default 0 check (upvotes >= 0),
  reports integer not null default 0 check (reports >= 0),
  is_featured_meta boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.loadouts
  add column if not exists mp_sub_mode text null check (mp_sub_mode in ('hp-dom-ctrl', 'snd', 'fl-tdm')),
  add column if not exists creator_uid text check (creator_uid ~ '^[0-9]{6,24}$'),
  add column if not exists tiktok_handle text check (tiktok_handle ~ '^[a-zA-Z0-9._]{1,32}$'),
  add column if not exists instagram_handle text check (instagram_handle ~ '^[a-zA-Z0-9._]{1,30}$'),
  drop constraint if exists loadouts_attachments_check,
  drop constraint if exists loadouts_stat_value_range;

alter table public.loadouts
  add constraint loadouts_attachments_check check (
    case when jsonb_typeof(attachments) = 'array' then
      jsonb_array_length(attachments) between (case when image_url is null then 1 else 0 end) and 5
    else false end
  ),
  add constraint loadouts_stat_value_range
  check (not jsonb_path_exists(stats, '$.*.value ? (@ < 0 || @ > 130)'));

create index if not exists idx_loadouts_mode_upvotes on public.loadouts (mode, upvotes desc);
create index if not exists idx_loadouts_weapon_slug on public.loadouts (weapon_slug);
create index if not exists idx_loadouts_created_at on public.loadouts (created_at desc);

-- All database access goes through the server. Existing installations lose direct public reads.
alter table public.loadouts enable row level security;
drop policy if exists "Public read loadouts" on public.loadouts;
revoke all on table public.loadouts from public, anon, authenticated;
grant select, insert, update, delete on table public.loadouts to service_role;

create table if not exists public.meta_overrides (
  weapon_slug text primary key,
  mp_tier text not null check (mp_tier in ('S', 'A', 'B', 'OFF')),
  br_tier text not null check (br_tier in ('S', 'A', 'B', 'OFF')),
  meta_note text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.device_bans (
  id text primary key,
  device_id_hash text check (device_id_hash ~ '^[a-f0-9]{64}$'),
  ip_hash text check (ip_hash ~ '^[a-f0-9]{64}$'),
  reason text not null,
  banned_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (device_id_hash is not null or ip_hash is not null)
);

create index if not exists idx_device_bans_device on public.device_bans (device_id_hash, expires_at);
create index if not exists idx_device_bans_ip on public.device_bans (ip_hash, expires_at);

alter table public.meta_overrides enable row level security;
alter table public.device_bans enable row level security;
revoke all on table public.meta_overrides, public.device_bans from public, anon, authenticated;
grant select, insert, update, delete on table public.meta_overrides, public.device_bans to service_role;
drop policy if exists service_role_only on public.meta_overrides;
drop policy if exists service_role_only on public.device_bans;
create policy service_role_only on public.meta_overrides for all to service_role using (true) with check (true);
create policy service_role_only on public.device_bans for all to service_role using (true) with check (true);

-- Updating in a single statement preserves concurrent votes and reports.
create or replace function public.increment_loadout_counter(loadout_id text, counter_name text)
returns setof public.loadouts
language sql
security invoker
set search_path = ''
as $$
  update public.loadouts as loadout
  set upvotes = loadout.upvotes + case when counter_name = 'upvotes' then 1 else 0 end,
      reports = loadout.reports + case when counter_name = 'reports' then 1 else 0 end
  where loadout.id = loadout_id and counter_name in ('upvotes', 'reports')
  returning loadout.*;
$$;

revoke all on function public.increment_loadout_counter(text, text) from public, anon, authenticated;
grant execute on function public.increment_loadout_counter(text, text) to service_role;

create table if not exists public.rate_limits (
  bucket_key text primary key check (char_length(bucket_key) between 1 and 128),
  hits integer not null check (hits >= 0),
  reset_at timestamptz not null
);

create index if not exists idx_rate_limits_reset_at on public.rate_limits (reset_at);

alter table public.rate_limits enable row level security;
revoke all on table public.rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.rate_limits to service_role;
drop policy if exists service_role_only on public.rate_limits;
create policy service_role_only on public.rate_limits for all to service_role using (true) with check (true);

create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_ms bigint,
  p_consume boolean default true
)
returns table (allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window interval;
  v_hits integer;
  v_reset timestamptz;
begin
  if p_key is null
     or char_length(p_key) < 1
     or char_length(p_key) > 128
     or p_limit is null
     or p_limit < 1
     or p_limit > 1000000
     or p_window_ms is null
     or p_window_ms < 1000
     or p_window_ms > 31536000000 then
    return query select false, 0, 1;
    return;
  end if;

  v_window := (p_window_ms::double precision / 1000.0) * interval '1 second';

  if not p_consume then
    select rl.hits, rl.reset_at into v_hits, v_reset
    from public.rate_limits as rl
    where rl.bucket_key = p_key;

    if not found or v_reset <= v_now then
      return query select true, p_limit, 0;
      return;
    end if;

    if v_hits >= p_limit then
      return query select false, 0, greatest(1, ceil(extract(epoch from (v_reset - v_now)))::integer);
      return;
    end if;

    return query select true, greatest(0, p_limit - v_hits), 0;
    return;
  end if;

  loop
    insert into public.rate_limits (bucket_key, hits, reset_at)
    values (p_key, 0, v_now + v_window)
    on conflict (bucket_key) do nothing;

    select rl.hits, rl.reset_at into v_hits, v_reset
    from public.rate_limits as rl
    where rl.bucket_key = p_key
    for update;

    exit when found;
  end loop;

  if v_reset <= v_now then
    v_hits := 0;
    v_reset := v_now + v_window;
  end if;

  if v_hits >= p_limit then
    return query select false, 0, greatest(1, ceil(extract(epoch from (v_reset - v_now)))::integer);
    return;
  end if;

  v_hits := v_hits + 1;
  update public.rate_limits as rl
  set hits = v_hits, reset_at = v_reset
  where rl.bucket_key = p_key;

  return query select true, greatest(0, p_limit - v_hits), 0;
end;
$$;

create or replace function public.consume_rate_limit_pair(
  p_key1 text,
  p_limit1 integer,
  p_window_ms1 bigint,
  p_key2 text,
  p_limit2 integer,
  p_window_ms2 bigint
)
returns table (allowed boolean, blocked_bucket integer, remaining integer, retry_after_seconds integer)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window1 interval;
  v_window2 interval;
  v_first_key text;
  v_second_key text;
  v_first_win interval;
  v_second_win interval;
  v_hits1 integer;
  v_reset1 timestamptz;
  v_hits2 integer;
  v_reset2 timestamptz;
begin
  if p_key1 is null or p_key2 is null or p_key1 = p_key2
     or char_length(p_key1) < 1 or char_length(p_key1) > 128
     or char_length(p_key2) < 1 or char_length(p_key2) > 128
     or p_limit1 is null or p_limit1 < 1 or p_limit1 > 1000000
     or p_limit2 is null or p_limit2 < 1 or p_limit2 > 1000000
     or p_window_ms1 is null or p_window_ms1 < 1000 or p_window_ms1 > 31536000000
     or p_window_ms2 is null or p_window_ms2 < 1000 or p_window_ms2 > 31536000000 then
    return query select false, 1, 0, 1;
    return;
  end if;

  v_window1 := (p_window_ms1::double precision / 1000.0) * interval '1 second';
  v_window2 := (p_window_ms2::double precision / 1000.0) * interval '1 second';

  -- Lock both rows in deterministic key order to prevent deadlocks.
  if p_key1 < p_key2 then
    v_first_key := p_key1; v_first_win := v_window1;
    v_second_key := p_key2; v_second_win := v_window2;
  else
    v_first_key := p_key2; v_first_win := v_window2;
    v_second_key := p_key1; v_second_win := v_window1;
  end if;

  loop
    insert into public.rate_limits (bucket_key, hits, reset_at)
    values (v_first_key, 0, v_now + v_first_win)
    on conflict (bucket_key) do nothing;

    perform 1 from public.rate_limits as rl where rl.bucket_key = v_first_key for update;
    exit when found;
  end loop;

  loop
    insert into public.rate_limits (bucket_key, hits, reset_at)
    values (v_second_key, 0, v_now + v_second_win)
    on conflict (bucket_key) do nothing;

    perform 1 from public.rate_limits as rl where rl.bucket_key = v_second_key for update;
    exit when found;
  end loop;

  select rl.hits, rl.reset_at into v_hits1, v_reset1 from public.rate_limits as rl where rl.bucket_key = p_key1;
  select rl.hits, rl.reset_at into v_hits2, v_reset2 from public.rate_limits as rl where rl.bucket_key = p_key2;

  if v_reset1 <= v_now then
    v_hits1 := 0;
    v_reset1 := v_now + v_window1;
  end if;
  if v_reset2 <= v_now then
    v_hits2 := 0;
    v_reset2 := v_now + v_window2;
  end if;

  if v_hits2 >= p_limit2 then
    return query select false, 2, 0, greatest(1, ceil(extract(epoch from (v_reset2 - v_now)))::integer);
    return;
  end if;
  if v_hits1 >= p_limit1 then
    return query select false, 1, 0, greatest(1, ceil(extract(epoch from (v_reset1 - v_now)))::integer);
    return;
  end if;

  v_hits1 := v_hits1 + 1;
  v_hits2 := v_hits2 + 1;

  update public.rate_limits as rl set hits = v_hits1, reset_at = v_reset1 where rl.bucket_key = p_key1;
  update public.rate_limits as rl set hits = v_hits2, reset_at = v_reset2 where rl.bucket_key = p_key2;

  return query select true, 0, least(greatest(0, p_limit1 - v_hits1), greatest(0, p_limit2 - v_hits2)), 0;
end;
$$;

create or replace function public.prune_expired_rate_limits()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.rate_limits as rl
  where rl.reset_at <= clock_timestamp() - interval '5 minutes';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, bigint, boolean) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, bigint, boolean) to service_role;
revoke all on function public.consume_rate_limit_pair(text, integer, bigint, text, integer, bigint) from public, anon, authenticated;
grant execute on function public.consume_rate_limit_pair(text, integer, bigint, text, integer, bigint) to service_role;
revoke all on function public.prune_expired_rate_limits() from public, anon, authenticated;
grant execute on function public.prune_expired_rate_limits() to service_role;

-- A public object URL supports downloads. Upload, list and delete use the server key.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('loadout-images', 'loadout-images', true, 614400, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
set name = excluded.name,
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public view loadout images" on storage.objects;

commit;
