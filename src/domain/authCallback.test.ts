import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSupabaseAuthCallbackError,
  parseAuthCallbackFromUrlString,
  resolveAuthoritativeInviteFlow,
  stripAuthCallbackParamsFromHref,
} from './authCallback.ts';
import { processSupabaseAuthCallback } from '../lib/supabase.ts';

test('parseAuthCallbackFromUrlString parses PKCE, token_hash, implicit hash, and double-? URLs', () => {
  const pkce = parseAuthCallbackFromUrlString(
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite&code=pkce_123'
  );
  assert.equal(pkce.flow, 'agent-invite');
  assert.equal(pkce.code, 'pkce_123');
  assert.equal(pkce.hasSessionExchangeParams, true);

  const tokenHash = parseAuthCallbackFromUrlString(
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite&token_hash=hash_456&type=invite'
  );
  assert.equal(tokenHash.flow, 'agent-invite');
  assert.equal(tokenHash.tokenHash, 'hash_456');
  assert.equal(tokenHash.otpType, 'invite');
  assert.equal(tokenHash.hasSessionExchangeParams, true);

  const inferredOtp = parseAuthCallbackFromUrlString(
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite&token_hash=hash_no_type'
  );
  assert.equal(inferredOtp.otpType, 'invite');
  assert.equal(inferredOtp.hasSessionExchangeParams, true);

  const implicit = parseAuthCallbackFromUrlString(
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite#access_token=acc_1&refresh_token=ref_1&type=invite'
  );
  assert.equal(implicit.flow, 'agent-invite');
  assert.equal(implicit.accessToken, 'acc_1');
  assert.equal(implicit.refreshToken, 'ref_1');
  assert.equal(implicit.otpType, 'invite');
  assert.equal(implicit.hasSessionExchangeParams, true);

  const doubleQuestion = parseAuthCallbackFromUrlString(
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite?code=pkce_wrapped'
  );
  assert.equal(doubleQuestion.flow, 'agent-invite');
  assert.equal(doubleQuestion.code, 'pkce_wrapped');
  assert.equal(doubleQuestion.hasSessionExchangeParams, true);

  const adminInviteHash = parseAuthCallbackFromUrlString(
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=admin-invite#access_token=adm_1&refresh_token=adm_ref&type=invite'
  );
  assert.equal(adminInviteHash.flow, 'admin-invite');
  assert.equal(adminInviteHash.accessToken, 'adm_1');

  const recovery = parseAuthCallbackFromUrlString(
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?token_hash=rec_hash&type=recovery'
  );
  assert.equal(recovery.flow, 'recovery');
  assert.equal(recovery.otpType, 'recovery');
});

test('parseAuthCallbackFromUrlString extracts Supabase link error details cleanly', () => {
  const errLink = parseAuthCallbackFromUrlString(
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
  );
  assert.equal(errLink.flow, 'link-error');
  assert.equal(errLink.intendedFlow, 'agent-invite');
  assert.equal(errLink.errorCode, 'otp_expired');
  assert.match(errLink.errorDescription || '', /expired/i);
  assert.match(errLink.errorDescription || '', /resend your invitation/i);
});

test('stripAuthCallbackParamsFromHref removes single-use tokens while keeping authFlow', () => {
  const cleaned = stripAuthCallbackParamsFromHref(
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite&code=one_time&token_hash=abc&type=invite#access_token=secret&refresh_token=ref'
  );
  assert.equal(
    cleaned,
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite'
  );
});

test('processSupabaseAuthCallback exchanges PKCE code, verifies getSession + getUser, and dedupes concurrent calls', async () => {
  let exchangeCalls = 0;
  let storedSession: { access_token: string; user: { id: string; email: string } } | null = null;
  const mockClient = {
    auth: {
      exchangeCodeForSession: async (code: string) => {
        exchangeCalls += 1;
        assert.equal(code, 'pkce_code_789');
        storedSession = { access_token: 'jwt_1', user: { id: 'usr-agent-1', email: 'agent@absu.ng' } };
        return { data: { session: storedSession, user: storedSession.user }, error: null };
      },
      verifyOtp: async () => ({ data: { session: null, user: null }, error: null }),
      setSession: async () => ({ data: { session: null }, error: null }),
      getSession: async () => ({ data: { session: storedSession }, error: null }),
      getUser: async () => ({ data: { user: storedSession?.user || null }, error: null }),
    },
  } as any;

  const url = 'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite&code=pkce_code_789';
  const [res1, res2] = await Promise.all([
    processSupabaseAuthCallback(mockClient, url),
    processSupabaseAuthCallback(mockClient, url),
  ]);

  assert.equal(exchangeCalls, 1);
  assert.equal(res1.state, 'ready');
  assert.equal(res1.flow, 'agent-invite');
  assert.equal(res1.user?.id, 'usr-agent-1');
  assert.equal(res2.state, 'ready');
});

