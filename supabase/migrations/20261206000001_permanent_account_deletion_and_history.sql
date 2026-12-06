-- ABSU LodgeSafe (Project: jjidjcnyknoavmefrrpi)
-- Permanent Account Deletion, Multi-Role Preservation, Safe FK Detachment,
-- Business/Financial Record Preservation & Immutable Deletion Audit Trail
-- Forward-only, non-destructive migration.

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. PRESERVE MULTI-ROLE SYSTEM ON public.user_roles
--    Explicitly remove single-column unique index on user_roles(user_id)
--    so multi-role users (e.g. student + tech_admin) are preserved.
-- ============================================================================
drop index if exists public.idx_user_roles_unique_user_id;

do $$
declare
  v_idx record;
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'user_roles'
  ) then
    alter table public.user_roles drop constraint if exists user_roles_user_id_key;

    -- Drop any single-column unique index covering only (user_id)
    for v_idx in
      select i.relname as index_name
      from pg_index ix
      join pg_class t on t.oid = ix.indrelid
      join pg_namespace n on n.oid = t.relnamespace
      join pg_class i on i.oid = ix.indexrelid
      where n.nspname = 'public'
        and t.relname = 'user_roles'
        and ix.indisunique = true
        and ix.indisprimary = false
        and array_length(ix.indkey::int[], 1) = 1
        and exists (
          select 1 from pg_attribute a
          where a.attrelid = t.oid
            and a.attnum = (ix.indkey::int[])[1]
            and a.attname = 'user_id'
        )
    loop
      execute format('drop index if exists public.%I', v_idx.index_name);
    end loop;

    -- Deduplicate identical (user_id, role) pairs only, never collapsing distinct roles
    delete from public.user_roles a
    using public.user_roles b
    where a.ctid < b.ctid
      and a.user_id = b.user_id
      and a.role = b.role;

    create unique index if not exists idx_user_roles_user_id_role
      on public.user_roles (user_id, role);
  end if;
end $$;

