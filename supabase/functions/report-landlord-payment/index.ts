import {
  corsHeaders,
  getAuthenticatedUser,
  getServerRoleWithStatus,
  getServiceClient,
  jsonResponse,
  sha256Hex,
} from '../_shared/utils.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return jsonResponse({ error: 'Authentication required.' }, 401);

    const body = await req.json();
    const {
      booking_reference,
      room_id,
      amount_transferred_kobo,
      transfer_reference,
      transfer_date,
      depositor_name,
      proof_url,
    } = body || {};

    if (!booking_reference || !room_id || !transfer_reference || !depositor_name) {
      return jsonResponse({ error: 'Missing required rent transfer details.' }, 400);
    }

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
      .eq('booking_reference', booking_reference)
      .single();

    if (!booking) return jsonResponse({ error: 'Booking not found.' }, 404);
    if (booking.student_id !== user.id) {
      return jsonResponse({ error: 'Forbidden.' }, 403);
    }
    if (booking.payment_status === 'unpaid' || booking.payment_status === 'failed') {
      return jsonResponse({ error: 'Platform charges must be paid before reporting direct rent transfer.' }, 400);
    }

    const { data: room } = await supabase
      .from('rooms')
      .select('yearly_rent_kobo')
      .eq('id', room_id)
      .single();
    const { data: prop } = await supabase
      .from('properties')
      .select('landlord_id, landlord_phone')
      .eq('id', booking.property_id)
      .single();
    const { data: landlord } = prop?.landlord_id
      ? await supabase.from('landlords').select('id, phone, whatsapp_number').eq('id', prop.landlord_id).single()
      : { data: null };

    const expectedRentKobo = Number(room?.yearly_rent_kobo || Number(amount_transferred_kobo));
    const nowIso = new Date().toISOString();

    await supabase.from('landlord_payment_reports').insert({
      booking_reference,
      room_id,
      student_id: user.id,
      landlord_id: landlord?.id || null,
      expected_rent_kobo: expectedRentKobo,
      amount_transferred_kobo: Number(amount_transferred_kobo || expectedRentKobo),
      transfer_reference: String(transfer_reference).trim(),
      transfer_date: transfer_date || nowIso.slice(0, 10),
      depositor_name: String(depositor_name).trim(),
      proof_url: proof_url || null,
      verification_status: 'pending_landlord_confirmation',
    });

    // Freeze reservation lock in payment_verification so it cannot expire while waiting for landlord confirmation
    await supabase
      .from('room_reservations')
      .update({
        status: 'payment_verification',
        lock_paused_for_verification: true,
        updated_at: nowIso,
      })
      .eq('room_id', room_id)
      .eq('student_id', user.id)
      .in('status', ['active', 'payment_verification']);

    await supabase
      .from('bookings')
      .update({
        status: 'rent_payment_verification',
        rent_paid_direct_at: nowIso,
      })
      .eq('id', booking.id);

    // Issue single-use confirmation token (plaintext sent to landlord via WhatsApp/SMS; SHA-256 stored)
    const rawToken = `${crypto.randomUUID().replace(/-/g, '')}${crypto.randomUUID().slice(0, 8)}`;
    const tokenHash = await sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
    const landlordPhone = landlord?.whatsapp_number || landlord?.phone || prop?.landlord_phone || '';

    await supabase.from('landlord_confirmation_tokens').insert({
      booking_reference,
      room_id,
      token_hash: tokenHash,
      landlord_phone: landlordPhone,
      expires_at: expiresAt,
    });

    await supabase.from('notification_logs').insert({
      recipient_phone: landlordPhone || 'unconfigured',
      channel: 'whatsapp',
      template_name: 'landlord_rent_confirmation_link',
      related_booking_ref: booking_reference,
      status: landlordPhone ? 'queued' : 'unconfigured',
    });

    return jsonResponse({
      reported: true,
      booking_reference,
      verification_status: 'pending_landlord_confirmation',
      confirmation_token: rawToken,
      token_expires_at: expiresAt,
    });
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Failed to record direct rent transfer.' }, 500);
  }
});
