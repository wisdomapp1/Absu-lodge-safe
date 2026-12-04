-- ABSU LodgeSafe (Project: jjidjcnyknoavmefrrpi)
-- Additive Migration: AI Customer Care & Human Support Ticket System
-- 1. support_tickets (with auto SUP-YYYYMMDD-NNNN reference generation)
-- 2. support_messages (supporting public replies + staff-only is_internal notes)
-- 3. support_ai_conversations (audit & escalation context persistence)
-- 4. Strict RLS + update-guard triggers isolating student/agent tickets, SUG queue vs Tech central inbox
-- 5. Additive notifications support linking & realtime publication

create extension if not exists "pgcrypto";

create sequence if not exists public.support_ticket_seq start 1001;

create or replace function public.next_support_ticket_number()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  _seq bigint;
  _date_str text;
begin
  _seq := nextval('public.support_ticket_seq');
  _date_str := to_char(timezone('UTC', now()), 'YYYYMMDD');
  return 'SUP-' || _date_str || '-' || lpad(_seq::text, 4, '0');
end;
$$;

grant execute on function public.next_support_ticket_number() to authenticated, anon;

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_number text not null unique default public.next_support_ticket_number(),
  user_id uuid references auth.users(id) on delete set null,
  user_name text not null,
  user_email text not null,
  user_role text not null default 'student'
    check (user_role in ('guest', 'student', 'agent', 'sug_admin', 'sug_president', 'super_admin', 'tech_manager', 'tech_admin')),
  subject text not null,
  original_question text not null,
  ai_conversation_summary text not null default '',
  category text not null default 'General Inquiry'
    check (category in (
      'Booking & Reservations',
      'Payments & Verification',
      'Refunds & Disputes',
      'Lodge Listings & Rooms',
      'Agent Onboarding & KYC',
      'SUG Governance & Approvals',
      'Account & Login Access',
      'Landlord Bank & Rent Transfer',
      'Media & Storage Uploads',
      'Technical Bug / Error',
      'General Inquiry'
    )),
  priority text not null default 'Normal'
    check (priority in ('Critical', 'High', 'Normal', 'Low')),
  status text not null default 'New'
    check (status in ('New', 'In Progress', 'Awaiting User', 'Resolved', 'Closed')),
  assigned_queue text not null default 'tech_support'
    check (assigned_queue in ('tech_support', 'sug_support', 'agent_operations')),
  assigned_admin_id uuid,
  assigned_admin_name text,
  unread_by_user boolean not null default false,
  unread_by_staff boolean not null default true,
  related_booking_ref text,
  related_property_id text,
  escalation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists idx_support_tickets_user_id on public.support_tickets (user_id, updated_at desc);
create index if not exists idx_support_tickets_queue_status on public.support_tickets (assigned_queue, status, updated_at desc);
create index if not exists idx_support_tickets_number on public.support_tickets (ticket_number);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  sender_id uuid,
  sender_name text not null,
  sender_role text not null default 'student',
  sender_type text not null default 'user'
    check (sender_type in ('user', 'ai', 'tech_admin', 'sug_admin', 'system')),
  body text not null,
  is_internal boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_support_messages_ticket on public.support_messages (ticket_id, created_at asc);

