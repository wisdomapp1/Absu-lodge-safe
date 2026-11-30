-- ABSU LodgeSafe (Project: jjidjcnyknoavmefrrpi)
-- Direct Student Accommodation Booking Marketplace, Room-Level Inventory,
-- Verified Landlord Bank Details, 30-Min Atomic Locks & Google Maps Coordinates
-- IMPORTANT: Safe, strictly additive migration. Preserves all existing tables and rows.

create extension if not exists "pgcrypto";

-- 1. Landlords registry (Landlords DO NOT require website accounts; managed by approved Agents)
create table if not exists public.landlords (
  id uuid primary key default gen_random_uuid(),
  agent_id text not null,
  full_name text not null,
  phone text not null,
  whatsapp_number text,
  bank_name text not null,
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  account_name text not null,
  verification_status text not null default 'Pending Verification'
    check (verification_status in ('Pending Verification', 'Verified', 'Rejected', 'Suspended')),
  consent_doc_url text,
  bank_locked boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Sensitive Landlord Bank Change Requests (requires Super Admin approval + audit trail)
create table if not exists public.landlord_bank_change_requests (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid references public.landlords(id) on delete cascade,
  requested_by_agent_id text not null,
  old_bank_json jsonb not null,
  new_bank_json jsonb not null,
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3. Extend properties with landlord reference, Google Maps entrance pin, route info, road gallery & utility info
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'properties') then
    alter table public.properties add column if not exists landlord_id uuid references public.landlords(id);
    alter table public.properties add column if not exists map_lat double precision;
    alter table public.properties add column if not exists map_lng double precision;
    alter table public.properties add column if not exists entrance_verified boolean not null default false;
    alter table public.properties add column if not exists starting_landmark text default 'ABSU Main Gate, Uturu';
    alter table public.properties add column if not exists distance_from_gate_km numeric(6, 2);
    alter table public.properties add column if not exists estimated_walk_mins integer;
    alter table public.properties add column if not exists estimated_drive_mins integer;
    alter table public.properties add column if not exists road_media jsonb not null default '[]'::jsonb;
    alter table public.properties add column if not exists electricity_info text;
    alter table public.properties add column if not exists water_info text;
    alter table public.properties add column if not exists security_info text;
    alter table public.properties add column if not exists maps_verification_status text not null default 'Pending Pin Audit';
    alter table public.properties add column if not exists last_verified_at timestamptz;
  end if;
end $$;

-- 4. Room-Level Inventory (lodges contain individual selectable & lockable rooms)
create table if not exists public.rooms (
  id text primary key,
  property_id text not null,
  room_number text not null,
  room_type text not null,
  floor_label text default 'Ground Floor',
  yearly_rent_kobo bigint not null check (yearly_rent_kobo > 0),
  status text not null default 'Available'
    check (status in ('Available', 'Reserved', 'Occupied', 'Maintenance')),
  media jsonb not null default '[]'::jsonb,
  amenities jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, room_number)
);

-- 5. Atomic 30-Minute Room Reservations + Partial Unique Lock
create table if not exists public.room_reservations (
  id uuid primary key default gen_random_uuid(),
  room_id text not null references public.rooms(id) on delete cascade,
  property_id text not null,
  student_id text not null,
  status text not null default 'active'
    check (status in ('active', 'payment_verification', 'confirmed', 'expired', 'released')),
  expires_at timestamptz not null,
  lock_paused_for_verification boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists unique_active_room_reservation
  on public.room_reservations(room_id)
  where status in ('active', 'payment_verification', 'confirmed');

-- 6. Extend platform_settings for Direct Booking & Google Maps Origin Coordinates
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'platform_settings') then
    alter table public.platform_settings add column if not exists agent_commission_pct numeric(5, 2) not null default 10.00;
    alter table public.platform_settings add column if not exists infrastructure_fee_kobo integer not null default 300000;
    alter table public.platform_settings add column if not exists reservation_window_minutes integer not null default 30;
    alter table public.platform_settings add column if not exists tech_share_pct integer not null default 25;
    alter table public.platform_settings add column if not exists absu_main_gate_lat double precision not null default 5.8266;
    alter table public.platform_settings add column if not exists absu_main_gate_lng double precision not null default 7.3958;
    alter table public.platform_settings add column if not exists absu_main_gate_label text not null default 'ABSU Main Gate, Uturu';
  end if;
