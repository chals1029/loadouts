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
