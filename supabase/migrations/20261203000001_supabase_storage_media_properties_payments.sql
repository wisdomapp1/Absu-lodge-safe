-- ABSU LodgeSafe (Project: jjidjcnyknoavmefrrpi)
-- Non-destructive migration connecting the 5 existing Supabase Storage buckets:
--   1. lodge-images
--   2. room-images
--   3. lodge-videos
--   4. road-media
--   5. property-documents (private)
-- Plus additive metadata alignment for properties, property_media, rooms,
-- property_documents, payments, and transactions (all currency in integer kobo).
-- IMPORTANT: Does NOT create duplicate buckets and does NOT drop existing data.

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. CONFIGURE THE 5 EXISTING STORAGE BUCKETS (NO DUPLICATE BUCKETS)
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('lodge-images', 'lodge-images', true, 5242880, array['image/jpeg', 'image/jpg', 'image/png', 'image/webp']),
  ('room-images', 'room-images', true, 5242880, array['image/jpeg', 'image/jpg', 'image/png', 'image/webp']),
  ('lodge-videos', 'lodge-videos', true, 52428800, array['video/mp4', 'video/quicktime', 'video/webm']),
  ('road-media', 'road-media', true, 52428800, array['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm']),
  ('property-documents', 'property-documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp'])
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ============================================================================
-- 2. DEFENSIVE ROLE & OWNERSHIP HELPERS FOR STORAGE & PROPERTY RLS
-- ============================================================================
create or replace function public.is_admin_moderator(_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_found boolean := false;
begin
  if _user_id is null then
    return false;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'user_roles') then
    select exists (
      select 1 from public.user_roles ur
      where ur.user_id = _user_id
        and ur.role in ('sug_admin', 'sug_president', 'super_admin', 'tech_admin', 'tech_manager')
    ) into v_found;
    if v_found then
      return true;
    end if;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'users') then
    select exists (
      select 1 from public.users u
      where u.uid = _user_id
        and u.role in ('sug_admin', 'sug_president', 'super_admin', 'tech_admin', 'tech_manager')
    ) into v_found;
    if v_found then
      return true;
    end if;
  end if;

  return false;
end;
$$;

create or replace function public.is_active_agent(_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_found boolean := false;
begin
  if _user_id is null then
    return false;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'user_roles') then
    select exists (
      select 1 from public.user_roles ur
      where ur.user_id = _user_id
        and ur.role = 'agent'
    ) into v_found;
    if v_found then
      return true;
    end if;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'users') then
    select exists (
      select 1 from public.users u
      where u.uid = _user_id
        and u.role = 'agent'
    ) into v_found;
    if v_found then
      return true;
    end if;
  end if;

  return false;
end;
$$;

create or replace function public.is_property_published_public(_property_ref text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_published boolean := false;
begin
  if _property_ref is null or btrim(_property_ref) = '' then
    return false;
  end if;

  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'properties') then
    return false;
  end if;

  select exists (
    select 1
    from public.properties p
    where coalesce(to_jsonb(p)->>'id', to_jsonb(p)->>'property_id') = _property_ref
      and (
        coalesce(to_jsonb(p)->>'lodge_status', '') in ('Approved', 'approved')
        or coalesce(to_jsonb(p)->>'verification_status', '') in ('SUG Verified', 'sug_verified', 'approved')
      )
  ) into v_published;

  return coalesce(v_published, false);
end;
$$;

create or replace function public.is_property_owner_agent(_property_ref text, _user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_owned boolean := false;
begin
  if _user_id is null or _property_ref is null or btrim(_property_ref) = '' then
    return false;
  end if;

  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'properties') then
    return false;
  end if;

  select exists (
    select 1
    from public.properties p
    where coalesce(to_jsonb(p)->>'id', to_jsonb(p)->>'property_id') = _property_ref
      and (
        to_jsonb(p)->>'agent_uid' = _user_id::text
        or to_jsonb(p)->>'agent_id' = _user_id::text
        or (
          exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'agents')
          and exists (
            select 1 from public.agents a
            where coalesce(to_jsonb(a)->>'user_id', to_jsonb(a)->>'owner_uid') = _user_id::text
              and coalesce(to_jsonb(a)->>'id', to_jsonb(a)->>'agent_id') = coalesce(to_jsonb(p)->>'agent_id', '')
          )
        )
      )
  ) into v_owned;

  return coalesce(v_owned, false);
