-- ABSU LodgeSafe (Project: jjidjcnyknoavmefrrpi)
-- Terms, Conditions, Policies, Versioning, Acceptances, Audit & Student Split Isolation Migration
-- Non-destructive, idempotent, preserves permanent account deletion via ON DELETE SET NULL.

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. POLICY DOCUMENTS TABLE
-- ============================================================================
create table if not exists public.policy_documents (
  id text primary key,
  slug text not null unique,
  document_number integer not null,
  title text not null,
  category text not null check (category in ('legal_general', 'booking_payments', 'property_agents', 'safety_support')),
  summary text not null,
  audience_roles text[] not null default array['public']::text[],
  governance_owner text not null default 'tech_admin' check (governance_owner in ('tech_admin', 'sug_admin', 'joint')),
  is_internal_governance boolean not null default false,
  contains_internal_split boolean not null default false,
  is_mandatory_signup boolean not null default false,
  is_mandatory_onboarding boolean not null default false,
  is_mandatory_booking boolean not null default false,
  is_mandatory_listing boolean not null default false,
  has_pending_decisions boolean not null default false,
  pending_decision_notes text,
  display_order integer not null default 1,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_policy_documents_category_order
  on public.policy_documents (category, display_order);

-- ============================================================================
-- 2. POLICY VERSIONS TABLE (Published versions are immutable)
-- ============================================================================
create table if not exists public.policy_versions (
  id text primary key,
  policy_id text not null references public.policy_documents(id) on delete restrict,
  version_number text not null,
  status text not null check (status in ('draft', 'published', 'retired')),
  effective_date date not null default current_date,
  last_updated date not null default current_date,
  change_summary text not null default '',
  requires_reacceptance boolean not null default false,
  sections jsonb not null default '[]'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text not null default 'System',
  published_by uuid references auth.users(id) on delete set null,
  published_by_name text,
  published_at timestamptz,
  retired_at timestamptz,
  created_at timestamptz not null default now(),
  unique (policy_id, version_number)
);

-- At most one active published version and one draft per policy
create unique index if not exists idx_policy_versions_one_published
  on public.policy_versions (policy_id)
  where status = 'published';

create unique index if not exists idx_policy_versions_one_draft
  on public.policy_versions (policy_id)
  where status = 'draft';

create index if not exists idx_policy_versions_policy_status
  on public.policy_versions (policy_id, status, created_at desc);

create or replace function public.enforce_policy_version_immutability()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.status in ('published', 'retired') then
      raise exception 'Published or retired policy versions are immutable historical records and cannot be deleted.';
    end if;
    return old;
  end if;

  -- Allow PostgreSQL ON DELETE SET NULL cleanup when a creator/publisher account is permanently deleted
  if new.version_number = old.version_number
     and new.status = old.status
     and new.effective_date = old.effective_date
     and new.last_updated = old.last_updated
     and new.change_summary = old.change_summary
     and new.requires_reacceptance = old.requires_reacceptance
     and new.sections = old.sections
     and new.published_at is not distinct from old.published_at
     and new.retired_at is not distinct from old.retired_at
     and (
       (old.created_by is not null and new.created_by is null)
       or (old.published_by is not null and new.published_by is null)
     ) then
    return new;
  end if;

  if old.status = 'retired' then
    raise exception 'Retired policy versions are strictly immutable.';
  end if;

  if old.status = 'published' then
    -- Only permitted transition for a published version is retiring it without mutating historical content
    if new.status = 'retired'
       and new.policy_id = old.policy_id
       and new.version_number = old.version_number
       and new.effective_date = old.effective_date
       and new.sections = old.sections
       and new.requires_reacceptance = old.requires_reacceptance then
      new.retired_at := coalesce(new.retired_at, now());
      return new;
    end if;
    raise exception 'Published policy versions cannot be overwritten. Create a new draft version instead.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_policy_versions_immutability on public.policy_versions;
create trigger trg_policy_versions_immutability
  before update or delete on public.policy_versions
  for each row execute function public.enforce_policy_version_immutability();

-- ============================================================================
-- 3. POLICY ACCEPTANCES TABLE (Append-only; survives account deletion)
-- ============================================================================
create table if not exists public.policy_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  user_email_snapshot text not null default '',
  user_name_snapshot text,
  user_role text not null,
  policy_id text not null references public.policy_documents(id) on delete restrict,
  policy_slug text not null,
  policy_title text not null,
  policy_version_id text not null references public.policy_versions(id) on delete restrict,
  version_number text not null,
  acceptance_context text not null check (
    acceptance_context in (
      'student_signup',
      'agent_onboarding',
      'admin_onboarding',
      'booking_checkout',
      'lodge_submission',
      'policy_reacceptance'
    )
  ),
  related_entity_id text,
  accepted_at timestamptz not null default now()
);