test('processSupabaseAuthCallback handles token_hash verifyOtp and implicit setSession', async () => {
  let verifiedType = '';
  let sessionObj: any = null;
  const otpClient = {
    auth: {
      exchangeCodeForSession: async () => ({ data: { session: null }, error: null }),
      verifyOtp: async ({ token_hash, type }: { token_hash: string; type: string }) => {
        assert.equal(token_hash, 'th_abc');
        verifiedType = type;
        sessionObj = { access_token: 'jwt_2', user: { id: 'usr-agent-2', email: 'a2@absu.ng' } };
        return { data: { session: sessionObj, user: sessionObj.user }, error: null };
      },
      setSession: async () => ({ data: { session: null }, error: null }),
      getSession: async () => ({ data: { session: sessionObj }, error: null }),
      getUser: async () => ({ data: { user: sessionObj?.user || null }, error: null }),
    },
  } as any;

  const otpRes = await processSupabaseAuthCallback(
    otpClient,
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite&token_hash=th_abc&type=invite'
  );
  assert.equal(verifiedType, 'invite');
  assert.equal(otpRes.state, 'ready');
  assert.equal(otpRes.user?.id, 'usr-agent-2');

  let implicitSession: any = null;
  const implicitClient = {
    auth: {
      exchangeCodeForSession: async () => ({ data: { session: null }, error: null }),
      verifyOtp: async () => ({ data: { session: null }, error: null }),
      setSession: async ({ access_token, refresh_token }: { access_token: string; refresh_token: string }) => {
        assert.equal(access_token, 'acc_tok');
        assert.equal(refresh_token, 'ref_tok');
        implicitSession = { access_token, user: { id: 'usr-agent-3', email: 'a3@absu.ng' } };
        return { data: { session: implicitSession }, error: null };
      },
      getSession: async () => ({ data: { session: implicitSession }, error: null }),
      getUser: async () => ({ data: { user: implicitSession?.user || null }, error: null }),
    },
  } as any;

  const implicitRes = await processSupabaseAuthCallback(
    implicitClient,
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite#access_token=acc_tok&refresh_token=ref_tok&type=invite'
  );
  assert.equal(implicitRes.state, 'ready');
  assert.equal(implicitRes.user?.id, 'usr-agent-3');
});

test('processSupabaseAuthCallback rejects expired tokens and missing invite sessions cleanly without hanging', async () => {
  const emptyClient = {
    auth: {
      exchangeCodeForSession: async () => ({ data: { session: null }, error: { message: 'Token has expired' } }),
      verifyOtp: async () => ({ data: { session: null }, error: { message: 'otp_expired' } }),
      setSession: async () => ({ data: { session: null }, error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: null }),
    },
  } as any;

  const missingSessionRes = await processSupabaseAuthCallback(
    emptyClient,
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite'
  );
  assert.equal(missingSessionRes.state, 'invalid');
  assert.equal(missingSessionRes.flow, 'link-error');
  assert.match(missingSessionRes.error || '', /resend your invitation/i);

  const expiredOtpRes = await processSupabaseAuthCallback(
    emptyClient,
    'https://ais-pre-cumxkfeni7saksgkfwnx27-20510772715.europe-west2.run.app/?authFlow=agent-invite&token_hash=bad&type=invite'
  );
  assert.equal(expiredOtpRes.state, 'invalid');
  assert.equal(expiredOtpRes.flow, 'link-error');
  assert.match(expiredOtpRes.error || '', /expired/i);

  const formattedAdminErr = formatSupabaseAuthCallbackError('otp_expired', 'admin-invite');
  assert.match(formattedAdminErr, /Platform Administration/i);
});

