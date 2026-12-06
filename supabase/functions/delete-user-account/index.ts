import {
  corsHeaders,
  countActiveTechAdmins,
  DELETABLE_TARGET_ROLES,
  EDGE_ROLE_PRIORITY,
  getAuthenticatedUser,
  getServerRoleWithStatus,
  getServiceClient,
  isSuperAdminRole,
  jsonResponse,
  PROTECTED_TECH_ROLES,
  sha256Hex,
} from '../_shared/utils.ts';

function maskEmailAddress(email: string): string {
  const normalized = email.trim().toLowerCase();
  const atIndex = normalized.indexOf('@');
  if (atIndex <= 0) return 'redacted@deleted.local';
  const local = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}***@${domain}`;
}

async function writeDeletionAudit(
  supabase: ReturnType<typeof getServiceClient>,
  params: {
    targetUserId: string;
    targetRole: string;
    targetRolesSnapshot: string[];
    targetNameSnapshot: string;
    targetEmailSnapshot: string;
    registeredAtSnapshot?: string | null;
    deletedByUserId: string;
    deletedByName: string;
    deletedByEmail?: string | null;
    deletedByRole: string;
    reason: string;
    outcome: 'succeeded' | 'failed' | 'rejected';
    errorMessage?: string | null;
    storageObjectsPreserved?: number;
    recordsPreservedSummary?: Record<string, number>;
  }
) {
  const emailNorm = params.targetEmailSnapshot.trim().toLowerCase();
  const masked = maskEmailAddress(emailNorm);
  const emailHash = await sha256Hex(emailNorm || params.targetUserId);

  const { data, error } = await supabase
    .from('account_deletion_audit')
    .insert({
      target_user_id: params.targetUserId,
      target_role: params.targetRole,
      target_roles_snapshot: params.targetRolesSnapshot,
      target_name_snapshot: params.targetNameSnapshot || 'Deleted Account',
      target_email_snapshot: emailNorm || 'unknown@deleted.local',
      target_email_masked: masked,
      target_email_hash: emailHash,
      registered_at_snapshot: params.registeredAtSnapshot || null,
      deleted_by_user_id: params.deletedByUserId,
      deleted_by_name: params.deletedByName,
      deleted_by_email: params.deletedByEmail || null,
      deleted_by_role: params.deletedByRole,
      reason: params.reason,
      outcome: params.outcome,
      error_message: params.errorMessage || null,
      storage_objects_preserved: params.storageObjectsPreserved ?? 0,
      records_preserved_summary: params.recordsPreservedSummary ?? {},
    })
    .select('*')
    .single();

  if (error) {
    console.error('[delete-user-account] Failed to insert account_deletion_audit:', error.message);
    return null;
  }

  return {
    auditId: String(data.id),
    targetUserId: String(data.target_user_id),
    targetRole: String(data.target_role),
    targetRolesSnapshot: Array.isArray(data.target_roles_snapshot)
      ? data.target_roles_snapshot.map(String)
      : params.targetRolesSnapshot,
    targetNameSnapshot: String(data.target_name_snapshot),
    targetEmailSnapshot: String(data.target_email_snapshot),
    targetEmailMasked: String(data.target_email_masked),
    registeredAtSnapshot: data.registered_at_snapshot || undefined,
    deletedByUserId: data.deleted_by_user_id || undefined,
    deletedByName: String(data.deleted_by_name),
    deletedByEmail: data.deleted_by_email || undefined,
    deletedByRole: String(data.deleted_by_role),
    reason: String(data.reason),
    outcome: String(data.outcome) as 'succeeded' | 'failed' | 'rejected',
    errorMessage: data.error_message || undefined,
    storageObjectsPreserved: Number(data.storage_objects_preserved || 0),
    recordsPreservedSummary:
      data.records_preserved_summary && typeof data.records_preserved_summary === 'object'
        ? data.records_preserved_summary
        : {},
    createdAt: String(data.created_at),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed. Use POST.' }, 405);
  }

  try {
    const caller = await getAuthenticatedUser(req);
    if (!caller) {
      return jsonResponse({ ok: false, error: 'Authentication required.' }, 401);
    }

    const supabase = getServiceClient();
    const callerStatus = await getServerRoleWithStatus(supabase, caller.id);
    if (!callerStatus.isActive || !isSuperAdminRole(callerStatus.rawRole)) {
      return jsonResponse(
        {
          ok: false,
          error:
            'Forbidden: Only an active Technician / Super Admin can permanently delete accounts.',
        },
        403
      );
    }

    const body = await req.json();
    const targetUserId = String(body?.targetUserId || '').trim();
    const reason = String(body?.reason || '').trim();
    const confirmEmail = String(body?.confirmEmail || '').trim().toLowerCase();
    const confirmPermanentDelete = body?.confirmPermanentDelete === true;

    if (!targetUserId) {
      return jsonResponse({ ok: false, error: 'targetUserId is required.' }, 400);
    }
    if (reason.length < 5) {
      return jsonResponse(
        { ok: false, error: 'Please provide a clear deletion reason (at least 5 characters).' },
        400
      );
    }
    if (!confirmPermanentDelete) {
      return jsonResponse(
        { ok: false, error: 'Explicit permanent deletion confirmation is required.' },
        400
      );
    }

    const callerName =
      (caller.user_metadata?.full_name as string) || caller.email || 'Platform Technician';

    // Load authoritative target auth user + ALL roles + profile + invitations
    const [authRes, rolesRes, profileRes, adminInvRes, agentInvRes, agentRowRes] =
      await Promise.all([
        supabase.auth.admin.getUserById(targetUserId),
        supabase
          .from('user_roles')
          .select('role, is_active, office_title')
          .eq('user_id', targetUserId),
        supabase
          .from('profiles')
          .select('id, full_name, email, created_at')
          .eq('id', targetUserId)
          .maybeSingle(),
        supabase
          .from('admin_invitations')
          .select('target_role, status, full_name, email')
          .eq('target_user_id', targetUserId),
        supabase
          .from('agent_invitations')
          .select('status, full_name, email')
          .eq('agent_user_id', targetUserId),
        supabase
          .from('agents')
          .select('id, full_name, email')
          .eq('user_id', targetUserId)
          .maybeSingle(),
      ]);

    const targetAuthUser = authRes.data?.user as
      | {
          id: string;
          email?: string | null;
          created_at?: string | null;
          deleted_at?: string | null;
          user_metadata?: Record<string, unknown>;
        }
      | undefined;

    if (authRes.error || !targetAuthUser || targetAuthUser.deleted_at) {
      return jsonResponse(
        { ok: false, error: 'Target Supabase Auth account was not found or is already deleted.' },
        404
      );
    }

    const targetEmail = String(
      targetAuthUser.email ||
        profileRes.data?.email ||
        agentRowRes.data?.email ||
        ''
    )
      .trim()
      .toLowerCase();

    const targetName = String(
      profileRes.data?.full_name ||
        agentRowRes.data?.full_name ||
        (targetAuthUser.user_metadata?.full_name as string) ||
        targetEmail ||
        'ABSU User'
    ).trim();

    // Collect EVERY assigned role from user_roles + admin_invitations + agent records
    const roleSet = new Set<string>();
    for (const r of rolesRes.data || []) {
      if (typeof r.role === 'string' && r.role.trim()) {
        roleSet.add(r.role.trim());
      }
    }
    for (const inv of adminInvRes.data || []) {
      if (typeof inv.target_role === 'string' && inv.target_role.trim()) {
        roleSet.add(inv.target_role.trim());
      }
    }
    if (agentRowRes.data || (agentInvRes.data && agentInvRes.data.length > 0)) {
      roleSet.add('agent');
    }
    if (roleSet.size === 0) {
      const metaRole = String(
        targetAuthUser.user_metadata?.invited_role ||
          targetAuthUser.user_metadata?.role ||
          'student'
      ).trim();
      roleSet.add(metaRole || 'student');
    }

    const allRoles = Array.from(roleSet).sort(
      (a, b) => (EDGE_ROLE_PRIORITY[b] ?? 0) - (EDGE_ROLE_PRIORITY[a] ?? 0)
    );
    const primaryRole = allRoles[0] || 'student';

    // Protection 1: Self-deletion is strictly forbidden
    if (targetUserId === caller.id) {
      await writeDeletionAudit(supabase, {
        targetUserId,
        targetRole: primaryRole,
        targetRolesSnapshot: allRoles,
        targetNameSnapshot: targetName,
        targetEmailSnapshot: targetEmail,
        registeredAtSnapshot: targetAuthUser.created_at || profileRes.data?.created_at,
        deletedByUserId: caller.id,
        deletedByName: callerName,
        deletedByEmail: caller.email,
        deletedByRole: callerStatus.rawRole,
        reason,
        outcome: 'rejected',
        errorMessage: 'Blocked attempt to self-delete active Technician account.',
      });
      return jsonResponse(
        { ok: false, error: 'You cannot permanently delete your own active Technician account.' },
        403
      );
    }

    // Protection 2: Any user holding ANY technical/super-admin role (even multi-role student + tech_admin)
    const protectedMatch = allRoles.find((r) => PROTECTED_TECH_ROLES.has(r));
    if (protectedMatch) {
      await writeDeletionAudit(supabase, {
        targetUserId,
        targetRole: primaryRole,
        targetRolesSnapshot: allRoles,
        targetNameSnapshot: targetName,
        targetEmailSnapshot: targetEmail,
        registeredAtSnapshot: targetAuthUser.created_at || profileRes.data?.created_at,
        deletedByUserId: caller.id,
        deletedByName: callerName,
        deletedByEmail: caller.email,
        deletedByRole: callerStatus.rawRole,
        reason,
        outcome: 'rejected',
        errorMessage: `Blocked deletion of protected role '${protectedMatch}' (roles: ${allRoles.join(', ')}).`,
      });
      return jsonResponse(
        {
          ok: false,
          error: `Protected account: users holding '${protectedMatch}' cannot be permanently deleted.`,
        },
        403
      );
    }

    // Protection 3: Last active tech guard
    const activeTechs = await countActiveTechAdmins(supabase);
    if (activeTechs.count <= 1 && activeTechs.userIds.includes(targetUserId)) {
      await writeDeletionAudit(supabase, {
        targetUserId,
        targetRole: primaryRole,
        targetRolesSnapshot: allRoles,
        targetNameSnapshot: targetName,
        targetEmailSnapshot: targetEmail,
        registeredAtSnapshot: targetAuthUser.created_at || profileRes.data?.created_at,
        deletedByUserId: caller.id,
        deletedByName: callerName,
        deletedByEmail: caller.email,
        deletedByRole: callerStatus.rawRole,
        reason,
        outcome: 'rejected',
        errorMessage: 'Blocked deletion of last active Technician administrator.',
      });
      return jsonResponse(
        { ok: false, error: 'Cannot delete the last active Platform Technician.' },
        403
      );
    }

    // Protection 4: Eligible target roles only
    if (!DELETABLE_TARGET_ROLES.has(primaryRole)) {
      await writeDeletionAudit(supabase, {
        targetUserId,
        targetRole: primaryRole,
        targetRolesSnapshot: allRoles,
        targetNameSnapshot: targetName,
        targetEmailSnapshot: targetEmail,
        registeredAtSnapshot: targetAuthUser.created_at || profileRes.data?.created_at,
        deletedByUserId: caller.id,
        deletedByName: callerName,
        deletedByEmail: caller.email,
        deletedByRole: callerStatus.rawRole,
        reason,
        outcome: 'rejected',
        errorMessage: `Role '${primaryRole}' is not eligible for permanent deletion.`,
      });
      return jsonResponse(
        {
          ok: false,
          error: `Only Student, Agent, SUG Admin, and SUG President accounts can be deleted from this flow.`,
        },
        403
      );
    }

    // Protection 5: Exact typed email confirmation must match live Auth email
    if (!confirmEmail || confirmEmail !== targetEmail) {
      return jsonResponse(
        {
          ok: false,
          error: `Confirmation email does not match target account (${targetEmail}).`,
        },
        400
      );
    }

    // Step A: Count preserved financial/operational records & detach storage.objects ownership cleanly
    const { data: prepData, error: prepErr } = await supabase.rpc(
      'prepare_user_for_permanent_deletion',
      { _target_user_id: targetUserId }
    );
    if (prepErr) {
      await writeDeletionAudit(supabase, {
        targetUserId,
        targetRole: primaryRole,
        targetRolesSnapshot: allRoles,
        targetNameSnapshot: targetName,
        targetEmailSnapshot: targetEmail,
        registeredAtSnapshot: targetAuthUser.created_at || profileRes.data?.created_at,
        deletedByUserId: caller.id,
        deletedByName: callerName,
        deletedByEmail: caller.email,
        deletedByRole: callerStatus.rawRole,
        reason,
        outcome: 'failed',
        errorMessage: `Pre-deletion preparation failed: ${prepErr.message}`,
      });
      return jsonResponse(
        { ok: false, error: `Pre-deletion preparation failed: ${prepErr.message}` },
        500
      );
    }

    const storageObjectsPreserved = Number(prepData?.storageObjectsPreserved || 0);
    const recordsPreservedSummary =
      prepData?.recordsPreservedSummary && typeof prepData.recordsPreservedSummary === 'object'
        ? (prepData.recordsPreservedSummary as Record<string, number>)
        : {};

    // Step B: Permanently hard-delete the Supabase Auth user (shouldSoftDelete = false)
    const { error: deleteErr } = await supabase.auth.admin.deleteUser(targetUserId, false);
    if (deleteErr) {
      const failedAudit = await writeDeletionAudit(supabase, {
        targetUserId,
        targetRole: primaryRole,
        targetRolesSnapshot: allRoles,
        targetNameSnapshot: targetName,
        targetEmailSnapshot: targetEmail,
        registeredAtSnapshot: targetAuthUser.created_at || profileRes.data?.created_at,
        deletedByUserId: caller.id,
        deletedByName: callerName,
        deletedByEmail: caller.email,
        deletedByRole: callerStatus.rawRole,
        reason,
        outcome: 'failed',
        errorMessage: deleteErr.message,
        storageObjectsPreserved,
        recordsPreservedSummary,
      });
      return jsonResponse(
        {
          ok: false,
          error: `Supabase Auth deleteUser failed: ${deleteErr.message}`,
          auditRecord: failedAudit,
        },
        500
      );
    }

    // Step C: Only AFTER auth.admin.deleteUser succeeds, finalize PII anonymization & remove identity/role/invite records
    const anonymizedLabel =
      primaryRole === 'agent'
        ? `Former Agent (${targetUserId.slice(0, 6)})`
        : primaryRole === 'sug_president'
        ? `Former SUG President (${targetUserId.slice(0, 6)})`
        : primaryRole === 'sug_admin'
        ? `Former SUG Admin (${targetUserId.slice(0, 6)})`
        : `Former Student (${targetUserId.slice(0, 6)})`;
    const anonymizedEmail = `deleted-${targetUserId}@anonymized.absu-lodgesafe.local`;

    const { error: finalizeErr } = await supabase.rpc('finalize_user_permanent_deletion', {
      _target_user_id: targetUserId,
      _target_email: targetEmail,
      _anonymized_label: anonymizedLabel,
      _anonymized_email: anonymizedEmail,
    });
    if (finalizeErr) {
      console.error('[delete-user-account] Post-delete cleanup warning:', finalizeErr.message);
    }

    const auditRecord = await writeDeletionAudit(supabase, {
      targetUserId,
      targetRole: primaryRole,
      targetRolesSnapshot: allRoles,
      targetNameSnapshot: targetName,
      targetEmailSnapshot: targetEmail,
      registeredAtSnapshot: targetAuthUser.created_at || profileRes.data?.created_at,
      deletedByUserId: caller.id,
      deletedByName: callerName,
      deletedByEmail: caller.email,
      deletedByRole: callerStatus.rawRole,
      reason,
      outcome: 'succeeded',
      storageObjectsPreserved,
      recordsPreservedSummary,
    });

    await supabase.from('audit_logs').insert({
      actor_id: caller.id,
      action: 'PERMANENT_ACCOUNT_DELETED',
      target_type: 'user',
      target_id: targetUserId,
      summary: `${callerName} (${callerStatus.rawRole}) permanently deleted ${primaryRole} account ${targetName} (${targetEmail}). Reason: ${reason}. Preserved bookings=${recordsPreservedSummary.bookings ?? 0}, properties=${recordsPreservedSummary.properties ?? 0}, transactions=${recordsPreservedSummary.transactions ?? 0}.`,
    });

    return jsonResponse({
      ok: true,
      deletedUserId: targetUserId,
      targetRole: primaryRole,
      targetEmail,
      storageObjectsPreserved,
      recordsPreservedSummary,
      auditRecord,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unexpected failure while deleting user account.';
    return jsonResponse({ ok: false, error: message }, 500);
  }
});
