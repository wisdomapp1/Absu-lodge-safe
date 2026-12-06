import type { AuthFlowType, UserRole } from './types.ts';

export type AuthCallbackState = 'idle' | 'processing' | 'ready' | 'invalid' | 'error';

export type AuthOtpType =
  | 'invite'
  | 'recovery'
  | 'signup'
  | 'magiclink'
  | 'email'
  | 'email_change';

export type CallbackTransportType = 'implicit' | 'pkce' | 'token_hash' | 'error' | 'none';

export type PendingInvitationStatus =
  | 'not_checked'
  | 'found_pending'
  | 'found_accepted'
  | 'found_expired'
  | 'found_revoked'
  | 'missing'
  | 'error';

export type PasswordSetupState =
  | 'idle'
  | 'verifying'
  | 'ready_for_setup'
  | 'submitting'
  | 'completed'
  | 'already_accepted'
  | 'invalid_link'
  | 'error';

export interface AuthCallbackDiagnostics {
  callbackDetected: boolean;
  callbackType: CallbackTransportType;
  urlFlowParam: AuthFlowType | null;
  processingStatus: 'idle' | 'started' | 'succeeded' | 'failed';
  sessionFound: boolean;
  authenticatedUserId: string | null;
  serverRole: UserRole | null;
  pendingInvitationStatus: PendingInvitationStatus;
  passwordSetupState: PasswordSetupState;
  lastError?: string;
  updatedAt: string;
}

export function createInitialAuthDiagnostics(): AuthCallbackDiagnostics {
  return {
    callbackDetected: false,
    callbackType: 'none',
    urlFlowParam: null,
    processingStatus: 'idle',
    sessionFound: false,
    authenticatedUserId: null,
    serverRole: null,
    pendingInvitationStatus: 'not_checked',
    passwordSetupState: 'idle',
    updatedAt: new Date().toISOString(),
  };
}

const VALID_OTP_TYPES = new Set<AuthOtpType>([
  'invite',
  'recovery',
  'signup',
  'magiclink',
  'email',
  'email_change',
]);

export interface ParsedAuthUrlCallback {
  flow: AuthFlowType | null;
  intendedFlow?: AuthFlowType | null;
  callbackType: CallbackTransportType;
  code?: string;
  tokenHash?: string;
  otpType?: AuthOtpType;
  accessToken?: string;
  refreshToken?: string;
  errorCode?: string;
  errorDescription?: string;
  hasSessionExchangeParams: boolean;
}

function safeDecodeParam(value: string): string {
  const normalized = value.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(normalized);
  } catch {
    return normalized;
  }
}

function normalizeQueryString(rawSearch: string): string {
  const trimmed = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
  // Normalize accidental double-'?' (e.g. ?authFlow=agent-invite?code=abc -> authFlow=agent-invite&code=abc)
  return trimmed.replace(/\?/g, '&');
}

function normalizeHashParams(rawHash: string): URLSearchParams {
  let cleaned = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
  if (cleaned.startsWith('/')) {
    const qIdx = cleaned.indexOf('?');
    cleaned = qIdx >= 0 ? cleaned.slice(qIdx + 1) : '';
  } else if (cleaned.includes('?')) {
    cleaned = cleaned.replace(/\?/g, '&');
  }
  return new URLSearchParams(cleaned);
}

function resolveFlowIntent(
  authFlowParam: string | null,
  otpType: AuthOtpType | undefined
): AuthFlowType | null {
  const normalizedAuthFlow = (authFlowParam || '').trim().toLowerCase();
  if (normalizedAuthFlow === 'admin-invite') return 'admin-invite';
  if (normalizedAuthFlow === 'agent-invite' || otpType === 'invite') return 'agent-invite';
  if (normalizedAuthFlow === 'recovery' || otpType === 'recovery') return 'recovery';
  if (normalizedAuthFlow === 'student-verify' || otpType === 'signup') return 'student-verify';
  return null;
}

