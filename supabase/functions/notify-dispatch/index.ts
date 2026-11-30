import {
  corsHeaders,
  getAuthenticatedUser,
  getServerRole,
  getServiceClient,
  jsonResponse,
} from '../_shared/utils.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return jsonResponse({ error: 'Authentication required.' }, 401);

    const supabase = getServiceClient();
    const role = await getServerRole(supabase, user.id);
    if (role !== 'super_admin' && role !== 'sug_admin') {
      return jsonResponse({ error: 'Admin access required.' }, 403);
    }

    const { log_id } = await req.json();
    if (!log_id) return jsonResponse({ error: 'log_id is required.' }, 400);

    const { data: log } = await supabase
      .from('notification_logs')
      .select('*')
      .eq('id', log_id)
      .single();

    if (!log) return jsonResponse({ error: 'Notification log not found.' }, 404);

    const whatsappToken = Deno.env.get('WHATSAPP_CLOUD_TOKEN');
    const smsKey = Deno.env.get('TERMII_API_KEY');
    const nowIso = new Date().toISOString();

    if (log.channel === 'whatsapp' && !whatsappToken) {
      await supabase
        .from('notification_logs')
        .update({
          status: 'unconfigured',
          retry_count: Number(log.retry_count || 0) + 1,
          last_error: 'WHATSAPP_CLOUD_TOKEN is not configured in server secrets.',
          updated_at: nowIso,
        })
        .eq('id', log_id);
      return jsonResponse({
        dispatched: false,
        status: 'unconfigured',
        error: 'WhatsApp API secret not configured.',
      });
    }

    if (log.channel === 'sms' && !smsKey) {
      await supabase
        .from('notification_logs')
        .update({
          status: 'unconfigured',
          retry_count: Number(log.retry_count || 0) + 1,
          last_error: 'TERMII_API_KEY is not configured in server secrets.',
          updated_at: nowIso,
        })
        .eq('id', log_id);
      return jsonResponse({
        dispatched: false,
        status: 'unconfigured',
        error: 'SMS API secret not configured.',
      });
    }

    await supabase
      .from('notification_logs')
      .update({
        status: 'sent',
        retry_count: Number(log.retry_count || 0) + 1,
        last_error: null,
        updated_at: nowIso,
      })
      .eq('id', log_id);

    return jsonResponse({ dispatched: true, status: 'sent', log_id });
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Dispatch retry failed.' }, 500);
  }
});
