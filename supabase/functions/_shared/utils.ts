import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-paystack-signature',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

export const DEFAULT_AGENT_COMMISSION_PCT = 10;
export const DEFAULT_INSPECTION_FEE_KOBO = 0; // Configurable by Super Admin; platform infra fee is ₦3,000
export const DEFAULT_INFRASTRUCTURE_FEE_KOBO = 300000; // ₦3,000 = 300,000 kobo (100% Platform)

export function isSuperAdminRole(role?: string | null): boolean {
  return role === 'super_admin' || role === 'tech_manager' || role === 'tech_admin';
}

export function isSugAdminRole(role?: string | null): boolean {
  return role === 'sug_admin' || role === 'sug_president';
}

export function normalizeNigerianWhatsApp(input: string): string | null {
  const digits = (input || '').replace(/\D/g, '');
  if (/^0[789][01]\d{8}$/.test(digits)) return `+234${digits.slice(1)}`;
  if (/^234[789][01]\d{8}$/.test(digits)) return `+${digits}`;
  if (/^[789][01]\d{8}$/.test(digits)) return `+234${digits}`;
  return null;
}

export function resolveSafeRedirectUrl(
  requestedOrigin: string | undefined,
  flow: 'agent-invite' | 'admin-invite' | 'recovery' | 'student-verify'
): string {
  const configuredAppUrl = (Deno.env.get('APP_URL') || '').trim();
  const fallbackOrigin =
    configuredAppUrl && !configuredAppUrl.includes('.run.app')
      ? configuredAppUrl
      : 'https://absu-lodge-safe.vercel.app';
  const candidate = (requestedOrigin || '').trim();
  try {
    if (candidate) {
      const parsed = new URL(candidate);
      const isLocal =
        parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      const isEphemeralRunApp = parsed.hostname.endsWith('.run.app');
      if (
        !isEphemeralRunApp &&
        (parsed.protocol === 'https:' || (isLocal && parsed.protocol === 'http:'))
      ) {
        return `${parsed.origin}/?authFlow=${flow}`;
      }
    }
  } catch {
    // Fallback to production APP_URL
  }
  return `${fallbackOrigin.replace(/\/$/, '')}/?authFlow=${flow}`;
}

export function getServiceClient() {
  const url = (
    Deno.env.get('SUPABASE_URL') || 'https://jjidjcnyknoavmefrrpi.supabase.co'
  ).trim();
  const serviceKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (!serviceKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured in Edge Function secrets.');
  }
  return createClient(url, serviceKey, { auth: { persistSession: false } });
}

export async function getAuthenticatedUser(req: Request) {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return null;
  }
  const url = (
    Deno.env.get('SUPABASE_URL') || 'https://jjidjcnyknoavmefrrpi.supabase.co'
  ).trim();
  const key = (
    Deno.env.get('SUPABASE_ANON_KEY') ||
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
    ''
  ).trim();
  if (!key) return null;

  const client = createClient(url, key, {
    auth: { persistSession: false },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) {
    return null;
  }
  return data.user;
}

export async function assignInvitedUserRoleSafely(
  supabase: ReturnType<typeof getServiceClient>,
  params: {
    userId: string;
    targetRole: string;
    officeTitle?: string | null;
    replaceStudentBootstrap?: boolean;
  }
): Promise<{ ok: boolean; error?: string }> {
  const nowIso = new Date().toISOString();
  const { data: existingRows, error: selectErr } = await supabase
    .from('user_roles')
    .select('role, is_active')
    .eq('user_id', params.userId);

  if (selectErr) {
    return { ok: false, error: selectErr.message };
  }

  const rows = existingRows || [];
  if (params.replaceStudentBootstrap && params.targetRole !== 'student') {
    const onlyStudentRows =
      rows.length > 0 && rows.every((r: { role?: string | null }) => r.role === 'student');
    if (onlyStudentRows) {
      const { error: delErr } = await supabase
        .from('user_roles')
        .delete()
        .eq('user_id', params.userId)
        .eq('role', 'student');
      if (delErr) {
        return { ok: false, error: delErr.message };
      }
    }
  }

  const hasTarget = rows.some((r: { role?: string | null }) => r.role === params.targetRole);
  if (hasTarget) {
    const updatePayload: Record<string, unknown> = {
      is_active: true,
      updated_at: nowIso,
    };
    if (params.officeTitle !== undefined) {
      updatePayload.office_title = params.officeTitle;
    }
    const { error: updErr } = await supabase
      .from('user_roles')
      .update(updatePayload)
      .eq('user_id', params.userId)
      .eq('role', params.targetRole);
    if (updErr) {
      return { ok: false, error: updErr.message };
    }
    return { ok: true };
  }

  const insertPayload: Record<string, unknown> = {
    user_id: params.userId,
    role: params.targetRole,
    is_active: true,
    updated_at: nowIso,
  };
  if (params.officeTitle !== undefined) {
    insertPayload.office_title = params.officeTitle;
  }
  const { error: insErr } = await supabase.from('user_roles').insert(insertPayload);
  if (insErr) {
    return { ok: false, error: insErr.message };
  }
  return { ok: true };
}

