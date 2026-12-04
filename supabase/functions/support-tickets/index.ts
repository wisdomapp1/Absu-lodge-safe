import {
  corsHeaders,
  getAuthenticatedUser,
  getServerRoleWithStatus,
  getServiceClient,
  isSugAdminRole,
  isSuperAdminRole,
  jsonResponse,
} from '../_shared/utils.ts';

function formatEscalationMessage(ticketNumber: string): string {
  return `I'm unable to resolve this issue automatically, so I've forwarded your question to our Customer Support Team for human assistance. Your support reference is ${ticketNumber}. Please wait for feedback. You can return here to check the status of your request.`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabase = getServiceClient();
    const authUser = await getAuthenticatedUser(req);
    const body = req.method === 'GET' ? {} : await req.json().catch(() => ({}));
    const action = String(body?.action || (req.method === 'GET' ? 'list' : 'create'));

    if (action === 'list') {
      if (!authUser) return jsonResponse({ error: 'Authentication required to list tickets.' }, 401);
      const roleInfo = await getServerRoleWithStatus(supabase, authUser.id);
      if (!roleInfo.isActive || roleInfo.role === 'error') {
        return jsonResponse({ error: 'Account permission check failed.' }, 403);
      }

      let query = supabase
        .from('support_tickets')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(150);

      if (isSuperAdminRole(roleInfo.role) || isSuperAdminRole(roleInfo.rawRole)) {
        // Central inbox: sees all tickets
      } else if (isSugAdminRole(roleInfo.role)) {
        query = query.or(`assigned_queue.eq.sug_support,user_id.eq.${authUser.id}`);
      } else {
        query = query.eq('user_id', authUser.id);
      }

      const { data: tickets, error } = await query;
      if (error) return jsonResponse({ error: error.message }, 500);

      const ticketIds = (tickets || []).map((t: { id: string }) => t.id);
      let messages: Record<string, unknown>[] = [];
      if (ticketIds.length > 0) {
        const isTech = isSuperAdminRole(roleInfo.role) || isSuperAdminRole(roleInfo.rawRole);
        const isSug = isSugAdminRole(roleInfo.role);
        const { data: rawMessages } = await supabase
          .from('support_messages')
          .select('*')
          .in('ticket_id', ticketIds)
          .order('created_at', { ascending: true });

        const ticketQueueById = new Map<string, string>(
          (tickets || []).map((t: { id: string; assigned_queue: string }) => [t.id, t.assigned_queue])
        );
        messages = (rawMessages || []).filter((m: { ticket_id: string; is_internal: boolean }) => {
          if (!m.is_internal) return true;
          if (isTech) return true;
          if (isSug && ticketQueueById.get(m.ticket_id) === 'sug_support') return true;
          return false;
        });
      }

      return jsonResponse({ tickets: tickets || [], messages });
    }

    if (action === 'create') {
      const subject = String(body?.subject || '').trim();
      const question = String(body?.question || '').trim();
      const category = String(body?.category || 'General Inquiry');
      const aiSummary = String(body?.aiConversationSummary || '');
      const relatedBookingRef = body?.relatedBookingRef ? String(body.relatedBookingRef).trim() : null;

      if (!subject || !question) {
        return jsonResponse({ error: 'Subject and question are required.' }, 400);
      }

      let userRole = 'guest';
      let userName = String(body?.guestName || 'ABSU Visitor').trim() || 'ABSU Visitor';
      let userEmail = String(body?.guestEmail || '').trim();

      if (authUser) {
        const roleInfo = await getServerRoleWithStatus(supabase, authUser.id);
        userRole = roleInfo.isActive && roleInfo.rawRole !== 'error' ? roleInfo.rawRole : 'student';
        const { data: prof } = await supabase
          .from('profiles')
          .select('full_name, email')
          .eq('id', authUser.id)
          .maybeSingle();
        userName = String(prof?.full_name || authUser.email?.split('@')[0] || 'ABSU User');
        userEmail = String(prof?.email || authUser.email || '');
      } else if (!userEmail) {
        return jsonResponse({ error: 'Please provide an email address or sign in before submitting.' }, 400);
      }

      const assignedQueue =
        category === 'SUG Governance & Approvals'
          ? 'sug_support'
          : category === 'Agent Onboarding & KYC' || category === 'Media & Storage Uploads'
            ? 'agent_operations'
            : 'tech_support';
      const priority =
        category === 'Payments & Verification' ||
        category === 'Refunds & Disputes' ||
        category === 'Technical Bug / Error'
          ? 'High'
          : 'Normal';

      const { data: ticket, error: insertErr } = await supabase
        .from('support_tickets')
        .insert({
          user_id: authUser?.id || null,
          user_name: userName,
          user_email: userEmail,
          user_role: userRole,
          subject,
          original_question: question,
          ai_conversation_summary: aiSummary,
          category,
          priority,
          status: 'New',
          assigned_queue: assignedQueue,
          unread_by_user: false,
          unread_by_staff: true,
          related_booking_ref: relatedBookingRef,
          escalation_reason: 'User requested Human Support assistance.',
        })
        .select('*')
        .single();

      if (insertErr || !ticket) {
        return jsonResponse({ error: insertErr?.message || 'Failed to create support ticket.' }, 500);
      }

      const confirmText = formatEscalationMessage(String(ticket.ticket_number));
      await supabase.from('support_messages').insert([
        {
          ticket_id: ticket.id,
          sender_id: authUser?.id || null,
          sender_name: userName,
          sender_role: userRole,
          sender_type: 'user',
          body: question,
          is_internal: false,
        },
        {
          ticket_id: ticket.id,
          sender_id: null,
          sender_name: 'ABSU LodgeSafe Assistant',
          sender_role: 'ai',
          sender_type: 'ai',
          body: confirmText,
          is_internal: false,
        },
      ]);

      return jsonResponse({ ok: true, ticket, confirmationMessage: confirmText }, 201);
    }

    if (action === 'reply') {
      if (!authUser) return jsonResponse({ error: 'Authentication required to reply.' }, 401);
      const ticketId = String(body?.ticketId || '');
      const replyBody = String(body?.message || '').trim();
      if (!ticketId || !replyBody) return jsonResponse({ error: 'ticketId and message are required.' }, 400);

      const { data: ticket } = await supabase.from('support_tickets').select('*').eq('id', ticketId).single();
      if (!ticket) return jsonResponse({ error: 'Ticket not found.' }, 404);
      if (ticket.user_id !== authUser.id) {
        return jsonResponse({ error: 'Forbidden: you can only reply to your own tickets.' }, 403);
      }

      const roleInfo = await getServerRoleWithStatus(supabase, authUser.id);
      const { data: prof } = await supabase.from('profiles').select('full_name').eq('id', authUser.id).maybeSingle();
      const senderName = String(prof?.full_name || authUser.email?.split('@')[0] || 'User');

      const { data: msg, error: msgErr } = await supabase
        .from('support_messages')
        .insert({
          ticket_id: ticketId,
          sender_id: authUser.id,
          sender_name: senderName,
          sender_role: roleInfo.rawRole || 'student',
          sender_type: 'user',
          body: replyBody,
          is_internal: false,
        })
        .select('*')
        .single();

      if (msgErr) return jsonResponse({ error: msgErr.message }, 500);

      const nextStatus = ticket.status === 'Closed' ? 'Closed' : 'In Progress';
      await supabase
        .from('support_tickets')
        .update({
          status: nextStatus,
          unread_by_staff: true,
          unread_by_user: false,
          updated_at: new Date().toISOString(),
        })
        .eq('id', ticketId);

      return jsonResponse({ ok: true, message: msg });
    }

    if (action === 'mark_read') {
      if (!authUser) return jsonResponse({ error: 'Authentication required.' }, 401);
      const ticketId = String(body?.ticketId || '');
      if (!ticketId) return jsonResponse({ error: 'ticketId is required.' }, 400);

      await supabase
        .from('support_tickets')
        .update({ unread_by_user: false })
        .eq('id', ticketId)
        .eq('user_id', authUser.id);

      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
  } catch (err: any) {
    return jsonResponse({ error: err?.message || 'Support ticket error.' }, 500);
  }
});
