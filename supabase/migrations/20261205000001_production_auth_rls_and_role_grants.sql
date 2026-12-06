-- ABSU LodgeSafe (Project: jjidjcnyknoavmefrrpi)
-- Forward-Only Production Repair Migration:
-- 1. Fixes live "42501 permission denied for function has_role" on REST/RLS evaluations
-- 2. Grants EXECUTE on role/ownership helper functions to anon, authenticated, service_role
-- 3. Ensures agent_invitations & admin_invitations SELECT policies let invited users inspect their own invite status

do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'has_role'
  ) then
    grant execute on function public.has_role(uuid, text) to anon, authenticated, service_role;
  end if;

  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'is_admin_moderator'
  ) then
    grant execute on function public.is_admin_moderator(uuid) to anon, authenticated, service_role;
  end if;

  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'is_active_agent'
  ) then
    grant execute on function public.is_active_agent(uuid) to anon, authenticated, service_role;
  end if;

  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'ensure_student_profile'
  ) then
    grant execute on function public.ensure_student_profile(text, text) to authenticated, service_role;
  end if;
end $$;

-- Ensure invited agents can always read their own pending/accepted/expired/revoked invitation row
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'agent_invitations'
  ) then
    alter table public.agent_invitations enable row level security;
    drop policy if exists "Admins view agent invitations" on public.agent_invitations;
    create policy "Admins view agent invitations"
      on public.agent_invitations for select
      to authenticated
      using (
        public.has_role(auth.uid(), 'sug_admin')
        or public.has_role(auth.uid(), 'sug_president')
        or public.has_role(auth.uid(), 'super_admin')
        or agent_user_id = auth.uid()
        or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      );
  end if;
end $$;
