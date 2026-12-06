import {
  corsHeaders,
  DELETABLE_TARGET_ROLES,
  EDGE_ROLE_PRIORITY,
  getAuthenticatedUser,
  getServerRoleWithStatus,
  getServiceClient,
  isSuperAdminRole,
  jsonResponse,
  PROTECTED_TECH_ROLES,
} from '../_shared/utils.ts';

function mapDeletionAuditRow(row: Record<string, any>) {
  return {
    auditId: String(row.id),
    targetUserId: String(row.target_user_id),
    targetRole: String(row.target_role || 'student'),
    targetRolesSnapshot: Array.isArray(row.target_roles_snapshot)
      ? row.target_roles_snapshot.map(String)
      : [String(row.target_role || 'student')],
    targetNameSnapshot: String(row.target_name_snapshot || 'Deleted Account'),
    targetEmailSnapshot: String(row.target_email_snapshot || ''),
    targetEmailMasked: String(row.target_email_masked || ''),
    registeredAtSnapshot: row.registered_at_snapshot || undefined,
    deletedByUserId: row.deleted_by_user_id || undefined,
    deletedByName: String(row.deleted_by_name || 'Platform Technician'),
    deletedByEmail: row.deleted_by_email || undefined,
    deletedByRole: String(row.deleted_by_role || 'tech_admin'),
    reason: String(row.reason || ''),
    outcome: String(row.outcome || 'succeeded') as 'succeeded' | 'failed' | 'rejected',
    errorMessage: row.error_message || undefined,
    storageObjectsPreserved: Number(row.storage_objects_preserved || 0),
    recordsPreservedSummary:
      row.records_preserved_summary && typeof row.records_preserved_summary === 'object'
        ? row.records_preserved_summary
        : {},
    createdAt: String(row.created_at),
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
            'Forbidden: Only an active Technician / Super Admin can inspect platform accounts and deletion history.',
        },
        403
      );
    }

    // Fetch all live Supabase Auth users (paginated)
    const authUsers: any[] = [];
    let page = 1;
    const perPage = 200;
    while (page <= 25) {
      const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
      if (error) {
        return jsonResponse({ error: `Failed to list auth users: ${error.message}` }, 500);
      }
      const batch = (data?.users || []).filter((u: any) => !u?.deleted_at);
      authUsers.push(...batch);
      if ((data?.users || []).length < perPage) break;
      page += 1;
    }

    const [profilesRes, rolesRes, agentsRes, agentInvRes, adminInvRes, auditRes] =
      await Promise.all([
        supabase
          .from('profiles')
          .select(
            'id, full_name, email, whatsapp_number, phone, office_title, is_active, disabled_at, created_at, updated_at'
          ),
        supabase
          .from('user_roles')
          .select('user_id, role, is_active, office_title, disabled_at, updated_at'),
        supabase
          .from('agents')
          .select('id, user_id, full_name, email, phone, whatsapp_number, status, absu_id, operating_area, created_at'),
        supabase
          .from('agent_invitations')
          .select('id, agent_user_id, full_name, email, whatsapp_number, status, invited_at, accepted_at'),
        supabase
          .from('admin_invitations')
          .select(
            'id, target_user_id, full_name, email, whatsapp_number, office_title, target_role, status, account_active, invited_at, accepted_at'
          ),
        supabase
          .from('account_deletion_audit')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
      ]);

    const profileById = new Map<string, any>(
      (profilesRes.data || []).map((p: any) => [String(p.id), p])
    );

    const rolesByUserId = new Map<string, any[]>();
    for (const row of rolesRes.data || []) {
      const uid = String(row.user_id || '');
      if (!uid) continue;
      const list = rolesByUserId.get(uid) || [];
      list.push(row);
      rolesByUserId.set(uid, list);
    }

    const agentByUserId = new Map<string, any>();
    for (const ag of agentsRes.data || []) {
      if (ag.user_id) agentByUserId.set(String(ag.user_id), ag);
    }

    const agentInvByUserId = new Map<string, any>();
    for (const inv of agentInvRes.data || []) {
      if (inv.agent_user_id && !agentInvByUserId.has(String(inv.agent_user_id))) {
        agentInvByUserId.set(String(inv.agent_user_id), inv);
      }
    }

    const adminInvByUserId = new Map<string, any>();
    for (const inv of adminInvRes.data || []) {
      if (inv.target_user_id && !adminInvByUserId.has(String(inv.target_user_id))) {
        adminInvByUserId.set(String(inv.target_user_id), inv);
      }
    }

    const accounts = authUsers.map((au: any) => {
      const uid = String(au.id);
      const prof = profileById.get(uid);
      const roleRows = rolesByUserId.get(uid) || [];
      const agentRow = agentByUserId.get(uid);
      const agentInv = agentInvByUserId.get(uid);
      const adminInv = adminInvByUserId.get(uid);

      const distinctRoleSet = new Set<string>();
      for (const rr of roleRows) {
        if (typeof rr.role === 'string' && rr.role in EDGE_ROLE_PRIORITY) {
          distinctRoleSet.add(rr.role);
        }
      }
      if (adminInv?.target_role && adminInv.target_role in EDGE_ROLE_PRIORITY) {
        distinctRoleSet.add(String(adminInv.target_role));
      }
      if (agentRow || agentInv) {
        distinctRoleSet.add('agent');
      }
      if (distinctRoleSet.size === 0) {
        const metaRole = String(
          au.user_metadata?.invited_role || au.user_metadata?.role || 'student'
        ).trim();
        distinctRoleSet.add(metaRole in EDGE_ROLE_PRIORITY ? metaRole : 'student');
      }

      const allRoles = Array.from(distinctRoleSet).sort(
        (a, b) => (EDGE_ROLE_PRIORITY[b] ?? 0) - (EDGE_ROLE_PRIORITY[a] ?? 0)
      );

      // Determine primary role prioritizing active roles, otherwise highest assigned role
      const activeRoleRows = roleRows
        .filter((r) => r.is_active !== false && typeof r.role === 'string')
        .sort((a, b) => (EDGE_ROLE_PRIORITY[b.role] ?? 0) - (EDGE_ROLE_PRIORITY[a.role] ?? 0));
      const primaryRole = activeRoleRows[0]?.role || allRoles[0] || 'student';

      const hasProtectedTechRole = allRoles.some((r) => PROTECTED_TECH_ROLES.has(r));
      const isSelf = uid === caller.id;

      const isBanned = Boolean(
        au.banned_until && new Date(au.banned_until).getTime() > Date.now()
      );
      const profileActive = prof ? prof.is_active !== false : true;
      const anyActiveRole = roleRows.length === 0 ? true : roleRows.some((r) => r.is_active !== false);
      const isInvitePending = Boolean(
        au.user_metadata?.invite_setup_pending === true ||
          adminInv?.status === 'pending' ||
          agentInv?.status === 'pending'
      );

      let accountStatus: 'active' | 'pending_invite' | 'disabled' | 'suspended' | 'banned' = 'active';
      if (agentRow?.status === 'banned' || agentInv?.status === 'revoked' || adminInv?.status === 'revoked') {
        accountStatus = 'banned';
      } else if (agentRow?.status === 'suspended' || agentInv?.status === 'suspended' || adminInv?.status === 'suspended') {
        accountStatus = 'suspended';
      } else if (isBanned || !profileActive || !anyActiveRole) {
        accountStatus = 'disabled';
      } else if (isInvitePending && !au.last_sign_in_at) {
        accountStatus = 'pending_invite';
      }

      const category:
        | 'student'
        | 'agent'
        | 'sug_admin'
        | 'sug_president'
        | 'tech_protected' = hasProtectedTechRole
        ? 'tech_protected'
        : primaryRole === 'sug_president'
        ? 'sug_president'
        : primaryRole === 'sug_admin'
        ? 'sug_admin'
        : primaryRole === 'agent'
        ? 'agent'
        : 'student';

      let deletable = true;
      let protectionReason: string | undefined;
      if (isSelf) {
        deletable = false;
        protectionReason = 'Self-deletion blocked: you cannot delete your own active Technician account.';
      } else if (hasProtectedTechRole) {
        deletable = false;
        protectionReason =
          'Protected account: users holding tech_admin, tech_manager, or super_admin cannot be permanently deleted.';
      } else if (!DELETABLE_TARGET_ROLES.has(primaryRole)) {
        deletable = false;
        protectionReason = `Role '${primaryRole}' is not eligible for account deletion.`;
      }

      const fullName =
        prof?.full_name ||
        agentRow?.full_name ||
        adminInv?.full_name ||
        agentInv?.full_name ||
        (au.user_metadata?.full_name as string) ||
        au.email?.split('@')[0] ||
        'ABSU User';

      const email = String(au.email || prof?.email || agentRow?.email || adminInv?.email || agentInv?.email || '').trim().toLowerCase();
      const whatsappNumber =
        prof?.whatsapp_number ||
        prof?.phone ||
        agentRow?.whatsapp_number ||
        agentRow?.phone ||
        adminInv?.whatsapp_number ||
        agentInv?.whatsapp_number ||
        (au.user_metadata?.whatsapp_number as string) ||
        undefined;
      const officeTitle =
        activeRoleRows[0]?.office_title ||
        prof?.office_title ||
        adminInv?.office_title ||
        (au.user_metadata?.office_title as string) ||
        undefined;

      return {
        userId: uid,
        fullName,
        email,
        whatsappNumber,
        officeTitle,
        primaryRole,
        allRoles,
        category,
        accountStatus,
        isActive: accountStatus === 'active' || accountStatus === 'pending_invite',
        isSelf,
        hasProtectedTechRole,
        deletable,
        protectionReason,
        registeredAt: String(au.created_at || prof?.created_at || new Date().toISOString()),
        lastSignInAt: au.last_sign_in_at || undefined,
      };
    });

    // Sort newest first
    accounts.sort(
      (a, b) => new Date(b.registeredAt).getTime() - new Date(a.registeredAt).getTime()
    );

    const deletionHistory = auditRes.error
      ? []
      : (auditRes.data || []).map(mapDeletionAuditRow);

    return jsonResponse({
      ok: true,
      accounts,
      deletionHistory,
      auditTableError: auditRes.error ? auditRes.error.message : undefined,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unable to load platform user accounts.';
    return jsonResponse({ error: message }, 500);
  }
});