create index if not exists idx_policy_acceptances_user_version
  on public.policy_acceptances (user_id, policy_version_id, accepted_at desc);

create index if not exists idx_policy_acceptances_policy_version
  on public.policy_acceptances (policy_id, policy_version_id);

create unique index if not exists idx_policy_acceptances_dedupe
  on public.policy_acceptances (
    user_id,
    policy_version_id,
    acceptance_context,
    coalesce(related_entity_id, '')
  )
  where user_id is not null;

create or replace function public.prevent_policy_acceptance_mutation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Allow ON DELETE SET NULL when an account is permanently deleted
  if tg_op = 'UPDATE'
     and old.user_id is not null
     and new.user_id is null
     and new.policy_version_id = old.policy_version_id
     and new.acceptance_context = old.acceptance_context
     and new.accepted_at = old.accepted_at then
    return new;
  end if;
  raise exception 'policy_acceptances records are immutable legal evidence.';
end;
$$;

drop trigger if exists trg_policy_acceptances_immutable on public.policy_acceptances;
create trigger trg_policy_acceptances_immutable
  before update or delete on public.policy_acceptances
  for each row execute function public.prevent_policy_acceptance_mutation();

-- ============================================================================
-- 4. POLICY AUDIT LOGS TABLE (Append-only)
-- ============================================================================
create table if not exists public.policy_audit_logs (
  id uuid primary key default gen_random_uuid(),
  policy_id text not null references public.policy_documents(id) on delete restrict,
  policy_slug text not null,
  version_id text,
  version_number text,
  actor_id uuid references auth.users(id) on delete set null,
  actor_name text not null,
  actor_role text not null,
  action text not null check (
    action in (
      'policy_created',
      'draft_saved',
      'version_created',
      'version_published',
      'version_retired',
      'policy_accepted'
    )
  ),
  details text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_policy_audit_logs_policy_time
  on public.policy_audit_logs (policy_id, created_at desc);

create or replace function public.prevent_policy_audit_mutation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and old.actor_id is not null
     and new.actor_id is null
     and new.action = old.action
     and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'policy_audit_logs are append-only.';
end;
$$;

drop trigger if exists trg_policy_audit_immutable on public.policy_audit_logs;
create trigger trg_policy_audit_immutable
  before update or delete on public.policy_audit_logs
  for each row execute function public.prevent_policy_audit_mutation();

-- ============================================================================
-- 5. STRICT ROLE-ISOLATED RLS POLICIES (Students NEVER read internal split or admin docs)
-- ============================================================================
create or replace function public.can_read_policy_doc(
  _audience_roles text[],
  _is_internal_governance boolean,
  _contains_internal_split boolean,
  _is_active boolean
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not coalesce(_is_active, true) then public.is_admin_moderator(auth.uid())
    when public.is_admin_moderator(auth.uid()) then true
    when public.is_active_agent(auth.uid()) then
      (not coalesce(_is_internal_governance, false))
      and ('agent' = any(_audience_roles) or 'public' = any(_audience_roles))
    else
      (not coalesce(_is_internal_governance, false))
      and (not coalesce(_contains_internal_split, false))
      and ('public' = any(_audience_roles) or 'student' = any(_audience_roles))
  end;
$$;

alter table public.policy_documents enable row level security;
alter table public.policy_versions enable row level security;
alter table public.policy_acceptances enable row level security;
alter table public.policy_audit_logs enable row level security;

drop policy if exists "Scoped read policy_documents" on public.policy_documents;
create policy "Scoped read policy_documents"
  on public.policy_documents for select
  using (
    public.can_read_policy_doc(
      audience_roles,
      is_internal_governance,
      contains_internal_split,
      is_active
    )
  );

drop policy if exists "Scoped read policy_versions" on public.policy_versions;
create policy "Scoped read policy_versions"
  on public.policy_versions for select
  using (
    exists (
      select 1
      from public.policy_documents pd
      where pd.id = policy_id
        and public.can_read_policy_doc(
          pd.audience_roles,
          pd.is_internal_governance,
          pd.contains_internal_split,
          pd.is_active
        )
    )
    and (
      status = 'published'
      or public.is_admin_moderator(auth.uid())
    )
  );

drop policy if exists "Users read own acceptances or admins read all" on public.policy_acceptances;
create policy "Users read own acceptances or admins read all"
  on public.policy_acceptances for select
  using (
    user_id = auth.uid()
    or public.is_admin_moderator(auth.uid())
  );

drop policy if exists "Authenticated users insert own published acceptances" on public.policy_acceptances;
create policy "Authenticated users insert own published acceptances"
  on public.policy_acceptances for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1
      from public.policy_versions pv
      join public.policy_documents pd on pd.id = pv.policy_id
      where pv.id = policy_version_id
        and pv.policy_id = policy_acceptances.policy_id
        and pv.status = 'published'
        and public.can_read_policy_doc(
          pd.audience_roles,
          pd.is_internal_governance,
          pd.contains_internal_split,
          pd.is_active
        )
    )
  );