create table if not exists public.support_ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  user_role text not null default 'guest',
  session_key text not null,
  messages_json jsonb not null default '[]'::jsonb,
  escalated_ticket_id uuid references public.support_tickets(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_support_ai_conversations_user on public.support_ai_conversations (user_id, updated_at desc);

-- Trigger: prevent non-admin users from altering sensitive ticket fields (queue, priority, owner, assignment)
create or replace function public.enforce_support_ticket_update_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.has_role(auth.uid(), 'super_admin') then
    new.updated_at := now();
    return new;
  end if;

  if public.has_role(auth.uid(), 'sug_admin') and old.assigned_queue = 'sug_support' then
    new.user_id := old.user_id;
    new.ticket_number := old.ticket_number;
    new.updated_at := now();
    return new;
  end if;

  -- Ticket owner may only clear unread_by_user or send a follow-up (re-marking unread_by_staff / reopening from Awaiting User/Resolved)
  if auth.uid() = old.user_id then
    new.user_id := old.user_id;
    new.user_role := old.user_role;
    new.ticket_number := old.ticket_number;
    new.assigned_queue := old.assigned_queue;
    new.assigned_admin_id := old.assigned_admin_id;
    new.assigned_admin_name := old.assigned_admin_name;
    new.priority := old.priority;
    new.category := old.category;
    new.updated_at := now();
    return new;
  end if;

  raise exception 'Unauthorized ticket modification';
end;
$$;

drop trigger if exists trg_enforce_support_ticket_update_guard on public.support_tickets;
create trigger trg_enforce_support_ticket_update_guard
  before update on public.support_tickets
  for each row execute function public.enforce_support_ticket_update_guard();

-- Enable strict Row Level Security
alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
alter table public.support_ai_conversations enable row level security;

-- Policies for support_tickets
drop policy if exists "Support tickets scoped read" on public.support_tickets;
create policy "Support tickets scoped read"
  on public.support_tickets for select
  to authenticated
  using (
    public.has_role(auth.uid(), 'super_admin')
    or (public.has_role(auth.uid(), 'sug_admin') and assigned_queue = 'sug_support')
    or user_id = auth.uid()
  );

drop policy if exists "Support tickets user insert" on public.support_tickets;
create policy "Support tickets user insert"
  on public.support_tickets for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and status = 'New'
  );

drop policy if exists "Support tickets scoped update" on public.support_tickets;
create policy "Support tickets scoped update"
  on public.support_tickets for update
  to authenticated
  using (
    public.has_role(auth.uid(), 'super_admin')
    or (public.has_role(auth.uid(), 'sug_admin') and assigned_queue = 'sug_support')
    or user_id = auth.uid()
  );

drop policy if exists "Service role full access support_tickets" on public.support_tickets;
create policy "Service role full access support_tickets"
  on public.support_tickets for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

-- Policies for support_messages (CRITICAL: users NEVER see is_internal = true)
drop policy if exists "Support messages scoped read" on public.support_messages;
create policy "Support messages scoped read"
  on public.support_messages for select
  to authenticated
  using (
    exists (
      select 1
      from public.support_tickets t
      where t.id = support_messages.ticket_id
        and (
          public.has_role(auth.uid(), 'super_admin')
          or (public.has_role(auth.uid(), 'sug_admin') and t.assigned_queue = 'sug_support')
          or (t.user_id = auth.uid() and support_messages.is_internal = false)
        )
    )
  );

drop policy if exists "Support messages user insert" on public.support_messages;
create policy "Support messages user insert"
  on public.support_messages for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.support_tickets t
      where t.id = support_messages.ticket_id
        and (
          public.has_role(auth.uid(), 'super_admin')
          or (public.has_role(auth.uid(), 'sug_admin') and t.assigned_queue = 'sug_support')
          or (
            t.user_id = auth.uid()
            and support_messages.is_internal = false
            and support_messages.sender_type in ('user', 'ai')
            and (support_messages.sender_id is null or support_messages.sender_id = auth.uid())
          )
        )
    )
  );

drop policy if exists "Service role full access support_messages" on public.support_messages;
create policy "Service role full access support_messages"
  on public.support_messages for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

-- Policies for support_ai_conversations
drop policy if exists "Users manage own support AI conversations" on public.support_ai_conversations;
create policy "Users manage own support AI conversations"
  on public.support_ai_conversations for all
  to authenticated
  using (
    user_id = auth.uid()
    or public.has_role(auth.uid(), 'super_admin')
  )
  with check (
    user_id = auth.uid()
    or public.has_role(auth.uid(), 'super_admin')
  );

drop policy if exists "Service role full access support_ai_conversations" on public.support_ai_conversations;
create policy "Service role full access support_ai_conversations"
  on public.support_ai_conversations for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

-- Additive metadata column on notifications if table exists
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'notifications') then
    alter table public.notifications add column if not exists category text;
    alter table public.notifications add column if not exists related_ticket_id uuid;
  end if;
end $$;

-- Add support tables to realtime publication cleanly
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.support_tickets;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.support_messages;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
