import {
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

    const supabase = getServiceClient();
    const nowIso = new Date().toISOString();

    // Find matching non-revoked/non-suspended invitation created by an Admin
    const { data: invites, error: lookupErr } = await supabase
      .from('agent_invitations')
      .select('*')
      .or(`agent_user_id.eq.${user.id},email.ilike.${user.email.toLowerCase()}`)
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

    if (invitation.status === 'revoked' || invitation.status === 'suspended') {
      return jsonResponse(
        { error: `This agent invitation has been ${invitation.status}. Please contact SUG Admin.` },
        403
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

    const acceptedAt = invitation.accepted_at || nowIso;

    await supabase
      .from('agent_invitations')
      .update({
        status: 'accepted',
        accepted_at: acceptedAt,
        agent_user_id: user.id,
        updated_at: nowIso,
      })
      .eq('id', invitation.id);

    await supabase.from('profiles').upsert(
      {
        id: user.id,
        full_name: invitation.full_name,
        email: user.email.toLowerCase(),
        whatsapp_number: invitation.whatsapp_number,
        phone: invitation.whatsapp_number,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );

    await supabase.from('user_roles').upsert(
      {
        user_id: user.id,
        role: 'agent',
      },
      { onConflict: 'user_id' }
    );

    const { data: existingAgent } = await supabase
      .from('agents')
      .select('id')
      .eq('user_id', user.id)
      .limit(1);

    if (!existingAgent || existingAgent.length === 0) {
      await supabase.from('agents').insert({
        user_id: user.id,
        full_name: invitation.full_name,
        email: user.email.toLowerCase(),
        phone: invitation.whatsapp_number,
        whatsapp_number: invitation.whatsapp_number,
        reference_number: invitation.reference_number,
        invitation_id: invitation.id,
        operating_area: 'Uturu',
        status: 'approved',
      });
    } else {
      await supabase
        .from('agents')
        .update({
          full_name: invitation.full_name,
          email: user.email.toLowerCase(),
          phone: invitation.whatsapp_number,
          whatsapp_number: invitation.whatsapp_number,
          reference_number: invitation.reference_number,
          invitation_id: invitation.id,
          status: 'approved',
        })
        .eq('user_id', user.id);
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
