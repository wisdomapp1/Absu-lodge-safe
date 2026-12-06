-- ABSU LodgeSafe (Project: jjidjcnyknoavmefrrpi)
-- Verified ABSU Uturu Main Entrance / School Gate Origin + Lodge Coordinate Alignment
-- Strictly additive & idempotent migration.

create extension if not exists "pgcrypto";

-- 1. Upgrade platform_settings with verified ABSU Uturu Main Entrance coordinates & optional Google Place ID
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'platform_settings') then
    alter table public.platform_settings add column if not exists absu_main_gate_lat double precision not null default 5.827783;
    alter table public.platform_settings add column if not exists absu_main_gate_lng double precision not null default 7.395959;
    alter table public.platform_settings add column if not exists absu_main_gate_label text not null default 'Abia State University (ABSU), Uturu — Main Entrance / School Gate';
    alter table public.platform_settings add column if not exists absu_main_gate_place_id text;

    alter table public.platform_settings
      alter column absu_main_gate_lat set default 5.827783,
      alter column absu_main_gate_lng set default 7.395959,
      alter column absu_main_gate_label set default 'Abia State University (ABSU), Uturu — Main Entrance / School Gate';

    -- Replace only the former unverified interior-campus default (5.8266, 7.3958)
    update public.platform_settings
    set
      absu_main_gate_lat = 5.827783,
      absu_main_gate_lng = 7.395959,
      absu_main_gate_label = 'Abia State University (ABSU), Uturu — Main Entrance / School Gate',
      updated_at = now()
    where id = 1
      and (
        (abs(absu_main_gate_lat - 5.8266) < 0.0001 and abs(absu_main_gate_lng - 7.3958) < 0.0001)
        or absu_main_gate_lat is null
        or absu_main_gate_lng is null
      );
  end if;
end $$;

-- 2. Restrict platform_settings read/write strictly to active Technicians / Super Admins
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'platform_settings') then
    alter table public.platform_settings enable row level security;
    drop policy if exists "Public read platform settings" on public.platform_settings;
    drop policy if exists "SUG manages platform settings" on public.platform_settings;
    drop policy if exists "Only super_admin reads sensitive platform settings" on public.platform_settings;
    drop policy if exists "Only super_admin updates platform settings" on public.platform_settings;

    create policy "Only super_admin reads sensitive platform settings"
      on public.platform_settings for select
      using (public.has_role(auth.uid(), 'super_admin'));

    create policy "Only super_admin updates platform settings"
      on public.platform_settings for all
      using (public.has_role(auth.uid(), 'super_admin'))
      with check (public.has_role(auth.uid(), 'super_admin'));
  end if;
end $$;

-- 3. Public non-sensitive RPC exposing ONLY the single shared verified ABSU Main Gate starting location
create or replace function public.get_public_campus_origin()
returns table (
  absu_main_gate_lat double precision,
  absu_main_gate_lng double precision,
  absu_main_gate_label text,
  absu_main_gate_place_id text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'platform_settings') then
    return query
    select
      coalesce(ps.absu_main_gate_lat, 5.827783::double precision),
      coalesce(ps.absu_main_gate_lng, 7.395959::double precision),
      coalesce(nullif(btrim(ps.absu_main_gate_label), ''), 'Abia State University (ABSU), Uturu — Main Entrance / School Gate'),
      nullif(btrim(ps.absu_main_gate_place_id), '')
    from public.platform_settings ps
    where ps.id = 1
    limit 1;

    if found then
      return;
    end if;
  end if;

  return query
  select
    5.827783::double precision,
    7.395959::double precision,
    'Abia State University (ABSU), Uturu — Main Entrance / School Gate'::text,
    null::text;
end;
$$;

grant execute on function public.get_public_campus_origin() to anon, authenticated;

-- 4. Ensure properties supports unified latitude/longitude coordinates and explicit entrance verification
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'properties') then
    alter table public.properties add column if not exists latitude double precision;
    alter table public.properties add column if not exists longitude double precision;
    alter table public.properties add column if not exists entrance_verified boolean not null default false;
    alter table public.properties add column if not exists starting_landmark text default 'Abia State University (ABSU), Uturu — Main Entrance / School Gate';

    -- Sync any rows that previously populated map_lat/map_lng without latitude/longitude
    update public.properties
    set
      latitude = coalesce(latitude, map_lat),
      longitude = coalesce(longitude, map_lng)
    where (latitude is null or longitude is null)
      and map_lat is not null
      and map_lng is not null;
  end if;
end $$;