export function parseAuthCallbackFromUrlString(href: string): ParsedAuthUrlCallback {
  if (!href) {
    return { flow: null, callbackType: 'none', hasSessionExchangeParams: false };
  }

  let searchStr = '';
  let hashStr = '';

  try {
    const parsedUrl = new URL(href, 'https://absu-lodge-safe.vercel.app');
    searchStr = parsedUrl.search || '';
    hashStr = parsedUrl.hash || '';
  } catch {
    const hashIdx = href.indexOf('#');
    const beforeHash = hashIdx >= 0 ? href.slice(0, hashIdx) : href;
    hashStr = hashIdx >= 0 ? href.slice(hashIdx) : '';
    const qIdx = beforeHash.indexOf('?');
    searchStr = qIdx >= 0 ? beforeHash.slice(qIdx) : '';
  }

  const search = new URLSearchParams(normalizeQueryString(searchStr));
  const hash = normalizeHashParams(hashStr);

  const rawType = (hash.get('type') || search.get('type') || '').trim().toLowerCase();
  const explicitOtpType = VALID_OTP_TYPES.has(rawType as AuthOtpType)
    ? (rawType as AuthOtpType)
    : undefined;

  const authFlowParam = search.get('authFlow') || hash.get('authFlow');
  const intendedFlow = resolveFlowIntent(authFlowParam, explicitOtpType);

  const errorCode =
    hash.get('error_code') ||
    search.get('error_code') ||
    hash.get('error') ||
    search.get('error') ||
    undefined;

  const rawErrorDescription =
    hash.get('error_description') || search.get('error_description');

  if (errorCode || rawErrorDescription) {
    return {
      flow: 'link-error',
      intendedFlow,
      callbackType: 'error',
      errorCode: errorCode || undefined,
      errorDescription: formatSupabaseAuthCallbackError(
        rawErrorDescription
          ? safeDecodeParam(rawErrorDescription)
          : errorCode || 'This verification or invitation link has expired or is invalid.',
        intendedFlow
      ),
      hasSessionExchangeParams: false,
    };
  }

  const code = (search.get('code') || hash.get('code') || '').trim() || undefined;
  const tokenHash =
    (search.get('token_hash') || hash.get('token_hash') || '').trim() || undefined;
  const otpType: AuthOtpType | undefined =
    explicitOtpType ||
    (tokenHash
      ? intendedFlow === 'recovery'
        ? 'recovery'
        : intendedFlow === 'student-verify'
        ? 'signup'
        : intendedFlow === 'agent-invite' || intendedFlow === 'admin-invite'
        ? 'invite'
        : undefined
      : undefined);
  const accessToken =
    (hash.get('access_token') || search.get('access_token') || '').trim() || undefined;
  const refreshToken =
    (hash.get('refresh_token') || search.get('refresh_token') || '').trim() || undefined;

  const callbackType: CallbackTransportType = code
    ? 'pkce'
    : tokenHash && otpType
    ? 'token_hash'
    : accessToken
    ? 'implicit'
    : 'none';

  const hasSessionExchangeParams = Boolean(
    code || (tokenHash && otpType) || (accessToken && refreshToken) || accessToken
  );

  return {
    flow: intendedFlow,
    intendedFlow,
    callbackType,
    code,
    tokenHash,
    otpType,
    accessToken,
    refreshToken,
    hasSessionExchangeParams,
  };
}

