import {
  corsHeaders,
  getServiceClient,
  jsonResponse,
  sha256Hex,
} from '../_shared/utils.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabase = getServiceClient();

    if (req.method === 'GET') {
      const url = new URL(req.url);
      const token = url.searchParams.get('token') || '';
      if (!token) return jsonResponse({ error: 'Confirmation token is required.' }, 400);

      const tokenHash = await sha256Hex(token);
      const { data: tok } = await supabase
        .from('landlord_confirmation_tokens')
        .select('*')
        .eq('token_hash', tokenHash)
        .single();

      if (!tok) return jsonResponse({ error: 'Invalid confirmation link.' }, 404);
      if (tok.used_at) return jsonResponse({ error: 'This single-use confirmation link has already been used.', already_used: true }, 410);
      if (new Date(tok.expires_at).getTime() <= Date.now()) {
        return jsonResponse({ error: 'This confirmation link has expired.', expired: true }, 410);
      }

      const { data: booking } = await supabase
        .from('bookings')
        .select('booking_reference, property_id, room_id, room_number, student_id')
        .eq('booking_reference', tok.booking_reference)
        .single();
      const { data: prop } = booking?.property_id
        ? await supabase.from('properties').select('title').eq('id', booking.property_id).single()
        : { data: null };
      const { data: report } = await supabase
        .from('landlord_payment_reports')
        .select('expected_rent_kobo, amount_transferred_kobo, transfer_reference, transfer_date, depositor_name')
        .eq('booking_reference', tok.booking_reference)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      // Strictly sanitized landlord-only view (NO platform financials, commission splits, or admin records)
      return jsonResponse({
        valid: true,
        booking_reference: tok.booking_reference,
        property_title: prop?.title || 'ABSU Lodge Property',
        room_number: booking?.room_number || tok.room_id,
        expected_rent_kobo: report?.expected_rent_kobo || 0,
        amount_transferred_kobo: report?.amount_transferred_kobo || 0,
        transfer_reference: report?.transfer_reference || '',
        transfer_date: report?.transfer_date || '',
        depositor_name: report?.depositor_name || 'Student Tenant',
        expires_at: tok.expires_at,
      });
    }

    const body = await req.json();
    const { token, confirmed, note } = body || {};
    if (!token || typeof confirmed !== 'boolean') {
      return jsonResponse({ error: 'token and confirmed boolean are required.' }, 400);
    }

    const tokenHash = await sha256Hex(String(token));
    const { data: tok } = await supabase
      .from('landlord_confirmation_tokens')
      .select('*')
      .eq('token_hash', tokenHash)
      .single();

    if (!tok) return jsonResponse({ error: 'Invalid confirmation link.' }, 404);
    if (tok.used_at) return jsonResponse({ error: 'Token already consumed (single-use only).' }, 409);
    if (new Date(tok.expires_at).getTime() <= Date.now()) {
      return jsonResponse({ error: 'Confirmation link expired.' }, 410);
    }

    const nowIso = new Date().toISOString();
    const decision = confirmed ? 'confirmed' : 'disputed';

    // Atomic single-use update checking used_at is still null
    const { data: updatedTok, error: tokErr } = await supabase
      .from('landlord_confirmation_tokens')
      .update({
        used_at: nowIso,
        decision,
        decision_note: note ? String(note).slice(0, 400) : null,
      })
      .eq('id', tok.id)
      .is('used_at', null)
      .select('id')
      .single();

    if (tokErr || !updatedTok) {
      return jsonResponse({ error: 'Confirmation link was already processed.' }, 409);
    }

    await supabase
      .from('landlord_payment_reports')
      .update({
        verification_status: confirmed ? 'confirmed' : 'disputed',
        verified_by: 'Landlord (Token Link)',
        verified_at: nowIso,
      })
      .eq('booking_reference', tok.booking_reference);

    if (confirmed) {
      await supabase
        .from('rooms')
        .update({ status: 'Occupied', updated_at: nowIso })
        .eq('id', tok.room_id);
      await supabase
        .from('room_reservations')
        .update({ status: 'confirmed', updated_at: nowIso })
        .eq('room_id', tok.room_id)
        .eq('status', 'payment_verification');
      await supabase
        .from('bookings')
        .update({ status: 'confirmed', confirmed_at: nowIso })
        .eq('booking_reference', tok.booking_reference);
    } else {
      await supabase
        .from('bookings')
        .update({ status: 'disputed' })
        .eq('booking_reference', tok.booking_reference);
    }

    return jsonResponse({
      processed: true,
      booking_reference: tok.booking_reference,
      decision,
      confirmed_at: nowIso,
    });
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Confirmation failed.' }, 500);
  }
});
