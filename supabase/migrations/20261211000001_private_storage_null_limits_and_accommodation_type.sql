-- ABSU LodgeSafe (Project: jjidjcnyknoavmefrrpi)
-- Non-destructive Forward Alignment Migration:
-- 1. Preserves existing private buckets (`lodge-images`, `room-images`, `lodge-videos`,
--    `road-media`, `property-documents`) with `public = false` and `file_size_limit = NULL`
--    (note: Supabase Free plan still enforces the 50 MB global upload ceiling).
-- 2. Safely ensures `accommodation_type` on `public.properties` without referencing
--    prototype-only columns unless they exist (`category`).
-- 3. Aligns `public.is_active_agent`, `public.is_property_owner_agent`, and
--    `public.can_agent_write_property_storage` to support `agents.id = properties.agent_id`,
--    `agents.user_id = auth.uid()`, `agents.application_status = 'approved'`,
--    and strict UUID paths (`AGENT_USER_UUID/PROPERTY_UUID/CATEGORY/FILENAME`).
-- 4. Preserves all historical `road-media` and `property-documents` data untouched.

-- 1. Update existing buckets non-destructively (never recreate or impose 5MB/15MB/100MB caps)
update storage.buckets
set
  public = false,
  file_size_limit = null,
  allowed_mime_types = array['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/avif']
where id in ('lodge-images', 'room-images');

update storage.buckets
set
  public = false,
  file_size_limit = null,
  allowed_mime_types = array['video/mp4', 'video/webm', 'video/quicktime']
where id = 'lodge-videos';

update storage.buckets
set
  public = false,
  file_size_limit = null
where id in ('road-media', 'property-documents');

-- 2. Support free-text Lodge Type on public.properties & optional doc requirement
do $$
declare
  v_constraint record;
  v_has_category boolean := false;
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'properties'
  ) then
    alter table public.properties add column if not exists accommodation_type text;

    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'properties'
        and column_name = 'category'
    ) into v_has_category;

    if v_has_category then
      execute $q$
        update public.properties
        set accommodation_type = coalesce(nullif(btrim(accommodation_type), ''), nullif(btrim(category), ''), 'Self Contain')
        where accommodation_type is null or btrim(accommodation_type) = ''
      $q$;
    else
      update public.properties
      set accommodation_type = 'Self Contain'
      where accommodation_type is null or btrim(accommodation_type) = '';
    end if;

    -- Make landlord_authorization_doc optional for simplified lodge submissions
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'properties'
        and column_name = 'landlord_authorization_doc'
    ) then
      alter table public.properties alter column landlord_authorization_doc drop not null;
    end if;

    -- Drop any legacy fixed CHECK constraint on `properties.category` if that column exists
    if v_has_category then
      for v_constraint in
        select con.conname
        from pg_constraint con
        join pg_class rel on rel.oid = con.conrelid
        join pg_namespace nsp on nsp.oid = rel.relnamespace
        where nsp.nspname = 'public'
          and rel.relname = 'properties'
          and con.contype = 'c'
          and pg_get_constraintdef(con.oid) ~* '\bcategory\b'
      loop
        execute format('alter table public.properties drop constraint if exists %I', v_constraint.conname);
      end loop;
    end if;
  end if;
end $$;

-- 3. Ensure `is_active_agent` accepts approved agents in `public.agents` as well as `user_roles`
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

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'agents') then
    select exists (
      select 1 from public.agents a
      where coalesce(to_jsonb(a)->>'user_id', to_jsonb(a)->>'owner_uid', '') = _user_id::text
        and lower(coalesce(to_jsonb(a)->>'application_status', to_jsonb(a)->>'status', '')) = 'approved'
    ) into v_found;
    if v_found then
      return true;
    end if;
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

-- 4. Align can_agent_write_property_storage preserving live/existing parameter names
do $$
declare
  v_arg_names text[];
  v_path_arg text := 'p_path';
  v_user_arg text := 'p_user';
begin
  select p.proargnames
  into v_arg_names
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'can_agent_write_property_storage'
  limit 1;

  if v_arg_names is not null and array_length(v_arg_names, 1) >= 2 then
    v_path_arg := v_arg_names[1];
    v_user_arg := v_arg_names[2];
  end if;

  execute format(
    $fn$
    create or replace function public.can_agent_write_property_storage(%I text, %I uuid)
    returns boolean
    language plpgsql
    stable
    security definer
    set search_path = public
    as $body$
    declare
      v_owner_segment text;
      v_prop_segment text;
      v_uuid_regex constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
    begin
      if %I is null or %I is null or btrim(%I) = '' then
        return false;
      end if;

      if public.is_admin_moderator(%I) then
        return true;
      end if;

      if not public.is_active_agent(%I) then
        return false;
      end if;

      v_owner_segment := split_part(%I, '/', 1);
      v_prop_segment := split_part(%I, '/', 2);

      if lower(v_owner_segment) <> lower(%I::text) then
        return false;
      end if;

      if not (v_prop_segment ~* v_uuid_regex) then
        return false;
      end if;

      return public.is_property_owner_agent(v_prop_segment, %I);
    end;
    $body$;
    $fn$,
    v_path_arg, v_user_arg,
    v_user_arg, v_path_arg, v_path_arg,
    v_user_arg,
    v_user_arg,
    v_path_arg, v_path_arg,
    v_user_arg,
    v_user_arg
  );
end $$;

grant execute on function public.can_agent_write_property_storage(text, uuid) to authenticated, service_role;
grant execute on function public.is_property_published_public(text) to anon, authenticated, service_role;
grant execute on function public.is_property_owner_agent(text, uuid) to anon, authenticated, service_role;
grant execute on function public.is_admin_moderator(uuid) to anon, authenticated, service_role;
grant execute on function public.is_active_agent(uuid) to anon, authenticated, service_role;
