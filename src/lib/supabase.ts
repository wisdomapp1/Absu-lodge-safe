import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { resolveServerAuthIdentity, type ServerAuthIdentity } from '../domain/authRole';
import type { UserRole } from '../domain/types';

export type { ServerAuthIdentity };

export const TARGET_SUPABASE_PROJECT_REF = 'jjidjcnyknoavmefrrpi';
export const TARGET_SUPABASE_URL = `https://${TARGET_SUPABASE_PROJECT_REF}.supabase.co`;

const envSupabaseUrl =
  typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env.VITE_SUPABASE_URL as string | undefined)
    : undefined;
const envSupabaseAnonKey =
  typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)
    : undefined;

const resolvedSupabaseUrl =
  envSupabaseUrl && envSupabaseUrl.startsWith('http') && !envSupabaseUrl.includes('YOUR_PROJECT_REF')
    ? envSupabaseUrl
    : TARGET_SUPABASE_URL;

function isLikelyValidAnonKey(key?: string): boolean {
  if (!key) return false;
  const trimmed = key.trim();
  if (
    trimmed.includes('YOUR_') ||
    trimmed.includes('MY_') ||
    trimmed.includes('PLACEHOLDER') ||
    trimmed.length < 30
  ) {
    return false;
  }
  return trimmed.startsWith('eyJ') || trimmed.startsWith('sb_publishable_');
}

export function getSupabaseDiagnostics() {
  const hasAnonKey = isLikelyValidAnonKey(envSupabaseAnonKey);
  const projectRefMatch = resolvedSupabaseUrl.match(/https:\/\/([a-z0-9]+)\.supabase\.co/i);
  const detectedRef = projectRefMatch?.[1] || 'unknown';
  return {
    targetProjectRef: TARGET_SUPABASE_PROJECT_REF,
    resolvedUrl: resolvedSupabaseUrl,
    detectedProjectRef: detectedRef,
    matchesTargetProject: detectedRef === TARGET_SUPABASE_PROJECT_REF,
    hasAnonKey,
    configured: hasAnonKey && detectedRef === TARGET_SUPABASE_PROJECT_REF,
  };
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    isLikelyValidAnonKey(envSupabaseAnonKey) && resolvedSupabaseUrl.startsWith('https://')
  );
}

export function getSupabasePublicConfig(): {
  url: string;
  anonKey: string;
  configured: boolean;
} {
  return {
    url: resolvedSupabaseUrl,
    anonKey: envSupabaseAnonKey?.trim() || '',
    configured: isSupabaseConfigured(),
  };
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    cachedClient = createClient(resolvedSupabaseUrl, envSupabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
  }
  return cachedClient;
}

export async function testSupabaseConnection(): Promise<{
  connected: boolean;
  projectRef: string;
  error?: string;
}> {
  const client = getSupabaseClient();
  const diag = getSupabaseDiagnostics();
  if (!client) {
    return {
      connected: false,
      projectRef: diag.detectedProjectRef,
      error: 'VITE_SUPABASE_ANON_KEY is not configured in environment variables.',
    };
  }
  try {
    const { error } = await client.auth.getSession();
    if (error) {
      return { connected: false, projectRef: diag.detectedProjectRef, error: error.message };
    }
    return { connected: true, projectRef: diag.detectedProjectRef };
  } catch (err: any) {
    return {
      connected: false,
      projectRef: diag.detectedProjectRef,
      error: err?.message || 'Unable to reach Supabase project.',
    };
  }
}

export async function fetchServerControlledAuthIdentity(
  userId: string
): Promise<ServerAuthIdentity> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      ok: false,
      isActive: false,
      matchedActiveRoles: [],
      error: 'Supabase client is not configured.',
    };
  }
  try {
    const [rolesRes, profileRes] = await Promise.all([
      client
        .from('user_roles')
        .select('role, is_active, office_title')
        .eq('user_id', userId),
      client
        .from('profiles')
        .select('is_active, office_title')
        .eq('id', userId)
        .maybeSingle(),
    ]);

    const identity = resolveServerAuthIdentity({
      roleRows: rolesRes.data,
      roleError: rolesRes.error,
      profileRow: profileRes.data,
      profileError: profileRes.error,
    });

    if (!identity.ok) {
      console.error('[ABSU Auth] Role/profile lookup failed:', {
        userId,
        error: identity.error,
        roleCode: rolesRes.error?.code,
        profileCode: profileRes.error?.code,
      });
    }

    return identity;
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unexpected failure querying user roles.';
    console.error('[ABSU Auth] Unexpected role lookup error:', { userId, message });
    return {
      ok: false,
      isActive: false,
      matchedActiveRoles: [],
      error: `Unable to verify your account permissions (${message}). Please try again.`,
    };
  }
}

export async function fetchServerControlledUserRole(userId: string): Promise<UserRole | null> {
  const identity = await fetchServerControlledAuthIdentity(userId);
  if (!identity.ok || !identity.isActive || !identity.role) {
    return null;
  }
  return identity.role;
}

export function getAppOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_APP_URL as string | undefined)
      : undefined;
  return (envUrl || 'http://localhost:3000').replace(/\/$/, '');
}

