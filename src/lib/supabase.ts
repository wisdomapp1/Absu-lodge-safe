import { createClient, RealtimeChannel, Session, SupabaseClient, User } from '@supabase/supabase-js';
import {
  type AuthCallbackDiagnostics,
  type AuthCallbackState,
  type CallbackTransportType,
  formatSupabaseAuthCallbackError,
  type ParsedAuthUrlCallback,
  parseAuthCallbackFromUrlString,
  type PendingInvitationStatus,
  stripAuthCallbackParamsFromHref,
} from '../domain/authCallback';
import { resolveServerAuthIdentity, type ServerAuthIdentity } from '../domain/authRole';
import {
  type AuthFlowType,
  isSugAdminRole,
  isSuperAdminRole,
  type UserRole,
} from '../domain/types';

export type {
  AuthCallbackDiagnostics,
  AuthCallbackState,
  CallbackTransportType,
  ParsedAuthUrlCallback,
  PendingInvitationStatus,
  ServerAuthIdentity,
};

import { validateSupabaseAnonKeyForFrontend } from '../domain/storage';

export const TARGET_SUPABASE_PROJECT_REF = 'jjidjcnyknoavmefrrpi';
export const TARGET_SUPABASE_URL = `https://${TARGET_SUPABASE_PROJECT_REF}.supabase.co`;

function cleanEnvValue(raw: unknown): string | undefined {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  return cleaned || undefined;
}

const envSupabaseUrl =
  typeof import.meta !== 'undefined' && import.meta.env
    ? cleanEnvValue(import.meta.env.VITE_SUPABASE_URL)
    : undefined;
const envSupabaseAnonKey =
  typeof import.meta !== 'undefined' && import.meta.env
    ? cleanEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY)
    : undefined;
const isProdEnv =
  typeof import.meta !== 'undefined' && Boolean(import.meta.env?.PROD);

function isLikelyValidSupabaseUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (
    !trimmed.startsWith('https://') ||
    trimmed.includes('YOUR_PROJECT_REF') ||
    trimmed.includes('PLACEHOLDER')
  ) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname.endsWith('.supabase.co');
  } catch {
    return false;
  }
}

const resolvedSupabaseUrl = isLikelyValidSupabaseUrl(envSupabaseUrl)
  ? envSupabaseUrl!.replace(/\/$/, '')
  : isProdEnv
  ? ''
  : TARGET_SUPABASE_URL;

const validatedAnonKeyResult = validateSupabaseAnonKeyForFrontend(envSupabaseAnonKey);
const resolvedSupabaseAnonKey = validatedAnonKeyResult.cleanKey || '';

function isLikelyValidAnonKey(key?: string): boolean {
  return validateSupabaseAnonKeyForFrontend(key).valid;
}

export function getSupabaseDiagnostics() {
  const hasUrl = isLikelyValidSupabaseUrl(envSupabaseUrl);
  const hasAnonKey = isLikelyValidAnonKey(envSupabaseAnonKey);
  const urlForRef = resolvedSupabaseUrl || TARGET_SUPABASE_URL;
  const projectRefMatch = urlForRef.match(/https:\/\/([a-z0-9]+)\.supabase\.co/i);
  const detectedRef = hasUrl || !isProdEnv ? projectRefMatch?.[1] || 'missing' : 'missing';
  const missingVars: string[] = [];
  if (!hasUrl) missingVars.push('VITE_SUPABASE_URL');
  if (!hasAnonKey) missingVars.push('VITE_SUPABASE_ANON_KEY');
  const configured = isProdEnv
    ? hasUrl && hasAnonKey && detectedRef === TARGET_SUPABASE_PROJECT_REF
    : hasAnonKey && detectedRef === TARGET_SUPABASE_PROJECT_REF;

  return {
    targetProjectRef: TARGET_SUPABASE_PROJECT_REF,
    resolvedUrl: resolvedSupabaseUrl,
    detectedProjectRef: detectedRef,
    matchesTargetProject: detectedRef === TARGET_SUPABASE_PROJECT_REF,
    hasUrl,
    hasAnonKey,
    missingVars,
    isProduction: isProdEnv,
    configured,
  };
}

