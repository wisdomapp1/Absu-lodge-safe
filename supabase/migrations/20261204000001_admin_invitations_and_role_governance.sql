-- ABSU LodgeSafe (Project: jjidjcnyknoavmefrrpi)
-- Forward-Only Governance Migration:
-- 1. Full 7-role support ('student', 'agent', 'sug_admin', 'sug_president', 'super_admin', 'tech_manager', 'tech_admin')
-- 2. Account activation/soft-disable governance across user_roles, profiles, and RLS helpers
-- 3. admin_invitations table for real Supabase Auth invitations of SUG President, SUG Admins, and additional Technicians
-- 4. Safe trigger & RPC alignment preventing client privilege escalation while preserving existing Tech Admin bootstrap

create extension if not exists "pgcrypto";

-- 1. Extend profiles & user_roles with active-status and office metadata (additive only)
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'profiles') then
    alter table public.profiles add column if not exists is_active boolean not null default true;
    alter table public.profiles add column if not exists disabled_at timestamptz;
    alter table public.profiles add column if not exists office_title text;
    alter table public.profiles add column if not exists updated_at timestamptz not null default now();
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'users') then
    alter table public.users drop constraint if exists users_role_check;
    alter table public.users
      add constraint users_role_check
      check (role in ('student', 'agent', 'sug_admin', 'sug_president', 'super_admin', 'tech_manager', 'tech_admin'));
    alter table public.users add column if not exists is_active boolean not null default true;
    alter table public.users add column if not exists disabled_at timestamptz;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'user_roles') then
    alter table public.user_roles drop constraint if exists user_roles_role_check;
    alter table public.user_roles
      add constraint user_roles_role_check
      check (role in ('student', 'agent', 'sug_admin', 'sug_president', 'super_admin', 'tech_manager', 'tech_admin'));
    alter table public.user_roles add column if not exists is_active boolean not null default true;
    alter table public.user_roles add column if not exists disabled_at timestamptz;
    alter table public.user_roles add column if not exists disabled_by uuid;
    alter table public.user_roles add column if not exists office_title text;
    alter table public.user_roles add column if not exists updated_at timestamptz not null default now();
  end if;
end $$;

create unique index if not exists idx_user_roles_unique_user_id
  on public.user_roles (user_id);

-- 2. Harden role helper functions so disabled accounts IMMEDIATELY lose privileged RLS access
create or replace function public.has_role(_user_id uuid, _role text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    left join public.profiles p on p.id = ur.user_id
    where ur.user_id = _user_id
      and coalesce(ur.is_active, true) = true
      and coalesce(p.is_active, true) = true
      and (
        ur.role = _role
        or (_role in ('super_admin', 'tech_admin', 'tech_manager') and ur.role in ('tech_admin', 'tech_manager', 'super_admin'))
        or (_role = 'sug_admin' and ur.role in ('sug_admin', 'sug_president'))
      )
  );
$$;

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
      select 1
      from public.user_roles ur
      left join public.profiles p on p.id = ur.user_id
      where ur.user_id = _user_id
        and coalesce(ur.is_active, true) = true
        and coalesce(p.is_active, true) = true
        and ur.role in ('sug_admin', 'sug_president', 'super_admin', 'tech_admin', 'tech_manager')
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
      select 1
      from public.user_roles ur
      left join public.profiles p on p.id = ur.user_id
      where ur.user_id = _user_id
        and ur.role = 'agent'
        and coalesce(ur.is_active, true) = true
        and coalesce(p.is_active, true) = true
    ) into v_found;
    if v_found then
      return true;
    end if;
  end if;

  return false;
end;
$$;

-- 3. Admin Invitations & Governance Directory (SUG President, SUG Admins, Additional Technicians)
create table if not exists public.admin_invitations (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null,
  whatsapp_number text not null,
  office_title text not null,
  target_role text not null check (target_role in ('sug_admin', 'sug_president', 'tech_admin')),
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'expired', 'suspended', 'revoked')),
  account_active boolean not null default true,
  invited_by_user_id uuid,
  invited_by_name text,
  invited_by_role text,
  target_user_id uuid,
  invited_at timestamptz not null default now(),
  last_sent_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  disabled_at timestamptz,
  revoked_at timestamptz,
  resent_count integer not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists unique_active_admin_invitation_email
  on public.admin_invitations (lower(email))
  where status in ('pending', 'accepted', 'suspended');

create unique index if not exists unique_single_active_sug_president
  on public.admin_invitations (target_role)
  where target_role = 'sug_president'
    and status in ('pending', 'accepted')
    and account_active = true;

create index if not exists idx_admin_invitations_target_user
  on public.admin_invitations (target_user_id);

alter table public.admin_invitations enable row level security;

drop policy if exists "Tech admins view admin invitations" on public.admin_invitations;
create policy "Tech admins view admin invitations"
  on public.admin_invitations for select
  to authenticated
  using (
    public.has_role(auth.uid(), 'super_admin')
    or target_user_id = auth.uid()
  );

drop policy if exists "Service role manages admin invitations" on public.admin_invitations;
create policy "Service role manages admin invitations"
  on public.admin_invitations for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

