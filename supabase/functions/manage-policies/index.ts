import {
  corsHeaders,
  getAuthenticatedUser,
  getServerRoleWithStatus,
  getServiceClient,
  jsonResponse,
} from '../_shared/utils.ts';

function isTechAdmin(role: string): boolean {
  return ['super_admin', 'tech_admin', 'tech_manager'].includes(role);
}

function isSugAdmin(role: string): boolean {
  return ['sug_admin', 'sug_president'].includes(role);
}

function canEditOwner(role: string, owner: string): boolean {
  if (isTechAdmin(role)) return true;
  if (isSugAdmin(role)) return owner === 'sug_admin' || owner === 'joint';
  return false;
}

function canPublishOwner(role: string, owner: string): boolean {
  if (isTechAdmin(role)) return true;
  if (role === 'sug_president') return owner === 'sug_admin' || owner === 'joint';
  return false;
}

const BANNED_PUBLIC_PHRASES = [
  /infrastructure\s+fee/i,
  /platform\s+commission/i,
  /40%\s*(agent|to\s+agent|share)/i,
  /35%\s*(sug|absu\s+sug|treasury)/i,
  /25%\s*(tech|technical|platform)/i,
];

function validateSectionsSafety(params: {
  sections: Array<{ number?: string; heading?: string; paragraphs?: string[]; bullets?: string[] }>;
  audienceRoles: string[];
  containsInternalSplit: boolean;
  isInternalGovernance: boolean;
}): { ok: boolean; error?: string } {
  if (!Array.isArray(params.sections) || params.sections.length === 0) {
    return { ok: false, error: 'At least one policy section is required.' };
  }

  const publicOrStudent =
    !params.containsInternalSplit &&
    !params.isInternalGovernance &&
    (params.audienceRoles.includes('public') || params.audienceRoles.includes('student'));

  for (const sec of params.sections) {
    const heading = String(sec.heading || '').trim();
    const paragraphs = Array.isArray(sec.paragraphs)
      ? sec.paragraphs.map((p) => String(p || '').trim()).filter(Boolean)
      : [];
    const bullets = Array.isArray(sec.bullets)
      ? sec.bullets.map((b) => String(b || '').trim()).filter(Boolean)
      : [];

    if (!heading || paragraphs.length === 0) {
      return { ok: false, error: 'Every policy section requires a heading and at least one paragraph.' };
    }

    const joined = [heading, ...paragraphs, ...bullets].join('\n');
    if (/infrastructure\s+fee|platform\s+commission/i.test(joined)) {
      return {
        ok: false,
        error: 'Use approved fee terminology ("Agent Fee" and "Inspection Fee"), never "infrastructure fee" or "platform commission".',
      };
    }

    if (publicOrStudent) {
      for (const rx of BANNED_PUBLIC_PHRASES) {
        if (rx.test(joined)) {
          return {
            ok: false,
            error: 'Public/student policies cannot contain internal 40% / 35% / 25% commission split details.',
          };
        }
      }
    }
  }

  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return jsonResponse({ error: 'Authentication required.' }, 401);

    const supabase = getServiceClient();
    const roleStatus = await getServerRoleWithStatus(supabase, user.id);
    const activeRole = roleStatus.rawRole || roleStatus.role;

    if (!roleStatus.isActive || (!isTechAdmin(activeRole) && !isSugAdmin(activeRole))) {
      return jsonResponse({ error: 'Forbidden: authorized administrator access required.' }, 403);
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', user.id)
      .maybeSingle();
    const actorName = String(profile?.full_name || user.email || 'Administrator');

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'list');

    if (action === 'list') {
      const [{ data: docs, error: docErr }, { data: versions, error: verErr }, { data: acceptances }, { data: auditLogs }] =
        await Promise.all([
          supabase.from('policy_documents').select('*').order('display_order', { ascending: true }),
          supabase.from('policy_versions').select('*').order('created_at', { ascending: false }),
          supabase
            .from('policy_acceptances')
            .select('policy_id, policy_version_id, user_id, acceptance_context, accepted_at')
            .order('accepted_at', { ascending: false })
            .limit(2000),
          supabase
            .from('policy_audit_logs')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(200),
        ]);

      if (docErr) return jsonResponse({ error: docErr.message }, 500);
      if (verErr) return jsonResponse({ error: verErr.message }, 500);

      return jsonResponse({
        ok: true,
        documents: docs || [],
        versions: versions || [],
        acceptances: acceptances || [],
        auditLogs: auditLogs || [],
      });
    }

    if (action === 'create_policy') {
      if (!isTechAdmin(activeRole) && activeRole !== 'sug_president') {
        return jsonResponse({ error: 'Only Technical Admin or SUG President may create new policy documents.' }, 403);
      }

      const title = String(body?.title || '').trim();
      const slug = String(body?.slug || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/(^-|-$)/g, '');
      const category = String(body?.category || 'legal_general');
      const summary = String(body?.summary || '').trim();
      const audienceRoles = Array.isArray(body?.audienceRoles) ? body.audienceRoles.map(String) : ['public'];
      const governanceOwner = isTechAdmin(activeRole)
        ? String(body?.governanceOwner || 'tech_admin')
        : 'sug_admin';
      const isInternalGovernance = Boolean(body?.isInternalGovernance);
      const containsInternalSplit = Boolean(body?.containsInternalSplit);
      const sections = Array.isArray(body?.sections) ? body.sections : [];
      const versionNumber = String(body?.versionNumber || '1.0.0').trim();
      const effectiveDate = String(body?.effectiveDate || new Date().toISOString().slice(0, 10));

      if (!title || !slug || !summary) {
        return jsonResponse({ error: 'Title, slug, and summary are required.' }, 400);
      }

      const contentCheck = validateSectionsSafety({
        sections,
        audienceRoles,
        containsInternalSplit,
        isInternalGovernance,
      });
      if (!contentCheck.ok) return jsonResponse({ error: contentCheck.error }, 400);

      const { count } = await supabase.from('policy_documents').select('*', { count: 'exact', head: true });
      const nextNum = Number(count || 0) + 1;
      const policyId = `pol_${Date.now().toString().slice(-6)}_${slug.slice(0, 20)}`;
      const versionId = `ver_${policyId}_${versionNumber.replace(/\./g, '_')}`;

      const { error: insDocErr } = await supabase.from('policy_documents').insert({
        id: policyId,
        slug,
        document_number: nextNum,
        title,
        category,
        summary,
        audience_roles: audienceRoles,
        governance_owner: governanceOwner,
        is_internal_governance: isInternalGovernance,
        contains_internal_split: containsInternalSplit,
        is_mandatory_signup: Boolean(body?.isMandatorySignup),
        is_mandatory_onboarding: Boolean(body?.isMandatoryOnboarding),
        is_mandatory_booking: Boolean(body?.isMandatoryBooking),
        is_mandatory_listing: Boolean(body?.isMandatoryListing),
        has_pending_decisions: Boolean(body?.hasPendingDecisions),
        pending_decision_notes: body?.pendingDecisionNotes ? String(body.pendingDecisionNotes) : null,
        display_order: nextNum,
      });
      if (insDocErr) return jsonResponse({ error: insDocErr.message }, 400);

      const { error: insVerErr } = await supabase.from('policy_versions').insert({
        id: versionId,
        policy_id: policyId,
        version_number: versionNumber,
        status: 'draft',
        effective_date: effectiveDate,
        last_updated: new Date().toISOString().slice(0, 10),
        change_summary: String(body?.changeSummary || 'Initial draft created.'),
        requires_reacceptance: Boolean(body?.requiresReacceptance),
        sections,
        created_by: user.id,
        created_by_name: actorName,
      });
      if (insVerErr) return jsonResponse({ error: insVerErr.message }, 400);

      await supabase.from('policy_audit_logs').insert({
        policy_id: policyId,
        policy_slug: slug,
        version_id: versionId,
        version_number: versionNumber,
        actor_id: user.id,
        actor_name: actorName,
        actor_role: activeRole,
        action: 'policy_created',
        details: `Created policy "${title}" (${slug}) with initial draft v${versionNumber}.`,
      });

      return jsonResponse({ ok: true, policyId, versionId }, 201);
    }

    if (action === 'create_version') {
      const policyId = String(body?.policyId || '');
      const versionNumber = String(body?.versionNumber || '').trim();
      if (!policyId || !/^\d+\.\d+\.\d+$/.test(versionNumber)) {
        return jsonResponse({ error: 'Valid policyId and semantic versionNumber (x.y.z) are required.' }, 400);
      }

      const { data: doc } = await supabase.from('policy_documents').select('*').eq('id', policyId).single();
      if (!doc) return jsonResponse({ error: 'Policy not found.' }, 404);
      if (!canEditOwner(activeRole, String(doc.governance_owner))) {
        return jsonResponse({ error: 'Forbidden: your role cannot create drafts for this policy.' }, 403);
      }

      const { data: existingDraft } = await supabase
        .from('policy_versions')
        .select('id')
        .eq('policy_id', policyId)
        .eq('status', 'draft')
        .maybeSingle();
      if (existingDraft) {
        return jsonResponse({ error: 'A draft version already exists for this policy. Edit or publish the existing draft first.' }, 409);
      }

      const { data: latestPub } = await supabase
        .from('policy_versions')
        .select('*')
        .eq('policy_id', policyId)
        .eq('status', 'published')
        .maybeSingle();

      const sections = Array.isArray(body?.sections) && body.sections.length > 0
        ? body.sections
        : latestPub?.sections || [];

      const contentCheck = validateSectionsSafety({
        sections,
        audienceRoles: doc.audience_roles || [],
        containsInternalSplit: Boolean(doc.contains_internal_split),
        isInternalGovernance: Boolean(doc.is_internal_governance),
      });
      if (!contentCheck.ok) return jsonResponse({ error: contentCheck.error }, 400);

      const versionId = `ver_${policyId}_${versionNumber.replace(/\./g, '_')}`;
      const today = new Date().toISOString().slice(0, 10);

      const { error: insErr } = await supabase.from('policy_versions').insert({
        id: versionId,
        policy_id: policyId,
        version_number: versionNumber,
        status: 'draft',
        effective_date: String(body?.effectiveDate || today),
        last_updated: today,
        change_summary: String(body?.changeSummary || `Draft v${versionNumber} prepared from published baseline.`),
        requires_reacceptance: Boolean(body?.requiresReacceptance),
        sections,
        created_by: user.id,
        created_by_name: actorName,
      });
      if (insErr) return jsonResponse({ error: insErr.message }, 400);

      await supabase.from('policy_audit_logs').insert({
        policy_id: policyId,
        policy_slug: doc.slug,
        version_id: versionId,
        version_number: versionNumber,
        actor_id: user.id,
        actor_name: actorName,
        actor_role: activeRole,
        action: 'version_created',
        details: `Created draft v${versionNumber} for "${doc.title}" without modifying live version.`,
      });

      return jsonResponse({ ok: true, versionId }, 201);
    }

    if (action === 'update_draft') {
      const versionId = String(body?.versionId || '');
      const { data: version } = await supabase.from('policy_versions').select('*').eq('id', versionId).single();
      if (!version) return jsonResponse({ error: 'Policy version not found.' }, 404);
      if (version.status !== 'draft') {
        return jsonResponse({ error: 'Published or retired policy versions cannot be modified. Create a new draft version.' }, 409);
      }

      const { data: doc } = await supabase.from('policy_documents').select('*').eq('id', version.policy_id).single();
      if (!doc) return jsonResponse({ error: 'Parent policy document not found.' }, 404);
      if (!canEditOwner(activeRole, String(doc.governance_owner))) {
        return jsonResponse({ error: 'Forbidden: your role cannot modify this policy draft.' }, 403);
      }

      const sections = Array.isArray(body?.sections) ? body.sections : version.sections;
      const contentCheck = validateSectionsSafety({
        sections,
        audienceRoles: doc.audience_roles || [],
        containsInternalSplit: Boolean(doc.contains_internal_split),
        isInternalGovernance: Boolean(doc.is_internal_governance),
      });
      if (!contentCheck.ok) return jsonResponse({ error: contentCheck.error }, 400);

      const today = new Date().toISOString().slice(0, 10);
      const { error: updErr } = await supabase
        .from('policy_versions')
        .update({
          sections,
          effective_date: String(body?.effectiveDate || version.effective_date),
          last_updated: today,
          change_summary: String(body?.changeSummary ?? version.change_summary),
          requires_reacceptance:
            typeof body?.requiresReacceptance === 'boolean'
              ? body.requiresReacceptance
              : version.requires_reacceptance,
        })
        .eq('id', versionId)
        .eq('status', 'draft');

      if (updErr) return jsonResponse({ error: updErr.message }, 400);

      if (typeof body?.hasPendingDecisions === 'boolean') {
        await supabase
          .from('policy_documents')
          .update({
            has_pending_decisions: body.hasPendingDecisions,
            pending_decision_notes: body?.pendingDecisionNotes
              ? String(body.pendingDecisionNotes)
              : null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', doc.id);
      }

      await supabase.from('policy_audit_logs').insert({
        policy_id: doc.id,
        policy_slug: doc.slug,
        version_id: versionId,
        version_number: version.version_number,
        actor_id: user.id,
        actor_name: actorName,
        actor_role: activeRole,
        action: 'draft_saved',
        details: `Updated draft v${version.version_number} for "${doc.title}".`,
      });

      return jsonResponse({ ok: true, versionId });
    }

    if (action === 'publish') {
      const versionId = String(body?.versionId || '');
      const confirmedPublish = Boolean(body?.confirmed);
      if (!confirmedPublish) {
        return jsonResponse({ error: 'Explicit publish confirmation is required.' }, 400);
      }

      const { data: draftVer } = await supabase.from('policy_versions').select('*').eq('id', versionId).single();
      if (!draftVer) return jsonResponse({ error: 'Policy version not found.' }, 404);
      if (draftVer.status !== 'draft') {
        return jsonResponse({ error: 'Only draft versions can be published.' }, 409);
      }

      const { data: doc } = await supabase.from('policy_documents').select('*').eq('id', draftVer.policy_id).single();
      if (!doc) return jsonResponse({ error: 'Parent policy document not found.' }, 404);
      if (!canPublishOwner(activeRole, String(doc.governance_owner))) {
        return jsonResponse({ error: 'Forbidden: your administrative role cannot publish this policy.' }, 403);
      }

      const contentCheck = validateSectionsSafety({
        sections: draftVer.sections || [],
        audienceRoles: doc.audience_roles || [],
        containsInternalSplit: Boolean(doc.contains_internal_split),
        isInternalGovernance: Boolean(doc.is_internal_governance),
      });
      if (!contentCheck.ok) return jsonResponse({ error: contentCheck.error }, 400);

      const nowIso = new Date().toISOString();
      const effectiveDate = String(body?.effectiveDate || draftVer.effective_date || nowIso.slice(0, 10));
      const requiresReacceptance =
        typeof body?.requiresReacceptance === 'boolean'
          ? body.requiresReacceptance
          : Boolean(draftVer.requires_reacceptance);

      // Retire currently published version cleanly before activating new published version
      const { data: oldPublished } = await supabase
        .from('policy_versions')
        .select('id, version_number')
        .eq('policy_id', doc.id)
        .eq('status', 'published')
        .maybeSingle();

      if (oldPublished) {
        const { error: retErr } = await supabase
          .from('policy_versions')
          .update({ status: 'retired', retired_at: nowIso })
          .eq('id', oldPublished.id)
          .eq('status', 'published');
        if (retErr) return jsonResponse({ error: retErr.message }, 500);
      }

      const { error: pubErr } = await supabase
        .from('policy_versions')
        .update({
          status: 'published',
          effective_date: effectiveDate,
          last_updated: nowIso.slice(0, 10),
          requires_reacceptance: requiresReacceptance,
          published_by: user.id,
          published_by_name: actorName,
          published_at: nowIso,
        })
        .eq('id', versionId)
        .eq('status', 'draft');

      if (pubErr) return jsonResponse({ error: pubErr.message }, 500);

      await supabase
        .from('policy_documents')
        .update({ updated_at: nowIso })
        .eq('id', doc.id);

      await supabase.from('policy_audit_logs').insert({
        policy_id: doc.id,
        policy_slug: doc.slug,
        version_id: versionId,
        version_number: draftVer.version_number,
        actor_id: user.id,
        actor_name: actorName,
        actor_role: activeRole,
        action: 'version_published',
        details: `Published v${draftVer.version_number} of "${doc.title}" (effective ${effectiveDate}${requiresReacceptance ? '; re-acceptance required' : ''}).`,
      });

      return jsonResponse({ ok: true, versionId, requiresReacceptance });
    }

    if (action === 'retire') {
      const versionId = String(body?.versionId || '');
      const { data: ver } = await supabase.from('policy_versions').select('*').eq('id', versionId).single();
      if (!ver) return jsonResponse({ error: 'Version not found.' }, 404);
      if (ver.status !== 'published') {
        return jsonResponse({ error: 'Only an active published version can be retired.' }, 409);
      }

      const { data: doc } = await supabase.from('policy_documents').select('*').eq('id', ver.policy_id).single();
      if (!doc || !canPublishOwner(activeRole, String(doc.governance_owner))) {
        return jsonResponse({ error: 'Forbidden: your role cannot retire this policy version.' }, 403);
      }

      const nowIso = new Date().toISOString();
      const { error: retErr } = await supabase
        .from('policy_versions')
        .update({ status: 'retired', retired_at: nowIso })
        .eq('id', versionId)
        .eq('status', 'published');
      if (retErr) return jsonResponse({ error: retErr.message }, 500);

      await supabase.from('policy_audit_logs').insert({
        policy_id: doc.id,
        policy_slug: doc.slug,
        version_id: versionId,
        version_number: ver.version_number,
        actor_id: user.id,
        actor_name: actorName,
        actor_role: activeRole,
        action: 'version_retired',
        details: `Retired v${ver.version_number} of "${doc.title}".`,
      });

      return jsonResponse({ ok: true, versionId });
    }

    return jsonResponse({ error: `Unsupported action "${action}".` }, 400);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Policy management operation failed.';
    return jsonResponse({ error: message }, 500);
  }
});
