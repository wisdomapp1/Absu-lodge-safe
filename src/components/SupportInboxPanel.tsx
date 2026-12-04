import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  UserCheck,
} from 'lucide-react';
import { useMarketplace } from '../context/MarketplaceContext';
import {
  canViewerManageTicket,
  filterVisibleTicketMessages,
  getRoleDisplayLabel,
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  SUPPORT_QUEUES,
  SUPPORT_STATUSES,
} from '../domain/support';
import type {
  SupportPriority,
  SupportQueue,
  SupportStatus,
  SupportTicket,
} from '../domain/types';

interface SupportInboxPanelProps {
  mode: 'tech_central' | 'sug_queue';
}

export function SupportInboxPanel({ mode }: SupportInboxPanelProps) {
  const {
    currentUser,
    supportTickets,
    supportMessagesByTicket,
    isLoadingSupportTickets,
    refreshSupportTickets,
    replyToSupportTicket,
    manageSupportTicketAsStaff,
    showToast,
  } = useMarketplace();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SupportStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | SupportPriority>('all');
  const [queueFilter, setQueueFilter] = useState<'all' | SupportQueue>(
    mode === 'sug_queue' ? 'sug_support' : 'all'
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [showAiSummary, setShowAiSummary] = useState(false);
  const [replyMode, setReplyMode] = useState<'public' | 'internal'>('public');
  const [replyBody, setReplyBody] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (currentUser) {
      void refreshSupportTickets();
    }
  }, [currentUser?.uid, mode]);

  const queueScopedTickets = useMemo(() => {
    if (!currentUser) return [];
    return supportTickets.filter((t) => {
      if (!canViewerManageTicket(t, currentUser.role)) return false;
      if (mode === 'sug_queue' && t.assignedQueue !== 'sug_support') return false;
      return true;
    });
  }, [supportTickets, currentUser, mode]);

  const metrics = useMemo(() => {
    const unreadOrNew = queueScopedTickets.filter(
      (t) => t.status === 'New' || t.unreadByStaff
    ).length;
    const urgent = queueScopedTickets.filter(
      (t) =>
        (t.priority === 'Critical' || t.priority === 'High') &&
        t.status !== 'Resolved' &&
        t.status !== 'Closed'
    ).length;
    const active = queueScopedTickets.filter(
      (t) => t.status === 'In Progress' || t.status === 'Awaiting User'
    ).length;
    const resolved = queueScopedTickets.filter(
      (t) => t.status === 'Resolved' || t.status === 'Closed'
    ).length;
    return { unreadOrNew, urgent, active, resolved };
  }, [queueScopedTickets]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return queueScopedTickets.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (mode === 'tech_central' && queueFilter !== 'all' && t.assignedQueue !== queueFilter) {
        return false;
      }
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.ticketNumber.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.userName.toLowerCase().includes(q) ||
        t.userEmail.toLowerCase().includes(q) ||
        t.originalQuestion.toLowerCase().includes(q)
      );
    });
  }, [
    queueScopedTickets,
    searchQuery,
    statusFilter,
    priorityFilter,
    queueFilter,
    categoryFilter,
    mode,
  ]);

  const activeTicket: SupportTicket | null = useMemo(() => {
    if (selectedTicketId) {
      const found = filteredTickets.find((t) => t.ticketId === selectedTicketId);
      if (found) return found;
    }
    return filteredTickets[0] || null;
  }, [filteredTickets, selectedTicketId]);

  const activeMessages = useMemo(() => {
    if (!activeTicket || !currentUser) return [];
    const raw = supportMessagesByTicket[activeTicket.ticketId] || [];
    return filterVisibleTicketMessages(raw, activeTicket, currentUser.role, currentUser.uid);
  }, [activeTicket, supportMessagesByTicket, currentUser]);

  const handleSelectTicket = (ticket: SupportTicket) => {
    setSelectedTicketId(ticket.ticketId);
    setShowAiSummary(false);
    if (ticket.unreadByStaff) {
      void manageSupportTicketAsStaff({
        ticketId: ticket.ticketId,
        markStaffRead: true,
      });
    }
  };

  const handleSendStaffMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !replyBody.trim() || isSubmitting) return;
    setIsSubmitting(true);
    const res = await replyToSupportTicket({
      ticketId: activeTicket.ticketId,
      message: replyBody.trim(),
      isInternal: replyMode === 'internal',
    });
    setIsSubmitting(false);
    if (res.ok) {
      setReplyBody('');
    } else if (res.error) {
      showToast('error', res.error);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">New / Unread Tickets</p>
          <p className="text-2xl font-mono font-bold text-[#111827] tabular-nums mt-1">
            {metrics.unreadOrNew}
          </p>
        </div>
        <div className="bg-white border border-rose-200 rounded-2xl p-4">
          <p className="text-xs text-rose-800 font-medium">Critical &amp; High Priority</p>
          <p className="text-2xl font-mono font-bold text-rose-700 tabular-nums mt-1">
            {metrics.urgent}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Active / Awaiting User</p>
          <p className="text-2xl font-mono font-bold text-amber-700 tabular-nums mt-1">
            {metrics.active}
          </p>
        </div>
        <div className="bg-white border border-emerald-200 rounded-2xl p-4">
          <p className="text-xs text-[#15803D] font-medium">Resolved &amp; Closed</p>
          <p className="text-2xl font-mono font-bold text-[#16A34A] tabular-nums mt-1">
            {metrics.resolved}
          </p>
        </div>
      </div>

      {/* Main Inbox Surface */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {/* Search & Filter Bar */}
        <div className="p-4 border-b border-slate-200 bg-slate-50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-bold text-[#111827]">
                {mode === 'tech_central'
                  ? 'Central Customer Support Inbox'
                  : 'SUG Accommodation Support Queue'}
              </h2>
              <p className="text-xs text-slate-500">
                {mode === 'tech_central'
                  ? 'Full staff triage across Technician Support, SUG Support, and Agent Operations queues.'
                  : 'Scoped exclusively to SUG Support tickets for governance, lodge approvals, and complaints.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refreshSupportTickets()}
              disabled={isLoadingSupportTickets}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-100 whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoadingSupportTickets ? 'animate-spin' : ''}`}
              />
              <span>Refresh Queue</span>
            </button>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ref SUP-..., user name, email, or keyword..."
                aria-label="Search support tickets"
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
              />
            </div>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | SupportStatus)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
            >
              <option value="all">All Statuses</option>
              {SUPPORT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as 'all' | SupportPriority)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
            >
              <option value="all">All Priorities</option>
              {SUPPORT_PRIORITIES.map((pr) => (
                <option key={pr} value={pr}>
                  {pr}
                </option>
              ))}
            </select>

            {mode === 'tech_central' ? (
              <select
                aria-label="Filter by queue"
                value={queueFilter}
                onChange={(e) => setQueueFilter(e.target.value as 'all' | SupportQueue)}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
              >
                <option value="all">All Queues</option>
                {SUPPORT_QUEUES.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
            ) : (
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
              >
                <option value="all">All Categories</option>
                {SUPPORT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Ticket List + Detail Split */}
        {filteredTickets.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm font-semibold text-[#111827]">
              No Support Tickets Match These Filters
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Escalated questions from Students, Lodge Agents, SUG Admins, and Visitors appear here automatically with full conversation context.
            </p>
          </div>
        ) : (
          <div className="grid lg:grid-cols-12 min-h-[540px]">
            {/* Left Ticket Queue */}
            <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
              {filteredTickets.map((t) => {
                const isSelected = activeTicket?.ticketId === t.ticketId;
                const isNew = t.status === 'New' || t.unreadByStaff;
                return (
                  <button
                    key={t.ticketId}
                    type="button"
                    onClick={() => handleSelectTicket(t)}
                    className={`w-full text-left p-4 space-y-1.5 transition-colors ${
                      isSelected
                        ? 'bg-emerald-50/70'
                        : isNew
                        ? 'bg-amber-50/35 hover:bg-slate-50'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-[#15803D] tabular-nums">
                        {t.ticketNumber}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          t.priority === 'Critical'
                            ? 'text-rose-700'
                            : t.priority === 'High'
                            ? 'text-amber-800'
                            : 'text-slate-600'
                        }`}
                      >
                        {t.priority} · {t.status}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-[#111827] truncate">{t.subject}</p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                      <span className="font-medium text-slate-700">{t.userName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{getRoleDisplayLabel(t.userRole)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t.createdAt.slice(0, 10)}</span>
                      {isNew && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-bold text-amber-800">Needs attention</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Detail Inspector */}
            <div className="lg:col-span-7 flex flex-col justify-between p-5 bg-white space-y-4">
              {activeTicket ? (
                <>
                  <div className="space-y-4">
                    {/* Ticket Header & Controls */}
                    <div className="pb-4 border-b border-slate-200 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                            <span className="font-bold text-[#15803D]">
                              {activeTicket.ticketNumber}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-500">
                              Created {activeTicket.createdAt.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                          <h3 className="text-lg font-display font-bold text-[#111827]">
                            {activeTicket.subject}
                          </h3>
                          <p className="text-xs text-slate-600">
                            Requester: <strong className="text-[#111827]">{activeTicket.userName}</strong>{' '}
                            ({activeTicket.userEmail}) · {getRoleDisplayLabel(activeTicket.userRole)}
                            {activeTicket.assignedAdminName
                              ? ` · Assigned to ${activeTicket.assignedAdminName}`
                              : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void manageSupportTicketAsStaff({
                                ticketId: activeTicket.ticketId,
                                assignToSelf: activeTicket.assignedAdminId !== currentUser?.uid,
                                unassign: activeTicket.assignedAdminId === currentUser?.uid,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl hover:bg-slate-100 whitespace-nowrap"
                          >
                            <UserCheck className="w-3.5 h-3.5 text-[#16A34A]" />
                            <span>
                              {activeTicket.assignedAdminId === currentUser?.uid
                                ? 'Unassign'
                                : 'Assign to Me'}
                            </span>
                          </button>

                          {activeTicket.status === 'Resolved' || activeTicket.status === 'Closed' ? (
                            <button
                              type="button"
                              onClick={() =>
                                void manageSupportTicketAsStaff({
                                  ticketId: activeTicket.ticketId,
                                  status: 'In Progress',
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl hover:bg-amber-100 whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Reopen Ticket</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                void manageSupportTicketAsStaff({
                                  ticketId: activeTicket.ticketId,
                                  status: 'Resolved',
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Mark Resolved</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Inline Metadata Controls */}
                      <div className="grid sm:grid-cols-3 gap-2.5 pt-1">
                        <div>
                          <label
                            htmlFor="inbox-ticket-status"
                            className="block text-[11px] font-medium text-slate-500 mb-1"
                          >
                            Ticket Status
                          </label>
                          <select
                            id="inbox-ticket-status"
                            value={activeTicket.status}
                            onChange={(e) =>
                              void manageSupportTicketAsStaff({
                                ticketId: activeTicket.ticketId,
                                status: e.target.value as SupportStatus,
                              })
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl font-semibold"
                          >
                            {SUPPORT_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="inbox-ticket-priority"
                            className="block text-[11px] font-medium text-slate-500 mb-1"
                          >
                            Priority Level
                          </label>
                          <select
                            id="inbox-ticket-priority"
                            value={activeTicket.priority}
                            onChange={(e) =>
                              void manageSupportTicketAsStaff({
                                ticketId: activeTicket.ticketId,
                                priority: e.target.value as SupportPriority,
                              })
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl font-semibold"
                          >
                            {SUPPORT_PRIORITIES.map((pr) => (
                              <option key={pr} value={pr}>
                                {pr}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="inbox-ticket-queue"
                            className="block text-[11px] font-medium text-slate-500 mb-1"
                          >
                            Assigned Queue
                          </label>
                          {mode === 'tech_central' ? (
                            <select
                              id="inbox-ticket-queue"
                              value={activeTicket.assignedQueue}
                              onChange={(e) =>
                                void manageSupportTicketAsStaff({
                                  ticketId: activeTicket.ticketId,
                                  assignedQueue: e.target.value as SupportQueue,
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl font-semibold"
                            >
                              {SUPPORT_QUEUES.map((q) => (
                                <option key={q.id} value={q.id}>
                                  {q.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <div className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-700 font-semibold">
                              SUG Support Queue
                            </div>
                          )}
                        </div>
                      </div>

                      {activeTicket.aiConversationSummary && (
                        <div className="bg-slate-50 border border-slate-200 rounded-xl overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setShowAiSummary((v) => !v)}
                            className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <span>AI Conversation Context &amp; Escalation Reason</span>
                            {showAiSummary ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                          {showAiSummary && (
                            <div className="px-3 pb-3 text-xs text-slate-600 space-y-1.5 border-t border-slate-200 pt-2">
                              {activeTicket.escalationReason && (
                                <p className="font-medium text-[#111827]">
                                  Reason: {activeTicket.escalationReason}
                                </p>
                              )}
                              <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700">
                                {activeTicket.aiConversationSummary}
                              </pre>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Message Timeline */}
                    <div className="space-y-2.5 max-h-[280px] overflow-y-auto pr-1">
                      {activeMessages.map((m) => (
                        <div
                          key={m.messageId}
                          className={`rounded-xl p-3.5 border text-xs space-y-1.5 ${
                            m.isInternal
                              ? 'bg-amber-50 border-amber-300'
                              : m.senderType === 'user'
                              ? 'bg-slate-50 border-slate-200'
                              : 'bg-emerald-50/60 border-emerald-200'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-[#111827] inline-flex items-center gap-1.5">
                              {m.isInternal && <Lock className="w-3 h-3 text-amber-800" />}
                              <span>{m.senderName}</span>
                              {m.isInternal && (
                                <span className="text-amber-900 font-bold">
                                  · Internal Staff Note (Private)
                                </span>
                              )}
                            </span>
                            <span className="font-mono text-slate-500 tabular-nums">
                              {m.createdAt.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                          <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                            {m.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Staff Reply / Internal Note Composer */}
                  <form
                    onSubmit={handleSendStaffMessage}
                    className="pt-4 border-t border-slate-200 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setReplyMode('public')}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                            replyMode === 'public'
                              ? 'bg-white text-[#111827] shadow-sm'
                              : 'text-slate-600 hover:text-[#111827]'
                          }`}
                        >
                          Public Reply to User
                        </button>
                        <button
                          type="button"
                          onClick={() => setReplyMode('internal')}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1 ${
                            replyMode === 'internal'
                              ? 'bg-amber-600 text-white shadow-sm'
                              : 'text-slate-600 hover:text-[#111827]'
                          }`}
                        >
                          <Lock className="w-3 h-3" />
                          <span>Internal Staff Note</span>
                        </button>
                      </div>
                      <span className="text-[11px] text-slate-500">
                        {replyMode === 'internal'
                          ? 'Hidden from students, agents, and visitors.'
                          : 'Visible to the requester & triggers a notification.'}
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <textarea
                        rows={3}
                        value={replyBody}
                        onChange={(e) => setReplyBody(e.target.value)}
                        placeholder={
                          replyMode === 'internal'
                            ? 'Write a private staff investigation note...'
                            : 'Write a clear reply to the requester...'
                        }
                        className={`flex-1 px-3 py-2 text-xs border rounded-xl ${
                          replyMode === 'internal'
                            ? 'border-amber-300 bg-amber-50/40'
                            : 'border-slate-200 bg-white'
                        }`}
                      />
                      <button
                        type="submit"
                        disabled={isSubmitting || !replyBody.trim()}
                        className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold text-white rounded-xl disabled:opacity-50 self-end sm:self-stretch shrink-0 whitespace-nowrap ${
                          replyMode === 'internal'
                            ? 'bg-amber-700 hover:bg-amber-800'
                            : 'bg-[#16A34A] hover:bg-[#15803D]'
                        }`}
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {isSubmitting
                            ? 'Saving...'
                            : replyMode === 'internal'
                            ? 'Save Internal Note'
                            : 'Send Reply'}
                        </span>
                      </button>
                    </div>
                  </form>
                </>
              ) : (
                <p className="text-xs text-slate-500 my-auto text-center">
                  Select a ticket from the queue to inspect or respond.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
