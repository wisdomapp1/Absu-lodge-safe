import type { BookingStatus, UserRole } from './types.ts';
import { isSugAdminRole, isSuperAdminRole } from './types.ts';

export const ALL_BOOKING_STATUSES: BookingStatus[] = [
  'Room Reserved',
  'Pending Payment',
  'Payment Failed',
  'Platform Charges Paid',
  'Awaiting Direct Rent Transfer',
  'Rent Payment Verification',
  'Payment Successful',
  'Awaiting Inspection',
  'Inspection Scheduled',
  'Dispute Requested',
  'Under SUG Review',
  'Refund Approved',
  'Refund Processing',
  'Refunded',
  'Confirmed',
  'Settlement Processing',
  'Settled',
  'Expired',
  'Cancelled',
];

const ALLOWED_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  'Room Reserved': ['Pending Payment', 'Awaiting Direct Rent Transfer', 'Platform Charges Paid', 'Expired', 'Cancelled'],
  'Pending Payment': [
    'Platform Charges Paid',
    'Awaiting Direct Rent Transfer',
    'Payment Successful',
    'Payment Failed',
    'Expired',
    'Cancelled',
  ],
  'Payment Failed': ['Pending Payment', 'Room Reserved', 'Expired', 'Cancelled'],
  'Platform Charges Paid': ['Awaiting Direct Rent Transfer', 'Rent Payment Verification', 'Dispute Requested'],
  'Awaiting Direct Rent Transfer': [
    'Rent Payment Verification',
    'Inspection Scheduled',
    'Confirmed',
    'Dispute Requested',
    'Expired',
    'Cancelled',
  ],
  'Rent Payment Verification': ['Confirmed', 'Dispute Requested', 'Under SUG Review', 'Settled'],
  'Payment Successful': ['Awaiting Inspection', 'Awaiting Direct Rent Transfer'],
  'Awaiting Inspection': ['Inspection Scheduled', 'Confirmed', 'Dispute Requested', 'Cancelled'],
  'Inspection Scheduled': ['Confirmed', 'Dispute Requested', 'Awaiting Direct Rent Transfer'],
  'Dispute Requested': ['Under SUG Review', 'Refund Processing', 'Confirmed'],
  'Under SUG Review': [
    'Refund Approved',
    'Refund Processing',
    'Awaiting Inspection',
    'Inspection Scheduled',
    'Awaiting Direct Rent Transfer',
    'Confirmed',
  ],
  'Refund Approved': ['Refund Processing', 'Refunded'],
  'Refund Processing': ['Refunded'],
  Refunded: [],
  Confirmed: ['Settlement Processing', 'Settled'],
  'Settlement Processing': ['Settled'],
  Settled: [],
  Expired: [],
  Cancelled: [],
};

export function canTransitionBooking(
  from: BookingStatus,
  to: BookingStatus,
  actorRole: UserRole
): { allowed: boolean; reason?: string } {
  const nextStates = ALLOWED_TRANSITIONS[from] || [];
  if (!nextStates.includes(to)) {
    return {
      allowed: false,
      reason: `Booking cannot transition directly from "${from}" to "${to}".`,
    };
  }

  const key = `${from}->${to}`;
  const isSug = isSugAdminRole(actorRole);
  const isSuper = isSuperAdminRole(actorRole);

  if (
    to === 'Platform Charges Paid' ||
    to === 'Awaiting Direct Rent Transfer' ||
    to === 'Payment Successful' ||
    to === 'Payment Failed' ||
    to === 'Pending Payment'
  ) {
    if (actorRole === 'student' || isSuper || isSug) return { allowed: true };
  }

  if (to === 'Rent Payment Verification') {
    if (actorRole === 'student' || isSuper || isSug) return { allowed: true };
  }

  if (key === 'Payment Successful->Awaiting Inspection') {
    if (actorRole === 'student' || isSuper || isSug) return { allowed: true };
  }

  if (to === 'Inspection Scheduled') {
    if (actorRole === 'student' || actorRole === 'agent' || isSuper || isSug) return { allowed: true };
  }

  if (to === 'Confirmed') {
    if (from === 'Rent Payment Verification') {
      if (isSuper || isSug || actorRole === 'student') return { allowed: true };
    }
    if (actorRole === 'student' || isSuper || isSug) return { allowed: true };
  }

  if (to === 'Dispute Requested') {
    if (actorRole === 'student' || isSuper || isSug) return { allowed: true };
  }

  if (key === 'Dispute Requested->Under SUG Review' || key === 'Dispute Requested->Refund Processing') {
    if (actorRole === 'student' || isSug || isSuper) return { allowed: true };
  }

  if (from === 'Under SUG Review' && to !== 'Refunded') {
    if (isSug || isSuper) return { allowed: true };
  }

  // CRITICAL: Only Super Admin executes Paystack refunds or settlements (SUG Admin CANNOT initiate refunds or bank transfers)
  if (
    key === 'Refund Approved->Refund Processing' ||
    key === 'Refund Approved->Refunded' ||
    key === 'Refund Processing->Refunded'
  ) {
    if (isSuper) return { allowed: true };
    return {
      allowed: false,
      reason: 'Only Super Admin can initiate or finalize refund transfers with Paystack.',
    };
  }

  if (
    key === 'Confirmed->Settlement Processing' ||
    key === 'Confirmed->Settled' ||
    key === 'Settlement Processing->Settled' ||
    key === 'Rent Payment Verification->Settled'
  ) {
    if (isSuper) return { allowed: true };
    return {
      allowed: false,
      reason: 'Settlement payouts are processed strictly by Super Admin.',
    };
  }

  if (to === 'Cancelled' || to === 'Expired') {
    if (actorRole === 'student' || isSug || isSuper) return { allowed: true };
  }

  return {
    allowed: false,
    reason: `Role "${actorRole}" is not authorized to perform transition "${key}".`,
  };
}

export function isTerminalBookingStatus(status: BookingStatus): boolean {
  return status === 'Settled' || status === 'Refunded' || status === 'Cancelled' || status === 'Expired';
}