export function resolveAuthoritativeInviteFlow(params: {
  urlFlow: AuthFlowType | null;
  serverRole: UserRole;
  inviteSetupPendingMetadata?: boolean;
  passwordSetupCompletedMetadata?: boolean;
  agentInvitationStatus?: 'pending' | 'accepted' | 'expired' | 'suspended' | 'revoked' | null;
  adminInvitationStatus?: 'pending' | 'accepted' | 'expired' | 'suspended' | 'revoked' | null;
  exchangedFromCallback?: boolean;
}): {
  flow: AuthFlowType | null;
  error?: string;
  alreadyActivated?: boolean;
} {
  const {
    urlFlow,
    serverRole,
    inviteSetupPendingMetadata,
    passwordSetupCompletedMetadata,
    agentInvitationStatus,
    adminInvitationStatus,
    exchangedFromCallback,
  } = params;

  const isAdminRole =
    serverRole === 'sug_admin' ||
    serverRole === 'sug_president' ||
    serverRole === 'super_admin' ||
    serverRole === 'tech_manager' ||
    serverRole === 'tech_admin';

  // Ordinary student sign-ins must NEVER be classified as agent or admin invitations.
  if (serverRole === 'student') {
    if (urlFlow === 'agent-invite' || urlFlow === 'admin-invite') {
      return {
        flow: 'link-error',
        error:
          'This signed-in account holds role "student" and cannot be used for agent or administrative invitation setup. Sign out first and open the link from the invited email inbox.',
      };
    }
    return { flow: urlFlow === 'recovery' ? 'recovery' : urlFlow === 'student-verify' ? 'student-verify' : null };
  }

  if (urlFlow === 'recovery') {
    return { flow: 'recovery' };
  }

  if (isAdminRole) {
    if (adminInvitationStatus === 'revoked' || adminInvitationStatus === 'suspended') {
      return {
        flow: 'link-error',
        error: `This administrative invitation has been ${adminInvitationStatus}. Contact Platform Administration.`,
      };
    }
    if (adminInvitationStatus === 'expired') {
      return {
        flow: 'link-error',
        error:
          'This administrative invitation has expired. Ask Platform Administration to resend your invitation.',
      };
    }
    const hasPendingAdminInvite =
      adminInvitationStatus === 'pending' ||
      (Boolean(inviteSetupPendingMetadata) &&
        !passwordSetupCompletedMetadata &&
        adminInvitationStatus !== 'accepted');

    if (hasPendingAdminInvite) {
      return { flow: 'admin-invite' };
    }
    if (urlFlow === 'admin-invite') {
      if (adminInvitationStatus === 'accepted' || passwordSetupCompletedMetadata) {
        return { flow: null, alreadyActivated: true };
      }
      if (exchangedFromCallback) {
        return { flow: 'admin-invite' };
      }
    }
    return { flow: null };
  }

  if (serverRole === 'agent') {
    if (agentInvitationStatus === 'revoked' || agentInvitationStatus === 'suspended') {
      return {
        flow: 'link-error',
        error: `Your agent invitation has been ${agentInvitationStatus}. Contact an authorized ABSU SUG Admin.`,
      };
    }
    if (agentInvitationStatus === 'expired') {
      return {
        flow: 'link-error',
        error:
          'This agent invitation link has expired. Ask an ABSU SUG Admin to resend your invitation.',
      };
    }
    const hasPendingAgentInvite =
      agentInvitationStatus === 'pending' ||
      (Boolean(inviteSetupPendingMetadata) &&
        !passwordSetupCompletedMetadata &&
        agentInvitationStatus !== 'accepted');

    if (hasPendingAgentInvite) {
      return { flow: 'agent-invite' };
    }
    if (urlFlow === 'agent-invite') {
      if (agentInvitationStatus === 'accepted' || passwordSetupCompletedMetadata) {
        return { flow: null, alreadyActivated: true };
      }
      if (exchangedFromCallback) {
        return { flow: 'agent-invite' };
      }
    }
    return { flow: null };
  }

  return { flow: null };
}

export function formatSupabaseAuthCallbackError(
  rawMessage: string,
  flow?: AuthFlowType | null
): string {
  const clean = (rawMessage || '').trim();
  const resendHint =
    flow === 'admin-invite'
      ? 'Ask Platform Administration to resend your official admin invitation.'
      : flow === 'recovery'
      ? 'Request a new password reset link from the Sign In modal.'
      : 'Ask an ABSU SUG Admin or Platform Technician to resend your invitation.';

  if (!clean) {
    return `This Supabase link is invalid or has expired. ${resendHint}`;
  }
  if (/otp_expired|token.*expired|link.*expired|has expired/i.test(clean)) {
    return `This link has expired (${clean}). ${resendHint}`;
  }
  if (/code verifier|flow state|pkce/i.test(clean)) {
    return `This invitation link could not complete verification in this browser (${clean}). ${resendHint}`;
  }
  if (/already.*used|invalid.*token|not found/i.test(clean)) {
    return `This link is invalid or has already been used (${clean}). Try signing in with your password, or ${resendHint.charAt(0).toLowerCase()}${resendHint.slice(1)}`;
  }
  return `${clean} ${resendHint}`;
}

export function stripAuthCallbackParamsFromHref(href: string): string {
  const url = new URL(href);
  url.searchParams.delete('code');
  url.searchParams.delete('token_hash');
  url.searchParams.delete('type');
  url.searchParams.delete('error');
  url.searchParams.delete('error_code');
  url.searchParams.delete('error_description');
  if (
    url.hash.includes('access_token=') ||
    url.hash.includes('refresh_token=') ||
    url.hash.includes('error_code=') ||
    url.hash.includes('error_description=') ||
    url.hash.includes('type=')
  ) {
    url.hash = '';
  }
  return url.toString();
}
