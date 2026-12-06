import {
  assignInvitedUserRoleSafely,
  corsHeaders,
  getAuthenticatedUser,
  getServerRole,
  getServiceClient,
  jsonResponse,
  normalizeNigerianWhatsApp,
  resolveSafeRedirectUrl,
} from '../_shared/utils.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const caller = await getAuthenticatedUser(req);
    if (!caller) {
      return jsonResponse({ error: 'Authentication required.' }, 401);
    }

    const supabase = getServiceClient();
    const callerRole = await getServerRole(supabase, caller.id);
    if (!['sug_admin', 'sug_president', 'super_admin'].includes(callerRole)) {
      return jsonResponse(
        { error: 'Forbidden: Only authorized SUG Admins or Super Admins can invite agents.' },
        403
      );
    }

    const body = await req.json();
    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const whatsappRaw = String(body.whatsappNumber || '').trim();
    const referenceNumber = String(body.referenceNumber || '').trim() || null;
    const redirectTo = resolveSafeRedirectUrl(body.appOrigin, 'agent-invite');

    if (fullName.length < 2) {
      return jsonResponse({ error: 'Agent Full Name is required.' }, 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return jsonResponse({ error: 'Please provide a valid Agent Email Address.' }, 400);
    }
    const normalizedWhatsapp = normalizeNigerianWhatsApp(whatsappRaw);
    if (!normalizedWhatsapp) {
      return jsonResponse(
        { error: 'Enter a valid Nigerian WhatsApp number (e.g. 0803 123 4567 or +234 803 123 4567).' },
        400
      );
    }

    // Expire stale pending invites first
    await supabase
      .from('agent_invitations')
      .update({ status: 'expired', updated_at: new Date().toISOString() })
      .eq('status', 'pending')
      .lt('expires_at', new Date().toISOString());

    // Prevent duplicate active invitations
    const { data: existingInvites } = await supabase
      .from('agent_invitations')
      .select('id, status')
      .ilike('email', email)
      .in('status', ['pending', 'accepted', 'suspended'])
      .limit(1);

    if (existingInvites && existingInvites.length > 0) {
      return jsonResponse(
        {
          error: `An active or ${existingInvites[0].status} invitation already exists for ${email}. Use Agent Management actions to resend or manage access.`,
        },
        409
      );
    }

    // Ensure email doesn't already belong to a non-agent account (student/admin)
    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('id')
      .ilike('email', email)
      .limit(1);

    if (existingProfile && existingProfile.length > 0) {
      const existingRole = await getServerRole(supabase, existingProfile[0].id);
      if (existingRole !== 'agent') {
        return jsonResponse(
          {
            error: `This email (${email}) is already registered with a ${existingRole} account and cannot be invited as an agent.`,
          },
          409
        );
      }
    }

    const callerName =
      (caller.user_metadata?.full_name as string) || caller.email || 'ABSU SUG Admin';

    // Send real Supabase Auth invitation email using Admin Auth API
    const { data: inviteData, error: inviteError } =
      await supabase.auth.admin.inviteUserByEmail(email, {
        redirectTo,
        data: {
          full_name: fullName,
          whatsapp_number: normalizedWhatsapp,
          phone: normalizedWhatsapp,
          reference_number: referenceNumber,
          role: 'agent',
          invite_setup_pending: true,
          invited_by_user_id: caller.id,
        },
      });

    if (inviteError || !inviteData?.user) {
      return jsonResponse(
        { error: inviteError?.message || 'Supabase Auth failed to send agent invitation email.' },
        400
      );
    }

    const invitedUserId = inviteData.user.id;
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const { error: profileErr } = await supabase.from('profiles').upsert(
      {
        id: invitedUserId,
        full_name: fullName,
        email,
        whatsapp_number: normalizedWhatsapp,
        phone: normalizedWhatsapp,
        is_active: true,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    if (profileErr) {
      return jsonResponse({ error: profileErr.message }, 500);
    }

    const roleAssign = await assignInvitedUserRoleSafely(supabase, {
      userId: invitedUserId,
      targetRole: 'agent',
      replaceStudentBootstrap: true,
    });
    if (!roleAssign.ok) {
      return jsonResponse({ error: roleAssign.error || 'Failed to assign agent role.' }, 500);
    }

    const { data: invitationRow, error: invInsertError } = await supabase
      .from('agent_invitations')
      .insert({
        full_name: fullName,
        email,
        whatsapp_number: normalizedWhatsapp,
        reference_number: referenceNumber,
        status: 'pending',
        invited_by_user_id: caller.id,
        invited_by_name: callerName,
        invited_by_role: callerRole,
        agent_user_id: invitedUserId,
        invited_at: nowIso,
        last_sent_at: nowIso,
        expires_at: expiresIso,
        resent_count: 0,
      })
      .select('*')
      .single();

    if (invInsertError) {
      return jsonResponse({ error: invInsertError.message }, 500);
    }

    // Create/link pending agent profile record
    const { data: existingAgent } = await supabase
      .from('agents')
      .select('id')
      .eq('user_id', invitedUserId)
      .limit(1);

    if (!existingAgent || existingAgent.length === 0) {
      await supabase.from('agents').insert({
        user_id: invitedUserId,
        full_name: fullName,
        email,
        phone: normalizedWhatsapp,
        whatsapp_number: normalizedWhatsapp,
        reference_number: referenceNumber,
        invitation_id: invitationRow.id,
        operating_area: 'Uturu',
        status: 'pending',
      });
    } else {
      await supabase
        .from('agents')
        .update({
          full_name: fullName,
          email,
          phone: normalizedWhatsapp,
          whatsapp_number: normalizedWhatsapp,
          reference_number: referenceNumber,
          invitation_id: invitationRow.id,
        })
        .eq('user_id', invitedUserId);
    }

    await supabase.from('audit_logs').insert({
      actor_id: caller.id,
      action: 'AGENT_INVITED',
      target_type: 'agent',
      target_id: invitedUserId,
      summary: `${callerName} (${callerRole}) invited agent ${fullName} (${email}) via Supabase Auth.`,
    });

    return jsonResponse({
      ok: true,
      invitation: {
        invitationId: invitationRow.id,
        fullName: invitationRow.full_name,
        email: invitationRow.email,
        whatsappNumber: invitationRow.whatsapp_number,
        referenceNumber: invitationRow.reference_number,
        status: invitationRow.status,
        invitedByUid: invitationRow.invited_by_user_id,
        invitedByName: invitationRow.invited_by_name,
        invitedByRole: invitationRow.invited_by_role,
        agentUserId: invitationRow.agent_user_id,
        invitedAt: invitationRow.invited_at,
        lastSentAt: invitationRow.last_sent_at,
        expiresAt: invitationRow.expires_at,
        resentCount: invitationRow.resent_count,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to send agent invitation.';
    return jsonResponse({ error: message }, 500);
  }
});