export function isSupabaseConfigured(): boolean {
  const diag = getSupabaseDiagnostics();
  if (isProdEnv) {
    return diag.hasUrl && diag.hasAnonKey;
  }
  return Boolean(diag.hasAnonKey && resolvedSupabaseUrl.startsWith('https://'));
}

export function getSupabasePublicConfig(): {
  url: string;
  anonKey: string;
  configured: boolean;
} {
  return {
    url: resolvedSupabaseUrl,
    anonKey: resolvedSupabaseAnonKey,
    configured: isSupabaseConfigured(),
  };
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured() || !resolvedSupabaseAnonKey) return null;
  if (!cachedClient) {
    cachedClient = createClient(resolvedSupabaseUrl, resolvedSupabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // Handled explicitly in processSupabaseAuthCallback() to avoid race conditions
        // across PKCE (?code=), token_hash (?token_hash=&type=), and implicit (#access_token=).
        detectSessionInUrl: false,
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
    return window.location.origin.replace(/\/$/, '');
  }
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_APP_URL || '').trim()
      : '';
  return (envUrl || 'https://absu-lodge-safe.vercel.app').replace(/\/$/, '');
}

export function getAuthRedirectUrl(
  flow: 'student-verify' | 'agent-invite' | 'admin-invite' | 'recovery' = 'student-verify'
): string {
  return `${getAppOrigin()}/?authFlow=${flow}`;
}

export function parseAuthCallbackFromUrl(): ParsedAuthUrlCallback {
  if (typeof window === 'undefined') {
    return { flow: null, callbackType: 'none', hasSessionExchangeParams: false };
  }
  return parseAuthCallbackFromUrlString(window.location.href);
}

export interface AuthCallbackProcessResult {
  state: AuthCallbackState;
  flow: AuthFlowType | null;
  intendedFlow?: AuthFlowType | null;
  callbackType: CallbackTransportType;
  callbackDetected: boolean;
  session: Session | null;
  user: User | null;
  error?: string;
  exchangedFromCallback: boolean;
}

let inFlightCallback: { key: string; promise: Promise<AuthCallbackProcessResult> } | null = null;
let lastCompletedCallback: { key: string; result: AuthCallbackProcessResult } | null = null;

export function resetAuthCallbackCache(): void {
  inFlightCallback = null;
  lastCompletedCallback = null;
}

function logSafeAuthDiagnostic(stage: string, payload: Record<string, unknown>) {
  // Strictly non-secret diagnostic fields only (never tokens, OTPs, or passwords)
  console.info(`[ABSU Auth Diagnostics] ${stage}`, {
    ...payload,
    timestamp: new Date().toISOString(),
  });
}