-- Also protect user_roles & profiles updates strictly against client privilege escalation
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'profiles') then
    drop policy if exists "Users can update own profile" on public.profiles;
    create policy "Users can update own profile"
      on public.profiles for update
      using (id = auth.uid() and coalesce(is_active, true) = true)
      with check (id = auth.uid());
  end if;
end $$;

-- 4. Update Safe Student Profile & Auth Signup Trigger to recognize active server-issued admin_invitations first
create or replace function public.ensure_student_profile(
  _full_name text default null,
  _whatsapp_number text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _email text;
  _resolved_name text;
  _resolved_wa text;
  _existing_role text;
  _is_active boolean := true;
  _invited_admin_role text;
begin
  if _uid is null then
    return jsonb_build_object('ok', false, 'error', 'Not authenticated.');
  end if;

  select u.email,
         coalesce(nullif(trim(_full_name), ''), nullif(trim(u.raw_user_meta_data->>'full_name'), ''), split_part(u.email, '@', 1)),
         coalesce(nullif(trim(_whatsapp_number), ''), nullif(trim(u.raw_user_meta_data->>'whatsapp_number'), ''), nullif(trim(u.raw_user_meta_data->>'phone'), ''))
  into _email, _resolved_name, _resolved_wa
  from auth.users u
  where u.id = _uid;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'profiles') then
    insert into public.profiles (id, full_name, email, whatsapp_number, phone, updated_at)
    values (_uid, _resolved_name, _email, _resolved_wa, _resolved_wa, now())
    on conflict (id) do update
      set full_name = coalesce(nullif(public.profiles.full_name, ''), excluded.full_name),
          email = coalesce(nullif(public.profiles.email, ''), excluded.email),
          whatsapp_number = coalesce(nullif(public.profiles.whatsapp_number, ''), excluded.whatsapp_number),
          phone = coalesce(nullif(public.profiles.phone, ''), excluded.phone),
          updated_at = now();

    select coalesce(is_active, true) into _is_active
    from public.profiles
    where id = _uid;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'user_roles') then
    select role, coalesce(is_active, true)
    into _existing_role, _is_active
    from public.user_roles
    where user_id = _uid
    limit 1;

    if _existing_role is null then
      select ai.target_role into _invited_admin_role
      from public.admin_invitations ai
      where lower(ai.email) = lower(_email)
        and ai.status in ('pending', 'accepted')
        and ai.account_active = true
      order by ai.invited_at desc
      limit 1;

      if _invited_admin_role is not null then
        insert into public.user_roles (user_id, role, is_active)
        values (_uid, _invited_admin_role, true)
        on conflict do nothing;
        _existing_role := _invited_admin_role;
      elsif exists (
        select 1 from public.agent_invitations ag
        where lower(ag.email) = lower(_email)
          and ag.status in ('pending', 'accepted')
      ) then
        insert into public.user_roles (user_id, role, is_active)
        values (_uid, 'agent', true)
        on conflict do nothing;
        _existing_role := 'agent';
      else
        insert into public.user_roles (user_id, role, is_active)
        values (_uid, 'student', true)
        on conflict do nothing;
        _existing_role := 'student';
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'user_id', _uid,
    'email', _email,
    'full_name', _resolved_name,
    'whatsapp_number', _resolved_wa,
    'role', coalesce(_existing_role, 'student'),
    'is_active', coalesce(_is_active, true)
  );
end;
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _full_name text;
  _wa text;
  _invited_admin_role text;
  _is_invited_agent boolean := false;
begin
  _full_name := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1));
  _wa := coalesce(nullif(trim(new.raw_user_meta_data->>'whatsapp_number'), ''), nullif(trim(new.raw_user_meta_data->>'phone'), ''));

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'profiles') then
    insert into public.profiles (id, full_name, email, whatsapp_number, phone, is_active, updated_at)
    values (new.id, _full_name, new.email, _wa, _wa, true, now())
    on conflict (id) do update
      set full_name = coalesce(nullif(public.profiles.full_name, ''), excluded.full_name),
          email = coalesce(nullif(public.profiles.email, ''), excluded.email),
          whatsapp_number = coalesce(nullif(public.profiles.whatsapp_number, ''), excluded.whatsapp_number),
          phone = coalesce(nullif(public.profiles.phone, ''), excluded.phone),
          updated_at = now();
  end if;

  select ai.target_role into _invited_admin_role
  from public.admin_invitations ai
  where lower(ai.email) = lower(new.email)
    and ai.status in ('pending', 'accepted')
    and ai.account_active = true
  order by ai.invited_at desc
  limit 1;

  select exists (
    select 1 from public.agent_invitations ag
    where lower(ag.email) = lower(new.email)
      and ag.status in ('pending', 'accepted')
  ) into _is_invited_agent;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'user_roles') then
    insert into public.user_roles (user_id, role, is_active)
    values (
      new.id,
      case
        when _invited_admin_role is not null then _invited_admin_role
        when _is_invited_agent then 'agent'
        else 'student'
      end,
      true
    )
    on conflict do nothing;
  end if;

  return new;
end;
$$;