export const EDGE_ROLE_PRIORITY: Record<string, number> = {
  tech_admin: 700,
  tech_manager: 600,
  super_admin: 500,
  sug_president: 400,
  sug_admin: 300,
  agent: 200,
  student: 100,
};

export const PROTECTED_TECH_ROLES = new Set(['tech_admin', 'tech_manager', 'super_admin']);
export const DELETABLE_TARGET_ROLES = new Set(['student', 'agent', 'sug_admin', 'sug_president']);

export async function countActiveTechAdmins(
  supabase: ReturnType<typeof getServiceClient>
): Promise<{ count: number; userIds: string[] }> {
  const { data: techRoleRows, error: roleErr } = await supabase
    .from('user_roles')
    .select('user_id, role, is_active')
    .in('role', ['tech_admin', 'tech_manager', 'super_admin']);

  if (roleErr || !techRoleRows) {
    return { count: 0, userIds: [] };
  }

  const candidateIds = Array.from(
    new Set(
      techRoleRows
        .filter((r: { is_active?: boolean | null }) => r.is_active !== false)
        .map((r: { user_id?: string | null }) => String(r.user_id || ''))
        .filter(Boolean)
    )
  );
  if (candidateIds.length === 0) return { count: 0, userIds: [] };

  const { data: profileRows } = await supabase
    .from('profiles')
    .select('id, is_active')
    .in('id', candidateIds);

  const profileMap = new Map<string, boolean>(
    (profileRows || []).map((p: { id: string; is_active?: boolean | null }) => [
      String(p.id),
      p.is_active !== false,
    ])
  );

  const activeIds: string[] = [];
  for (const uid of candidateIds) {
    if (profileMap.get(uid) === false) continue;
    const { data: authData, error: authErr } = await supabase.auth.admin.getUserById(uid);
    const authUser = authData?.user as
      | { id?: string; deleted_at?: string | null; banned_until?: string | null }
      | undefined;
    if (authErr || !authUser || authUser.deleted_at) continue;
    if (authUser.banned_until && new Date(authUser.banned_until).getTime() > Date.now()) {
      continue;
    }
    activeIds.push(uid);
  }

  return { count: activeIds.length, userIds: activeIds };
}

