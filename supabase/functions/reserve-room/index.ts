import {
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

    const body = await req.json();
    const { room_id, property_id, action } = body || {};
    if (!room_id) return jsonResponse({ error: 'room_id is required.' }, 400);

    const supabase = getServiceClient();
    const callerStatus = await getServerRoleWithStatus(supabase, user.id);
    if (!callerStatus.isActive) {
      return jsonResponse(
        { error: callerStatus.error || 'Account is disabled or permanently deleted.' },
        403
      );
    }

    if (action === 'release') {
      await supabase
        .from('room_reservations')
        .update({ status: 'released', updated_at: new Date().toISOString() })
        .eq('room_id', room_id)
        .eq('student_id', user.id)
        .eq('status', 'active');

      await supabase
        .from('rooms')
        .update({ status: 'Available', updated_at: new Date().toISOString() })
        .eq('id', room_id)
        .eq('status', 'Reserved');

      return jsonResponse({ released: true, room_id });
    }

    if (!property_id) return jsonResponse({ error: 'property_id is required.' }, 400);

    const { data: settingsRows } = await supabase
      .from('platform_settings')
      .select('reservation_window_minutes')
      .limit(1);
    const windowMins = Number(settingsRows?.[0]?.reservation_window_minutes || 30);

    const { data, error } = await supabase.rpc('reserve_room_atomic', {
      _room_id: room_id,
      _property_id: property_id,
      _student_id: user.id,
      _window_minutes: windowMins,
    });

    if (error) return jsonResponse({ error: error.message }, 500);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.ok) {
      const code = row?.error_code || 'RESERVATION_FAILED';
      const status = code === 'ROOM_NOT_FOUND' ? 404 : 409;
      return jsonResponse(
        {
          error:
            code === 'ROOM_ALREADY_RESERVED'
              ? 'This room is currently reserved by another student.'
              : 'This room is no longer available.',
          error_code: code,
        },
        status
      );
    }

    return jsonResponse({
      reserved: true,
      room_id,
      reservation_id: row.reservation_id,
      expires_at: row.expires_at,
      window_minutes: windowMins,
    }, 201);
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Reservation lock failed.' }, 500);
  }
});