end;
$$;

create or replace function public.can_agent_write_property_storage(_object_name text, _user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_owner_segment text;
  v_prop_segment text;
  v_prop_exists boolean := false;
begin
  if _user_id is null or _object_name is null then
    return false;
  end if;

  if public.is_admin_moderator(_user_id) then
    return true;
  end if;

  if not public.is_active_agent(_user_id) then
    return false;
  end if;

  -- Expected path layout: <agent_auth_uid>/<property_id>/<category>/<filename>
  v_owner_segment := split_part(_object_name, '/', 1);
  v_prop_segment := split_part(_object_name, '/', 2);

  if v_owner_segment <> _user_id::text or btrim(v_prop_segment) = '' then
    return false;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'properties') then
    select exists (
      select 1
      from public.properties p
      where coalesce(to_jsonb(p)->>'id', to_jsonb(p)->>'property_id') = v_prop_segment
    ) into v_prop_exists;

    -- If property already exists in DB, enforce strict ownership check (prevents cross-agent edits)
    if v_prop_exists then
      return public.is_property_owner_agent(v_prop_segment, _user_id);
    end if;
  end if;

  -- New lodge pre-submit staging inside the authenticated agent's own prefix
  return true;
end;
$$;

-- ============================================================================
-- 3. STORAGE RLS POLICIES ON storage.objects FOR ALL 5 BUCKETS
-- ============================================================================
drop policy if exists "ABSU public view published lodge media" on storage.objects;
create policy "ABSU public view published lodge media"
  on storage.objects for select
  using (
    bucket_id in ('lodge-images', 'room-images', 'lodge-videos', 'road-media')
    and (
      public.is_property_published_public(split_part(name, '/', 2))
      or public.is_admin_moderator(auth.uid())
      or (auth.uid() is not null and public.can_agent_write_property_storage(name, auth.uid()))
      or (
        exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'property_media')
        and exists (
          select 1 from public.property_media pm
          where coalesce(to_jsonb(pm)->>'storage_path', '') = name
            and public.is_property_published_public(coalesce(to_jsonb(pm)->>'property_id', ''))
        )
      )
    )
  );

drop policy if exists "ABSU agents and admins insert public media" on storage.objects;
create policy "ABSU agents and admins insert public media"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id in ('lodge-images', 'room-images', 'lodge-videos', 'road-media')
    and (
      public.is_admin_moderator(auth.uid())
      or public.can_agent_write_property_storage(name, auth.uid())
    )
  );

drop policy if exists "ABSU agents and admins update public media" on storage.objects;
create policy "ABSU agents and admins update public media"
  on storage.objects for update
  to authenticated
  using (
    bucket_id in ('lodge-images', 'room-images', 'lodge-videos', 'road-media')
    and (
      public.is_admin_moderator(auth.uid())
      or public.can_agent_write_property_storage(name, auth.uid())
    )
  )
  with check (
    bucket_id in ('lodge-images', 'room-images', 'lodge-videos', 'road-media')
    and (
      public.is_admin_moderator(auth.uid())
      or public.can_agent_write_property_storage(name, auth.uid())
    )
  );

drop policy if exists "ABSU agents and admins delete public media" on storage.objects;
create policy "ABSU agents and admins delete public media"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id in ('lodge-images', 'room-images', 'lodge-videos', 'road-media')
    and (
      public.is_admin_moderator(auth.uid())
      or public.can_agent_write_property_storage(name, auth.uid())
    )
  );

