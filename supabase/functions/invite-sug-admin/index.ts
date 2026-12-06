import {
  assignInvitedUserRoleSafely,
  corsHeaders,
  getAuthenticatedUser,
  getServerRoleWithStatus,
  getServiceClient,
  isSuperAdminRole,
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
    const callerStatus = await getServerRoleWithStatus(supabase, caller.id);
    if (!callerStatus.isActive || !isSuperAdminRole(callerStatus.rawRole)) {
      return jsonResponse(
        {
          error:
            'Forbidden: Only an active Technician / Super Admin can invite the SUG President or SUG Admins.',
        },
        403
      );
    }

    const body = await req.json();
    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const whatsappRaw = String(body.whatsappNumber || '').trim();
    const officeTitle = String(body.officeTitle || '').trim();
    const targetRole = String(body.targetRole || '').trim();
    const redirectTo = resolveSafeRedirectUrl(body.appOrigin, 'admin-invite');

    if (fullName.length < 2) {
      return jsonResponse({ error: 'Full Name is required (minimum 2 characters).' }, 400);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return jsonResponse({ error: 'Please provide a valid official email address.' }, 400);
    }
    const normalizedWhatsapp = normalizeNigerianWhatsApp(whatsappRaw);
    if (!normalizedWhatsapp) {
      return jsonResponse(
        {
          error:
            'Enter a valid Nigerian WhatsApp number (e.g. 0803 123 4567 or +234 803 123 4567).',
        },
        400
      );
    }
    if (officeTitle.length < 2) {
      return jsonResponse({ error: 'Office Title is required.' }, 400);
    }
    if (targetRole !== 'sug_president' && targetRole !== 'sug_admin') {
      return jsonResponse(
        { error: 'Invalid role selection. Allowed roles: sug_president or sug_admin.' },
        400
      );
    }

    const nowIso = new Date().toISOString();

    // Expire stale pending admin invitations
    await supabase
      .from('admin_invitations')
      .update({ status: 'expired', updated_at: nowIso })
      .eq('status', 'pending')
      .lt('expires_at', nowIso);

    // Prevent duplicate active invitation by email
    const { data: existingInvites } = await supabase
      .from('admin_invitations')
      .select('id, status, target_role')
      .ilike('email', email)
      .in('status', ['pending', 'accepted', 'suspended'])
      .limit(1);

    if (existingInvites && existingInvites.length > 0) {
      return jsonResponse(
        {
          error: `An active or ${existingInvites[0].status} invitation already exists for ${email}. Use SUG Administration controls to resend, disable, or revoke.`,
        },
        409
      );
    }

    // Enforce single active/pending SUG President governance rule
    if (targetRole === 'sug_president') {
      const { data: activePresident } = await supabase
        .from('admin_invitations')
        .select('id, full_name, email, status')
        .eq('target_role', 'sug_president')
        .in('status', ['pending', 'accepted'])
        .eq('account_active', true)
        .limit(1);

      if (activePresident && activePresident.length > 0) {
        return jsonResponse(
          {
            error: `An active/pending SUG President already exists (${activePresident[0].full_name} — ${activePresident[0].email}). Disable or revoke the current SUG President before inviting a new one.`,
          },
          409
        );
      }
    }

    // Ensure email doesn't belong to an existing user with another incompatible role
    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('id')
      .ilike('email', email)
      .limit(1);

    if (existingProfile && existingProfile.length > 0) {
      const existingStatus = await getServerRoleWithStatus(supabase, existingProfile[0].id);
      if (existingStatus.rawRole !== targetRole) {
        return jsonResponse(
          {
            error: `This email (${email}) is already registered under role '${existingStatus.rawRole}' and cannot be invited as ${targetRole}.`,
          },
          409
        );
      }
    }

    const callerName =
      (caller.user_metadata?.full_name as string) || caller.email || 'Platform Technician';

    const { data: inviteData, error: inviteError } =
      await supabase.auth.admin.inviteUserByEmail(email, {
        redirectTo,
        data: {
          full_name: fullName,
          whatsapp_number: normalizedWhatsapp,
          phone: normalizedWhatsapp,
          office_title: officeTitle,
          invited_role: targetRole,
          invite_setup_pending: true,
          invited_by_user_id: caller.id,
        },
      });

    if (inviteError || !inviteData?.user) {
      return jsonResponse(
        {
          error:
            inviteError?.message ||
            'Supabase Auth failed to send SUG Admin/President invitation email.',
        },
        400
      );
    }

    const targetUserId = inviteData.user.id;
    const expiresIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const { error: profErr } = await supabase.from('profiles').upsert(
      {
        id: targetUserId,
        full_name: fullName,
        email,
        whatsapp_number: normalizedWhatsapp,
        phone: normalizedWhatsapp,
        office_title: officeTitle,
        is_active: true,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    if (profErr) {
      return jsonResponse({ error: profErr.message }, 500);
    }

    const roleAssign = await assignInvitedUserRoleSafely(supabase, {
      userId: targetUserId,
      targetRole,
      officeTitle,
      replaceStudentBootstrap: true,
    });
    if (!roleAssign.ok) {
      return jsonResponse({ error: roleAssign.error || 'Failed to assign admin role.' }, 500);
    }

    const { data: invRow, error: invErr } = await supabase
      .from('admin_invitations')
      .insert({
        full_name: fullName,
        email,
        whatsapp_number: normalizedWhatsapp,
        office_title: officeTitle,
        target_role: targetRole,
        status: 'pending',
        account_active: true,
        invited_by_user_id: caller.id,
        invited_by_name: callerName,
        invited_by_role: callerStatus.rawRole,
        target_user_id: targetUserId,
        invited_at: nowIso,
        last_sent_at: nowIso,
        expires_at: expiresIso,
        resent_count: 0,
      })
      .select('*')
      .single();

    if (invErr) {
      return jsonResponse({ error: invErr.message }, 500);
    }

    await supabase.from('audit_logs').insert({
      actor_id: caller.id,
      action: targetRole === 'sug_president' ? 'SUG_PRESIDENT_INVITED' : 'SUG_ADMIN_INVITED',
      target_type: 'user',
      target_id: targetUserId,
      summary: `${callerName} (${callerStatus.rawRole}) invited ${fullName} (${email}) as ${targetRole} (${officeTitle}).`,
    });

    return jsonResponse({
      ok: true,
      invitation: {
        invitationId: invRow.id,
        fullName: invRow.full_name,
        email: invRow.email,
        whatsappNumber: invRow.whatsapp_number,
        officeTitle: invRow.office_title,
        targetRole: invRow.target_role,
        status: invRow.status,
        accountActive: invRow.account_active,
        invitedByUid: invRow.invited_by_user_id,
        invitedByName: invRow.invited_by_name,
        invitedByRole: invRow.invited_by_role,
        targetUserId: invRow.target_user_id,
        invitedAt: invRow.invited_at,
        lastSentAt: invRow.last_sent_at,
        expiresAt: invRow.expires_at,
        resentCount: invRow.resent_count,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unable to send SUG Admin invitation.';
    return jsonResponse({ error: message }, 500);
  }
});
