import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Headphones,
  Loader2,
  MessageCircle,
  MessageSquare,
  Plus,
  Send,
  TicketCheck,
  X,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import { getDashboardPageForRole } from '../domain/navigation';
import {
  countUnreadSupportForViewer,
  filterVisibleTicketMessages,
  getRoleDisplayLabel,
  getStarterPromptsForRole,
  SUPPORT_CATEGORIES,
  SUPPORT_WELCOME_MESSAGE,
} from '../domain/support';
import type { SupportCategory, SupportChatTurn } from '../domain/types';

type WidgetTab = 'chat' | 'human' | 'requests';

function createInitialTurns(): SupportChatTurn[] {
  return [
    {
      id: `turn_welcome_${Date.now()}`,
      role: 'assistant',
      content: SUPPORT_WELCOME_MESSAGE,
      createdAt: new Date().toISOString(),
    },
  ];
}

export function SupportChatWidget() {
  const {
    currentUser,
    bookings,
    supportTickets,
    supportMessagesByTicket,
    supportWidgetOpen,
    setSupportWidgetOpen,
    setAuthModalOpen,
    navigateToDashboardSection,
    sendSupportChatMessage,
    createHumanSupportTicket,
    replyToSupportTicket,
    markSupportTicketRead,
    refreshSupportTickets,
  } = useMarketplace();

  const [widgetTab, setWidgetTab] = useState<WidgetTab>('chat');
  const [sessionKey, setSessionKey] = useState(() => `sess_${Date.now()}`);
  const [turns, setTurns] = useState<SupportChatTurn[]>(() => createInitialTurns());
  const [chatInput, setChatInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [failedPromptDraft, setFailedPromptDraft] = useState('');

  // Human escalation form state
  const [category, setCategory] = useState<SupportCategory>('General Inquiry');
  const [subject, setSubject] = useState('');
  const [question, setQuestion] = useState('');
  const [bookingRef, setBookingRef] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [humanError, setHumanError] = useState<string | null>(null);
  const [humanSubmitting, setHumanSubmitting] = useState(false);
  const [submittedConfirmation, setSubmittedConfirmation] = useState<{
    ticketNumber: string;
    message: string;
  } | null>(null);

  // Quick ticket inspector in widget
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [quickReplyText, setQuickReplyText] = useState('');
  const [sendingQuickReply, setSendingQuickReply] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const roleLabel = useMemo(
    () => getRoleDisplayLabel(currentUser?.role || 'guest'),
    [currentUser?.role]
  );

  const starterPrompts = useMemo(
    () => getStarterPromptsForRole(currentUser?.role || 'guest'),
    [currentUser?.role]
  );

  const myTickets = useMemo(() => {
    if (!currentUser) return [];
    return supportTickets.filter((t) => t.userId === currentUser.uid);
  }, [supportTickets, currentUser]);

  const unreadSupportCount = useMemo(
    () => countUnreadSupportForViewer(supportTickets, currentUser?.role || 'guest', currentUser?.uid),
    [supportTickets, currentUser]
  );

  const myStudentBookings = useMemo(() => {
    if (!currentUser || currentUser.role !== 'student') return [];
    return bookings.filter((b) => b.studentUid === currentUser.uid);
  }, [bookings, currentUser]);

  const selectedTicket = useMemo(
    () => myTickets.find((t) => t.ticketId === selectedTicketId) || null,
    [myTickets, selectedTicketId]
  );

  const selectedTicketMessages = useMemo(() => {
    if (!selectedTicket) return [];
    const raw = supportMessagesByTicket[selectedTicket.ticketId] || [];
    return filterVisibleTicketMessages(
      raw,
      selectedTicket,
      currentUser?.role || 'guest',
      currentUser?.uid
    );
  }, [selectedTicket, supportMessagesByTicket, currentUser]);

  useEffect(() => {
    if (supportWidgetOpen && widgetTab === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [turns, isSending, supportWidgetOpen, widgetTab]);

  useEffect(() => {
    if (supportWidgetOpen && currentUser) {
      void refreshSupportTickets();
    }
  }, [supportWidgetOpen, currentUser?.uid]);

  const resetConversation = () => {
    setSessionKey(`sess_${Date.now()}`);
    setTurns(createInitialTurns());
    setChatError(null);
    setFailedPromptDraft('');
    setSubmittedConfirmation(null);
  };

  const buildAiTranscript = (extraQuestion?: string): string => {
    const items = turns
      .filter((t, idx) => idx > 0 || t.role === 'user')
      .map((t) => `${t.role === 'user' ? 'User' : 'AI Assistant'}: ${t.content}`);
    if (extraQuestion && !turns.some((t) => t.content === extraQuestion)) {
      items.push(`User: ${extraQuestion}`);
    }
    return items.join('\n').slice(0, 3500);
  };

  const handleSendChat = async (promptText?: string) => {
    const text = (promptText ?? chatInput).trim();
    if (!text || isSending) return;

    const userTurn: SupportChatTurn = {
      id: `turn_u_${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = turns.slice(-8).map((t) => ({ role: t.role, content: t.content }));

    setTurns((prev) => [...prev, userTurn]);
    if (!promptText) setChatInput('');
    setChatError(null);
    setFailedPromptDraft('');
    setIsSending(true);

    const res = await sendSupportChatMessage({
      message: text,
      history: nextHistory,
      sessionKey,
      guestName: guestName.trim() || undefined,
      guestEmail: guestEmail.trim() || undefined,
    });

    setIsSending(false);

    if (!res.ok || !res.reply) {
      setFailedPromptDraft(text);
      setChatError(
        res.error ||
          'ABSU LodgeSafe AI Assistant could not process your request right now. You can escalate directly via Speak to Support.'
      );
      return;
    }

    const assistantTurn: SupportChatTurn = {
      id: `turn_a_${Date.now()}`,
      role: 'assistant',
      content: res.reply,
      escalated: Boolean(res.escalated),
      ticketNumber: res.ticketNumber,
      ticketId: res.ticket?.ticketId,
      createdAt: new Date().toISOString(),
    };
    setTurns((prev) => [...prev, assistantTurn]);
  };

  const handleOpenHumanSupportFromChat = (prefillQuestion?: string) => {
    const latestUserQuestion =
      prefillQuestion ||
      failedPromptDraft ||
      [...turns].reverse().find((t) => t.role === 'user')?.content ||
      '';
    if (latestUserQuestion && !question.trim()) {
      setQuestion(latestUserQuestion);
      setSubject(latestUserQuestion.slice(0, 80));
    }
    setSubmittedConfirmation(null);
    setHumanError(null);
    setWidgetTab('human');
  };

  const handleCreateHumanTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setHumanError(null);
    setSubmittedConfirmation(null);

    const trimmedSubject = subject.trim() || question.trim().slice(0, 75);
    const trimmedQuestion = question.trim();
    if (!trimmedSubject || !trimmedQuestion) {
      setHumanError('Please describe your question or issue before submitting.');
      return;
    }
    if (!currentUser && !guestEmail.trim()) {
      setHumanError('Please enter your contact email so our Support Team can follow up with you.');
      return;
    }

    setHumanSubmitting(true);
    const res = await createHumanSupportTicket({
      subject: trimmedSubject,
      question: trimmedQuestion,
      category,
      aiConversationSummary: buildAiTranscript(trimmedQuestion),
      relatedBookingRef: bookingRef.trim() || undefined,
      guestName: guestName.trim() || undefined,
      guestEmail: guestEmail.trim() || undefined,
    });
    setHumanSubmitting(false);

    if (!res.ok || !res.ticket || !res.confirmationMessage) {
      setHumanError(
        res.error ||
          'Unable to submit your support request right now. Please try again shortly.'
      );
      return;
    }

    const createdTicket = res.ticket;
    const confirmMessage = res.confirmationMessage;

    setSubmittedConfirmation({
      ticketNumber: createdTicket.ticketNumber,
      message: confirmMessage,
    });
    setTurns((prev) => [
      ...prev,
      {
        id: `turn_esc_${Date.now()}`,
        role: 'assistant',
        content: confirmMessage,
        escalated: true,
        ticketNumber: createdTicket.ticketNumber,
        ticketId: createdTicket.ticketId,
        createdAt: new Date().toISOString(),
      },
    ]);
    setSubject('');
    setQuestion('');
    setBookingRef('');
  };

  const handleSendQuickReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !quickReplyText.trim() || sendingQuickReply) return;
    setSendingQuickReply(true);
    const res = await replyToSupportTicket({
      ticketId: selectedTicket.ticketId,
      message: quickReplyText.trim(),
    });
    setSendingQuickReply(false);
    if (res.ok) {
      setQuickReplyText('');
    }
  };

  const handleJumpToDashboardSupport = () => {
    setSupportWidgetOpen(false);
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    const page = getDashboardPageForRole(currentUser.role);
    const section = page === 'tech-dashboard' ? 'support_inbox' : 'support';
    navigateToDashboardSection(page, section);
  };

  return (
    <>
      {!supportWidgetOpen && (
        <button
          type="button"
          onClick={() => setSupportWidgetOpen(true)}
          aria-label="Open ABSU LodgeSafe Assistant"
          className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-2.5 px-4 py-3 min-h-[48px] rounded-2xl bg-[#111827] hover:bg-[#1E293B] text-white text-xs font-semibold shadow-xl border border-slate-700 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A]"
        >
          <Headphones className="w-4 h-4 text-[#16A34A] shrink-0" />
          <span className="hidden sm:inline">ABSU LodgeSafe Assistant</span>
          <span className="sm:hidden">Support AI</span>
          {unreadSupportCount > 0 && (
            <span className="px-2 py-0.5 text-[11px] font-bold bg-[#16A34A] text-white rounded-md tabular-nums">
              {unreadSupportCount}
            </span>
          )}
        </button>
      )}

      {supportWidgetOpen && (
        <section
          role="dialog"
          aria-modal="false"
          aria-label="ABSU LodgeSafe Assistant"
          className="fixed bottom-3 right-3 sm:bottom-5 sm:right-5 z-50 w-[calc(100vw-1.5rem)] sm:w-[410px] h-[min(640px,82vh)] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="bg-[#111827] text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <h2 className="text-sm font-display font-bold truncate">
                ABSU LodgeSafe Assistant
              </h2>
              <p className="text-[11px] text-slate-300 truncate">
                {roleLabel} · Customer Care &amp; Support
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={resetConversation}
                title="Start New Conversation"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Chat</span>
              </button>
              <button
                type="button"
                aria-label="Close Customer Care Assistant"
                onClick={() => setSupportWidgetOpen(false)}
                className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Segmented Tabs */}
          <div className="px-3 pt-2.5 pb-2 border-b border-slate-200 bg-slate-50 flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setWidgetTab('chat')}
              className={`flex-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                widgetTab === 'chat'
                  ? 'bg-white text-[#111827] shadow-sm border border-slate-200'
                  : 'text-slate-600 hover:text-[#111827]'
              }`}
            >
              AI Chat
            </button>
            <button
              type="button"
              onClick={() => handleOpenHumanSupportFromChat()}
              className={`flex-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                widgetTab === 'human'
                  ? 'bg-white text-[#111827] shadow-sm border border-slate-200'
                  : 'text-slate-600 hover:text-[#111827]'
              }`}
            >
              Speak to Support
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedTicketId(null);
                setWidgetTab('requests');
              }}
              className={`flex-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1 ${
                widgetTab === 'requests'
                  ? 'bg-white text-[#111827] shadow-sm border border-slate-200'
                  : 'text-slate-600 hover:text-[#111827]'
              }`}
            >
              <span>My Tickets</span>
              {unreadSupportCount > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#16A34A] text-white rounded tabular-nums">
                  {unreadSupportCount}
                </span>
              )}
            </button>
          </div>

          {/* TAB 1: AI CHAT */}
          {widgetTab === 'chat' && (
            <>
              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white">
                {turns.map((turn) => (
                  <div
                    key={turn.id}
                    className={`flex flex-col ${
                      turn.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                        turn.role === 'user'
                          ? 'bg-[#16A34A] text-white font-medium'
                          : 'bg-slate-50 border border-slate-200 text-[#111827]'
                      }`}
                    >
                      {turn.content}
                    </div>
                    {turn.escalated && turn.ticketNumber && (
                      <div className="mt-1.5 max-w-[88%] bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono font-bold text-[#15803D] tabular-nums">
                          Ref: {turn.ticketNumber}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (currentUser && turn.ticketId) {
                              setSelectedTicketId(turn.ticketId);
                              setWidgetTab('requests');
                            } else {
                              handleJumpToDashboardSupport();
                            }
                          }}
                          className="font-semibold text-[#15803D] hover:underline whitespace-nowrap"
                        >
                          Track Ticket
                        </button>
                      </div>
                    )}
                  </div>
                ))}

                {turns.length === 1 && !isSending && (
                  <div className="pt-1 space-y-2">
                    <p className="text-[11px] font-semibold text-slate-500">
                      Suggested questions for {roleLabel}:
                    </p>
                    <div className="flex flex-col gap-1.5">
                      {starterPrompts.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void handleSendChat(prompt)}
                          className="text-left text-xs px-3 py-2 rounded-xl border border-slate-200 bg-white hover:border-[#16A34A] hover:bg-emerald-50/40 text-slate-700 transition-colors"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {isSending && (
                  <div className="flex items-start">
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-xs text-slate-600 inline-flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#16A34A]" />
                      <span>Reviewing verified ABSU LodgeSafe policy...</span>
                    </div>
                  </div>
                )}

                {chatError && (
                  <div
                    role="alert"
                    className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-950 space-y-2"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>{chatError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenHumanSupportFromChat(failedPromptDraft)}
                      className="w-full py-2 px-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold rounded-lg transition-colors"
                    >
                      Forward to Human Support Team
                    </button>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              <div className="p-3 border-t border-slate-200 bg-slate-50 space-y-2 shrink-0">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSendChat();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask about bookings, payments, lodges..."
                    aria-label="Ask ABSU LodgeSafe Assistant"
                    className="flex-1 min-w-0 px-3 py-2.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#16A34A]"
                  />
                  <button
                    type="submit"
                    disabled={isSending || !chatInput.trim()}
                    aria-label="Send message"
                    className="p-2.5 min-w-[40px] min-h-[40px] rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white disabled:opacity-50 transition-colors flex items-center justify-center shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <button
                    type="button"
                    onClick={() => handleOpenHumanSupportFromChat()}
                    className="font-semibold text-[#15803D] hover:underline"
                  >
                    Need human help? Speak to Support
                  </button>
                  <a
                    href="https://wa.me/2348091120045?text=Hello%20ABSU%20LodgeSafe%20Support%2C%20I%20need%20help%20with%20a%20direct%20lodge%20booking%20in%20Uturu."
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:text-[#111827]"
                  >
                    <MessageCircle className="w-3 h-3 text-[#16A34A]" />
                    <span>WhatsApp Desk</span>
                  </a>
                </div>
              </div>
            </>
          )}

          {/* TAB 2: SPEAK TO SUPPORT (HUMAN ESCALATION FORM) */}
          {widgetTab === 'human' && (
            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-white">
              {submittedConfirmation ? (
                <div className="space-y-4 py-2">
                  <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center gap-2 text-[#15803D] font-bold text-xs">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span className="font-mono tabular-nums">
                        Support Reference: {submittedConfirmation.ticketNumber}
                      </span>
                    </div>
                    <p className="text-xs text-slate-800 leading-relaxed">
                      {submittedConfirmation.message}
                    </p>
                  </div>

                  <div className="flex flex-col gap-2">
                    {currentUser ? (
                      <button
                        type="button"
                        onClick={() => setWidgetTab('requests')}
                        className="w-full py-2.5 px-4 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold rounded-xl"
                      >
                        View My Support Requests
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSupportWidgetOpen(false);
                          setAuthModalOpen(true);
                        }}
                        className="w-full py-2.5 px-4 bg-[#111827] text-white text-xs font-semibold rounded-xl"
                      >
                        Sign In to Track Ticket Replies
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSubmittedConfirmation(null);
                        setWidgetTab('chat');
                      }}
                      className="w-full py-2 px-4 border border-slate-200 text-xs font-semibold text-slate-700 rounded-xl hover:bg-slate-50"
                    >
                      Back to AI Assistant
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreateHumanTicket} className="space-y-3">
                  <div>
                    <h3 className="text-sm font-display font-bold text-[#111827]">
                      Escalate to Customer Support Team
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Submit a verified support ticket for Technician, SUG, or Agent Operations follow-up.
                    </p>
                  </div>

                  {!currentUser && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor="widget-guest-name"
                          className="block text-[11px] font-medium text-slate-700 mb-1"
                        >
                          Your Name
                        </label>
                        <input
                          id="widget-guest-name"
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          placeholder="Full name"
                          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="widget-guest-email"
                          className="block text-[11px] font-medium text-slate-700 mb-1"
                        >
                          Email <span className="text-rose-600">*</span>
                        </label>
                        <input
                          id="widget-guest-email"
                          type="email"
                          required
                          value={guestEmail}
                          onChange={(e) => setGuestEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="widget-support-category"
                      className="block text-[11px] font-medium text-slate-700 mb-1"
                    >
                      Category
                    </label>
                    <select
                      id="widget-support-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as SupportCategory)}
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                    >
                      {SUPPORT_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="widget-support-subject"
                      className="block text-[11px] font-medium text-slate-700 mb-1"
                    >
                      Subject <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="widget-support-subject"
                      required
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Brief summary of your issue"
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                    />
                  </div>

                  {myStudentBookings.length > 0 && (
                    <div>
                      <label
                        htmlFor="widget-support-booking"
                        className="block text-[11px] font-medium text-slate-700 mb-1"
                      >
                        Related Booking (Optional)
                      </label>
                      <select
                        id="widget-support-booking"
                        value={bookingRef}
                        onChange={(e) => setBookingRef(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white font-mono"
                      >
                        <option value="">None</option>
                        {myStudentBookings.map((b) => (
                          <option key={b.bookingId} value={b.bookingReference}>
                            {b.bookingReference} · {b.propertyTitle}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="widget-support-question"
                      className="block text-[11px] font-medium text-slate-700 mb-1"
                    >
                      Details <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      id="widget-support-question"
                      required
                      rows={4}
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="Explain what happened, payment reference if any, or lodge name..."
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                    />
                  </div>

                  {humanError && (
                    <div
                      role="alert"
                      className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 text-xs text-rose-800 flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{humanError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={humanSubmitting}
                    className="w-full py-2.5 px-4 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold rounded-xl disabled:opacity-60 transition-colors"
                  >
                    {humanSubmitting ? 'Submitting Support Request...' : 'Submit to Human Support'}
                  </button>

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                    <span>Urgent move-in help?</span>
                    <a
                      href="https://wa.me/2348091120045?text=Hello%20ABSU%20LodgeSafe%20Support%2C%20I%20need%20urgent%20assistance."
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#15803D] hover:underline"
                    >
                      <span>Chat on Official WhatsApp</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 3: MY SUPPORT REQUESTS */}
          {widgetTab === 'requests' && (
            <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white">
              {!currentUser ? (
                <div className="py-6 text-center space-y-3">
                  <TicketCheck className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Sign in to view ticket history, track staff updates, and send follow-up replies.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSupportWidgetOpen(false);
                      setAuthModalOpen(true);
                    }}
                    className="px-4 py-2.5 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold rounded-xl"
                  >
                    Sign In
                  </button>
                </div>
              ) : selectedTicket ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                    <button
                      type="button"
                      onClick={() => setSelectedTicketId(null)}
                      className="text-xs font-semibold text-[#15803D] hover:underline"
                    >
                      All Tickets
                    </button>
                    <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {selectedTicket.ticketNumber} · {selectedTicket.status}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-xs font-bold text-[#111827]">{selectedTicket.subject}</h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {selectedTicket.category} · {selectedTicket.priority}
                    </p>
                  </div>

                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {selectedTicketMessages.map((m) => (
                      <div
                        key={m.messageId}
                        className={`rounded-xl p-2.5 text-xs border ${
                          m.senderType === 'user'
                            ? 'bg-emerald-50/70 border-emerald-200'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 mb-1">
                          <span className="font-semibold text-[#111827]">{m.senderName}</span>
                          <span className="font-mono tabular-nums">
                            {m.createdAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                        <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">{m.body}</p>
                      </div>
                    ))}
                  </div>

                  {selectedTicket.status !== 'Closed' && (
                    <form onSubmit={handleSendQuickReply} className="space-y-2 pt-2 border-t border-slate-100">
                      <textarea
                        rows={2}
                        value={quickReplyText}
                        onChange={(e) => setQuickReplyText(e.target.value)}
                        placeholder="Add a follow-up reply..."
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
                      />
                      <button
                        type="submit"
                        disabled={sendingQuickReply || !quickReplyText.trim()}
                        className="w-full py-2 bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold rounded-xl disabled:opacity-50"
                      >
                        {sendingQuickReply ? 'Sending...' : 'Send Reply'}
                      </button>
                    </form>
                  )}
                </div>
              ) : myTickets.length === 0 ? (
                <div className="py-6 text-center space-y-3">
                  <MessageSquare className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="text-xs text-slate-600">
                    You have not submitted any human support requests yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleOpenHumanSupportFromChat()}
                    className="px-4 py-2 bg-[#16A34A] text-white text-xs font-semibold rounded-xl"
                  >
                    Speak to Support
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {myTickets.map((t) => (
                    <button
                      key={t.ticketId}
                      type="button"
                      onClick={() => {
                        setSelectedTicketId(t.ticketId);
                        if (t.unreadByUser) {
                          void markSupportTicketRead(t.ticketId);
                        }
                      }}
                      className={`w-full text-left border rounded-xl p-3 space-y-1 transition-colors ${
                        t.unreadByUser
                          ? 'border-emerald-300 bg-emerald-50/40'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                        <span className="font-bold text-[#15803D]">{t.ticketNumber}</span>
                        <span className="text-slate-600">{t.status}</span>
                      </div>
                      <p className="text-xs font-semibold text-[#111827] truncate">{t.subject}</p>
                      <p className="text-[11px] text-slate-500">
                        {t.category} · Updated {t.updatedAt.slice(0, 10)}
                        {t.unreadByUser ? ' · Unread reply' : ''}
                      </p>
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={handleJumpToDashboardSupport}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold text-[#15803D] bg-emerald-50 border border-emerald-200 rounded-xl hover:bg-emerald-100 mt-2"
                  >
                    <span>Open Full Support Workspace</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