-- Private bucket: property-documents (NEVER public/student readable)
drop policy if exists "ABSU private property docs read" on storage.objects;
create policy "ABSU private property docs read"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'property-documents'
    and (
      public.is_admin_moderator(auth.uid())
      or public.can_agent_write_property_storage(name, auth.uid())
    )
  );

drop policy if exists "ABSU private property docs insert" on storage.objects;
create policy "ABSU private property docs insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'property-documents'
    and (
      public.is_admin_moderator(auth.uid())
      or public.can_agent_write_property_storage(name, auth.uid())
    )
  );

drop policy if exists "ABSU private property docs update" on storage.objects;
create policy "ABSU private property docs update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'property-documents'
    and (
      public.is_admin_moderator(auth.uid())
      or public.can_agent_write_property_storage(name, auth.uid())
    )
  )
  with check (
    bucket_id = 'property-documents'
    and (
      public.is_admin_moderator(auth.uid())
      or public.can_agent_write_property_storage(name, auth.uid())
    )
  );

drop policy if exists "ABSU private property docs delete" on storage.objects;
create policy "ABSU private property docs delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'property-documents'
    and (
      public.is_admin_moderator(auth.uid())
      or public.can_agent_write_property_storage(name, auth.uid())
    )
  );

-- ============================================================================
-- 4. PROPERTY MEDIA & PRIVATE PROPERTY DOCUMENTS TABLES (ADDITIVE)
-- ============================================================================
create table if not exists public.property_media (
  id uuid primary key default gen_random_uuid(),
  property_id text not null,
  room_id text,
  uploaded_by uuid references auth.users(id),
  media_type text not null check (media_type in ('image', 'video')),
  media_category text not null default 'room',
  storage_bucket text not null check (storage_bucket in ('lodge-images', 'room-images', 'lodge-videos', 'road-media')),
  storage_path text not null unique,
  public_url text not null,
  file_name text not null,
  mime_type text,
  file_size_bytes bigint not null default 0,
  caption text,
  display_order integer not null default 0,
  is_private boolean not null default false,
  created_at timestamptz not null default now()
);

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'property_media') then
    alter table public.property_media add column if not exists room_id text;
    alter table public.property_media add column if not exists uploaded_by uuid;
    alter table public.property_media add column if not exists media_type text;
    alter table public.property_media add column if not exists media_category text default 'room';
    alter table public.property_media add column if not exists storage_bucket text;
    alter table public.property_media add column if not exists storage_path text;
    alter table public.property_media add column if not exists public_url text;
    alter table public.property_media add column if not exists file_name text;
    alter table public.property_media add column if not exists mime_type text;
    alter table public.property_media add column if not exists file_size_bytes bigint default 0;
    alter table public.property_media add column if not exists caption text;
    alter table public.property_media add column if not exists display_order integer default 0;
    alter table public.property_media add column if not exists is_private boolean not null default false;
  end if;
end $$;

alter table public.property_media enable row level security;

drop policy if exists "Public read published property_media" on public.property_media;
create policy "Public read published property_media"
  on public.property_media for select
  using (
    is_private = false
    and (
      public.is_property_published_public(property_id::text)
      or public.is_admin_moderator(auth.uid())
      or public.is_property_owner_agent(property_id::text, auth.uid())
    )
  );

drop policy if exists "Agents and admins manage property_media" on public.property_media;
create policy "Agents and admins manage property_media"
  on public.property_media for all
  to authenticated
  using (
    public.is_admin_moderator(auth.uid())
    or public.is_property_owner_agent(property_id::text, auth.uid())
  )
  with check (
    public.is_admin_moderator(auth.uid())
    or public.is_property_owner_agent(property_id::text, auth.uid())
  );

