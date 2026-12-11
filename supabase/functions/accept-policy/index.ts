import {
  corsHeaders,
  getAuthenticatedUser,
  getServerRoleWithStatus,
  getServiceClient,
  jsonResponse,
} from '../_shared/utils.ts';

const VALID_CONTEXTS = new Set([
  'student_signup',
  'agent_onboarding',
  'admin_onboarding',
  'booking_checkout',
  'lodge_submission',
  'policy_reacceptance',
]);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return jsonResponse({ error: 'Authentication required.' }, 401);

    const supabase = getServiceClient();
    const callerStatus = await getServerRoleWithStatus(supabase, user.id);
    if (!callerStatus.isActive) {
      return jsonResponse({ error: callerStatus.error || 'Account is disabled or deleted.' }, 403);
    }

    const body = await req.json().catch(() => ({}));
    const policyVersionIds: string[] = Array.isArray(body?.policyVersionIds)
      ? body.policyVersionIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)
      : [];
    const context = String(body?.acceptanceContext || 'policy_reacceptance');
    const relatedEntityId = body?.relatedEntityId ? String(body.relatedEntityId).trim() : null;

    if (!VALID_CONTEXTS.has(context)) {
      return jsonResponse({ error: 'Invalid acceptanceContext.' }, 400);
    }
    if (policyVersionIds.length === 0) {
      return jsonResponse({ error: 'At least one policyVersionId is required.' }, 400);
    }

    const { data: versions, error: verErr } = await supabase
      .from('policy_versions')
      .select('id, policy_id, version_number, status')
      .in('id', policyVersionIds)
      .eq('status', 'published');

    if (verErr) return jsonResponse({ error: verErr.message }, 500);
    if (!versions || versions.length === 0) {
      return jsonResponse({ error: 'No active published policy versions matched your acceptance request.' }, 400);
    }

    const policyIds = Array.from(new Set(versions.map((v) => String(v.policy_id))));
    const { data: docs } = await supabase
      .from('policy_documents')
      .select('id, slug, title, audience_roles, is_internal_governance, contains_internal_split')
      .in('id', policyIds);

    const docMap = new Map((docs || []).map((d) => [String(d.id), d]));
    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name, email')
      .eq('id', user.id)
      .maybeSingle();

    const activeRole = callerStatus.rawRole || callerStatus.role;
    const emailSnapshot = String(profile?.email || user.email || '');
    const nameSnapshot = String(profile?.full_name || user.user_metadata?.full_name || '');

    const insertedRows: Record<string, unknown>[] = [];
    for (const ver of versions) {
      const doc = docMap.get(String(ver.policy_id));
      if (!doc) continue;

      if (activeRole === 'student' && (doc.is_internal_governance || doc.contains_internal_split)) {
        continue;
      }

      const payload = {
        user_id: user.id,
        user_email_snapshot: emailSnapshot,
        user_name_snapshot: nameSnapshot,
        user_role: activeRole,
        policy_id: doc.id,
        policy_slug: doc.slug,
        policy_title: doc.title,
        policy_version_id: ver.id,
        version_number: ver.version_number,
        acceptance_context: context,
        related_entity_id: relatedEntityId,
      };

      const { data: insRow, error: insErr } = await supabase
        .from('policy_acceptances')
        .insert(payload)
        .select('*')
        .maybeSingle();

      if (!insErr && insRow) {
        insertedRows.push(insRow);
        await supabase.from('policy_audit_logs').insert({
          policy_id: doc.id,
          policy_slug: doc.slug,
          version_id: ver.id,
          version_number: ver.version_number,
          actor_id: user.id,
          actor_name: nameSnapshot || emailSnapshot || 'Authenticated User',
          actor_role: activeRole,
          action: 'policy_accepted',
          details: `${activeRole} accepted "${doc.title}" v${ver.version_number} (${context}).`,
        });
      }
    }

    return jsonResponse({ ok: true, acceptances: insertedRows }, 201);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to record policy acceptance.';
    return jsonResponse({ error: message }, 500);
  }
});