-- ============================================================================
-- 2. HARDEN ROLE & RLS HELPERS AGAINST DELETED OR INACTIVE ACCOUNTS
--    Even if a stateless access JWT has not yet expired, deleted auth.users
--    or deactivated profiles/roles immediately fail RLS helper checks.
-- ============================================================================
create or replace function public.has_role(_user_id uuid, _role text)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select
    _user_id is not null
    and exists (
      select 1
      from auth.users au
      where au.id = _user_id
        and au.deleted_at is null
        and (au.banned_until is null or au.banned_until <= now())
    )
    and exists (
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
set search_path = public, auth
as $$
declare
  v_found boolean := false;
begin
  if _user_id is null then
    return false;
  end if;

  if not exists (
    select 1
    from auth.users au
    where au.id = _user_id
      and au.deleted_at is null
      and (au.banned_until is null or au.banned_until <= now())
  ) then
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
set search_path = public, auth
as $$
declare
  v_found boolean := false;
begin
  if _user_id is null then
    return false;
  end if;

  if not exists (
    select 1
    from auth.users au
    where au.id = _user_id
      and au.deleted_at is null
      and (au.banned_until is null or au.banned_until <= now())
  ) then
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

grant execute on function public.has_role(uuid, text) to anon, authenticated, service_role;
grant execute on function public.is_admin_moderator(uuid) to anon, authenticated, service_role;
grant execute on function public.is_active_agent(uuid) to anon, authenticated, service_role;

-- ============================================================================
-- 3. IMMUTABLE ACCOUNT DELETION AUDIT TABLE
--    Survives permanent user deletion and blocks UPDATE/DELETE via trigger.
-- ============================================================================
create table if not exists public.account_deletion_audit (
  id uuid primary key default gen_random_uuid(),
  target_user_id uuid not null,
  target_role text not null,
  target_roles_snapshot jsonb not null default '[]'::jsonb,
  target_name_snapshot text not null,
  target_email_snapshot text not null,
  target_email_masked text not null,
  target_email_hash text not null,
  registered_at_snapshot timestamptz,
  deleted_by_user_id uuid,
  deleted_by_name text not null,
  deleted_by_email text,
  deleted_by_role text not null,
  reason text not null,
  outcome text not null check (outcome in ('succeeded', 'failed', 'rejected')),
  error_message text,
  storage_objects_preserved integer not null default 0,
  records_preserved_summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_account_deletion_audit_created_at
  on public.account_deletion_audit (created_at desc);

create index if not exists idx_account_deletion_audit_target_user
  on public.account_deletion_audit (target_user_id);

create or replace function public.prevent_account_deletion_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'account_deletion_audit is immutable and cannot be updated or deleted.';
end;
$$;

drop trigger if exists trg_immutable_account_deletion_audit on public.account_deletion_audit;
create trigger trg_immutable_account_deletion_audit
  before update or delete on public.account_deletion_audit
  for each row execute function public.prevent_account_deletion_audit_mutation();

alter table public.account_deletion_audit enable row level security;

drop policy if exists "Tech admins read account deletion audit" on public.account_deletion_audit;
create policy "Tech admins read account deletion audit"
  on public.account_deletion_audit for select
  to authenticated
  using (public.has_role(auth.uid(), 'super_admin'));

drop policy if exists "Service role inserts account deletion audit" on public.account_deletion_audit;
create policy "Service role inserts account deletion audit"
  on public.account_deletion_audit for insert
  with check (auth.role() = 'service_role');

-- ============================================================================
-- 4. SAFE FOREIGN KEY ALIGNMENT ACROSS BUSINESS & IDENTITY TABLES
--    - Business, financial, property, landlord & audit records MUST NEVER
--      cascade-delete when a user account is permanently deleted.
--    - Identity tables (profiles, user_roles, notifications) safely cascade or
--      are explicitly removed during permanent deletion.
-- ============================================================================
do $$
declare
  v_fk record;
  v_table text;
  v_col text;
  v_col_nullable text;
  v_ref_target text;
begin
  for v_fk in
    select
      c.conname as constraint_name,
      rel.relname as table_name,
      att.attname as column_name,
      att.attnotnull as is_not_null,
      ref_ns.nspname || '.' || ref_rel.relname as ref_table,
      ref_att.attname as ref_column,
      c.confdeltype as del_type
    from pg_constraint c
    join pg_class rel on rel.oid = c.conrelid
    join pg_namespace ns on ns.oid = rel.relnamespace
    join pg_class ref_rel on ref_rel.oid = c.confrelid
    join pg_namespace ref_ns on ref_ns.oid = ref_rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = (c.conkey)[1]
    join pg_attribute ref_att on ref_att.attrelid = ref_rel.oid and ref_att.attnum = (c.confkey)[1]
    where c.contype = 'f'
      and ns.nspname = 'public'
      and array_length(c.conkey, 1) = 1
      and (
        (ref_ns.nspname = 'auth' and ref_rel.relname = 'users')
        or (ref_ns.nspname = 'public' and ref_rel.relname = 'profiles')
      )
  loop
    v_table := v_fk.table_name;
    v_col := v_fk.column_name;
    v_ref_target := format('%s(%I)', v_fk.ref_table, v_fk.ref_column);

    if v_table in ('profiles', 'user_roles', 'notifications', 'users') then
      -- Identity/session tables: ensure ON DELETE CASCADE so auth.admin.deleteUser cleanly cascades
      if v_fk.del_type <> 'c' then
        execute format('alter table public.%I drop constraint if exists %I', v_table, v_fk.constraint_name);
        execute format(
          'alter table public.%I add constraint %I foreign key (%I) references %s on delete cascade',
          v_table,
          v_fk.constraint_name,
          v_col,
          v_ref_target
        );
      end if;
    else
      -- Business, financial, property, landlord, support & audit tables:
      -- NEVER cascade delete; allow nullable reference + ON DELETE SET NULL
      if v_fk.del_type <> 'n' then
        execute format('alter table public.%I drop constraint if exists %I', v_table, v_fk.constraint_name);

        -- Make column nullable unless it is part of the table's primary key
        if v_fk.is_not_null and not exists (
          select 1
          from pg_index ix
          where ix.indrelid = format('public.%I', v_table)::regclass
            and ix.indisprimary = true
            and (
              select attnum from pg_attribute
              where attrelid = format('public.%I', v_table)::regclass
                and attname = v_col
            ) = any(ix.indkey::int[])
        ) then
          execute format('alter table public.%I alter column %I drop not null', v_table, v_col);
        end if;

        -- Only re-add ON DELETE SET NULL if column is nullable now
        select is_nullable into v_col_nullable
        from information_schema.columns
        where table_schema = 'public'
          and table_name = v_table
          and column_name = v_col;

        if v_col_nullable = 'YES' then
          execute format(
            'alter table public.%I add constraint %I foreign key (%I) references %s on delete set null',
            v_table,
            v_fk.constraint_name,
            v_col,
            v_ref_target
          );
        end if;
      end if;
    end if;
  end loop;
end $$;

-- ============================================================================
-- 5. TRUSTED SERVICE-ROLE-ONLY RPCs FOR PRE-DELETION SNAPSHOT / STORAGE DETACH
--    AND POST-DELETION PII ANONYMIZATION
-- ============================================================================
create or replace function public.prepare_user_for_permanent_deletion(_target_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_bookings_count integer := 0;
  v_payments_count integer := 0;
  v_transactions_count integer := 0;
  v_allocations_count integer := 0;
  v_settlements_count integer := 0;
  v_refunds_count integer := 0;
  v_disputes_count integer := 0;
  v_landlords_count integer := 0;
  v_properties_count integer := 0;
  v_rooms_count integer := 0;
  v_media_count integer := 0;
  v_docs_count integer := 0;
  v_audit_count integer := 0;
  v_storage_detached integer := 0;
  v_agent_ids text[] := array[]::text[];
  v_booking_ids text[] := array[]::text[];
  v_booking_refs text[] := array[]::text[];
  v_property_ids text[] := array[]::text[];
begin
  if _target_user_id is null then
    return jsonb_build_object('ok', false, 'error', 'target_user_id is required.');
  end if;

  -- Discover any linked agent IDs cleanly
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'agents') then
    select coalesce(array_agg(distinct coalesce(to_jsonb(a)->>'id', to_jsonb(a)->>'agent_id')), array[]::text[])
    into v_agent_ids
    from public.agents a
    where coalesce(to_jsonb(a)->>'user_id', to_jsonb(a)->>'owner_uid', '') = _target_user_id::text;
  end if;

  -- Count linked properties & rooms (preserved)
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'properties') then
    select
      count(*)::integer,
      coalesce(array_agg(distinct coalesce(to_jsonb(p)->>'id', to_jsonb(p)->>'property_id')), array[]::text[])
    into v_properties_count, v_property_ids
    from public.properties p
    where coalesce(to_jsonb(p)->>'agent_uid', '') = _target_user_id::text
       or coalesce(to_jsonb(p)->>'agent_id', '') = any(v_agent_ids)
       or coalesce(to_jsonb(p)->>'agent_id', '') = _target_user_id::text;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'rooms')
     and array_length(v_property_ids, 1) > 0 then
    select count(*)::integer into v_rooms_count
    from public.rooms r
    where r.property_id::text = any(v_property_ids);
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'landlords') then
    select count(*)::integer into v_landlords_count
    from public.landlords l
    where l.agent_id = _target_user_id::text
       or l.agent_id = any(v_agent_ids);
  end if;

  -- Count linked bookings, payments, transactions, allocations, settlements, refunds, disputes
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'bookings') then
    select
      count(*)::integer,
      coalesce(array_agg(distinct coalesce(to_jsonb(b)->>'id', to_jsonb(b)->>'booking_id')), array[]::text[]),
      coalesce(array_agg(distinct to_jsonb(b)->>'booking_reference'), array[]::text[])
    into v_bookings_count, v_booking_ids, v_booking_refs
    from public.bookings b
    where coalesce(to_jsonb(b)->>'student_id', to_jsonb(b)->>'student_uid', '') = _target_user_id::text
       or coalesce(to_jsonb(b)->>'agent_id', '') = any(v_agent_ids)
       or coalesce(to_jsonb(b)->>'agent_id', '') = _target_user_id::text;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'payments')
     and array_length(v_booking_ids, 1) > 0 then
    select count(*)::integer into v_payments_count
    from public.payments p
    where (to_jsonb(p)->>'booking_id') = any(v_booking_ids);
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'transactions') then
    select count(*)::integer into v_transactions_count
    from public.transactions t
    where t.student_uid = _target_user_id
       or (array_length(v_booking_refs, 1) > 0 and t.booking_reference = any(v_booking_refs));
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'commission_allocations')
     and array_length(v_booking_refs, 1) > 0 then
    select count(*)::integer into v_allocations_count
    from public.commission_allocations ca
    where ca.booking_reference = any(v_booking_refs);
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'settlements')
     and array_length(v_booking_ids, 1) > 0 then
    select count(*)::integer into v_settlements_count
    from public.settlements s
    where (to_jsonb(s)->>'booking_id') = any(v_booking_ids);
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'refunds') then
    select count(*)::integer into v_refunds_count
    from public.refunds r
    where coalesce(to_jsonb(r)->>'student_id', '') = _target_user_id::text
       or (array_length(v_booking_ids, 1) > 0 and (to_jsonb(r)->>'booking_id') = any(v_booking_ids));
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'disputes') then
    select count(*)::integer into v_disputes_count
    from public.disputes d
    where coalesce(to_jsonb(d)->>'student_id', '') = _target_user_id::text
       or coalesce(to_jsonb(d)->>'agent_id', '') = any(v_agent_ids)
       or (array_length(v_booking_ids, 1) > 0 and (to_jsonb(d)->>'booking_id') = any(v_booking_ids));
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'property_media') then
    select count(*)::integer into v_media_count
    from public.property_media pm
    where pm.uploaded_by = _target_user_id
       or (array_length(v_property_ids, 1) > 0 and pm.property_id = any(v_property_ids));
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'property_documents') then
    select count(*)::integer into v_docs_count
    from public.property_documents pd
    where pd.agent_uid = _target_user_id
       or (array_length(v_property_ids, 1) > 0 and pd.property_id = any(v_property_ids));
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'audit_logs') then
    select count(*)::integer into v_audit_count
    from public.audit_logs al
    where coalesce(to_jsonb(al)->>'actor_id', '') = _target_user_id::text
       or coalesce(to_jsonb(al)->>'target_id', '') = _target_user_id::text;
  end if;

  -- Detach storage.objects ownership cleanly WITHOUT deleting lodge/room media,
  -- property documents, or payment evidence files from Supabase Storage buckets.
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    update storage.objects
    set owner = null,
        owner_id = null
    where owner = _target_user_id
       or owner_id = _target_user_id::text;
    get diagnostics v_storage_detached = row_count;
  end if;

  return jsonb_build_object(
    'ok', true,
    'storageObjectsPreserved', v_storage_detached,
    'recordsPreservedSummary', jsonb_build_object(
      'bookings', v_bookings_count,
      'payments', v_payments_count,
      'transactions', v_transactions_count,
      'commissionAllocations', v_allocations_count,
      'settlements', v_settlements_count,
      'refunds', v_refunds_count,
      'disputes', v_disputes_count,
      'landlords', v_landlords_count,
      'properties', v_properties_count,
      'rooms', v_rooms_count,
      'propertyMedia', v_media_count,
      'propertyDocuments', v_docs_count,
      'auditLogs', v_audit_count
    )
  );
