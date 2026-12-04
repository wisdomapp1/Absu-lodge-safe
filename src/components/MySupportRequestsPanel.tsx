import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Headphones,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import {
  filterVisibleTicketMessages,
  formatTicketEscalationMessage,
  SUPPORT_CATEGORIES,
} from '../domain/support';
import type { SupportCategory, SupportTicket } from '../domain/types';

interface MySupportRequestsPanelProps {
  title?: string;
  subtitle?: string;
}

export function MySupportRequestsPanel({
  title = 'My Support Requests',
  subtitle = 'Track your escalated Customer Care requests, read staff replies, or submit a new support ticket.',
}: MySupportRequestsPanelProps) {
  const {
    currentUser,
    bookings,
    supportTickets,
    supportMessagesByTicket,
    isLoadingSupportTickets,
    setSupportWidgetOpen,
    refreshSupportTickets,
    createHumanSupportTicket,
    replyToSupportTicket,
    markSupportTicketRead,
  } = useMarketplace();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const [newFormOpen, setNewFormOpen] = useState(false);
  const [category, setCategory] = useState<SupportCategory>('General Inquiry');
  const [subject, setSubject] = useState('');
  const [question, setQuestion] = useState('');
  const [relatedBookingRef, setRelatedBookingRef] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submittingNew, setSubmittingNew] = useState(false);
  const [createdBanner, setCreatedBanner] = useState<string | null>(null);

  useEffect(() => {
    if (currentUser) {
      void refreshSupportTickets();
    }
  }, [currentUser?.uid]);

  const myTickets = useMemo(() => {
    if (!currentUser) return [];
    const q = searchQuery.trim().toLowerCase();
    return supportTickets.filter((t) => {
      if (t.userId !== currentUser.uid) return false;
      if (statusFilter === 'open' && (t.status === 'Resolved' || t.status === 'Closed')) {
        return false;
      }
      if (statusFilter === 'resolved' && t.status !== 'Resolved' && t.status !== 'Closed') {
        return false;
      }
      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.originalQuestion.toLowerCase().includes(q)
      );
    });
  }, [supportTickets, currentUser, searchQuery, statusFilter]);

  const activeTicket: SupportTicket | null = useMemo(() => {
    if (selectedTicketId) {
      const found = myTickets.find((t) => t.ticketId === selectedTicketId);
      if (found) return found;
    }
    return myTickets[0] || null;
  }, [myTickets, selectedTicketId]);

  const visibleMessages = useMemo(() => {
    if (!activeTicket || !currentUser) return [];
    const raw = supportMessagesByTicket[activeTicket.ticketId] || [];
    return filterVisibleTicketMessages(raw, activeTicket, currentUser.role, currentUser.uid);
  }, [activeTicket, supportMessagesByTicket, currentUser]);

  const studentBookings = useMemo(() => {
    if (!currentUser || currentUser.role !== 'student') return [];
    return bookings.filter((b) => b.studentUid === currentUser.uid);
  }, [bookings, currentUser]);

  const handleSelectTicket = (ticket: SupportTicket) => {
    setSelectedTicketId(ticket.ticketId);
    if (ticket.unreadByUser) {
      void markSupportTicketRead(ticket.ticketId);
    }
  };

  const handleSubmitNewTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCreatedBanner(null);

    if (!subject.trim() || !question.trim()) {
      setFormError('Please provide both a subject and detailed description.');
      return;
    }

    setSubmittingNew(true);
    const res = await createHumanSupportTicket({
      subject: subject.trim(),
      question: question.trim(),
      category,
      relatedBookingRef: relatedBookingRef || undefined,
    });
    setSubmittingNew(false);

    if (!res.ok || !res.ticket) {
      setFormError(res.error || 'Could not submit your support request.');
      return;
    }

    setCreatedBanner(
      res.confirmationMessage || formatTicketEscalationMessage(res.ticket.ticketNumber)
    );
    setSelectedTicketId(res.ticket.ticketId);
    setNewFormOpen(false);
    setSubject('');
    setQuestion('');
    setRelatedBookingRef('');
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyText.trim() || sendingReply) return;
    setSendingReply(true);
    const res = await replyToSupportTicket({
      ticketId: activeTicket.ticketId,
      message: replyText.trim(),
    });
    setSendingReply(false);
    if (res.ok) {
      setReplyText('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-display font-bold text-[#111827]">{title}</h2>
          <p className="text-xs text-slate-600 mt-1">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void refreshSupportTickets()}
            disabled={isLoadingSupportTickets}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingSupportTickets ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setSupportWidgetOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#15803D] bg-emerald-50 border border-emerald-200 rounded-xl hover:bg-emerald-100 whitespace-nowrap"
          >
            <Headphones className="w-3.5 h-3.5" />
            <span>Ask AI Assistant</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setNewFormOpen((v) => !v);
              setFormError(null);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl whitespace-nowrap"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>{newFormOpen ? 'Close New Ticket' : 'New Support Request'}</span>
          </button>
        </div>
      </div>

      {createdBanner && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-start gap-2.5 text-xs text-emerald-950">
          <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
          <p className="leading-relaxed">{createdBanner}</p>
        </div>
      )}

      {/* New Support Request Form */}
      {newFormOpen && (
        <form
          onSubmit={handleSubmitNewTicket}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
        >
          <div>
            <h3 className="text-base font-display font-bold text-[#111827]">
              Submit Request to Human Customer Support
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Our Technician or SUG Support Team will respond directly inside this thread.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="dash-support-category"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Category
              </label>
              <select
                id="dash-support-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as SupportCategory)}
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white"
              >
                {SUPPORT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {studentBookings.length > 0 && (
              <div>
                <label
                  htmlFor="dash-support-booking"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Related Booking (Optional)
                </label>
                <select
                  id="dash-support-booking"
                  value={relatedBookingRef}
                  onChange={(e) => setRelatedBookingRef(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-200 rounded-xl bg-white"
                >
                  <option value="">None</option>
                  {studentBookings.map((b) => (
                    <option key={b.bookingId} value={b.bookingReference}>
                      {b.bookingReference} — {b.propertyTitle}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="dash-support-subject"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Subject <span className="text-rose-600">*</span>
            </label>
            <input
              id="dash-support-subject"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g., Need help verifying my booking payment reference"
              className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
            />
          </div>

          <div>
            <label
              htmlFor="dash-support-question"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Detailed Question <span className="text-rose-600">*</span>
            </label>
            <textarea
              id="dash-support-question"
              required
              rows={4}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Provide full details so our Customer Support Team can help quickly..."
              className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl"
            />
          </div>

          {formError && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setNewFormOpen(false)}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingNew}
              className="px-5 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl disabled:opacity-60"
            >
              {submittingNew ? 'Submitting...' : 'Submit Support Request'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Status Filter + Split Ticket List / Thread */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ticket reference or subject..."
              aria-label="Search my support requests"
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl self-start sm:self-auto">
            {(['all', 'open', 'resolved'] as const).map((tabId) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setStatusFilter(tabId)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  statusFilter === tabId
                    ? 'bg-white text-[#111827] shadow-sm'
                    : 'text-slate-600 hover:text-[#111827]'
                }`}
              >
                {tabId === 'all' ? 'All' : tabId === 'open' ? 'Open' : 'Resolved / Closed'}
              </button>
            ))}
          </div>
        </div>

        {myTickets.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-[#111827]">No Support Requests Found</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Start a conversation with ABSU LodgeSafe Assistant or submit a human support request whenever you need assistance.
            </p>
            <button
              type="button"
              onClick={() => setNewFormOpen(true)}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
            >
              Submit New Support Request
            </button>
          </div>
        ) : (
          <div className="grid lg:grid-cols-12 min-h-[420px]">
            {/* Left Column: Ticket List */}
            <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {myTickets.map((t) => {
                const isSelected = activeTicket?.ticketId === t.ticketId;
                return (
                  <button
                    key={t.ticketId}
                    type="button"
                    onClick={() => handleSelectTicket(t)}
                    className={`w-full text-left p-4 space-y-1.5 transition-colors ${
                      isSelected
                        ? 'bg-emerald-50/70'
                        : t.unreadByUser
                        ? 'bg-emerald-50/30 hover:bg-slate-50'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-[#15803D] tabular-nums">
                        {t.ticketNumber}
                      </span>
                      <span className="font-semibold text-slate-700">{t.status}</span>
                    </div>
                    <p className="text-sm font-semibold text-[#111827] truncate">{t.subject}</p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                      <span>{t.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>Priority: {t.priority}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t.updatedAt.slice(0, 10)}</span>
                      {t.unreadByUser && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-bold text-[#15803D]">Unread reply</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Column: Active Thread */}
            <div className="lg:col-span-7 flex flex-col justify-between p-5 bg-white">
              {activeTicket ? (
                <>
                  <div className="space-y-4">
                    <div className="pb-3 border-b border-slate-100 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-mono font-bold text-[#15803D] tabular-nums">
                          {activeTicket.ticketNumber}
                        </span>
                        <span className="text-xs font-semibold text-slate-700">
                          Status: {activeTicket.status}
                        </span>
                      </div>
                      <h3 className="text-base font-display font-bold text-[#111827]">
                        {activeTicket.subject}
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                        <span>{activeTicket.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>Priority: {activeTicket.priority}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Queue:{' '}
                          {activeTicket.assignedQueue === 'sug_support'
                            ? 'SUG Support'
                            : activeTicket.assignedQueue === 'agent_operations'
                            ? 'Agent Operations'
                            : 'Technician Support'}
                        </span>
                        {activeTicket.relatedBookingRef && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[#111827]">
                              Booking {activeTicket.relatedBookingRef}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="space-y-3 max-h-[320px] overflow-y-auto pr-1">
                      {visibleMessages.map((msg) => (
                        <div
                          key={msg.messageId}
                          className={`rounded-xl p-3.5 border text-xs space-y-1.5 ${
                            msg.senderType === 'user'
                              ? 'bg-emerald-50/50 border-emerald-200'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                            <span className="font-semibold text-[#111827]">
                              {msg.senderType === 'user'
                                ? `${msg.senderName} (You)`
                                : msg.senderType === 'ai'
                                ? 'ABSU LodgeSafe Assistant'
                                : `${msg.senderName} (${msg.senderType === 'sug_admin' ? 'SUG Support Team' : 'Customer Support Team'})`}
                            </span>
                            <span className="font-mono tabular-nums">
                              {msg.createdAt.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                          <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                            {msg.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {activeTicket.status !== 'Closed' && (
                    <form
                      onSubmit={handleSendReply}
                      className="pt-4 mt-4 border-t border-slate-100 space-y-2.5"
                    >
                      <label
                        htmlFor="my-ticket-reply-input"
                        className="block text-xs font-medium text-slate-700"
                      >
                        Send Follow-Up Reply
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <textarea
                          id="my-ticket-reply-input"
                          rows={2}
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="Add more details or respond to Customer Support..."
                          className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-xl"
                        />
                        <button
                          type="submit"
                          disabled={sendingReply || !replyText.trim()}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl disabled:opacity-50 self-end sm:self-stretch shrink-0"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{sendingReply ? 'Sending...' : 'Reply'}</span>
                        </button>
                      </div>
                    </form>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-500 my-auto text-center">
                  Select a ticket from the list to view conversation updates.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
