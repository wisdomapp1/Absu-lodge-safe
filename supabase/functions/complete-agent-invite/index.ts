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
      return jsonResponse({ error: 'Valid invited agent session is required.' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const agreedPolicies = body?.agreedPolicies !== false && Boolean(body?.agreedPolicies ?? true);
    const acceptedPolicyVersionIds: string[] = Array.isArray(body?.acceptedPolicyVersionIds)
      ? body.acceptedPolicyVersionIds.map((v: unknown) => String(v || '').trim()).filter(Boolean)
      : [];

    if (body && Object.prototype.hasOwnProperty.call(body, 'agreedPolicies') && !agreedPolicies) {
      return jsonResponse({ error: 'You must accept the mandatory Agent onboarding policies before activating your account.' }, 400);
    }

    const supabase = getServiceClient();
    const nowIso = new Date().toISOString();
    const normalizedEmail = user.email.toLowerCase();

    // Prevent an existing student or admin account from promoting itself into an agent.
    const { data: existingRoles, error: rolesErr } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id);

    if (rolesErr) {
      return jsonResponse({ error: rolesErr.message }, 500);
    }

    const nonAgentRole = (existingRoles || []).find(
      (r: { role?: string | null }) => r.role && r.role !== 'agent'
    );
    if (nonAgentRole) {
      return jsonResponse(
        {
          error: `Existing ${nonAgentRole.role} accounts cannot be converted into an agent via invitation setup.`,
        },
        403
      );
    }

    // Find matching invitation created by an Admin
    const { data: invites, error: lookupErr } = await supabase
      .from('agent_invitations')
      .select('*')
      .or(`agent_user_id.eq.${user.id},email.ilike.${normalizedEmail}`)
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
            'No authorized agent invitation was found for this account. Agents must be invited by an ABSU SUG Admin.',
        },
        403
      );
    }

    if (invitation.agent_user_id && invitation.agent_user_id !== user.id) {
      return jsonResponse(
        { error: 'This agent invitation belongs to a different Supabase user account.' },
        403
      );
    }

    if (invitation.email && String(invitation.email).toLowerCase() !== normalizedEmail) {
      return jsonResponse(
        { error: 'Authenticated email does not match the invited agent email address.' },
        403
      );
    }

    if (invitation.status === 'revoked' || invitation.status === 'suspended') {
      return jsonResponse(
        { error: `This agent invitation has been ${invitation.status}. Please contact SUG Admin.` },
        403
      );
    }

    if (invitation.status === 'accepted') {
      return jsonResponse(
        {
          error:
            'This agent invitation has already been completed. Please sign in with your agent email and password.',
        },
        409
      );
    }

    if (invitation.status === 'expired') {
      return jsonResponse(
        { error: 'This invitation link has expired. Ask an SUG Admin to resend your invitation.' },
        410
      );
    }

    if (
      invitation.status === 'pending' &&
      invitation.expires_at &&
      new Date(invitation.expires_at).getTime() < Date.now()
    ) {
      await supabase
        .from('agent_invitations')
        .update({ status: 'expired', updated_at: nowIso })
        .eq('id', invitation.id);
      return jsonResponse(
        { error: 'This invitation link has expired. Ask an SUG Admin to resend your invitation.' },
        410
      );
    }

    if (invitation.status !== 'pending') {
      return jsonResponse(
        { error: `Invitation cannot be completed from status '${invitation.status}'.` },
        409
      );
    }

    const { data: claimedInvite, error: claimErr } = await supabase
      .from('agent_invitations')
      .update({
        status: 'accepted',
        accepted_at: nowIso,
        agent_user_id: user.id,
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
        {
          error:
            'This invitation has already been claimed or is no longer pending. Please sign in or request a new invitation.',
        },
        409
      );
    }

    const rollbackPending = async () => {
      await supabase
        .from('agent_invitations')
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
        is_active: true,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    if (profErr) {
      await rollbackPending();
      return jsonResponse({ error: profErr.message }, 500);
    }

    const roleAssign = await assignInvitedUserRoleSafely(supabase, {
      userId: user.id,
      targetRole: 'agent',
      replaceStudentBootstrap: false,
    });
    if (!roleAssign.ok) {
      await rollbackPending();
      return jsonResponse(
        { error: roleAssign.error || 'Could not activate agent role.' },
        500
      );
    }

    const { data: existingAgent, error: agentLookupErr } = await supabase
      .from('agents')
      .select('id')
      .eq('user_id', user.id)
      .limit(1);

    if (agentLookupErr) {
      await rollbackPending();
      return jsonResponse({ error: agentLookupErr.message }, 500);
    }

    if (!existingAgent || existingAgent.length === 0) {
      const { error: agentInsErr } = await supabase.from('agents').insert({
        user_id: user.id,
        full_name: invitation.full_name,
        email: normalizedEmail,
        phone: invitation.whatsapp_number,
        whatsapp_number: invitation.whatsapp_number,
        reference_number: invitation.reference_number,
        invitation_id: invitation.id,
        operating_area: 'Uturu',
        status: 'approved',
      });
      if (agentInsErr) {
        await rollbackPending();
        return jsonResponse({ error: agentInsErr.message }, 500);
      }
    } else {
      const { error: agentUpdErr } = await supabase
        .from('agents')
        .update({
          full_name: invitation.full_name,
          email: normalizedEmail,
          phone: invitation.whatsapp_number,
          whatsapp_number: invitation.whatsapp_number,
          reference_number: invitation.reference_number,
          invitation_id: invitation.id,
          status: 'approved',
        })
        .eq('user_id', user.id);
      if (agentUpdErr) {
        await rollbackPending();
        return jsonResponse({ error: agentUpdErr.message }, 500);
      }
    }

    await supabase.auth.admin.updateUserById(user.id, {
      user_metadata: {
        ...(user.user_metadata || {}),
        full_name: invitation.full_name,
        whatsapp_number: invitation.whatsapp_number,
        phone: invitation.whatsapp_number,
        reference_number: invitation.reference_number,
        role: 'agent',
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
          user_role: 'agent',
          policy_id: doc.id,
          policy_slug: doc.slug,
          policy_title: doc.title,
          policy_version_id: v.id,
          version_number: v.version_number,
          acceptance_context: 'agent_onboarding',
          related_entity_id: String(invitation.id),
        });
      }
    }

    await supabase.from('audit_logs').insert({
      actor_id: user.id,
      action: 'AGENT_INVITE_ACCEPTED',
      target_type: 'agent',
      target_id: user.id,
      summary: `Invited agent ${invitation.full_name} (${user.email}) completed password setup and activated account.`,
    });

    return jsonResponse({
      ok: true,
      role: 'agent',
      fullName: invitation.full_name,
      email: user.email.toLowerCase(),
      whatsappNumber: invitation.whatsapp_number,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unable to complete agent invitation onboarding.';
    return jsonResponse({ error: message }, 500);
  }
});