test('parseAuthCallbackFromUrlString detects implicit tokens on root Vercel redirect without ?authFlow=', () => {
  const rootImplicit = parseAuthCallbackFromUrlString(
    'https://absu-lodge-safe.vercel.app/#access_token=root_acc&refresh_token=root_ref&type=invite'
  );
  assert.equal(rootImplicit.callbackType, 'implicit');
  assert.equal(rootImplicit.flow, 'agent-invite');
  assert.equal(rootImplicit.hasSessionExchangeParams, true);

  const rootImplicitNoType = parseAuthCallbackFromUrlString(
    'https://absu-lodge-safe.vercel.app/#access_token=root_acc2&refresh_token=root_ref2'
  );
  assert.equal(rootImplicitNoType.callbackType, 'implicit');
  assert.equal(rootImplicitNoType.flow, null);
  assert.equal(rootImplicitNoType.hasSessionExchangeParams, true);
});

test('resolveAuthoritativeInviteFlow identifies pending invites without URL params and blocks students', () => {
  // Redirected cleanly to / with no ?authFlow= query parameter, verified via DB invite + agent role
  const pendingAgentOnRoot = resolveAuthoritativeInviteFlow({
    urlFlow: null,
    serverRole: 'agent',
    inviteSetupPendingMetadata: false,
    passwordSetupCompletedMetadata: false,
    agentInvitationStatus: 'pending',
    adminInvitationStatus: null,
    exchangedFromCallback: true,
  });
  assert.equal(pendingAgentOnRoot.flow, 'agent-invite');

  // Pending admin invitation on / without ?authFlow=
  const pendingAdminOnRoot = resolveAuthoritativeInviteFlow({
    urlFlow: null,
    serverRole: 'sug_admin',
    inviteSetupPendingMetadata: true,
    passwordSetupCompletedMetadata: false,
    agentInvitationStatus: null,
    adminInvitationStatus: 'pending',
  });
  assert.equal(pendingAdminOnRoot.flow, 'admin-invite');

  // Ordinary student must never enter invite setup even if URL tampering adds ?authFlow=agent-invite
  const studentBlocked = resolveAuthoritativeInviteFlow({
    urlFlow: 'agent-invite',
    serverRole: 'student',
    inviteSetupPendingMetadata: true,
    agentInvitationStatus: 'pending',
  });
  assert.equal(studentBlocked.flow, 'link-error');

  const ordinaryStudent = resolveAuthoritativeInviteFlow({
    urlFlow: null,
    serverRole: 'student',
  });
  assert.equal(ordinaryStudent.flow, null);

  // Already-accepted agent clicking old link
  const acceptedAgent = resolveAuthoritativeInviteFlow({
    urlFlow: 'agent-invite',
    serverRole: 'agent',
    inviteSetupPendingMetadata: false,
    passwordSetupCompletedMetadata: true,
    agentInvitationStatus: 'accepted',
  });
  assert.equal(acceptedAgent.flow, null);
  assert.equal(acceptedAgent.alreadyActivated, true);
});

test('processSupabaseAuthCallback reuses existing implicit session when accessToken matches without calling setSession again', async () => {
  let setSessionCalls = 0;
  const existingSession = {
    access_token: 'already_active_jwt',
    user: { id: 'usr-agent-existing', email: 'existing@absu.ng' },
  };
  const client = {
    auth: {
      exchangeCodeForSession: async () => ({ data: { session: null }, error: null }),
      verifyOtp: async () => ({ data: { session: null }, error: null }),
      setSession: async () => {
        setSessionCalls += 1;
        return { data: { session: existingSession }, error: null };
      },
      getSession: async () => ({ data: { session: existingSession }, error: null }),
      getUser: async () => ({ data: { user: existingSession.user }, error: null }),
    },
  } as any;

  const res = await processSupabaseAuthCallback(
    client,
    'https://absu-lodge-safe.vercel.app/#access_token=already_active_jwt&refresh_token=ref_existing'
  );
  assert.equal(setSessionCalls, 0);
  assert.equal(res.state, 'ready');
  assert.equal(res.callbackType, 'implicit');
  assert.equal(res.callbackDetected, true);
  assert.equal(res.user?.id, 'usr-agent-existing');
  assert.equal(res.exchangedFromCallback, true);
});