export async function processSupabaseAuthCallback(
  clientOverride?: SupabaseClient | null,
  hrefOverride?: string
): Promise<AuthCallbackProcessResult> {
  const client = clientOverride ?? getSupabaseClient();
  const href =
    hrefOverride ?? (typeof window !== 'undefined' ? window.location.href : '');
  const parsed = parseAuthCallbackFromUrlString(href);
  const callbackDetected = Boolean(
    parsed.hasSessionExchangeParams || parsed.flow !== null
  );

  logSafeAuthDiagnostic('callback_detected', {
    callbackDetected,
    callbackType: parsed.callbackType,
    urlFlowParam: parsed.flow,
    hasExchangeParams: parsed.hasSessionExchangeParams,
    pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
  });

  if (!client) {
    return {
      state: parsed.flow === 'link-error' ? 'invalid' : 'idle',
      flow: parsed.flow,
      intendedFlow: parsed.intendedFlow,
      callbackType: parsed.callbackType,
      callbackDetected,
      session: null,
      user: null,
      error:
        parsed.errorDescription ||
        (parsed.hasSessionExchangeParams
          ? 'Supabase environment variables are not configured to verify this link.'
          : undefined),
      exchangedFromCallback: false,
    };
  }

  const dedupeKey = parsed.hasSessionExchangeParams ? href : '';
  if (dedupeKey && lastCompletedCallback?.key === dedupeKey) {
    return lastCompletedCallback.result;
  }
  if (dedupeKey && inFlightCallback?.key === dedupeKey) {
    return inFlightCallback.promise;
  }

  const execute = async (): Promise<AuthCallbackProcessResult> => {
    logSafeAuthDiagnostic('callback_processing_started', {
      callbackType: parsed.callbackType,
      urlFlowParam: parsed.flow,
    });

    if (parsed.flow === 'link-error') {
      logSafeAuthDiagnostic('callback_processing_failed', {
        callbackType: 'error',
        reason: parsed.errorCode || 'url_error_param',
      });
      return {
        state: 'invalid',
        flow: 'link-error',
        intendedFlow: parsed.intendedFlow,
        callbackType: 'error',
        callbackDetected: true,
        session: null,
        user: null,
        error: parsed.errorDescription || 'This Supabase link has expired or is invalid.',
        exchangedFromCallback: false,
      };
    }

    let exchangedFromCallback = false;

    try {
      if (parsed.code) {
        const { data: exchangeData, error: exchangeErr } =
          await client.auth.exchangeCodeForSession(parsed.code);
        if (exchangeErr) {
          logSafeAuthDiagnostic('callback_processing_failed', {
            callbackType: 'pkce',
            reason: exchangeErr.message,
          });
          return {
            state: 'invalid',
            flow: 'link-error',
            intendedFlow: parsed.intendedFlow,
            callbackType: parsed.callbackType,
            callbackDetected,
            session: null,
            user: null,
            error: formatSupabaseAuthCallbackError(exchangeErr.message, parsed.intendedFlow),
            exchangedFromCallback: false,
          };
        }
        exchangedFromCallback = Boolean(exchangeData?.session);
      } else if (parsed.tokenHash && parsed.otpType) {
        const { data: otpData, error: otpErr } = await client.auth.verifyOtp({
          token_hash: parsed.tokenHash,
          type: parsed.otpType,
        });
        if (otpErr) {
          logSafeAuthDiagnostic('callback_processing_failed', {
            callbackType: 'token_hash',
            otpType: parsed.otpType,
            reason: otpErr.message,
          });
          return {
            state: 'invalid',
            flow: 'link-error',
            intendedFlow: parsed.intendedFlow,
            callbackType: parsed.callbackType,
            callbackDetected,
            session: null,
            user: null,
            error: formatSupabaseAuthCallbackError(otpErr.message, parsed.intendedFlow),
            exchangedFromCallback: false,
          };
        }
        exchangedFromCallback = Boolean(otpData?.session || otpData?.user);
      } else if (parsed.accessToken && parsed.refreshToken) {
        // Check if Supabase already established this exact session before calling setSession()
        const { data: existingSessionData } = await client.auth.getSession();
        if (existingSessionData?.session?.access_token === parsed.accessToken) {
          exchangedFromCallback = true;
          logSafeAuthDiagnostic('reusing_existing_session', {
            callbackType: 'implicit',
            userId: existingSessionData.session.user?.id || null,
          });
        } else {
          const { data: setSessionData, error: setSessionErr } =
            await client.auth.setSession({
              access_token: parsed.accessToken,
              refresh_token: parsed.refreshToken,
            });
          if (setSessionErr) {
            logSafeAuthDiagnostic('callback_processing_failed', {
              callbackType: 'implicit',
              reason: setSessionErr.message,
            });
            return {
              state: 'invalid',
              flow: 'link-error',
              intendedFlow: parsed.intendedFlow,
              callbackType: parsed.callbackType,
              callbackDetected,
              session: null,
              user: null,
              error: formatSupabaseAuthCallbackError(setSessionErr.message, parsed.intendedFlow),
              exchangedFromCallback: false,
            };
          }
          exchangedFromCallback = Boolean(setSessionData?.session);
        }
      } else if (parsed.accessToken && !parsed.refreshToken) {
        // Support case where Supabase already stored full session and hash only contains partial fragment
        const { data: existingSessionData } = await client.auth.getSession();
        if (!existingSessionData?.session) {
          logSafeAuthDiagnostic('callback_processing_failed', {
            callbackType: 'implicit',
            reason: 'missing_refresh_token',
          });
          return {
            state: 'invalid',
            flow: 'link-error',
            intendedFlow: parsed.intendedFlow,
            callbackType: parsed.callbackType,
            callbackDetected,
            session: null,
            user: null,
            error: formatSupabaseAuthCallbackError(
              'Incomplete authentication tokens in invitation URL.',
              parsed.intendedFlow
            ),
            exchangedFromCallback: false,
          };
        }
      }

      // Clean consumed single-use auth tokens from browser URL only AFTER exchange finishes,
      // keeping ?authFlow= intact until password setup completes.
      if (
        exchangedFromCallback &&
        !hrefOverride &&
        typeof window !== 'undefined' &&
        window.history?.replaceState
      ) {
        const cleanedHref = stripAuthCallbackParamsFromHref(window.location.href);
        if (cleanedHref !== window.location.href) {
          window.history.replaceState({}, '', cleanedHref);
        }
      }

      // Confirm BOTH persisted session AND live Supabase Auth user before proceeding.
      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) {
        logSafeAuthDiagnostic('session_lookup_failed', {
          sessionFound: false,
          reason: sessionError.message,
        });
        return {
          state: 'error',
          flow: parsed.flow,
          intendedFlow: parsed.intendedFlow,
          callbackType: parsed.callbackType,
          callbackDetected,
          session: null,
          user: null,
          error: sessionError.message,
          exchangedFromCallback,
        };
      }

      const activeSession = sessionData.session;
      if (!activeSession) {
        const isInviteOrRecoveryPage =
          parsed.flow === 'agent-invite' ||
          parsed.flow === 'admin-invite' ||
          parsed.flow === 'recovery';

        logSafeAuthDiagnostic('session_missing', {
          sessionFound: false,
          isInviteOrRecoveryPage,
          urlFlowParam: parsed.flow,
        });

        return {
          state: isInviteOrRecoveryPage ? 'invalid' : 'idle',
          flow: isInviteOrRecoveryPage ? 'link-error' : parsed.flow,
          intendedFlow: parsed.intendedFlow,
          callbackType: parsed.callbackType,
          callbackDetected,
          session: null,
          user: null,
          error: isInviteOrRecoveryPage
            ? formatSupabaseAuthCallbackError(
                'No active Supabase invitation or recovery session was found for this link.',
                parsed.flow
              )
            : undefined,
          exchangedFromCallback,
        };
      }

      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError || !userData?.user) {
        const msg = userError?.message || 'Unable to verify authenticated Supabase user.';
        logSafeAuthDiagnostic('user_verification_failed', {
          sessionFound: true,
          authenticatedUserId: null,
          reason: msg,
        });
        return {
          state: 'invalid',
          flow:
            parsed.flow === 'agent-invite' ||
            parsed.flow === 'admin-invite' ||
            parsed.flow === 'recovery'
              ? 'link-error'
              : parsed.flow,
          intendedFlow: parsed.intendedFlow,
          callbackType: parsed.callbackType,
          callbackDetected,
          session: null,
          user: null,
          error: formatSupabaseAuthCallbackError(msg, parsed.intendedFlow),
          exchangedFromCallback,
        };
      }

      logSafeAuthDiagnostic('callback_processing_succeeded', {
        callbackType: parsed.callbackType,
        sessionFound: true,
        authenticatedUserId: userData.user.id,
        urlFlowParam: parsed.flow,
        exchangedFromCallback,
      });

      return {
        state: 'ready',
        flow: parsed.flow,
        intendedFlow: parsed.intendedFlow,
        callbackType: parsed.callbackType,
        callbackDetected,
        session: activeSession,
        user: userData.user,
        exchangedFromCallback,
      };
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unexpected error verifying Supabase authentication link.';
      logSafeAuthDiagnostic('callback_processing_failed', {
        callbackType: parsed.callbackType,
        reason: message,
      });
      return {
        state: 'error',
        flow:
          parsed.flow === 'agent-invite' ||
          parsed.flow === 'admin-invite' ||
          parsed.flow === 'recovery'
            ? 'link-error'
            : parsed.flow,
        intendedFlow: parsed.intendedFlow,
        callbackType: parsed.callbackType,
        callbackDetected,
        session: null,
        user: null,
        error: formatSupabaseAuthCallbackError(message, parsed.intendedFlow),
        exchangedFromCallback: false,
      };
    }
  };

  const promise = execute()
    .then((result) => {
      if (dedupeKey) {
        lastCompletedCallback = { key: dedupeKey, result };
      }
      return result;
    })
    .finally(() => {
      if (dedupeKey && inFlightCallback?.key === dedupeKey) {
        inFlightCallback = null;
      }
    });

  if (dedupeKey) {
    inFlightCallback = { key: dedupeKey, promise };
  }
  return promise;
}

