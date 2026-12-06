import {
  corsHeaders,
  countActiveTechAdmins,
  getAuthenticatedUser,
  getServerRoleWithStatus,
  getServiceClient,
  isSuperAdminRole,
  jsonResponse,
  resolveSafeRedirectUrl,
} from '../_shared/utils.ts';

function mapAdminInvitationRow(row: any) {
  return {
    invitationId: row.id,
    fullName: row.full_name,
    email: row.email,
    whatsappNumber: row.whatsapp_number,
    officeTitle: row.office_title,
    targetRole: row.target_role,
    status: row.status,
    accountActive: row.account_active !== false,
    invitedByUid: row.invited_by_user_id || '',
    invitedByName: row.invited_by_name || 'Platform Technician',
    invitedByRole: row.invited_by_role || 'tech_admin',
    targetUserId: row.target_user_id || undefined,
    invitedAt: row.invited_at,
    lastSentAt: row.last_sent_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at || undefined,
    disabledAt: row.disabled_at || undefined,
    revokedAt: row.revoked_at || undefined,
    resentCount: row.resent_count || 0,
    notes: row.notes || undefined,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const caller = await getAuthenticatedUser(req);
    if (!caller) return jsonResponse({ error: 'Authentication required.' }, 401);

    const supabase = getServiceClient();
    const callerStatus = await getServerRoleWithStatus(supabase, caller.id);
    if (!callerStatus.isActive || !isSuperAdminRole(callerStatus.rawRole)) {
      return jsonResponse(
        {
          error:
            'Forbidden: Only an active Technician / Super Admin can manage SUG or Technician accounts.',
        },
        403
      );
    }

    const body = await req.json();
    const action = String(body.action || 'list');
    const nowIso = new Date().toISOString();

    await supabase
      .from('admin_invitations')
      .update({ status: 'expired', updated_at: nowIso })
      .eq('status', 'pending')
      .lt('expires_at', nowIso);

    if (action === 'list') {
      const [{ data: invRows, error: invErr }, { data: roleRows }] = await Promise.all([
        supabase
          .from('admin_invitations')
          .select('*')
          .order('invited_at', { ascending: false }),
        supabase
          .from('user_roles')
          .select('user_id, role, is_active, office_title, disabled_at, updated_at')
          .in('role', ['sug_admin', 'sug_president', 'tech_admin', 'tech_manager', 'super_admin']),
      ]);

      if (invErr) return jsonResponse({ error: invErr.message }, 500);

      const userIds = (roleRows || []).map((r: any) => r.user_id).filter(Boolean);
      const { data: profileRows } = userIds.length
        ? await supabase
            .from('profiles')
            .select('id, full_name, email, whatsapp_number, phone, office_title, is_active, disabled_at, updated_at')
            .in('id', userIds)
        : { data: [] };

      const profileById = new Map<string, any>(
        (profileRows || []).map((p: any) => [String(p.id), p])
      );

      const invitations = (invRows || []).map(mapAdminInvitationRow);
      const invitedUserIds = new Set(invitations.map((i) => i.targetUserId).filter(Boolean));

      const bootstrappedAccounts = (roleRows || [])
        .filter((r: any) => !invitedUserIds.has(r.user_id))
        .map((r: any) => {
          const prof = profileById.get(String(r.user_id));
          return {
            userId: r.user_id,
            fullName: prof?.full_name || 'Authorized Administrator',
            email: prof?.email || '',
            whatsappNumber: prof?.whatsapp_number || prof?.phone || '',
            officeTitle:
              r.office_title ||
              prof?.office_title ||
              (r.role === 'sug_president'
                ? 'SUG President'
                : r.role === 'sug_admin'
                ? 'SUG Admin'
                : 'Platform Technician'),
            role: r.role,
            accountActive: r.is_active !== false && prof?.is_active !== false,
            disabledAt: r.disabled_at || prof?.disabled_at || undefined,
            updatedAt: r.updated_at || prof?.updated_at || nowIso,
            source: 'bootstrap' as const,
          };
        });

      return jsonResponse({ invitations, bootstrappedAccounts });
    }

    const callerName =
      (caller.user_metadata?.full_name as string) || caller.email || 'Platform Technician';

    // Handle direct toggle of bootstrapped admin accounts without invitation row
    if (action === 'disable_user' || action === 'enable_user') {
      const targetUserId = String(body.userId || '').trim();
      if (!targetUserId) return jsonResponse({ error: 'userId is required.' }, 400);
      if (targetUserId === caller.id) {
        return jsonResponse({ error: 'You cannot disable your own active Technician account.' }, 400);
      }

      const enable = action === 'enable_user';
      if (!enable) {
        const activeTechs = await countActiveTechAdmins(supabase);
        if (activeTechs.userIds.includes(targetUserId) && activeTechs.count <= 1) {
          return jsonResponse(
            { error: 'Cannot disable the last active Technician account.' },
            403
          );
        }
      }
      await supabase
        .from('user_roles')
        .update({
          is_active: enable,
          disabled_at: enable ? null : nowIso,
          disabled_by: enable ? null : caller.id,
          updated_at: nowIso,
        })
        .eq('user_id', targetUserId);

      await supabase
        .from('profiles')
        .update({
          is_active: enable,
          disabled_at: enable ? null : nowIso,
          updated_at: nowIso,
        })
        .eq('id', targetUserId);

      await supabase.auth.admin.updateUserById(targetUserId, {
        ban_duration: enable ? 'none' : '87600h',
      });

      await supabase.from('audit_logs').insert({
        actor_id: caller.id,
        action: enable ? 'ADMIN_ACCOUNT_ENABLED' : 'ADMIN_ACCOUNT_DISABLED',
        target_type: 'user',
        target_id: targetUserId,
        summary: `${callerName} ${enable ? 're-enabled' : 'disabled'} admin account ${targetUserId}.`,
      });

      return jsonResponse({ ok: true, userId: targetUserId, accountActive: enable });
    }

    const invitationId = String(body.invitationId || '').trim();
    if (!invitationId) {
      return jsonResponse({ error: 'invitationId is required.' }, 400);
    }

    const { data: inv, error: fetchErr } = await supabase
      .from('admin_invitations')
      .select('*')
      .eq('id', invitationId)
      .single();

    if (fetchErr || !inv) {
      return jsonResponse({ error: 'Admin invitation record not found.' }, 404);
    }

    if (action === 'resend') {
      if (!['pending', 'expired'].includes(inv.status)) {
        return jsonResponse(
          { error: `Cannot resend an invitation with status '${inv.status}'.` },
          400
        );
      }
      const redirectTo = resolveSafeRedirectUrl(body.appOrigin, 'admin-invite');
      const { error: resendErr } = await supabase.auth.admin.inviteUserByEmail(inv.email, {
        redirectTo,
        data: {
          full_name: inv.full_name,
          whatsapp_number: inv.whatsapp_number,
          phone: inv.whatsapp_number,
          office_title: inv.office_title,
          invited_role: inv.target_role,
          invite_setup_pending: true,
          invited_by_user_id: caller.id,
        },
      });
      if (resendErr) {
        return jsonResponse({ error: resendErr.message }, 400);
      }

      const nextExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const { data: updated, error: updErr } = await supabase
        .from('admin_invitations')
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
        action: 'ADMIN_INVITATION_RESENT',
        target_type: 'user',
        target_id: inv.target_user_id || invitationId,
        summary: `${callerName} resent ${inv.target_role} invitation to ${inv.email}.`,
      });

      return jsonResponse({ ok: true, invitation: mapAdminInvitationRow(updated) });
    }

    if (action === 'disable') {
      if (inv.target_user_id && inv.target_user_id === caller.id) {
        return jsonResponse(
          { error: 'You cannot disable your own active Technician account.' },
          400
        );
      }
      if (inv.target_user_id && isSuperAdminRole(inv.target_role)) {
        const activeTechs = await countActiveTechAdmins(supabase);
        if (activeTechs.userIds.includes(inv.target_user_id) && activeTechs.count <= 1) {
          return jsonResponse(
            { error: 'Cannot disable the last active Technician account.' },
            403
          );
        }
      }

      const { data: updated, error: updErr } = await supabase
        .from('admin_invitations')
        .update({
          status: 'suspended',
          account_active: false,
          disabled_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', invitationId)
        .select('*')
        .single();
      if (updErr) return jsonResponse({ error: updErr.message }, 500);

      if (inv.target_user_id) {
        await supabase
          .from('user_roles')
          .update({
            is_active: false,
            disabled_at: nowIso,
            disabled_by: caller.id,
            updated_at: nowIso,
          })
          .eq('user_id', inv.target_user_id);

        await supabase
          .from('profiles')
          .update({
            is_active: false,
            disabled_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', inv.target_user_id);

        await supabase.auth.admin.updateUserById(inv.target_user_id, {
          ban_duration: '87600h',
        });
      }

      await supabase.from('audit_logs').insert({
        actor_id: caller.id,
        action: 'ADMIN_ACCOUNT_DISABLED',
        target_type: 'user',
        target_id: inv.target_user_id || invitationId,
        summary: `${callerName} soft-disabled ${inv.target_role} account for ${inv.full_name} (${inv.email}).`,
      });

      return jsonResponse({ ok: true, invitation: mapAdminInvitationRow(updated) });
    }

    if (action === 'enable') {
      if (inv.status === 'revoked') {
        return jsonResponse(
          { error: 'Revoked invitations cannot be re-enabled. Send a new invitation instead.' },
          400
        );
      }

      const nextStatus = inv.accepted_at ? 'accepted' : 'pending';
      const { data: updated, error: updErr } = await supabase
        .from('admin_invitations')
        .update({
          status: nextStatus,
          account_active: true,
          disabled_at: null,
          updated_at: nowIso,
        })
        .eq('id', invitationId)
        .select('*')
        .single();
      if (updErr) return jsonResponse({ error: updErr.message }, 500);

      if (inv.target_user_id) {
        await supabase
          .from('user_roles')
          .update({
            is_active: true,
            disabled_at: null,
            disabled_by: null,
            updated_at: nowIso,
          })
          .eq('user_id', inv.target_user_id);

        await supabase
          .from('profiles')
          .update({
            is_active: true,
            disabled_at: null,
            updated_at: nowIso,
          })
          .eq('id', inv.target_user_id);

        await supabase.auth.admin.updateUserById(inv.target_user_id, {
          ban_duration: 'none',
        });
      }

      await supabase.from('audit_logs').insert({
        actor_id: caller.id,
        action: 'ADMIN_ACCOUNT_ENABLED',
        target_type: 'user',
        target_id: inv.target_user_id || invitationId,
        summary: `${callerName} re-enabled ${inv.target_role} access for ${inv.full_name} (${inv.email}).`,
      });

      return jsonResponse({ ok: true, invitation: mapAdminInvitationRow(updated) });
    }

    if (action === 'revoke') {
      if (inv.target_user_id && inv.target_user_id === caller.id) {
        return jsonResponse(
          { error: 'You cannot revoke your own active Technician account.' },
          400
        );
      }
      if (inv.target_user_id && isSuperAdminRole(inv.target_role)) {
        const activeTechs = await countActiveTechAdmins(supabase);
        if (activeTechs.userIds.includes(inv.target_user_id) && activeTechs.count <= 1) {
          return jsonResponse(
            { error: 'Cannot revoke the last active Technician account.' },
            403
          );
        }
      }

      const { data: updated, error: updErr } = await supabase
        .from('admin_invitations')
        .update({
          status: 'revoked',
          account_active: false,
          revoked_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', invitationId)
        .select('*')
        .single();
      if (updErr) return jsonResponse({ error: updErr.message }, 500);

      if (inv.target_user_id) {
        await supabase
          .from('user_roles')
          .update({
            is_active: false,
            disabled_at: nowIso,
            disabled_by: caller.id,
            updated_at: nowIso,
          })
          .eq('user_id', inv.target_user_id);

        await supabase
          .from('profiles')
          .update({
            is_active: false,
            disabled_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', inv.target_user_id);

        await supabase.auth.admin.updateUserById(inv.target_user_id, {
          ban_duration: '87600h',
        });
      }

      await supabase.from('audit_logs').insert({
        actor_id: caller.id,
        action: 'ADMIN_INVITE_REVOKED',
        target_type: 'user',
        target_id: inv.target_user_id || invitationId,
        summary: `${callerName} revoked ${inv.target_role} invitation/access for ${inv.full_name} (${inv.email}).`,
      });

      return jsonResponse({ ok: true, invitation: mapAdminInvitationRow(updated) });
    }

    return jsonResponse({ error: `Unsupported action '${action}'.` }, 400);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to manage admin access.';
    return jsonResponse({ error: message }, 500);
  }
});
