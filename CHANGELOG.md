# ABSU LodgeSafe Changelog

## 2026-12-09 — Terms, Conditions, Policies, Versioning & User Agreement Management System

### Database Schema, Security Hardening & RLS (`supabase/migrations/20261209000001_policies_versions_acceptances_and_split_rls.sql`)
- Added `policies`, `policy_versions`, `policy_acceptances`, and `policy_audit_logs` tables with foreign keys, unique `(policy_id, version_number)` constraints, and immutable audit/acceptance tracking.
- Enforced Role-Based Access Control (RBAC) in RLS:
  - Public/guest/student users only read active published versions of non-internal policies matching their audience and never receive `contains_internal_split = true` policies.
  - Agents read published agent-scoped policies (`agent-code-of-conduct`, `landlord-verification-and-listing-policy`) plus public policies.
  - Authorized SUG Admins (`sug_admin`, `sug_president`) and Technical Admins (`tech_admin`, `tech_manager`, `super_admin`) manage drafts/publishing according to `governance_owner`.
  - Users can insert and read their own `policy_acceptances` rows (`user_id = auth.uid()`), while historical versions and acceptances remain preserved cleanly when new versions are published.
- Hardened booking & split visibility RLS/triggers so students cannot inspect internal 40% Agent / 35% SUG / 25% Technical Team commission split fields.
- Seeded all 15 initial `v1.0.0` policy documents cleanly (`on conflict do nothing`), explicitly marking undecided Inspection Fee scope and direct support SLA/contact channels as `[Pending Admin Confirmation]`.

### Edge Functions & Server Routes
- Added `supabase/functions/manage-policies/index.ts` for authenticated admin policy creation, draft editing, immutable publishing (`requires_reacceptance` flag), version retirement, audit log listing, and acceptance stats.
- Added `supabase/functions/accept-policy/index.ts` for validated server-side policy acceptance recording tied to `policy_version_id` and context (`student_signup`, `agent_onboarding`, `admin_onboarding`, `booking_checkout`, `lodge_submission`, `policy_reacceptance`).
- Updated `supabase/functions/initialize-payment/index.ts`, `supabase/functions/verify-payment/index.ts`, `supabase/functions/complete-agent-invite/index.ts`, `supabase/functions/complete-admin-invite/index.ts`, `supabase/functions/support-chat/index.ts`, and `server.ts`:
  - Stripped internal 40% / 35% / 25% commission split percentages from student/public responses and AI support briefs.
  - Persisted `accepted_policy_version_ids` during signup, onboarding, and checkout verification.
  - Replaced legacy fee wording (`infrastructure fee` / `platform commission`) with approved **Agent Fee** and **Inspection Fee** terminology.

### Frontend Domain, Data & UI Components
- **Domain & Seed Catalog** (`src/domain/policies.ts`, `src/data/policies.ts`):
  - Role-scoped filtering (`filterPoliciesForRole`), `canViewCommissionSplit`, `sanitizeBookingForViewer`, `validatePolicyVersionContent`, `canManagePolicyDocument`, `suggestNextVersionNumber`, `validateNextVersionNumber`, `getMandatoryPoliciesForContext`, and `getPendingReacceptancePolicies`.
  - 15 structured `v1.0.0` policies with numbered clauses, TOC metadata, effective/updated dates, and Nigerian NDPA 2023 / FCCPA 2018 alignment.
- **Public Policy Centre & Navigation** (`src/components/PoliciesView.tsx`, `src/components/Navbar.tsx`, `src/components/MarketplaceHome.tsx`, `src/domain/navigation.ts`):
  - Dedicated searchable Policy Centre (`?page=policies`) with role-aware document filtering, sticky clause TOC, print support, and explicit `[Pending Admin Confirmation]` notices.
  - Categorized footer policy links via `POLICY_FOOTER_CATEGORIES` and header `Policies & Terms` quick access.
- **Role-Based Policy Consoles**:
  - `src/components/AgentPoliciesPanel.tsx` integrated into `AgentDashboard.tsx` (`Policies & Guidelines` tab).
  - `src/components/PolicyManagementPanel.tsx` integrated into `SugAdminDashboard.tsx` and `TechAdminDashboard.tsx` (`Policy Management` tab) for drafting, previewing, publishing new versions, retiring outdated versions, inspecting acceptance metrics, and viewing audit trails.
- **Mandatory Acceptance Gates & Re-Acceptance**:
  - Unchecked mandatory acceptance checkboxes in `AuthModal.tsx` (student signup), `AgentInviteSetupView.tsx` (agent & admin onboarding with inline policy preview modal), `CheckoutModal.tsx` (booking checkout with inline policy preview modal), and `AgentDashboard.tsx` (lodge submission).
  - `src/components/PolicyReacceptanceModal.tsx` mounted in `src/App.tsx` to prompt signed-in users whenever an applicable policy publishes a new version marked `requiresReacceptance: true`.
- **Receipt & Fee Sanitization** (`src/components/CheckoutModal.tsx`, `src/components/StudentDashboard.tsx`):
  - Removed 40%/35%/25% commission split percentages and `"Platform Infrastructure Fee"` labels from student receipts and settlement modals.

### Verification
- `npx tsx --test src/domain/*.test.ts src/config/*.test.ts`: **86 / 86 tests passing**.
- `npm run lint` (`tsc --noEmit`): **0 errors**.
- `npm run build` (`vite build`): **Clean production bundle (`dist/`)**.