export async function fetchPendingInvitationStatus(params: {
  userId: string;
  email?: string;
  role: UserRole;
}): Promise<{
  lookupStatus: PendingInvitationStatus;
  agentInvitationStatus: 'pending' | 'accepted' | 'expired' | 'suspended' | 'revoked' | null;
  adminInvitationStatus: 'pending' | 'accepted' | 'expired' | 'suspended' | 'revoked' | null;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client || params.role === 'student') {
    return {
      lookupStatus: 'not_checked',
      agentInvitationStatus: null,
      adminInvitationStatus: null,
    };
  }

  const normalizedEmail = (params.email || '').trim().toLowerCase();
  const filterExpr = normalizedEmail
    ? `agent_user_id.eq.${params.userId},email.ilike.${normalizedEmail}`
    : `agent_user_id.eq.${params.userId}`;
  const adminFilterExpr = normalizedEmail
    ? `target_user_id.eq.${params.userId},email.ilike.${normalizedEmail}`
    : `target_user_id.eq.${params.userId}`;

  try {
    if (params.role === 'agent') {
      const { data, error } = await client
        .from('agent_invitations')
        .select('status, accepted_at, expires_at')
        .or(filterExpr)
        .order('invited_at', { ascending: false })
        .limit(1);

      if (error) {
        return {
          lookupStatus: 'error',
          agentInvitationStatus: null,
          adminInvitationStatus: null,
          error: error.message,
        };
      }

      const row = data?.[0];
      if (!row) {
        return {
          lookupStatus: 'missing',
          agentInvitationStatus: null,
          adminInvitationStatus: null,
        };
      }

      let rawStatus = String(row.status || 'pending') as
        | 'pending'
        | 'accepted'
        | 'expired'
        | 'suspended'
        | 'revoked';
      if (
        rawStatus === 'pending' &&
        row.expires_at &&
        new Date(row.expires_at).getTime() < Date.now()
      ) {
        rawStatus = 'expired';
      }

      const lookupStatus: PendingInvitationStatus =
        rawStatus === 'pending'
          ? 'found_pending'
          : rawStatus === 'accepted'
          ? 'found_accepted'
          : rawStatus === 'expired'
          ? 'found_expired'
          : 'found_revoked';

      return {
        lookupStatus,
        agentInvitationStatus: rawStatus,
        adminInvitationStatus: null,
      };
    }

    if (isSugAdminRole(params.role) || isSuperAdminRole(params.role)) {
      const { data, error } = await client
        .from('admin_invitations')
        .select('status, accepted_at, expires_at')
        .or(adminFilterExpr)
        .order('invited_at', { ascending: false })
        .limit(1);

      if (error) {
        if (error.code === 'PGRST205' || /does not exist|schema cache/i.test(error.message)) {
          return {
            lookupStatus: 'not_checked',
            agentInvitationStatus: null,
            adminInvitationStatus: null,
          };
        }
        return {
          lookupStatus: 'error',
          agentInvitationStatus: null,
          adminInvitationStatus: null,
          error: error.message,
        };
      }

      const row = data?.[0];
      if (!row) {
        return {
          lookupStatus: 'missing',
          agentInvitationStatus: null,
          adminInvitationStatus: null,
        };
      }

      let rawStatus = String(row.status || 'pending') as
        | 'pending'
        | 'accepted'
        | 'expired'
        | 'suspended'
        | 'revoked';
      if (
        rawStatus === 'pending' &&
        row.expires_at &&
        new Date(row.expires_at).getTime() < Date.now()
      ) {
        rawStatus = 'expired';
      }

      const lookupStatus: PendingInvitationStatus =
        rawStatus === 'pending'
          ? 'found_pending'
          : rawStatus === 'accepted'
          ? 'found_accepted'
          : rawStatus === 'expired'
          ? 'found_expired'
          : 'found_revoked';

      return {
        lookupStatus,
        agentInvitationStatus: null,
        adminInvitationStatus: rawStatus,
      };
    }

    return {
      lookupStatus: 'not_checked',
      agentInvitationStatus: null,
      adminInvitationStatus: null,
    };
  } catch (err: unknown) {
    return {
      lookupStatus: 'error',
      agentInvitationStatus: null,
      adminInvitationStatus: null,
      error: err instanceof Error ? err.message : 'Unable to query pending invitation status.',
    };
  }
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