end;
$$;

create or replace function public.finalize_user_permanent_deletion(
  _target_user_id uuid,
  _target_email text,
  _anonymized_label text,
  _anonymized_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_norm_email text := lower(btrim(coalesce(_target_email, '')));
begin
  if _target_user_id is null then
    return jsonb_build_object('ok', false, 'error', 'target_user_id is required.');
  end if;

  -- 1. Anonymize & detach personal agent KYC PII while preserving agent row ID for properties/ledger
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'agents') then
    begin
      if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agents' and column_name = 'user_id') then
        update public.agents
        set user_id = null
        where user_id = _target_user_id;
      end if;
    exception when others then null;
    end;

    begin
      update public.agents
      set full_name = coalesce(nullif(_anonymized_label, ''), 'Former Verified Agent'),
          email = coalesce(nullif(_anonymized_email, ''), 'deleted-agent@anonymized.local'),
          status = 'banned',
          ban_reason = 'Account permanently deleted by Platform Technician',
          banned_at = coalesce(banned_at, now())
      where (to_jsonb(agents)->>'user_id') = _target_user_id::text
         or (v_norm_email <> '' and lower(coalesce(to_jsonb(agents)->>'email', '')) = v_norm_email);
    exception when others then null;
    end;

    begin
      if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agents' and column_name = 'whatsapp_number') then
        update public.agents set whatsapp_number = null
        where lower(coalesce(email, '')) = lower(_anonymized_email);
      end if;
      if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agents' and column_name = 'phone') then
        update public.agents set phone = 'REDACTED'
        where lower(coalesce(email, '')) = lower(_anonymized_email);
      end if;
    exception when others then null;
    end;
  end if;

  -- 2. Detach & anonymize agent_uid on properties while preserving lodges, rooms, landlords & media
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'properties') then
    begin
      if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'properties' and column_name = 'agent_uid') then
        update public.properties
        set agent_uid = null
        where agent_uid = _target_user_id;
      end if;
    exception when others then null;
    end;
  end if;

  -- 3. Preserve bookings, payment reports & transactions safely (nullable student ref, PII anonymized)
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'bookings') then
    begin
      if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'student_whatsapp') then
        update public.bookings
        set student_whatsapp = null
        where (to_jsonb(bookings)->>'student_id') = _target_user_id::text;
      end if;
      if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'student_id') then
        update public.bookings
        set student_id = null
        where student_id = _target_user_id;
      end if;
    exception when others then null;
    end;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'support_tickets') then
    update public.support_tickets
    set user_id = null,
        user_name = 'Deleted Account',
        user_email = _anonymized_email
    where user_id = _target_user_id;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'support_messages') then
    update public.support_messages
    set sender_id = null,
        sender_name = 'Deleted Account'
    where sender_id = _target_user_id;
  end if;

  -- 4. Remove identity, role, invitation & personal notification records
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'agent_invitations') then
    delete from public.agent_invitations
    where agent_user_id = _target_user_id
       or (v_norm_email <> '' and lower(email) = v_norm_email);
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'admin_invitations') then
    delete from public.admin_invitations
    where target_user_id = _target_user_id
       or (v_norm_email <> '' and lower(email) = v_norm_email);
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'notifications') then
    begin
      if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'recipient_id') then
        delete from public.notifications where recipient_id = _target_user_id;
      end if;
    exception when others then null;
    end;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'user_roles') then
    delete from public.user_roles where user_id = _target_user_id;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'profiles') then
    delete from public.profiles where id = _target_user_id;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'users') then
    begin
      if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'users' and column_name = 'uid') then
        delete from public.users where uid = _target_user_id;
      elsif exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'users' and column_name = 'id') then
        delete from public.users where id = _target_user_id;
      end if;
    exception when others then null;
    end;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.prepare_user_for_permanent_deletion(uuid) from public, anon, authenticated;
grant execute on function public.prepare_user_for_permanent_deletion(uuid) to service_role;

revoke all on function public.finalize_user_permanent_deletion(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.finalize_user_permanent_deletion(uuid, text, text, text) to service_role;