export async function getServerRoleWithStatus(
  supabase: ReturnType<typeof getServiceClient>,
  userId: string
): Promise<{ role: string; rawRole: string; isActive: boolean; error?: string }> {
  const [rolesRes, profileRes] = await Promise.all([
    supabase
      .from('user_roles')
      .select('role, is_active')
      .eq('user_id', userId),
    supabase
      .from('profiles')
      .select('is_active')
      .eq('id', userId)
      .maybeSingle(),
  ]);

  if (rolesRes.error || profileRes.error) {
    const errMsg = rolesRes.error?.message || profileRes.error?.message || 'Role lookup failed';
    console.error('[Edge Auth] Failed to verify server role:', { userId, errMsg });
    return {
      role: 'error',
      rawRole: 'error',
      isActive: false,
      error: errMsg,
    };
  }

  const validRows = (rolesRes.data || []).filter(
    (r: { role?: string | null; is_active?: boolean | null }) =>
      typeof r.role === 'string' && r.role in EDGE_ROLE_PRIORITY
  );

  // If BOTH profile and user_roles are completely absent, check whether this auth user was
  // permanently deleted or banned rather than silently defaulting to an active student.
  if (profileRes.data === null && validRows.length === 0) {
    const { data: authData, error: authErr } = await supabase.auth.admin.getUserById(userId);
    const authUser = authData?.user as
      | { id?: string; deleted_at?: string | null; banned_until?: string | null }
      | undefined;
    if (
      authErr ||
      !authUser ||
      authUser.deleted_at ||
      (authUser.banned_until && new Date(authUser.banned_until).getTime() > Date.now())
    ) {
      return {
        role: 'deleted',
        rawRole: 'deleted',
        isActive: false,
        error: 'This account has been permanently deleted or disabled.',
      };
    }
    return {
      role: 'student',
      rawRole: 'student',
      isActive: true,
    };
  }

  const activeRows = validRows
    .filter((r: { is_active?: boolean | null }) => r.is_active !== false)
    .sort(
      (a: { role: string }, b: { role: string }) =>
        (EDGE_ROLE_PRIORITY[b.role] ?? 0) - (EDGE_ROLE_PRIORITY[a.role] ?? 0)
    );

  const inactiveRows = validRows
    .filter((r: { is_active?: boolean | null }) => r.is_active === false)
    .sort(
      (a: { role: string }, b: { role: string }) =>
        (EDGE_ROLE_PRIORITY[b.role] ?? 0) - (EDGE_ROLE_PRIORITY[a.role] ?? 0)
    );

  const profileActive = profileRes.data?.is_active !== false;
  const hasInactiveTechRow = inactiveRows.some((r: { role: string }) =>
    isSuperAdminRole(r.role)
  );

  if (!profileActive || hasInactiveTechRow || (validRows.length > 0 && activeRows.length === 0)) {
    const topBlocked = activeRows[0]?.role || inactiveRows[0]?.role || 'student';
    return {
      role: 'disabled',
      rawRole: String(topBlocked),
      isActive: false,
      error: 'Your account is currently disabled.',
    };
  }

  const rawRole = String(activeRows[0]?.role || 'student');
  const normalizedRole =
    rawRole === 'tech_admin' || rawRole === 'tech_manager' ? 'super_admin' : rawRole;

  return {
    role: normalizedRole,
    rawRole,
    isActive: true,
  };
}

export async function getServerRole(
  supabase: ReturnType<typeof getServiceClient>,
  userId: string
): Promise<string> {
  const status = await getServerRoleWithStatus(supabase, userId);
  return status.role;
}

export function computeDirectPlatformCharges(
  yearlyRentKobo: number,
  options?: {
    commissionPct?: number;
    inspectionFeeKobo?: number;
    infrastructureFeeKobo?: number;
    agentSharePct?: number;
    sugSharePct?: number;
    techSharePct?: number;
  }
) {
  const commissionPct = options?.commissionPct ?? DEFAULT_AGENT_COMMISSION_PCT;
  const inspectionFeeKobo = options?.inspectionFeeKobo ?? DEFAULT_INSPECTION_FEE_KOBO;
  const infrastructureFeeKobo = options?.infrastructureFeeKobo ?? DEFAULT_INFRASTRUCTURE_FEE_KOBO;
  const agentSharePct = options?.agentSharePct ?? 40;
  const sugSharePct = options?.sugSharePct ?? 35;

  const agentCommissionKobo = Math.round((yearlyRentKobo * commissionPct) / 100);
  const totalPlatformChargesKobo = agentCommissionKobo + inspectionFeeKobo + infrastructureFeeKobo;

  const agentShareKobo = Math.round((agentCommissionKobo * agentSharePct) / 100);
  const sugShareKobo = Math.round((agentCommissionKobo * sugSharePct) / 100);
  const techTeamShareKobo = agentCommissionKobo - agentShareKobo - sugShareKobo;

  return {
    yearlyRentKobo,
    agentCommissionKobo,
    inspectionFeeKobo,
    infrastructureFeeKobo,
    totalBookingFeeKobo: totalPlatformChargesKobo,
    agentShareKobo,
    sugShareKobo,
    techTeamShareKobo,
    platformTotalKobo: techTeamShareKobo + infrastructureFeeKobo,
  };
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyPaystackHmac(rawBody: string, signature: string | null): Promise<boolean> {
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY');
  if (!secret || !signature) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
  const hex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return hex === signature;
}

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
