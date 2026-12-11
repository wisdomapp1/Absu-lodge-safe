import {
  computeDirectPlatformCharges,
  corsHeaders,
  getAuthenticatedUser,
  getServerRoleWithStatus,
  getServiceClient,
  jsonResponse,
} from '../_shared/utils.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return jsonResponse({ error: 'Authentication required.' }, 401);

    const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY');
    if (!paystackSecret) {
      return jsonResponse(
        { error: 'PAYSTACK_SECRET_KEY is not configured in Supabase Edge Function secrets.' },
        503
      );
    }

    const body = await req.json();
    const {
      lodge_id,
      room_id,
      reservation_id,
      inspection_requested,
      agreed_policy,
      accepted_policy_version_ids,
    } = body || {};
    if (!agreed_policy) {
      return jsonResponse({ error: 'You must agree to the Student Booking, Payment, and Refund Policies before payment.' }, 400);
    }
    if (!lodge_id || !room_id) {
      return jsonResponse({ error: 'lodge_id and room_id are required.' }, 400);
    }

    const supabase = getServiceClient();
    const callerStatus = await getServerRoleWithStatus(supabase, user.id);
    if (!callerStatus.isActive) {
      return jsonResponse(
        { error: callerStatus.error || 'Account is disabled or permanently deleted.' },
        403
      );
    }
    await supabase.rpc('release_expired_reservations');

    const { data: lodge, error: lodgeErr } = await supabase
      .from('properties')
      .select('id, title, agent_id, verification_status, availability_status')
      .eq('id', lodge_id)
      .single();

    if (lodgeErr || !lodge) return jsonResponse({ error: 'Lodge not found.' }, 404);
    if (lodge.verification_status !== 'approved' && lodge.verification_status !== 'SUG Verified') {
      return jsonResponse({ error: 'Only approved lodges can be booked.' }, 400);
    }

    const { data: room, error: roomErr } = await supabase
      .from('rooms')
      .select('id, room_number, yearly_rent_kobo, status')
      .eq('id', room_id)
      .eq('property_id', lodge_id)
      .single();

    if (roomErr || !room) return jsonResponse({ error: 'Selected room not found.' }, 404);
    if (room.status === 'Occupied' || room.status === 'Maintenance') {
      return jsonResponse({ error: 'Selected room is no longer available.' }, 409);
    }

    const { data: reservation } = await supabase
      .from('room_reservations')
      .select('*')
      .eq('room_id', room_id)
      .in('status', ['active', 'payment_verification'])
      .single();

    if (reservation && reservation.student_id !== user.id) {
      return jsonResponse({ error: 'Selected room is reserved by another student.' }, 409);
    }

    const { data: settingsRows } = await supabase
      .from('platform_settings')
      .select('agent_commission_pct, inspection_fee_kobo, infrastructure_fee_kobo, agent_share_pct, sug_share_pct, tech_share_pct')
      .limit(1);
    const s = settingsRows?.[0];

    const split = computeDirectPlatformCharges(Number(room.yearly_rent_kobo), {
      commissionPct: s?.agent_commission_pct ? Number(s.agent_commission_pct) : 10,
      inspectionFeeKobo: s?.inspection_fee_kobo !== undefined ? Number(s.inspection_fee_kobo) : 0,
      infrastructureFeeKobo: s?.infrastructure_fee_kobo !== undefined ? Number(s.infrastructure_fee_kobo) : 300000,
      agentSharePct: s?.agent_share_pct ? Number(s.agent_share_pct) : 40,
      sugSharePct: s?.sug_share_pct ? Number(s.sug_share_pct) : 35,
      techSharePct: s?.tech_share_pct ? Number(s.tech_share_pct) : 25,
    });

    const reference = `ABSU-LS-${Date.now().toString().slice(-8)}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
    const bookingId = crypto.randomUUID();

    const { error: insertErr } = await supabase.from('bookings').insert({
      id: bookingId,
      booking_reference: reference,
      property_id: lodge.id,
      room_id: room.id,
      room_number: room.room_number,
      reservation_id: reservation_id || reservation?.id || null,
      reservation_expires_at: reservation?.expires_at || null,
      student_id: user.id,
      agent_id: lodge.agent_id,
      agent_fee_kobo: split.agentCommissionKobo,
      inspection_fee_kobo: split.inspectionFeeKobo,
      infrastructure_fee_kobo: split.infrastructureFeeKobo,
      total_booking_fee_kobo: split.totalBookingFeeKobo,
      inspection_requested: Boolean(inspection_requested),
      status: 'pending_payment',
      payment_status: 'unpaid',
    });
    if (insertErr) return jsonResponse({ error: insertErr.message }, 500);

    const psRes = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${paystackSecret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: user.email,
        amount: split.totalBookingFeeKobo,
        reference,
        metadata: {
          lodge_id: lodge.id,
          room_id: room.id,
          room_number: room.room_number,
          student_id: user.id,
          agent_id: lodge.agent_id,
          agent_commission_kobo: split.agentCommissionKobo,
          inspection_fee_kobo: split.inspectionFeeKobo,
          infrastructure_fee_kobo: split.infrastructureFeeKobo,
          booking_id: bookingId,
        },
      }),
    });

    const psData = await psRes.json();
    if (!psRes.ok || !psData?.status) {
      return jsonResponse({ error: psData?.message || 'Paystack initialization failed.' }, 502);
    }

    const acceptedVersionIds = Array.isArray(accepted_policy_version_ids)
      ? accepted_policy_version_ids.map((id: unknown) => String(id || '').trim()).filter(Boolean)
      : [];

    if (acceptedVersionIds.length > 0) {
      const { data: vers } = await supabase
        .from('policy_versions')
        .select('id, policy_id, version_number')
        .in('id', acceptedVersionIds)
        .eq('status', 'published');
      const policyIds = Array.from(new Set((vers || []).map((v) => String(v.policy_id))));
      const { data: docs } = policyIds.length
        ? await supabase.from('policy_documents').select('id, slug, title').in('id', policyIds)
        : { data: [] };
      const docMap = new Map((docs || []).map((d) => [String(d.id), d]));
      for (const v of vers || []) {
        const doc = docMap.get(String(v.policy_id));
        if (!doc) continue;
        await supabase.from('policy_acceptances').insert({
          user_id: user.id,
          user_email_snapshot: user.email || '',
          user_name_snapshot: String(user.user_metadata?.full_name || ''),
          user_role: callerStatus.rawRole || callerStatus.role || 'student',
          policy_id: doc.id,
          policy_slug: doc.slug,
          policy_title: doc.title,
          policy_version_id: v.id,
          version_number: v.version_number,
          acceptance_context: 'booking_checkout',
          related_entity_id: reference,
        });
      }
    }

    const studentSafeBreakdown = {
      yearlyRentKobo: split.yearlyRentKobo,
      agentCommissionKobo: split.agentCommissionKobo,
      inspectionFeeKobo: split.inspectionFeeKobo,
      infrastructureFeeKobo: split.infrastructureFeeKobo,
      totalBookingFeeKobo: split.totalBookingFeeKobo,
    };

    return jsonResponse({
      booking_id: bookingId,
      reference,
      room_id: room.id,
      room_number: room.room_number,
      amount_kobo: split.totalBookingFeeKobo,
      breakdown: studentSafeBreakdown,
      authorization_url: psData.data.authorization_url,
      access_code: psData.data.access_code,
    });
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Unexpected error initializing payment.' }, 500);
  }
});
