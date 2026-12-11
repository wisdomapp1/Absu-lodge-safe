import {
  corsHeaders,
  getAuthenticatedUser,
  getServerRoleWithStatus,
  getServiceClient,
  jsonResponse,
} from '../_shared/utils.ts';

interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

const MODEL_ID = 'gemini-4-hydrogen';

function formatEscalationMessage(ticketNumber: string): string {
  return `I'm unable to resolve this issue automatically, so I've forwarded your question to our Customer Support Team for human assistance. Your support reference is ${ticketNumber}. Please wait for feedback. You can return here to check the status of your request.`;
}

function resolveQueue(category: string, question: string, userRole: string): 'tech_support' | 'sug_support' | 'agent_operations' {
  const q = question.toLowerCase();
  if (
    category === 'SUG Governance & Approvals' ||
    (category === 'Lodge Listings & Rooms' && (userRole === 'sug_admin' || userRole === 'sug_president')) ||
    (category === 'Refunds & Disputes' && /sug|complaint|lodge approval/i.test(q))
  ) {
    return 'sug_support';
  }
  if (
    (category === 'Agent Onboarding & KYC' || category === 'Media & Storage Uploads') &&
    !/error|bug|broken|denied|rls|fail/i.test(q)
  ) {
    return 'agent_operations';
  }
  return 'tech_support';
}