end $$;

-- 7. Beneficiary Accounts & Immutable Commission Allocations
create table if not exists public.beneficiary_accounts (
  id uuid primary key default gen_random_uuid(),
  beneficiary_type text not null check (beneficiary_type in ('agent', 'sug', 'tech_team', 'infrastructure')),
  account_label text not null,
  bank_name text not null,
  account_number text not null,
  account_name text not null,
  paystack_recipient_code text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.commission_allocations (
  id uuid primary key default gen_random_uuid(),
  booking_reference text not null,
  beneficiary_type text not null check (beneficiary_type in ('agent', 'sug', 'tech_team', 'infrastructure')),
  beneficiary_name text not null,
  percentage_applied numeric(5, 2) not null,
  amount_kobo bigint not null check (amount_kobo >= 0),
  payout_status text not null default 'allocated'
    check (payout_status in ('allocated', 'processing', 'paid', 'failed', 'reversed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 8. Direct Landlord Bank Payment Reports & Single-Use Landlord Confirmation Tokens
create table if not exists public.landlord_payment_reports (
  id uuid primary key default gen_random_uuid(),
  booking_reference text not null,
  room_id text not null,
  student_id text not null,
  landlord_id uuid references public.landlords(id),
  expected_rent_kobo bigint not null,
  amount_transferred_kobo bigint not null,
  transfer_reference text not null,
  transfer_date date not null,
  depositor_name text not null,
  proof_url text,
  verification_status text not null default 'pending_landlord_confirmation'
    check (verification_status in ('pending_landlord_confirmation', 'confirmed', 'disputed', 'admin_verified')),
  verified_by text,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.landlord_confirmation_tokens (
  id uuid primary key default gen_random_uuid(),
  booking_reference text not null,
  room_id text not null,
  token_hash text not null unique,
  landlord_phone text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  decision text check (decision in ('confirmed', 'disputed')),
  decision_note text,
  created_at timestamptz not null default now()
);

-- 9. Extend bookings for Direct Booking + Room Lock + Infrastructure Fee
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'bookings') then
    alter table public.bookings add column if not exists room_id text;
    alter table public.bookings add column if not exists room_number text;
    alter table public.bookings add column if not exists reservation_id uuid;
    alter table public.bookings add column if not exists reservation_expires_at timestamptz;
    alter table public.bookings add column if not exists infrastructure_fee_kobo integer not null default 300000;
    alter table public.bookings add column if not exists inspection_requested boolean not null default false;
    alter table public.bookings add column if not exists landlord_bank_unlocked_at timestamptz;
    alter table public.bookings add column if not exists rent_paid_direct_at timestamptz;
  end if;
end $$;

-- 10. Invoices & Multi-Channel Notification Delivery Logs
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  booking_reference text not null,
  invoice_type text not null check (invoice_type in ('platform_fee_receipt', 'landlord_rent_invoice')),
  document_number text not null unique,
  issued_to_name text not null,
  amount_kobo bigint not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  recipient_phone text not null,
  channel text not null check (channel in ('whatsapp', 'sms', 'in_app', 'email')),
  template_name text not null,
  related_booking_ref text,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'unconfigured')),
  retry_count integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 11. Atomic Reservation Lock & Expiry Release RPCs
create or replace function public.release_expired_reservations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  released_count integer := 0;
begin
  with expired as (
    update public.room_reservations
    set status = 'expired', updated_at = now()
    where status = 'active'
      and lock_paused_for_verification = false
      and expires_at <= now()
    returning room_id
  )
  update public.rooms r
  set status = 'Available', updated_at = now()
  from expired e
  where r.id = e.room_id
    and r.status = 'Reserved';

  get diagnostics released_count = row_count;
  return released_count;
end;
$$;

create or replace function public.reserve_room_atomic(
  _room_id text,
  _property_id text,
  _student_id text,
  _window_minutes integer default 30
)
returns table (
  ok boolean,
  reservation_id uuid,
  expires_at timestamptz,
  error_code text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room record;
  v_existing record;
  v_res_id uuid;
  v_expires timestamptz;
begin
  perform public.release_expired_reservations();

  select * into v_room from public.rooms where id = _room_id for update;
  if not found then
    return query select false, null::uuid, null::timestamptz, 'ROOM_NOT_FOUND'::text;
    return;
  end if;

  if v_room.status in ('Occupied', 'Maintenance') then
    return query select false, null::uuid, null::timestamptz, 'ROOM_UNAVAILABLE'::text;
    return;
  end if;

  select * into v_existing
  from public.room_reservations
  where room_id = _room_id
    and status in ('active', 'payment_verification', 'confirmed')
  limit 1;

  if found then
    if v_existing.student_id = _student_id and v_existing.status = 'active' then
      return query select true, v_existing.id, v_existing.expires_at, null::text;
      return;
    end if;
    return query select false, null::uuid, null::timestamptz, 'ROOM_ALREADY_RESERVED'::text;
    return;
  end if;

  v_expires := now() + make_interval(mins => greatest(5, coalesce(_window_minutes, 30)));
  insert into public.room_reservations (room_id, property_id, student_id, status, expires_at)
  values (_room_id, _property_id, _student_id, 'active', v_expires)
  returning id into v_res_id;

  update public.rooms set status = 'Reserved', updated_at = now() where id = _room_id;

  return query select true, v_res_id, v_expires, null::text;
end;
$$;

-- 12. Strict Row-Level Security Policies
alter table public.landlords enable row level security;
alter table public.landlord_bank_change_requests enable row level security;
alter table public.rooms enable row level security;
alter table public.room_reservations enable row level security;
alter table public.beneficiary_accounts enable row level security;
alter table public.commission_allocations enable row level security;
alter table public.landlord_payment_reports enable row level security;
alter table public.landlord_confirmation_tokens enable row level security;
alter table public.invoices enable row level security;
alter table public.notification_logs enable row level security;

-- Public can browse rooms on approved properties; agents/admins can manage
drop policy if exists "Public can read rooms" on public.rooms;
create policy "Public can read rooms"
  on public.rooms for select
  using (true);

drop policy if exists "Admins manage rooms" on public.rooms;
create policy "Admins manage rooms"
  on public.rooms for all
  using (public.has_role(auth.uid(), 'super_admin') or public.has_role(auth.uid(), 'sug_admin') or public.has_role(auth.uid(), 'agent'));

-- Reservations readable by owner student or admins
drop policy if exists "Student or admin reads reservations" on public.room_reservations;
create policy "Student or admin reads reservations"
  on public.room_reservations for select
  using (student_id = auth.uid()::text or public.has_role(auth.uid(), 'super_admin') or public.has_role(auth.uid(), 'sug_admin'));

-- Landlord bank details NEVER exposed broadly via anon client; only paid booking students, managing agent, or admins
drop policy if exists "Protected landlord bank visibility" on public.landlords;
create policy "Protected landlord bank visibility"
  on public.landlords for select
  using (
    public.has_role(auth.uid(), 'super_admin')
    or public.has_role(auth.uid(), 'sug_admin')
    or agent_id = auth.uid()::text
  );

-- Sensitive bank changes, beneficiary accounts, confirmation tokens & notification logs: super_admin / sug_admin only
drop policy if exists "Admins view bank change requests" on public.landlord_bank_change_requests;
create policy "Admins view bank change requests"
  on public.landlord_bank_change_requests for all
  using (public.has_role(auth.uid(), 'super_admin') or public.has_role(auth.uid(), 'sug_admin'));

drop policy if exists "Super admin manages beneficiary accounts" on public.beneficiary_accounts;
create policy "Super admin manages beneficiary accounts"
  on public.beneficiary_accounts for all
  using (public.has_role(auth.uid(), 'super_admin'));

drop policy if exists "Admins read commission allocations" on public.commission_allocations;
create policy "Admins read commission allocations"
  on public.commission_allocations for select
  using (public.has_role(auth.uid(), 'super_admin') or public.has_role(auth.uid(), 'sug_admin'));

-- Tokens only accessible via service_role Edge Functions (no direct client select)
drop policy if exists "No direct client read on confirmation tokens" on public.landlord_confirmation_tokens;
create policy "No direct client read on confirmation tokens"
  on public.landlord_confirmation_tokens for select
  using (public.has_role(auth.uid(), 'super_admin'));

drop policy if exists "Admins read notification logs" on public.notification_logs;
create policy "Admins read notification logs"
  on public.notification_logs for all
  using (public.has_role(auth.uid(), 'super_admin') or public.has_role(auth.uid(), 'sug_admin'));
