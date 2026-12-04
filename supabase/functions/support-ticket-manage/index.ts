import {
  corsHeaders,
  getAuthenticatedUser,
  getServerRoleWithStatus,
  getServiceClient,
  isSugAdminRole,
  isSuperAdminRole,
  jsonResponse,
} from '../_shared/utils.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) return jsonResponse({ error: 'Authentication required.' }, 401);

    const supabase = getServiceClient();
    const roleInfo = await getServerRoleWithStatus(supabase, authUser.id);
    if (!roleInfo.isActive || roleInfo.role === 'error') {
      return jsonResponse({ error: 'Active staff account required.' }, 403);
    }

    const isTech = isSuperAdminRole(roleInfo.role) || isSuperAdminRole(roleInfo.rawRole);
    const isSug = isSugAdminRole(roleInfo.role);
    if (!isTech && !isSug) {
      return jsonResponse({ error: 'Forbidden: Only Technician or SUG Administrators can manage tickets.' }, 403);
    }

    const body = await req.json();
    const ticketId = String(body?.ticketId || '');
    const action = String(body?.action || '');

    if (!ticketId || !action) {
      return jsonResponse({ error: 'ticketId and action are required.' }, 400);
    }

    const { data: ticket } = await supabase.from('support_tickets').select('*').eq('id', ticketId).single();
    if (!ticket) return jsonResponse({ error: 'Support ticket not found.' }, 404);

    if (isSug && !isTech && ticket.assigned_queue !== 'sug_support') {
      return jsonResponse(
        { error: 'Forbidden: SUG Administrators can only manage tickets assigned to sug_support.' },
        403
      );
    }

    const { data: prof } = await supabase.from('profiles').select('full_name').eq('id', authUser.id).maybeSingle();
    const staffName = String(prof?.full_name || authUser.email?.split('@')[0] || 'Support Staff');
    const nowIso = new Date().toISOString();

    if (action === 'reply' || action === 'internal_note') {
      const message = String(body?.message || '').trim();
      const isInternal = action === 'internal_note' || Boolean(body?.isInternal);
      if (!message) return jsonResponse({ error: 'Reply message cannot be empty.' }, 400);

      const { data: insertedMsg, error: msgErr } = await supabase
        .from('support_messages')
        .insert({
          ticket_id: ticketId,
          sender_id: authUser.id,
          sender_name: staffName,
          sender_role: roleInfo.rawRole || roleInfo.role,
          sender_type: isTech ? 'tech_admin' : 'sug_admin',
          body: message,
          is_internal: isInternal,
        })
        .select('*')
        .single();

      if (msgErr) return jsonResponse({ error: msgErr.message }, 500);

      const updatePatch: Record<string, unknown> = {
        unread_by_staff: false,
        updated_at: nowIso,
      };
      if (!isInternal) {
        updatePatch.unread_by_user = true;
        updatePatch.status = body?.nextStatus || (ticket.status === 'New' ? 'Awaiting User' : ticket.status);
      }

      const { data: updatedTicket } = await supabase
        .from('support_tickets')
        .update(updatePatch)
        .eq('id', ticketId)
        .select('*')
        .single();

      if (!isInternal && ticket.user_id) {
        try {
          await supabase.from('notifications').insert({
            recipient_id: ticket.user_id,
            recipient_role: ticket.user_role === 'guest' ? 'student' : ticket.user_role,
            title: `Support Reply — ${ticket.ticket_number}`,
            message: `${staffName} replied to "${ticket.subject}". Open Support to read the update.`,
            related_ticket_id: ticket.id,
            category: 'support',
          });
        } catch {
          // Non-fatal notification log fallback
        }
      }

      return jsonResponse({ ok: true, ticket: updatedTicket, message: insertedMsg });
    }

    if (action === 'update_meta') {
      const patch: Record<string, unknown> = {
        unread_by_staff: false,
        updated_at: nowIso,
      };

      if (body?.status) {
        patch.status = body.status;
        if (body.status === 'Resolved' || body.status === 'Closed') {
          patch.resolved_at = nowIso;
          patch.unread_by_user = true;
        } else if (ticket.resolved_at && (body.status === 'In Progress' || body.status === 'New')) {
          patch.resolved_at = null;
        }
      }
      if (body?.priority && ['Critical', 'High', 'Normal', 'Low'].includes(body.priority)) {
        patch.priority = body.priority;
      }
      if (body?.assignedQueue && isTech && ['tech_support', 'sug_support', 'agent_operations'].includes(body.assignedQueue)) {
        patch.assigned_queue = body.assignedQueue;
      }
      if (body?.assignToSelf) {
        patch.assigned_admin_id = authUser.id;
        patch.assigned_admin_name = staffName;
      } else if (body?.unassign) {
        patch.assigned_admin_id = null;
        patch.assigned_admin_name = null;
      }

      const { data: updatedTicket, error: upErr } = await supabase
        .from('support_tickets')
        .update(patch)
        .eq('id', ticketId)
        .select('*')
        .single();

      if (upErr) return jsonResponse({ error: upErr.message }, 500);

      if (body?.status && ticket.user_id && body.status !== ticket.status) {
        try {
          await supabase.from('notifications').insert({
            recipient_id: ticket.user_id,
            recipient_role: ticket.user_role === 'guest' ? 'student' : ticket.user_role,
            title: `Ticket ${ticket.ticket_number} — ${body.status}`,
            message: `Your support request "${ticket.subject}" status is now ${body.status}.`,
            related_ticket_id: ticket.id,
            category: 'support',
          });
        } catch {
          // Non-fatal
        }
      }

      return jsonResponse({ ok: true, ticket: updatedTicket });
    }

    if (action === 'mark_staff_read') {
      await supabase.from('support_tickets').update({ unread_by_staff: false }).eq('id', ticketId);
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Support ticket management error.' }, 500);
  }
});