drop policy if exists "Admins read policy audit logs" on public.policy_audit_logs;
create policy "Admins read policy audit logs"
  on public.policy_audit_logs for select
  using (public.is_admin_moderator(auth.uid()));

grant select on public.policy_documents to anon, authenticated;
grant select on public.policy_versions to anon, authenticated;
grant select, insert on public.policy_acceptances to authenticated;
grant select on public.policy_audit_logs to authenticated;

-- Harden payments table so students can never query internal split columns directly
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'payments') then
    alter table public.payments enable row level security;
    drop policy if exists "Admins only read payments ledger" on public.payments;
    create policy "Admins only read payments ledger"
      on public.payments for select
      using (public.is_admin_moderator(auth.uid()));
  end if;
end $$;

-- ============================================================================
-- 6. IDEMPOTENT SEED OF ALL 15 OFFICIAL POLICIES & v1.0.0 PUBLISHED VERSIONS
-- ============================================================================
insert into public.policy_documents (
  id, slug, document_number, title, category, summary, audience_roles,
  governance_owner, is_internal_governance, contains_internal_split,
  is_mandatory_signup, is_mandatory_onboarding, is_mandatory_booking, is_mandatory_listing,
  has_pending_decisions, pending_decision_notes, display_order
)
values
  ('pol_01_terms', 'terms-and-conditions', 1, 'Terms and Conditions of Use', 'legal_general',
   'Governing terms for accessing and using the ABSU LodgeSafe student accommodation marketplace in Uturu, Abia State.',
   array['public','student','agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'tech_admin', false, false, true, true, true, false, false, null, 1),
  ('pol_02_student_booking_payment', 'student-booking-and-payment-policy', 2, 'Student Booking and Payment Policy', 'booking_payments',
   'Rules governing room reservations, student-facing fees (10% Agent Fee and ₦3,000 Inspection Fee), Paystack checkout, and direct landlord rent transfers.',
   array['public','student','agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'joint', false, false, false, false, true, false, false, null, 2),
  ('pol_03_refund_cancellation_dispute', 'refund-cancellation-and-dispute-policy', 3, 'Refund, Cancellation and Dispute Resolution Policy', 'booking_payments',
   'Criteria, timelines, freeze rules, SUG investigation procedures, and Paystack refund execution for disputed bookings.',
   array['public','student','agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'joint', false, false, false, false, true, false, false, null, 3),
  ('pol_04_agent_code_of_conduct', 'agent-code-of-conduct', 4, 'Agent Code of Conduct and Responsibilities', 'property_agents',
   'Mandatory ethical standards, commission split entitlements (40% of the 10% Agent Fee), zero rent collection rule, and disciplinary sanctions for ABSU LodgeSafe Agents.',
   array['agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'sug_admin', false, true, false, true, false, true, false, null, 4),
  ('pol_05_landlord_verification_policy', 'landlord-verification-and-listing-policy', 5, 'Landlord Verification and Property Listing Policy', 'property_agents',
   'Rules for registering verified landlords, locking NUBAN payout accounts, submitting private authorization documents, and requesting bank changes.',
   array['agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'joint', false, false, false, true, false, true, false, null, 5),
  ('pol_06_privacy_ndpa', 'privacy-and-data-protection-notice', 6, 'Privacy Policy and Data Protection Notice', 'legal_general',
   'How ABSU LodgeSafe collects, uses, secures, retains, and deletes personal data in accordance with the Nigeria Data Protection Act (NDPA) 2023.',
   array['public','student','agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'tech_admin', false, false, true, true, false, false, false, null, 6),
  ('pol_07_inspection_verification', 'inspection-and-verification-policy', 7, 'Inspection and Property Verification Policy', 'property_agents',
   'Distinction between digital SUG listing verification, optional physical viewing, and the ₦3,000 Inspection Fee [Pending Admin Confirmation].',
   array['public','student','agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'joint', false, false, false, false, false, false, true,
   'Exact operational scope, scheduling guarantees, and refundability specifics tied to the ₦3,000 Inspection Fee are flagged as [Pending Admin Confirmation].', 7),
  ('pol_08_prohibited_activities', 'prohibited-activities-and-enforcement-policy', 8, 'Prohibited Activities and Account Enforcement Policy', 'safety_support',
   'Conduct strictly banned on ABSU LodgeSafe and progressive enforcement actions including listing removal, suspension, and permanent account deletion.',
   array['public','student','agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'joint', false, false, true, true, false, false, false, null, 8),
  ('pol_09_disclaimer_liability', 'platform-disclaimer-and-liability', 9, 'Platform Disclaimer and Limitation of Liability', 'legal_general',
   'Clear statutory disclaimers regarding marketplace intermediation, off-platform negotiations, third-party payment networks, and liability ceilings.',
   array['public','student','agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'tech_admin', false, false, false, false, false, false, false, null, 9),
  ('pol_10_complaints_support', 'complaints-and-support-policy', 10, 'Complaints and Customer Support Policy', 'safety_support',
   'Official complaint filing workflow using the in-app Human Support Ticketing drawer, SUG Secretariat escalation, and pending contact/SLA details.',
   array['public','student','agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'joint', false, false, false, false, false, false, true,
   'Verified direct customer support email, official phone helpline, and guaranteed SLA response hours are marked [Pending Admin Confirmation]. Active complaints must be submitted via in-app Human Support Ticketing.', 10),
  ('pol_11_listing_approval_standards', 'lodge-listing-and-approval-standards', 11, 'Lodge Listing and Approval Standards', 'property_agents',
   'Required photographs, walkthrough videos, approach-road media, room-level pricing accuracy, and verified ABSU Uturu entrance mapping standards.',
   array['public','student','agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'sug_admin', false, false, false, false, false, true, false, null, 11),
  ('pol_12_booking_room_availability', 'booking-and-room-availability-rules', 12, 'Booking and Room Availability Rules', 'booking_payments',
   'Atomic room-level locking, expiry release mechanics, occupancy transitions, and protection against double bookings.',
   array['public','student','agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'tech_admin', false, false, false, false, false, false, false, null, 12),
  ('pol_13_payment_processing_agent_fee', 'payment-processing-and-agent-fee-policy', 13, 'Payment Processing and Agent Fee Policy', 'booking_payments',
   'Transparent student-facing rules for the 10% Agent Fee, ₦3,000 Inspection Fee, Paystack verification, idempotent webhooks, and direct landlord rent transfer.',
   array['public','student','agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'tech_admin', false, false, false, false, true, false, false, null, 13),
  ('pol_14_sug_tech_governance', 'sug-and-tech-governance-policy', 14, 'SUG and Technical Administration Governance Policy', 'legal_general',
   'Internal separation of duties, 40% Agent / 35% SUG / 25% Technical Team commission governance, policy publishing rights, and permanent account deletion controls.',
   array['sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'tech_admin', true, true, false, true, false, false, false, null, 14),
  ('pol_15_electronic_communications', 'electronic-communications-and-notices-policy', 15, 'Electronic Communications and Notices Policy', 'safety_support',
   'Consent to digital notifications, in-app alerts, verification emails, policy update banners, and electronic agreement records.',
   array['public','student','agent','sug_admin','sug_president','tech_admin','tech_manager','super_admin'],
   'tech_admin', false, false, true, true, false, false, false, null, 15)
on conflict (id) do nothing;

insert into public.policy_versions (
  id, policy_id, version_number, status, effective_date, last_updated, change_summary,
  requires_reacceptance, sections, created_by_name, published_by_name, published_at
)
values
  ('ver_pol_01_terms_1_0_0', 'pol_01_terms', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_1_1","number":"1.1","heading":"Acceptance and Scope of Agreement","paragraphs":["ABSU LodgeSafe is a student accommodation marketplace designed for students of Abia State University (ABSU), Uturu, Abia State, Nigeria, connecting verified lodge agents and landlords with prospective student tenants under ABSU Students Union Government (SUG) administrative supervision.","By creating an account, accepting an invitation, browsing lodge listings, or initiating a booking transaction on ABSU LodgeSafe, you agree to be legally bound by this Terms and Conditions of Use policy together with all applicable supporting policies referenced inside the Policy Centre."]},
     {"id":"sec_1_2","number":"1.2","heading":"Platform Role and Marketplace Boundaries","paragraphs":["ABSU LodgeSafe operates strictly as a digital marketplace, verification facilitator, and booking protection coordinator. ABSU LodgeSafe is not a real estate developer, property owner, or landlord, and does not take legal title to any lodge listed on the platform.","Tenancy relationships for annual rent exist directly between the student tenant and the verified property owner or landlord."]},
     {"id":"sec_1_3","number":"1.3","heading":"Eligibility and Account Types","paragraphs":["Students must register using accurate personal details, an active email address, and a valid Nigerian WhatsApp number. Agents, SUG Administrators, SUG President, and Technical Administrators operate strictly by invitation."]},
     {"id":"sec_1_4","number":"1.4","heading":"ABSU Student Rent Protection Rule","paragraphs":["Annual lodge rent must NEVER be paid to ABSU LodgeSafe or handed to any agent inside or outside the platform. Verified Landlord bank account details unlock exclusively inside the Student Dashboard only after online booking charges are verified through Paystack."]},
     {"id":"sec_1_5","number":"1.5","heading":"Applicable Law and Modifications","paragraphs":["These Terms and Conditions are governed by the laws of the Federal Republic of Nigeria, including applicable principles under the FCCPA 2018 and Nigeria Data Protection Act (NDPA) 2023."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_02_student_booking_payment_1_0_0', 'pol_02_student_booking_payment', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_2_1","number":"2.1","heading":"Two-Stage Payment Structure","paragraphs":["Every lodge booking on ABSU LodgeSafe follows a strict two-stage separation designed to prevent off-platform fraud and double room allocation:"],"bullets":["Stage 1 — Online Booking Charges (via Paystack): Consists of the 10% Agent Fee plus the ₦3,000 Inspection Fee.","Stage 2 — Annual Rent Transfer (Direct to Landlord): Paid directly by the student into the Verified Landlord Bank Account that unlocks inside the Student Dashboard after Stage 1 succeeds."]},
     {"id":"sec_2_2","number":"2.2","heading":"Atomic 30-Minute Room Reservation Lock","paragraphs":["Selecting an available room and initiating checkout places an atomic 30-minute reservation hold on that specific room unit."]},
     {"id":"sec_2_3","number":"2.3","heading":"Direct Rent Transfer Proof and Landlord Confirmation","paragraphs":["Once Stage 1 payment is verified by Paystack, Verified Landlord Bank Account details unlock for direct rent transfer and single-use landlord confirmation."]},
     {"id":"sec_2_4","number":"2.4","heading":"48-Hour Student Protection Hold","paragraphs":["Stage 1 online booking charges enter a mandatory 48-hour protection hold window following payment verification."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_03_refund_cancellation_dispute_1_0_0', 'pol_03_refund_cancellation_dispute', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_3_1","number":"3.1","heading":"Valid Grounds for Booking Disputes and Refunds","paragraphs":["Students may submit a formal refund dispute inside My Bookings -> Refund Requests for agent no-show, fake/misrepresented lodge, unavailable room, or unauthorized rent demands."]},
     {"id":"sec_3_2","number":"3.2","heading":"Immediate Hold Freeze Upon Dispute Filing","paragraphs":["Filing a valid dispute within the active 48-hour protection hold window automatically freezes any pending settlement until investigation completes."]},
     {"id":"sec_3_3","number":"3.3","heading":"SUG Investigation and Paystack Refund Execution","paragraphs":["ABSU SUG Administrators investigate evidence and Technical Administrators execute approved refunds via Paystack."]},
     {"id":"sec_3_4","number":"3.4","heading":"Voluntary Cancellations and Non-Platform Rent Transfers","paragraphs":["Expired unpaid locks release automatically without charge. Direct third-party bank rent transfers are governed against verified landlord confirmation records."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_04_agent_code_of_conduct_1_0_0', 'pol_04_agent_code_of_conduct', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_4_1","number":"4.1","heading":"Invitation-Only Onboarding and Identity Standards","paragraphs":["Only invited Agents who pass NIN and bank KYC verification may list lodges on ABSU LodgeSafe."]},
     {"id":"sec_4_2","number":"4.2","heading":"Agent Fee Entitlement and Internal Split Schedule","paragraphs":["For every verified booking clearing the 48-hour student protection hold, the 10% Agent Fee is allocated internally:"],"bullets":["40% of the 10% Agent Fee is allocated to the verified listing Agent.","35% of the 10% Agent Fee is allocated to the ABSU SUG Accommodation Treasury.","25% of the 10% Agent Fee is allocated to the Technical Engineering & Operations Team.","The separate ₦3,000 Inspection Fee is accounted separately and is NOT split with Agents."]},
     {"id":"sec_4_3","number":"4.3","heading":"Confidentiality of Internal Revenue Split","paragraphs":["Agents must treat internal Agent Fee split terms confidentially and never disclose or negotiate platform fee structures informally with students."]},
     {"id":"sec_4_4","number":"4.4","heading":"Strict Prohibition on Rent Collection and Bank Tampering","paragraphs":["Collecting rent directly or tampering with landlord accounts triggers immediate suspension or permanent account removal."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_05_landlord_verification_policy_1_0_0', 'pol_05_landlord_verification_policy', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_5_1","number":"5.1","heading":"Mandatory Landlord Verification Before Listing","paragraphs":["Every submitted lodge must link to a verified Landlord record with valid 10-digit NUBAN bank details and private authorization documents uploaded to property-documents."]},
     {"id":"sec_5_2","number":"5.2","heading":"Bank Account Locking and Change Governance","paragraphs":["Locked landlord bank accounts cannot be edited directly by Agents; any change requires Technical Administrator approval of a Bank Change Request."]},
     {"id":"sec_5_3","number":"5.3","heading":"Single-Use Landlord Confirmation Tokens","paragraphs":["Rent payment confirmation uses expiring single-use tokenized links sent to verified landlords."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_06_privacy_ndpa_1_0_0', 'pol_06_privacy_ndpa', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_6_1","number":"6.1","heading":"Data Categories Collected","paragraphs":["ABSU LodgeSafe collects only necessary personal data across Student, Agent, Admin, and Paystack transaction records."]},
     {"id":"sec_6_2","number":"6.2","heading":"Lawful Basis and Purpose of Processing (NDPA 2023)","paragraphs":["Personal data is processed in compliance with the Nigeria Data Protection Act (NDPA) 2023 under Row-Level Security isolation."]},
     {"id":"sec_6_3","number":"6.3","heading":"Data Retention, Permanent Account Deletion, and Audit Preservation","paragraphs":["Permanent account deletion revokes Auth login and profile access while preserving financial bookings, policy acceptances, and audit records."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_07_inspection_verification_1_0_0', 'pol_07_inspection_verification', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_7_1","number":"7.1","heading":"Digital SUG Verification vs. Physical Inspection","paragraphs":["SUG Verified listings pass administrative review of photos, walkthrough videos, road media, and GPS entrance pins relative to ABSU Main Entrance."]},
     {"id":"sec_7_2","number":"7.2","heading":"Optional Pre-Move-In Inspection Scheduling","paragraphs":["Students may schedule optional physical viewings via the in-app scheduling form."]},
     {"id":"sec_7_3","number":"7.3","heading":"Scope of the ₦3,000 Inspection Fee [Pending Admin Confirmation]","paragraphs":["[Pending Admin Confirmation]: Exact operational boundaries and refundability specifics tied to the ₦3,000 Inspection Fee are awaiting written confirmation from ABSU LodgeSafe and SUG leadership."],"pendingConfirmation":true}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_08_prohibited_activities_1_0_0', 'pol_08_prohibited_activities', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_8_1","number":"8.1","heading":"Zero-Tolerance Prohibited Conduct","paragraphs":["Soliciting off-platform rent, fake photos/pins, impersonation, external payment links, malicious disputes, or RBAC bypass attempts are strictly banned."]},
     {"id":"sec_8_2","number":"8.2","heading":"Enforcement Measures and Permanent Account Removal","paragraphs":["Violations may result in listing rejection, hold freezes, suspension, or Permanent Account Deletion by Technical Administration."]},
     {"id":"sec_8_3","number":"8.3","heading":"Evidentiary Preservation and Administrative Review","paragraphs":["Payment logs, listing media, and support tickets are preserved as immutable audit evidence during enforcement review."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_09_disclaimer_liability_1_0_0', 'pol_09_disclaimer_liability', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_9_1","number":"9.1","heading":"Marketplace Intermediation Disclaimer","paragraphs":["ABSU LodgeSafe is a marketplace facilitator and does not own private lodges or guarantee private utility supply."]},
     {"id":"sec_9_2","number":"9.2","heading":"Exclusion of Unverified Off-Platform Transactions","paragraphs":["ABSU LodgeSafe accepts no liability for cash payments or private agent transfers made outside the platform."]},
     {"id":"sec_9_3","number":"9.3","heading":"Third-Party Network and Service Availability","paragraphs":["Liability for verified booking claims is capped at Stage 1 online booking charges processed for that booking reference."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_10_complaints_support_1_0_0', 'pol_10_complaints_support', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_10_1","number":"10.1","heading":"Primary Official Support Channels","paragraphs":["Use the in-app AI & Human Support Ticketing system for tracked escalation to SUG Support or Technical Support."]},
     {"id":"sec_10_2","number":"10.2","heading":"Direct Contact Channels and Response SLAs [Pending Admin Confirmation]","paragraphs":["[Pending Admin Confirmation]: Dedicated support email, phone helpline, and fixed SLA response hours await final confirmation."],"pendingConfirmation":true},
     {"id":"sec_10_3","number":"10.3","heading":"Campus Physical Escalation Reference","paragraphs":["Unresolved agent conduct cases may be escalated through the ABSU SUG Secretariat at Uturu."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_11_listing_approval_standards_1_0_0', 'pol_11_listing_approval_standards', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_11_1","number":"11.1","heading":"Visual Evidence and Room-Unit Accuracy","paragraphs":["Listings require genuine exterior photos, room photos, walkthrough video, and approach-road media with accurate per-room rent."]},
     {"id":"sec_11_2","number":"11.2","heading":"Exact Entrance Pinning and Distance Calculation","paragraphs":["Agents pin exact entrances on Satellite/Street maps; distances calculate from ABSU Uturu Main Entrance / School Gate."]},
     {"id":"sec_11_3","number":"11.3","heading":"SUG Moderation and Periodic Re-Confirmation","paragraphs":["Listings require SUG approval prior to going live."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_12_booking_room_availability_1_0_0', 'pol_12_booking_room_availability', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_12_1","number":"12.1","heading":"Room-Level Inventory Model","paragraphs":["Bookings target specific numbered rooms with live availability counts."]},
     {"id":"sec_12_2","number":"12.2","heading":"Reservation Expiry and Lock Pausing","paragraphs":["30-minute checkout locks pause during Rent Payment Verification after Stage 1 succeeds."]},
     {"id":"sec_12_3","number":"12.3","heading":"Occupied Status Upon Confirmed Tenancy","paragraphs":["Confirmed direct rent receipt marks the room Occupied to block double bookings."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_13_payment_processing_agent_fee_1_0_0', 'pol_13_payment_processing_agent_fee', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_13_1","number":"13.1","heading":"Approved Student Fee Schedule","paragraphs":["Online Paystack checkout collects only the 10% Agent Fee plus the ₦3,000 Inspection Fee. Annual rent is paid directly to the verified landlord."]},
     {"id":"sec_13_2","number":"13.2","heading":"Authoritative Server-Side Verification","paragraphs":["Paystack transactions and webhooks are verified server-side before unlocking landlord bank details."]},
     {"id":"sec_13_3","number":"13.3","heading":"Receipts and Payment Records","paragraphs":["Student receipts list Annual Rent (direct to landlord), 10% Agent Fee, ₦3,000 Inspection Fee, and Total Payable."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_14_sug_tech_governance_1_0_0', 'pol_14_sug_tech_governance', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_14_1","number":"14.1","heading":"Strict Separation of Administrative Duties","paragraphs":["SUG Admins moderate listings, agents, notices, and complaints; Technical Admins control payments, bank changes, settings, policies, and permanent account deletion."]},
     {"id":"sec_14_2","number":"14.2","heading":"Internal Commission Split Governance (Confidential)","paragraphs":["After the 48-hour hold clears, the 10% Agent Fee splits 40% Agent, 35% ABSU SUG Treasury, and 25% Technical Team. These percentages must never be exposed to students or public visitors."]},
     {"id":"sec_14_3","number":"14.3","heading":"Policy Publishing and Permanent Account Deletion Controls","paragraphs":["Published policy versions are immutable historical evidence and permanent deletion runs strictly via server-side Auth Admin APIs."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z'),

  ('ver_pol_15_electronic_communications_1_0_0', 'pol_15_electronic_communications', '1.0.0', 'published', '2026-12-09', '2026-12-09',
   'Initial ratified v1.0.0 policy baseline for ABSU LodgeSafe Policy Centre.', false,
   $$[
     {"id":"sec_15_1","number":"15.1","heading":"Electronic Records and Acceptance Validity","paragraphs":["Timestamped checkbox acceptances across signup, onboarding, checkout, listing submission, and updated policy prompts constitute valid electronic records."]},
     {"id":"sec_15_2","number":"15.2","heading":"Operational Notices and Security Alerts","paragraphs":["Users consent to transactional verification emails, in-app alerts, and policy update prompts."]},
     {"id":"sec_15_3","number":"15.3","heading":"Policy Updates and Mandatory Re-Acceptance Notices","paragraphs":["Published updates flagged for mandatory re-acceptance trigger an in-app acceptance banner while keeping prior version records intact."]}
   ]$$::jsonb,
   'ABSU LodgeSafe Governance Baseline', 'ABSU LodgeSafe Governance Baseline', '2026-12-09T00:00:00Z')
on conflict (id) do nothing;
