import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-paystack-signature',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

export const DEFAULT_AGENT_COMMISSION_PCT = 10;
export const DEFAULT_INSPECTION_FEE_KOBO = 0; // Configurable by Super Admin; platform infra fee is ₦3,000
export const DEFAULT_INFRASTRUCTURE_FEE_KOBO = 300000; // ₦3,000 = 300,000 kobo (100% Platform Infrastructure)

export function getServiceClient() {
  const url = Deno.env.get('SUPABASE_URL') || 'https://jjidjcnyknoavmefrrpi.supabase.co';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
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
  const token = authHeader.slice(7);
  const url = Deno.env.get('SUPABASE_URL') || 'https://jjidjcnyknoavmefrrpi.supabase.co';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!anonKey) return null;

  const client = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data } = await client.auth.getUser();
  return data?.user || null;
}

export async function getServerRole(supabase: ReturnType<typeof getServiceClient>, userId: string): Promise<string> {
  const { data } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', userId)
    .limit(1);
  const role = data?.[0]?.role || 'student';
  if (role === 'tech_admin' || role === 'tech_manager') return 'super_admin';
  return role;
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