create table if not exists public.property_documents (
  id uuid primary key default gen_random_uuid(),
  property_id text not null,
  agent_uid uuid references auth.users(id),
  document_type text not null default 'landlord_authorization',
  storage_bucket text not null default 'property-documents' check (storage_bucket = 'property-documents'),
  storage_path text not null unique,
  file_name text not null,
  mime_type text,
  file_size_bytes bigint not null default 0,
  is_private boolean not null default true,
  verification_status text not null default 'pending' check (verification_status in ('pending', 'verified', 'rejected')),
  verified_by uuid,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.property_documents enable row level security;

drop policy if exists "Only owner agent and admins read property_documents" on public.property_documents;
create policy "Only owner agent and admins read property_documents"
  on public.property_documents for select
  to authenticated
  using (
    public.is_admin_moderator(auth.uid())
    or agent_uid = auth.uid()
    or public.is_property_owner_agent(property_id::text, auth.uid())
  );

drop policy if exists "Agents and admins manage property_documents" on public.property_documents;
create policy "Agents and admins manage property_documents"
  on public.property_documents for all
  to authenticated
  using (
    public.is_admin_moderator(auth.uid())
    or agent_uid = auth.uid()
    or public.is_property_owner_agent(property_id::text, auth.uid())
  )
  with check (
    public.is_admin_moderator(auth.uid())
    or agent_uid = auth.uid()
    or public.is_property_owner_agent(property_id::text, auth.uid())
  );

-- Align properties columns additively for cover_image_url, media_summary, video_tour_url
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'properties') then
    alter table public.properties add column if not exists cover_image_url text;
    alter table public.properties add column if not exists video_tour_url text;
    alter table public.properties add column if not exists agent_commission_kobo bigint;
    alter table public.properties add column if not exists inspection_fee_kobo integer not null default 0;
  end if;
end $$;

-- Fix property safety trigger to preserve external-link blocking while supporting dynamic 10% commission in kobo
create or replace function public.validate_property_safety()
returns trigger
language plpgsql
as $$
declare
  v_row jsonb := to_jsonb(new);
  v_rent bigint := coalesce((v_row->>'yearly_rent_kobo')::bigint, 0);
  v_comm bigint := coalesce((v_row->>'agent_commission_kobo')::bigint, (v_row->>'agent_fee_kobo')::bigint, 0);
begin
  if coalesce(new.description, '') ~* '(https?://|www\.|paystack\.com|flutterwave|opayweb|pay\s+(your\s+)?rent\s+(to|via)\s+(me|agent)|send\s+rent\s+to\s+agent)' then
    raise exception 'Listing rejected: Descriptions cannot contain external payment links or rent collection instructions.';
  end if;
  if v_rent <= 0 then
    raise exception 'Listing rejected: yearly_rent_kobo must be positive integer kobo.';
  end if;
  if v_comm < 0 then
    raise exception 'Listing rejected: agent commission cannot be negative.';
  end if;
  return new;
end;
$$;

-- ============================================================================
-- 5. VERIFIED TRANSACTIONS & PAYMENTS INTEGRITY (INTEGER KOBO ONLY)
-- ============================================================================
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  booking_id text,
  booking_reference text not null,
  student_uid uuid references auth.users(id),
  property_id text,
  paystack_reference text not null unique,
  payment_channel text not null default 'paystack',
  amount_kobo bigint not null check (amount_kobo >= 0),
  currency text not null default 'NGN',
  status text not null default 'pending' check (status in ('pending', 'verified', 'held', 'settled', 'refund_pending', 'refunded', 'failed')),
  verified_by_server boolean not null default false,
  paystack_verified_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.transactions enable row level security;

drop policy if exists "Users and admins read own transactions" on public.transactions;
create policy "Users and admins read own transactions"
  on public.transactions for select
  to authenticated
  using (
    student_uid = auth.uid()
    or public.is_admin_moderator(auth.uid())
    or public.is_property_owner_agent(coalesce(property_id, ''), auth.uid())
  );

-- Note: No client INSERT/UPDATE policy on public.transactions or public.payments.
-- Only service_role (Edge Functions / verified Paystack server handlers) writes verified payment records.
