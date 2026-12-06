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
      return jsonResponse({ error: 'PAYSTACK_SECRET_KEY is not configured.' }, 503);
    }

    const { reference } = await req.json();
    if (!reference) return jsonResponse({ error: 'Payment reference is required.' }, 400);

    const supabase = getServiceClient();
    const callerStatus = await getServerRoleWithStatus(supabase, user.id);
    if (!callerStatus.isActive) {
      return jsonResponse(
        { error: callerStatus.error || 'Account is disabled or permanently deleted.' },
        403
      );
    }
    const { data: booking } = await supabase
      .from('bookings')
      .select('*')
      .eq('booking_reference', reference)
      .single();

    if (!booking) return jsonResponse({ error: 'Booking not found.' }, 404);
    if (booking.student_id !== user.id) {
      return jsonResponse({ error: 'Forbidden: booking belongs to another student.' }, 403);
    }

    const { data: property } = await supabase
      .from('properties')
      .select('id, title, landlord_id, landlord_name, landlord_phone')
      .eq('id', booking.property_id)
      .single();

    const { data: landlord } = property?.landlord_id
      ? await supabase.from('landlords').select('*').eq('id', property.landlord_id).single()
      : { data: null };

    if (booking.payment_status === 'held' || booking.status === 'awaiting_direct_rent_transfer') {
      return jsonResponse({ verified: true, duplicate: true, booking, landlordBank: landlord });
    }

    const psRes = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${paystackSecret}` },
    });
    const psData = await psRes.json();

    if (!psRes.ok || !psData?.status || psData?.data?.status !== 'success') {
      await supabase
        .from('bookings')
        .update({ status: 'payment_failed', payment_status: 'failed' })
        .eq('id', booking.id);
      return jsonResponse({ verified: false, error: 'Paystack transaction verification failed.' }, 400);
    }

    const expectedAmount = Number(booking.total_booking_fee_kobo);
    if (Number(psData.data.amount) !== expectedAmount) {
      return jsonResponse({ error: 'Amount mismatch during Paystack verification.' }, 400);
    }

    const { data: room } = booking.room_id
      ? await supabase.from('rooms').select('yearly_rent_kobo').eq('id', booking.room_id).single()
      : { data: null };

    const yearlyRentKobo = Number(room?.yearly_rent_kobo || Number(booking.agent_fee_kobo || 0) * 10);
    const split = computeDirectPlatformCharges(yearlyRentKobo, {
      inspectionFeeKobo: Number(booking.inspection_fee_kobo || 0),
      infrastructureFeeKobo: Number(booking.infrastructure_fee_kobo || 300000),
    });

    const paidAt = psData.data.paid_at || new Date().toISOString();

    await supabase.from('payments').upsert(
      {
        booking_id: booking.id,
        paystack_reference: reference,
        amount_kobo: expectedAmount,
        status: 'held',
        agent_share_kobo: split.agentShareKobo,
        sug_share_kobo: split.sugShareKobo,
        platform_agent_share_kobo: split.techTeamShareKobo,
        platform_inspection_fee_kobo: split.infrastructureFeeKobo,
        paid_at: paidAt,
      },
      { onConflict: 'paystack_reference' }
    );

    await supabase.from('transactions').upsert(
      {
        booking_id: String(booking.id),
        booking_reference: reference,
        student_uid: booking.student_id,
        property_id: String(booking.property_id),
        paystack_reference: reference,
        payment_channel: 'paystack',
        amount_kobo: expectedAmount,
        currency: 'NGN',
        status: 'held',
        verified_by_server: true,
        paystack_verified_at: paidAt,
        metadata: {
          agent_share_kobo: split.agentShareKobo,
          sug_share_kobo: split.sugShareKobo,
          tech_team_share_kobo: split.techTeamShareKobo,
          infrastructure_fee_kobo: split.infrastructureFeeKobo,
        },
      },
      { onConflict: 'paystack_reference' }
    );

    // Record 40/35/25 Commission Allocations + 100% Infrastructure Fee Allocation
    await supabase.from('commission_allocations').insert([
      {
        booking_reference: reference,
        beneficiary_type: 'agent',
        beneficiary_name: 'Verified Agent (40%)',
        percentage_applied: 40,
        amount_kobo: split.agentShareKobo,
        payout_status: 'allocated',
      },
      {
        booking_reference: reference,
        beneficiary_type: 'sug',
        beneficiary_name: 'ABSU SUG Treasury (35%)',
        percentage_applied: 35,
        amount_kobo: split.sugShareKobo,
        payout_status: 'allocated',
      },
      {
        booking_reference: reference,
        beneficiary_type: 'tech_team',
        beneficiary_name: 'Technical Team (25%)',
        percentage_applied: 25,
        amount_kobo: split.techTeamShareKobo,
        payout_status: 'allocated',
      },
      {
        booking_reference: reference,
        beneficiary_type: 'infrastructure',
        beneficiary_name: 'Inspection Fee (100%)',
        percentage_applied: 100,
        amount_kobo: split.infrastructureFeeKobo,
        payout_status: 'allocated',
      },
    ]);

    const { data: updatedBooking } = await supabase
      .from('bookings')
      .update({
        status: 'awaiting_direct_rent_transfer',
        payment_status: 'held',
        paid_at: paidAt,
        landlord_bank_unlocked_at: paidAt,
      })
      .eq('id', booking.id)
      .select('*')
      .single();

    return jsonResponse({
      verified: true,
      booking: updatedBooking,
      landlordBank: landlord
        ? {
            bank_name: landlord.bank_name,
            account_name: landlord.account_name,
            account_number: landlord.account_number,
            full_name: landlord.full_name,
            expected_rent_kobo: yearlyRentKobo,
          }
        : null,
    });
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Verification failed.' }, 500);
  }
});
