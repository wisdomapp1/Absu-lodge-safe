import {
  assignInvitedUserRoleSafely,
  corsHeaders,
  getAuthenticatedUser,
  getServiceClient,
  jsonResponse,
} from '../_shared/utils.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const user = await getAuthenticatedUser(req);
    if (!user || !user.email) {
      return jsonResponse({ error: 'Valid invited admin session is required.' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const agreedPolicies = body?.agreedPolicies !== false && Boolean(body?.agreedPolicies ?? true);
    const acceptedPolicyVersionIds: string[] = Array.isArray(body?.acceptedPolicyVersionIds)
      ? body.acceptedPolicyVersionIds.map((v: unknown) => String(v || '').trim()).filter(Boolean)
      : [];

    if (body && Object.prototype.hasOwnProperty.call(body, 'agreedPolicies') && !agreedPolicies) {
      return jsonResponse({ error: 'You must accept the mandatory Administrative Governance & Security Policies before activating your account.' }, 400);
    }

    const supabase = getServiceClient();
    const nowIso = new Date().toISOString();
    const normalizedEmail = user.email.toLowerCase();

    const { data: invites, error: lookupErr } = await supabase
      .from('admin_invitations')
      .select('*')
      .or(`target_user_id.eq.${user.id},email.ilike.${normalizedEmail}`)
      .order('invited_at', { ascending: false })
      .limit(1);

    if (lookupErr) {
      return jsonResponse({ error: lookupErr.message }, 500);
    }

    const invitation = invites?.[0];
    if (!invitation) {
      return jsonResponse(
        {
          error:
            'No authorized official invitation was found for this account. Administrative roles require a verified Technician invitation.',
        },
        403
      );
    }

    if (invitation.target_user_id && invitation.target_user_id !== user.id) {
      return jsonResponse(
        { error: 'This administrative invitation is bound to a different user account.' },
        403
      );
    }

    if (invitation.email && String(invitation.email).toLowerCase() !== normalizedEmail) {
      return jsonResponse(
        { error: 'Authenticated email does not match the invited administrator email address.' },
        403
      );
    }

    if (
      invitation.status === 'revoked' ||
      invitation.status === 'suspended' ||
      invitation.account_active === false
    ) {
      return jsonResponse(
        {
          error: `This administrative invitation has been ${invitation.status === 'revoked' ? 'revoked' : 'disabled'}. Contact the Platform Technician.`,
        },
        403
      );
    }

    if (invitation.status === 'accepted') {
      return jsonResponse(
        {
          error:
            'This administrative invitation has already been completed. Please sign in with your official email and password.',
        },
        409
      );
    }

    if (invitation.status === 'expired') {
      return jsonResponse(
        {
          error:
            'This invitation link has expired. Ask the Platform Technician to resend your invitation.',
        },
        410
      );
    }

    if (
      invitation.status === 'pending' &&
      invitation.expires_at &&
      new Date(invitation.expires_at).getTime() < Date.now()
    ) {
      await supabase
        .from('admin_invitations')
        .update({ status: 'expired', updated_at: nowIso })
        .eq('id', invitation.id);
      return jsonResponse(
        {
          error:
            'This invitation link has expired. Ask the Platform Technician to resend your invitation.',
        },
        410
      );
    }

    if (invitation.status !== 'pending') {
      return jsonResponse(
        { error: `Invitation cannot be completed from status '${invitation.status}'.` },
        409
      );
    }

    const assignedRole = String(invitation.target_role);
    if (!['sug_admin', 'sug_president', 'tech_admin'].includes(assignedRole)) {
      return jsonResponse({ error: 'Invalid server-side invitation role.' }, 403);
    }

    const { data: claimedInvite, error: claimErr } = await supabase
      .from('admin_invitations')
      .update({
        status: 'accepted',
        account_active: true,
        accepted_at: nowIso,
        target_user_id: user.id,
        updated_at: nowIso,
      })
      .eq('id', invitation.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

    if (claimErr) {
      return jsonResponse({ error: claimErr.message }, 500);
    }
    if (!claimedInvite) {
      return jsonResponse(
        { error: 'This invitation has already been claimed or is no longer pending.' },
        409
      );
    }

    const rollbackAdminPending = async () => {
      await supabase
        .from('admin_invitations')
        .update({
          status: 'pending',
          accepted_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', invitation.id);
    };

    const { error: profErr } = await supabase.from('profiles').upsert(
      {
        id: user.id,
        full_name: invitation.full_name,
        email: normalizedEmail,
        whatsapp_number: invitation.whatsapp_number,
        phone: invitation.whatsapp_number,
        office_title: invitation.office_title,
        is_active: true,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    if (profErr) {
      await rollbackAdminPending();
      return jsonResponse({ error: profErr.message }, 500);
    }

    const roleAssign = await assignInvitedUserRoleSafely(supabase, {
      userId: user.id,
      targetRole: assignedRole,
      officeTitle: invitation.office_title,
      replaceStudentBootstrap: false,
    });
    if (!roleAssign.ok) {
      await rollbackAdminPending();
      return jsonResponse({ error: roleAssign.error || 'Failed to activate admin role.' }, 500);
    }

    await supabase.auth.admin.updateUserById(user.id, {
      user_metadata: {
        ...(user.user_metadata || {}),
        full_name: invitation.full_name,
        whatsapp_number: invitation.whatsapp_number,
        phone: invitation.whatsapp_number,
        office_title: invitation.office_title,
        role: assignedRole,
        invite_setup_pending: false,
        password_setup_completed: true,
      },
    });

    if (acceptedPolicyVersionIds.length > 0) {
      const { data: vers } = await supabase
        .from('policy_versions')
        .select('id, policy_id, version_number')
        .in('id', acceptedPolicyVersionIds)
        .eq('status', 'published');
      const polIds = Array.from(new Set((vers || []).map((v) => String(v.policy_id))));
      const { data: docs } = polIds.length
        ? await supabase.from('policy_documents').select('id, slug, title').in('id', polIds)
        : { data: [] };
      const docMap = new Map((docs || []).map((d) => [String(d.id), d]));
      for (const v of vers || []) {
        const doc = docMap.get(String(v.policy_id));
        if (!doc) continue;
        await supabase.from('policy_acceptances').insert({
          user_id: user.id,
          user_email_snapshot: normalizedEmail,
          user_name_snapshot: invitation.full_name,
          user_role: assignedRole,
          policy_id: doc.id,
          policy_slug: doc.slug,
          policy_title: doc.title,
          policy_version_id: v.id,
          version_number: v.version_number,
          acceptance_context: 'admin_onboarding',
          related_entity_id: String(invitation.id),
        });
      }
    }

    await supabase.from('audit_logs').insert({
      actor_id: user.id,
      action: 'ADMIN_INVITE_ACCEPTED',
      target_type: 'user',
      target_id: user.id,
      summary: `Invited ${assignedRole} ${invitation.full_name} (${user.email}) completed password setup and activated account.`,
    });

    return jsonResponse({
      ok: true,
      role: assignedRole,
      fullName: invitation.full_name,
      email: user.email.toLowerCase(),
      whatsappNumber: invitation.whatsapp_number,
      officeTitle: invitation.office_title,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unable to complete admin invitation onboarding.';
    return jsonResponse({ error: message }, 500);
  }
});
