-- ABSU LodgeSafe (Project: jjidjcnyknoavmefrrpi)
-- Authentication & Onboarding Restructure Migration
-- 1. Student email/password + WhatsApp primary contact profile reliability & recovery
-- 2. Invitation-only Agent onboarding (no public agent self-registration)
-- 3. agent_invitations table, strict RLS, and safe server-controlled role assignment

create extension if not exists "pgcrypto";

-- 1. Ensure profiles table has reliable student contact fields (NEVER store passwords)
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'profiles') then
    alter table public.profiles add column if not exists full_name text;
    alter table public.profiles add column if not exists email text;
    alter table public.profiles add column if not exists whatsapp_number text;
    alter table public.profiles add column if not exists phone text;
    alter table public.profiles add column if not exists updated_at timestamptz not null default now();
  end if;
end $$;

-- Ensure profiles RLS allows authenticated users to create/read/update ONLY their own profile
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'profiles') then
    alter table public.profiles enable row level security;

    drop policy if exists "Users can view own profile" on public.profiles;
    create policy "Users can view own profile"
      on public.profiles for select
      using (
        id = auth.uid()
        or public.has_role(auth.uid(), 'sug_admin')
        or public.has_role(auth.uid(), 'sug_president')
        or public.has_role(auth.uid(), 'super_admin')
      );

    drop policy if exists "Users can insert own profile" on public.profiles;
    create policy "Users can insert own profile"
      on public.profiles for insert
      with check (id = auth.uid());

    drop policy if exists "Users can update own profile" on public.profiles;
    create policy "Users can update own profile"
      on public.profiles for update
      using (id = auth.uid())
      with check (id = auth.uid());
  end if;
end $$;

-- 2. Extend has_role helper cleanly for sug_president if needed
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
    where ur.user_id = _user_id
      and (
        ur.role = _role
        or (_role = 'super_admin' and ur.role in ('tech_admin', 'tech_manager', 'super_admin'))
        or (_role = 'sug_admin' and ur.role in ('sug_admin', 'sug_president'))
      )
  );
$$;

-- 3. Agent Invitations Registry (Invitation-Only Agent Onboarding)
create table if not exists public.agent_invitations (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null,
  whatsapp_number text not null,
  reference_number text,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'expired', 'suspended', 'revoked')),
  invited_by_user_id uuid,
  invited_by_name text,
  invited_by_role text,
  agent_user_id uuid,
  invited_at timestamptz not null default now(),
  last_sent_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  suspended_at timestamptz,
  revoked_at timestamptz,
  resent_count integer not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists unique_active_agent_invitation_email
  on public.agent_invitations (lower(email))
  where status in ('pending', 'accepted', 'suspended');

create index if not exists idx_agent_invitations_user_id
  on public.agent_invitations (agent_user_id);

alter table public.agent_invitations enable row level security;

drop policy if exists "Admins view agent invitations" on public.agent_invitations;
create policy "Admins view agent invitations"
  on public.agent_invitations for select
  using (
    public.has_role(auth.uid(), 'sug_admin')
    or public.has_role(auth.uid(), 'super_admin')
    or agent_user_id = auth.uid()
  );

-- Only trusted service_role Edge Functions may write/mutate agent_invitations
drop policy if exists "Admins manage agent invitations" on public.agent_invitations;
create policy "Service role manages agent invitations"
  on public.agent_invitations for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

-- 4. Remove any public Agent self-registration insert policy on agents
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'agents') then
    alter table public.agents add column if not exists reference_number text;
    alter table public.agents add column if not exists invitation_id uuid;
    alter table public.agents enable row level security;

    drop policy if exists "Agents apply for own account" on public.agents;
    drop policy if exists "Public agent application" on public.agents;
    drop policy if exists "Only admins or service role insert agents" on public.agents;
    create policy "Only admins or service role insert agents"
      on public.agents for insert
      with check (
        auth.role() = 'service_role'
        or public.has_role(auth.uid(), 'sug_admin')
        or public.has_role(auth.uid(), 'super_admin')
      );
  end if;
end $$;

-- 5. Safe Student Profile & Role Recovery RPC (never elevates to agent/admin)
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
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'user_roles') then
    select role into _existing_role
    from public.user_roles
    where user_id = _uid
    limit 1;

    if _existing_role is null then
      -- Only assign 'agent' if there is an active server-created invitation for this email; otherwise assign 'student'
      if exists (
        select 1 from public.agent_invitations ai
        where lower(ai.email) = lower(_email)
          and ai.status in ('pending', 'accepted')
      ) then
        insert into public.user_roles (user_id, role)
        values (_uid, 'agent')
        on conflict do nothing;
        _existing_role := 'agent';
      else
        insert into public.user_roles (user_id, role)
        values (_uid, 'student')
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
    'role', coalesce(_existing_role, 'student')
  );
end;
$$;

grant execute on function public.ensure_student_profile(text, text) to authenticated;

-- 6. Safe auth.users signup trigger (assigns 'student' by default; never trusts client role metadata)
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _full_name text;
  _wa text;
  _is_invited_agent boolean := false;
begin
  _full_name := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1));
  _wa := coalesce(nullif(trim(new.raw_user_meta_data->>'whatsapp_number'), ''), nullif(trim(new.raw_user_meta_data->>'phone'), ''));

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'profiles') then
    insert into public.profiles (id, full_name, email, whatsapp_number, phone, updated_at)
    values (new.id, _full_name, new.email, _wa, _wa, now())
    on conflict (id) do update
      set full_name = coalesce(nullif(public.profiles.full_name, ''), excluded.full_name),
          email = coalesce(nullif(public.profiles.email, ''), excluded.email),
          whatsapp_number = coalesce(nullif(public.profiles.whatsapp_number, ''), excluded.whatsapp_number),
          phone = coalesce(nullif(public.profiles.phone, ''), excluded.phone),
          updated_at = now();
  end if;

  select exists (
    select 1 from public.agent_invitations ai
    where lower(ai.email) = lower(new.email)
      and ai.status in ('pending', 'accepted')
  ) into _is_invited_agent;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'user_roles') then
    insert into public.user_roles (user_id, role)
    values (new.id, case when _is_invited_agent then 'agent' else 'student' end)
    on conflict do nothing;
  end if;

  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger where tgname = 'on_auth_user_created_absu_profile'
  ) then
    create trigger on_auth_user_created_absu_profile
      after insert on auth.users
      for each row execute function public.handle_new_auth_user();
  end if;
end $$;