export function getAuthRedirectUrl(
  flow: 'student-verify' | 'agent-invite' | 'admin-invite' | 'recovery' = 'student-verify'
): string {
  return `${getAppOrigin()}/?authFlow=${flow}`;
}

export interface ParsedAuthUrlCallback {
  flow: 'agent-invite' | 'admin-invite' | 'recovery' | 'student-verify' | 'link-error' | null;
  errorCode?: string;
  errorDescription?: string;
}

export function parseAuthCallbackFromUrl(): ParsedAuthUrlCallback {
  if (typeof window === 'undefined') return { flow: null };
  const search = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hash = new URLSearchParams(hashRaw);

  const errorCode =
    hash.get('error_code') || search.get('error_code') || hash.get('error') || search.get('error');
  const errorDescription = hash.get('error_description') || search.get('error_description');
  if (errorCode || errorDescription) {
    return {
      flow: 'link-error',
      errorCode: errorCode || undefined,
      errorDescription: errorDescription
        ? decodeURIComponent(errorDescription.replace(/\+/g, ' '))
        : 'This verification or invitation link has expired or is invalid.',
    };
  }

  const hashType = hash.get('type') || search.get('type');
  const authFlow = search.get('authFlow');

  if (authFlow === 'admin-invite') {
    return { flow: 'admin-invite' };
  }
  if (hashType === 'invite' || authFlow === 'agent-invite') {
    return { flow: 'agent-invite' };
  }
  if (hashType === 'recovery' || authFlow === 'recovery') {
    return { flow: 'recovery' };
  }
  if (hashType === 'signup' || authFlow === 'student-verify') {
    return { flow: 'student-verify' };
  }
  return { flow: null };
}

export async function fetchUserProfileRow(userId: string): Promise<{
  fullName?: string;
  email?: string;
  whatsappNumber?: string;
  phone?: string;
  officeTitle?: string;
  isActive?: boolean;
} | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from('profiles')
      .select('full_name, email, whatsapp_number, phone, office_title, is_active')
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      fullName: data.full_name || undefined,
      email: data.email || undefined,
      whatsappNumber: data.whatsapp_number || data.phone || undefined,
      phone: data.phone || data.whatsapp_number || undefined,
      officeTitle: data.office_title || undefined,
      isActive: data.is_active !== false,
    };
  } catch {
    return null;
  }
}

export async function ensureUserProfileAndRole(params: {
  userId: string;
  email: string;
  fullName: string;
  whatsappNumber: string;
}): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const attemptSync = async (): Promise<{ ok: boolean; error?: string }> => {
    const nowIso = new Date().toISOString();
    const { error: upsertErr } = await client.from('profiles').upsert(
      {
        id: params.userId,
        full_name: params.fullName.trim(),
        email: params.email.trim().toLowerCase(),
        whatsapp_number: params.whatsappNumber.trim(),
        phone: params.whatsappNumber.trim(),
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );

    const { error: rpcErr } = await client.rpc('ensure_student_profile', {
      _full_name: params.fullName.trim(),
      _whatsapp_number: params.whatsappNumber.trim(),
    });

    if (!upsertErr || !rpcErr) {
      return { ok: true };
    }
    return {
      ok: false,
      error: rpcErr?.message || upsertErr?.message || 'Unable to sync student profile.',
    };
  };

  const first = await attemptSync();
  if (first.ok) return first;

  // One automatic retry recovery after short delay
  await new Promise((r) => setTimeout(r, 350));
  return attemptSync();
}

export async function invokeSupabaseEdgeFunction<T = Record<string, unknown>>(
  functionName: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; data?: T; error?: string; status?: number }> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      ok: false,
      error:
        'Supabase environment variables (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) are not configured.',
    };
  }
  const {
    data: { session },
  } = await client.auth.getSession();

  if (!session?.access_token) {
    return {
      ok: false,
      status: 401,
      error: 'An authenticated Supabase session is required for this action.',
    };
  }

  try {
    const response = await fetch(`${resolvedSupabaseUrl}/functions/v1/${functionName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: envSupabaseAnonKey!,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        ...payload,
        appOrigin: getAppOrigin(),
      }),
    });

    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error:
          (typeof json.error === 'string' && json.error) ||
          `Edge Function ${functionName} returned HTTP ${response.status}.`,
      };
    }
    return { ok: true, data: json as T, status: response.status };
  } catch (err: unknown) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : `Failed to reach Edge Function ${functionName}. Ensure it is deployed on project jjidjcnyknoavmefrrpi.`,
    };
  }
}

export function subscribeMarketplaceRealtime(onEvent: (table: string, payload: unknown) => void): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channel: RealtimeChannel = client
    .channel('absu-lodgesafe-realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'properties' }, (payload) =>
      onEvent('properties', payload)
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, (payload) =>
      onEvent('bookings', payload)
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, (payload) =>
      onEvent('payments', payload)
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'refunds' }, (payload) =>
      onEvent('refunds', payload)
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'settlements' }, (payload) =>
      onEvent('settlements', payload)
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, (payload) =>
      onEvent('notifications', payload)
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets' }, (payload) =>
      onEvent('support_tickets', payload)
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages' }, (payload) =>
      onEvent('support_messages', payload)
    )
    .subscribe();

  return () => {
    client.removeChannel(channel);
  };
}
