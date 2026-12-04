import {
  corsHeaders,
  getAuthenticatedUser,
  getServerRole,
  getServiceClient,
  jsonResponse,
} from '../_shared/utils.ts';

function mapInvitationRow(row: any) {
  return {
    invitationId: row.id,
    fullName: row.full_name,
    email: row.email,
    whatsappNumber: row.whatsapp_number,
    referenceNumber: row.reference_number || undefined,
    status: row.status,
    invitedByUid: row.invited_by_user_id || '',
    invitedByName: row.invited_by_name || 'SUG Admin',
    invitedByRole: row.invited_by_role || 'sug_admin',
    agentUserId: row.agent_user_id || undefined,
    invitedAt: row.invited_at,
    lastSentAt: row.last_sent_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at || undefined,
    suspendedAt: row.suspended_at || undefined,
    revokedAt: row.revoked_at || undefined,
    resentCount: row.resent_count || 0,
    notes: row.notes || undefined,
  };
}

function resolveSafeRedirectUrl(requestedOrigin?: string): string {
  const fallbackOrigin =
    Deno.env.get('APP_URL') ||
    'https://ais-dev-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app';
  const candidate = (requestedOrigin || '').trim();
  try {
    if (candidate) {
      const parsed = new URL(candidate);
      const isLocal =
        parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (parsed.protocol === 'https:' || (isLocal && parsed.protocol === 'http:')) {
        return `${parsed.origin}/?authFlow=agent-invite`;
      }
    }
  } catch {
    // Fallback
  }
  return `${fallbackOrigin.replace(/\/$/, '')}/?authFlow=agent-invite`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const caller = await getAuthenticatedUser(req);
    if (!caller) return jsonResponse({ error: 'Authentication required.' }, 401);

    const supabase = getServiceClient();
    const callerRole = await getServerRole(supabase, caller.id);
    if (!['sug_admin', 'sug_president', 'super_admin'].includes(callerRole)) {
      return jsonResponse(
        { error: 'Forbidden: Only authorized SUG Admins or Super Admins can manage agent invitations.' },
        403
      );
    }

    const body = await req.json();
    const action = String(body.action || 'list');
    const nowIso = new Date().toISOString();

    // Sync any expired pending invitations
    await supabase
      .from('agent_invitations')
      .update({ status: 'expired', updated_at: nowIso })
      .eq('status', 'pending')
      .lt('expires_at', nowIso);

    if (action === 'list') {
      const { data, error } = await supabase
        .from('agent_invitations')
        .select('*')
        .order('invited_at', { ascending: false });
      if (error) return jsonResponse({ error: error.message }, 500);
      return jsonResponse({ invitations: (data || []).map(mapInvitationRow) });
    }

    const invitationId = String(body.invitationId || '').trim();
    if (!invitationId) {
      return jsonResponse({ error: 'invitationId is required.' }, 400);
    }

    const { data: inv, error: fetchErr } = await supabase
      .from('agent_invitations')
      .select('*')
      .eq('id', invitationId)
      .single();

    if (fetchErr || !inv) {
      return jsonResponse({ error: 'Agent invitation record not found.' }, 404);
    }

    const callerName =
      (caller.user_metadata?.full_name as string) || caller.email || 'ABSU SUG Admin';

    if (action === 'resend') {
      if (!['pending', 'expired'].includes(inv.status)) {
        return jsonResponse(
          { error: `Cannot resend an invitation with status '${inv.status}'.` },
          400
        );
      }
      const redirectTo = resolveSafeRedirectUrl(body.appOrigin);
      const { error: resendErr } = await supabase.auth.admin.inviteUserByEmail(inv.email, {
        redirectTo,
        data: {
          full_name: inv.full_name,
          whatsapp_number: inv.whatsapp_number,
          phone: inv.whatsapp_number,
          reference_number: inv.reference_number,
          role: 'agent',
          invite_setup_pending: true,
          invited_by_user_id: caller.id,
        },
      });
      if (resendErr) {
        return jsonResponse({ error: resendErr.message }, 400);
      }

      const nextExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const { data: updated, error: updErr } = await supabase
        .from('agent_invitations')
        .update({
          status: 'pending',
          last_sent_at: nowIso,
          expires_at: nextExpiry,
          resent_count: (inv.resent_count || 0) + 1,
          updated_at: nowIso,
        })
        .eq('id', invitationId)
        .select('*')
        .single();
      if (updErr) return jsonResponse({ error: updErr.message }, 500);

      await supabase.from('audit_logs').insert({
        actor_id: caller.id,
        action: 'AGENT_INVITATION_RESENT',
        target_type: 'agent',
        target_id: inv.agent_user_id || invitationId,
        summary: `${callerName} resent agent invitation email to ${inv.email}.`,
      });

      return jsonResponse({ ok: true, invitation: mapInvitationRow(updated) });
    }

    if (action === 'suspend') {
      const { data: updated, error: updErr } = await supabase
        .from('agent_invitations')
        .update({
          status: 'suspended',
          suspended_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', invitationId)
        .select('*')
        .single();
      if (updErr) return jsonResponse({ error: updErr.message }, 500);

      if (inv.agent_user_id) {
        await supabase
          .from('agents')
          .update({ status: 'suspended' })
          .eq('user_id', inv.agent_user_id);
        await supabase
          .from('user_roles')
          .update({ is_active: false, disabled_at: nowIso, disabled_by: caller.id, updated_at: nowIso })
          .eq('user_id', inv.agent_user_id);
        await supabase.auth.admin.updateUserById(inv.agent_user_id, {
          ban_duration: '87600h',
        });
      }

      await supabase.from('audit_logs').insert({
        actor_id: caller.id,
        action: 'AGENT_SUSPENDED',
        target_type: 'agent',
        target_id: inv.agent_user_id || invitationId,
        summary: `${callerName} suspended agent access for ${inv.full_name} (${inv.email}).`,
      });

      return jsonResponse({ ok: true, invitation: mapInvitationRow(updated) });
    }

    if (action === 'reactivate') {
      if (inv.status === 'revoked') {
        return jsonResponse(
          { error: 'Revoked agent access cannot be reactivated. Send a new invitation instead.' },
          400
        );
      }
      const nextStatus = inv.accepted_at ? 'accepted' : 'pending';
      const { data: updated, error: updErr } = await supabase
        .from('agent_invitations')
        .update({
          status: nextStatus,
          suspended_at: null,
          updated_at: nowIso,
        })
        .eq('id', invitationId)
        .select('*')
        .single();
      if (updErr) return jsonResponse({ error: updErr.message }, 500);

      if (inv.agent_user_id) {
        await supabase
          .from('agents')
          .update({ status: inv.accepted_at ? 'approved' : 'pending' })
          .eq('user_id', inv.agent_user_id);
        await supabase
          .from('user_roles')
          .update({ is_active: true, disabled_at: null, disabled_by: null, updated_at: nowIso })
          .eq('user_id', inv.agent_user_id);
        await supabase.auth.admin.updateUserById(inv.agent_user_id, {
          ban_duration: 'none',
        });
      }

      await supabase.from('audit_logs').insert({
        actor_id: caller.id,
        action: 'AGENT_REACTIVATED',
        target_type: 'agent',
        target_id: inv.agent_user_id || invitationId,
        summary: `${callerName} reactivated agent access for ${inv.full_name} (${inv.email}).`,
      });

      return jsonResponse({ ok: true, invitation: mapInvitationRow(updated) });
    }

    if (action === 'revoke') {
      const { data: updated, error: updErr } = await supabase
        .from('agent_invitations')
        .update({
          status: 'revoked',
          revoked_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', invitationId)
        .select('*')
        .single();
      if (updErr) return jsonResponse({ error: updErr.message }, 500);

      if (inv.agent_user_id) {
        await supabase
          .from('agents')
          .update({
            status: 'banned',
            banned_at: nowIso,
            ban_reason: 'Invitation/access revoked by administration.',
          })
          .eq('user_id', inv.agent_user_id);
        await supabase
          .from('user_roles')
          .update({ is_active: false, disabled_at: nowIso, disabled_by: caller.id, updated_at: nowIso })
          .eq('user_id', inv.agent_user_id);
        await supabase.auth.admin.updateUserById(inv.agent_user_id, {
          ban_duration: '87600h',
        });
      }

      await supabase.from('audit_logs').insert({
        actor_id: caller.id,
        action: 'AGENT_ACCESS_REVOKED',
        target_type: 'agent',
        target_id: inv.agent_user_id || invitationId,
        summary: `${callerName} permanently revoked agent access for ${inv.full_name} (${inv.email}).`,
      });

      return jsonResponse({ ok: true, invitation: mapInvitationRow(updated) });
    }

    return jsonResponse({ error: `Unsupported action '${action}'.` }, 400);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to manage agent invitation.';
    return jsonResponse({ error: message }, 500);
  }
});
