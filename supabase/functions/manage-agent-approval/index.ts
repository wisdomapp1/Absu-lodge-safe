import {
  corsHeaders,
  getAuthenticatedUser,
  getServerRole,
  getServiceClient,
  jsonResponse,
} from '../_shared/utils.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return jsonResponse({ error: 'Authentication required.' }, 401);

    const supabase = getServiceClient();
    const role = await getServerRole(supabase, user.id);
    if (role !== 'super_admin') {
      return jsonResponse(
        { error: 'Forbidden: Only active Technician / Super Admin can approve, suspend, or ban agents.' },
        403
      );
    }

    const { agent_id, decision, reason } = await req.json();
    if (!agent_id || !['approved', 'rejected', 'suspended', 'banned'].includes(decision)) {
      return jsonResponse({ error: 'Invalid agent_id or decision.' }, 400);
    }

    const nowIso = new Date().toISOString();

    const { data: agent, error } = await supabase
      .from('agents')
      .update({
        status: decision,
        ban_reason: decision === 'banned' ? reason || 'Policy violation' : null,
        banned_at: decision === 'banned' ? nowIso : null,
      })
      .eq('id', agent_id)
      .select('*')
      .single();

    if (error || !agent) return jsonResponse({ error: error?.message || 'Agent not found.' }, 404);

    if (agent.user_id) {
      const isApproved = decision === 'approved';
      await supabase
        .from('user_roles')
        .update({
          is_active: isApproved,
          disabled_at: isApproved ? null : nowIso,
          updated_at: nowIso,
        })
        .eq('user_id', agent.user_id);

      if (decision === 'suspended' || decision === 'banned') {
        await supabase
          .from('agent_invitations')
          .update({
            status: decision === 'banned' ? 'revoked' : 'suspended',
            suspended_at: decision === 'suspended' ? nowIso : null,
            revoked_at: decision === 'banned' ? nowIso : null,
            updated_at: nowIso,
          })
          .eq('agent_user_id', agent.user_id);
        await supabase.auth.admin.updateUserById(agent.user_id, {
          ban_duration: '87600h',
        });
      } else if (decision === 'approved') {
        await supabase.auth.admin.updateUserById(agent.user_id, {
          ban_duration: 'none',
        });
      }
    }

    await supabase.from('audit_logs').insert({
      actor_id: user.id,
      action: `AGENT_${decision.toUpperCase()}`,
      target_type: 'agent',
      target_id: agent.id,
      summary: `Super Admin marked agent ${agent.full_name} as ${decision}.`,
    });

    await supabase.from('notifications').insert({
      recipient_id: agent.user_id,
      recipient_role: 'agent',
      title: `Agent Account ${decision.toUpperCase()}`,
      message: reason ? `Status changed to ${decision}: ${reason}` : `Your agent account status is now ${decision}.`,
      category: 'verification',
    });

    return jsonResponse({ agent });
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Agent approval error.' }, 500);
  }
});