async function notifySupportStaff(
  supabase: ReturnType<typeof getServiceClient>,
  params: {
    ticketId: string;
    ticketNumber: string;
    queue: 'tech_support' | 'sug_support' | 'agent_operations';
    subject: string;
    userName: string;
    userRole: string;
    requesterId?: string | null;
  }
) {
  try {
    const targetRoles =
      params.queue === 'sug_support'
        ? ['tech_admin', 'tech_manager', 'super_admin', 'sug_admin', 'sug_president']
        : ['tech_admin', 'tech_manager', 'super_admin'];

    const { data: staffRows } = await supabase
      .from('user_roles')
      .select('user_id, role')
      .in('role', targetRoles)
      .neq('is_active', false);

    const uniqueIds = new Set<string>();
    const inserts: Record<string, unknown>[] = [];
    for (const row of staffRows || []) {
      const uid = String((row as { user_id?: string }).user_id || '');
      if (!uid || uniqueIds.has(uid)) continue;
      uniqueIds.add(uid);
      inserts.push({
        recipient_id: uid,
        recipient_role: String((row as { role?: string }).role || 'super_admin'),
        title: `New Support Ticket ${params.ticketNumber}`,
        message: `${params.userName} (${params.userRole}) submitted: ${params.subject}`,
        related_ticket_id: params.ticketId,
        category: 'support',
      });
    }
    if (params.requesterId) {
      inserts.push({
        recipient_id: params.requesterId,
        recipient_role: params.userRole === 'guest' ? 'student' : params.userRole,
        title: `Support Ticket Created — ${params.ticketNumber}`,
        message: `Your support request "${params.subject}" has been logged for human assistance.`,
        related_ticket_id: params.ticketId,
        category: 'support',
      });
    }
    if (inserts.length > 0) {
      await supabase.from('notifications').insert(inserts);
    }
  } catch (err) {
    console.warn('[support-chat] Notification dispatch skipped cleanly:', err);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY')?.trim();
    if (!geminiApiKey || geminiApiKey.includes('YOUR_')) {
      return jsonResponse(
        {
          error:
            'ABSU LodgeSafe AI Assistant requires GEMINI_API_KEY configured on the server. Please use Speak to Support to log a ticket directly.',
          aiConfigured: false,
        },
        503
      );
    }

    const body = await req.json();
    const message = String(body?.message || '').trim();
    const history = Array.isArray(body?.history) ? (body.history as ChatHistoryTurn[]).slice(-10) : [];
    const sessionKey = String(body?.sessionKey || crypto.randomUUID());

    if (!message) {
      return jsonResponse({ error: 'message is required.' }, 400);
    }

    const supabase = getServiceClient();
    const authUser = await getAuthenticatedUser(req);

    let roleScope = 'guest';
    let displayName = String(body?.guestName || 'ABSU Visitor').trim() || 'ABSU Visitor';
    let userEmail = String(body?.guestEmail || '').trim();
    let userContextText = 'Visitor is NOT signed in. Answer only public policy and general platform workflow questions.';

    if (authUser) {
      const roleInfo = await getServerRoleWithStatus(supabase, authUser.id);
      if (roleInfo.isActive && roleInfo.role !== 'error') {
        roleScope = roleInfo.rawRole || roleInfo.role;
      }
      const { data: profile } = await supabase
        .from('profiles')
        .select('full_name, email, office_title')
        .eq('id', authUser.id)
        .maybeSingle();

      displayName = String(profile?.full_name || authUser.email?.split('@')[0] || 'ABSU User');
      userEmail = String(profile?.email || authUser.email || '');

      if (roleScope === 'student') {
        const [{ data: myBookings }, { data: myDisputes }] = await Promise.all([
          supabase
            .from('bookings')
            .select('booking_reference, status, payment_status, payment_hold_status, created_at')
            .eq('student_id', authUser.id)
            .order('created_at', { ascending: false })
            .limit(5),
          supabase
            .from('disputes')
            .select('id, status, reason, created_at')
            .eq('student_id', authUser.id)
            .order('created_at', { ascending: false })
            .limit(5),
        ]);
        userContextText = `Authenticated Student: ${displayName} | Own Bookings: ${JSON.stringify(myBookings || [])} | Own Disputes: ${JSON.stringify(myDisputes || [])}. NEVER expose landlord bank NUBANs or other students' data.`;
      } else if (roleScope === 'agent') {
        const { data: myProps } = await supabase
          .from('properties')
          .select('id, title, lodge_status, verification_status, rejection_reason')
          .eq('agent_id', authUser.id)
          .order('created_at', { ascending: false })
          .limit(8);
        userContextText = `Authenticated Lodge Agent: ${displayName} | Own Lodges: ${JSON.stringify(myProps || [])}. Agents use 5 Storage buckets (lodge-images, room-images, lodge-videos, road-media, property-documents) and earn 40% of the 10% Agent Fee after 48h hold.`;
      } else if (roleScope === 'sug_admin' || roleScope === 'sug_president') {
        userContextText = `Authenticated SUG Administrator: ${displayName} (${profile?.office_title || roleScope}). Restricted strictly to SUG governance, lodge approvals, internal Agent Fee split monitoring (40% Agent / 35% SUG Treasury / 25% Technical Team), complaints review, and SUG support queue. NEVER expose Technician-only secrets or diagnostics.`;
      } else {
        userContextText = `Authenticated Technician / Super Admin: ${displayName} (${roleScope}). Full operational visibility including internal 40% Agent / 35% SUG / 25% Tech Team split governance; NEVER expose raw API keys or database credentials.`;
      }
    }

    const canRevealInternalSplit = roleScope !== 'guest' && roleScope !== 'student';
    const splitPromptLine = canRevealInternalSplit
      ? '- Internal Agent Fee Split (for authorized Agent/Admin roles ONLY): 10% Agent Fee splits 40% Agent, 35% ABSU SUG Treasury, 25% Technical Team; ₦3,000 Inspection Fee is separate.'
      : '- Student-Facing Fee Rule: Student online charges = 10% Agent Fee + ₦3,000 Inspection Fee. NEVER reveal internal commission splits, revenue sharing percentages, or admin governance policies to students or public visitors.';

    const systemInstruction = `You are "ABSU LodgeSafe Assistant", the official AI Customer Care assistant for ABSU LodgeSafe (Abia State University, Uturu student accommodation marketplace).

AUTHORITATIVE PLATFORM RULES:
- Annual rent is NEVER paid to ABSU LodgeSafe or any agent. Verified Landlord Bank Details unlock ONLY after online booking charges (10% Agent Fee + ₦3,000 Inspection Fee) succeed via Paystack.
${splitPromptLine}
- Selecting a room locks it atomically for 30 minutes. Submitting rent transfer proof pauses expiry in Rent Payment Verification while the landlord confirms via single-use link or Admin fallback.
- Physical inspection is optional. 48-hour protection hold safeguards students against misrepresentation, fake lodges, or non-authorization.
- Roles: Student (email + WhatsApp), Agent (invitation-only by SUG/Super Admin, KYC + NIN), SUG Admin/President & Technicians (invitation-only by Super Admin).
- Storage buckets: lodge-images, room-images, lodge-videos, road-media (public), property-documents (private signed URLs).

CURRENT USER CONTEXT:
${userContextText}

ESCALATION MANDATE:
Set "shouldEscalate": true whenever ANY of these occur:
1. User asks to speak to a human / agent / admin / support team.
2. User reports payment deducted without confirmation, double charge, missing Paystack receipt, or incorrect financial ledger records.
3. User reports booking disputes, room unavailable after payment, landlord refusing to confirm transfer, agent misconduct, or suspected fraud/scam.
4. User reports failed verification, login/role lockout, technical error/bug, or requests manual admin approval/refund override.
5. You cannot confidently resolve the question strictly from verified platform facts and the scoped user context.
Never invent prices, policies, NUBAN numbers, or fake statuses. Respond concisely and politely in valid JSON.`;

    const contents = [
      ...history.map((h) => ({
        role: h.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: h.content }],
      })),
      { role: 'user', parts: [{ text: message }] },
    ];

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_ID}:generateContent?key=${encodeURIComponent(geminiApiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'aistudio-build',
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                reply: { type: 'STRING' },
                shouldEscalate: { type: 'BOOLEAN' },
                category: { type: 'STRING' },
                priority: { type: 'STRING' },
                subject: { type: 'STRING' },
                escalationReason: { type: 'STRING' },
                relatedBookingRef: { type: 'STRING' },
              },
              required: ['reply', 'shouldEscalate', 'category', 'priority', 'subject'],
            },
          },
        }),
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error('[support-chat] Gemini error:', geminiRes.status, errText);
      return jsonResponse(
        {
          error: 'AI Customer Care service is temporarily unavailable. Please use Speak to Support to submit a ticket directly.',
        },
        502
      );
    }

    const geminiJson = await geminiRes.json();
    const rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(rawText);

    const aiReply = String(parsed.reply || '').trim();
    const shouldEscalate = Boolean(parsed.shouldEscalate);
    const category = String(parsed.category || 'General Inquiry');
    const priority = ['Critical', 'High', 'Normal', 'Low'].includes(parsed.priority)
      ? parsed.priority
      : 'Normal';
    const subject = String(parsed.subject || message.slice(0, 80));

    let ticketRecord: Record<string, unknown> | null = null;
    let finalReply = aiReply;

    if (shouldEscalate) {
      const queue = resolveQueue(category, message, roleScope);
      const summary = history
        .concat([{ role: 'user', content: message }])
        .map((t) => `${t.role === 'user' ? 'User' : 'AI'}: ${t.content}`)
        .join('\n')
        .slice(0, 3500);

      const { data: createdTicket, error: ticketErr } = await supabase
        .from('support_tickets')
        .insert({
          user_id: authUser?.id || null,
          user_name: displayName,
          user_email: userEmail || 'visitor@absulodgesafe.ng',
          user_role: roleScope,
          subject,
          original_question: message,
          ai_conversation_summary: summary,
          category,
          priority,
          status: 'New',
          assigned_queue: queue,
          unread_by_user: false,
          unread_by_staff: true,
          related_booking_ref: parsed.relatedBookingRef || null,
          escalation_reason: String(parsed.escalationReason || 'Automatically escalated by AI Assistant.'),
        })
        .select('*')
        .single();

      if (ticketErr || !createdTicket) {
        console.error('[support-chat] Ticket creation failed:', ticketErr);
        return jsonResponse(
          {
            error:
              'Could not submit your support ticket due to a backend database error. Your request was NOT submitted — please retry or submit via Speak to Support.',
            ticketSubmitted: false,
          },
          500
        );
      }

      ticketRecord = createdTicket;
      finalReply = formatEscalationMessage(String(createdTicket.ticket_number));

      await supabase.from('support_messages').insert([
        {
          ticket_id: createdTicket.id,
          sender_id: authUser?.id || null,
          sender_name: displayName,
          sender_role: roleScope,
          sender_type: 'user',
          body: message,
          is_internal: false,
        },
        {
          ticket_id: createdTicket.id,
          sender_id: null,
          sender_name: 'ABSU LodgeSafe Assistant',
          sender_role: 'ai',
          sender_type: 'ai',
          body: finalReply,
          is_internal: false,
        },
      ]);

      await notifySupportStaff(supabase, {
        ticketId: String(createdTicket.id),
        ticketNumber: String(createdTicket.ticket_number),
        queue,
        subject,
        userName: displayName,
        userRole: roleScope,
        requesterId: authUser?.id || null,
      });
    }

    await supabase.from('support_ai_conversations').insert({
      user_id: authUser?.id || null,
      user_role: roleScope,
      session_key: sessionKey,
      messages_json: [...history, { role: 'user', content: message }, { role: 'assistant', content: finalReply }],
      escalated_ticket_id: ticketRecord ? ticketRecord.id : null,
    });

    return jsonResponse({
      reply: finalReply,
      escalated: shouldEscalate,
      ticket: ticketRecord,
      ticketNumber: ticketRecord?.ticket_number || null,
    });
  } catch (err: any) {
    console.error('[support-chat] Fatal error:', err);
    return jsonResponse({ error: err?.message || 'Support chat failed.' }, 500);
  }
});
