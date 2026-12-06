import { VERIFIED_ABSU_MAIN_GATE } from './maps.ts';
import type {
  BookingRecord,
  FinancialBreakdown,
  PlatformSettings,
} from './types.ts';

export const DEFAULT_AGENT_COMMISSION_PCT = 10; // 10% of Annual Rent
export const DEFAULT_INSPECTION_FEE_KOBO = 0; // Admin-configurable (optional physical inspection fee)
export const DEFAULT_INFRASTRUCTURE_FEE_KOBO = 3000 * 100; // ₦3,000 = 300,000 kobo (100% Platform Infrastructure)
export const DEFAULT_RESERVATION_WINDOW_MINUTES = 30;
export const HOLD_DURATION_HOURS = 48;

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  agentCommissionPct: DEFAULT_AGENT_COMMISSION_PCT,
  inspectionFeeKobo: DEFAULT_INSPECTION_FEE_KOBO,
  infrastructureFeeKobo: DEFAULT_INFRASTRUCTURE_FEE_KOBO,
  reservationWindowMinutes: DEFAULT_RESERVATION_WINDOW_MINUTES,
  agentSharePct: 40,
  sugSharePct: 35,
  platformSharePct: 25,
  holdDurationHours: HOLD_DURATION_HOURS,
  maxCommissionPctOfRent: 25,
  paymentMode: 'paystack_test',
  paystackPartnerApproved: false,
  absuMainGateLat: VERIFIED_ABSU_MAIN_GATE.lat,
  absuMainGateLng: VERIFIED_ABSU_MAIN_GATE.lng,
  absuMainGateLabel: VERIFIED_ABSU_MAIN_GATE.label,
  absuMainGatePlaceId: VERIFIED_ABSU_MAIN_GATE.placeId,
  updatedAt: '2026-12-06T00:00:00.000Z',
};

/**
 * Validates that Agent Fee split percentages sum exactly to 100 (40% Agent / 35% SUG / 25% Technical Team).
 */
export function validatePlatformSettings(settings: PlatformSettings): void {
  if (settings.agentSharePct + settings.sugSharePct + settings.platformSharePct !== 100) {
    throw new Error(
      `Invalid Agent Fee split: ${settings.agentSharePct}/${settings.sugSharePct}/${settings.platformSharePct} must equal 100.`
    );
  }
  if (!Number.isFinite(settings.agentCommissionPct) || settings.agentCommissionPct < 0 || settings.agentCommissionPct > 25) {
    throw new Error('Agent Fee percentage must be between 0% and 25%.');
  }
  if (!Number.isInteger(settings.inspectionFeeKobo) || settings.inspectionFeeKobo < 0) {
    throw new Error('Optional inspection add-on must be a non-negative integer in kobo.');
  }
  if (!Number.isInteger(settings.infrastructureFeeKobo) || settings.infrastructureFeeKobo < 0) {
    throw new Error('Inspection Fee must be a non-negative integer in kobo.');
  }
}

/**
 * Computes exact integer kobo allocations for a Direct Student Accommodation Booking.
 * CRITICAL:
 * - Annual Rent goes DIRECT to the verified landlord's bank account (NEVER collected on platform).
 * - Platform checkout collects ONLY Platform Charges:
 *   1) Agent Commission (10% of Annual Rent by default)
 *   2) Inspection Fee (Admin-configurable, default ₦0)
 *   3) Platform Infrastructure Fee (₦3,000 = 300,000 kobo default, 100% Platform Operating)
 * - Commission Split: 40% Agent / 35% SUG / 25% Technical Team.
 */
export function calculateDirectBookingBreakdown(
  yearlyRentKobo: number,
  settings: PlatformSettings = DEFAULT_PLATFORM_SETTINGS
): FinancialBreakdown {
  validatePlatformSettings(settings);

  if (!Number.isInteger(yearlyRentKobo) || yearlyRentKobo <= 0) {
    throw new Error('Yearly rent must be a positive integer in kobo.');
  }

  const agentCommissionKobo = Math.round((yearlyRentKobo * settings.agentCommissionPct) / 100);
  const inspectionFeeKobo = settings.inspectionFeeKobo;
  const infrastructureFeeKobo = settings.infrastructureFeeKobo;
  const totalBookingFeeKobo = agentCommissionKobo + inspectionFeeKobo + infrastructureFeeKobo;
  const totalPayableKobo = totalBookingFeeKobo;

  const agentEarningsKobo = Math.round((agentCommissionKobo * settings.agentSharePct) / 100);
  const sugAllocationKobo = Math.round((agentCommissionKobo * settings.sugSharePct) / 100);
  const platformAgentShareKobo = agentCommissionKobo - agentEarningsKobo - sugAllocationKobo; // 25% Technical Team
  const platformInspectionFeeKobo = infrastructureFeeKobo + inspectionFeeKobo;
  const platformTotalKobo = platformAgentShareKobo + platformInspectionFeeKobo;

  const rawFee = Math.round(totalPayableKobo * 0.015) + (totalPayableKobo >= 250000 ? 10000 : 0);
  const processingFeeEstimateKobo = Math.min(rawFee, 200000);

  return {
    yearlyRentKobo,
    agentCommissionKobo,
    inspectionFeeKobo,
    infrastructureFeeKobo,
    totalBookingFeeKobo,
    totalPayableKobo,
    agentSharePct: settings.agentSharePct,
    sugSharePct: settings.sugSharePct,
    platformSharePct: settings.platformSharePct,
    agentEarningsKobo,
    sugAllocationKobo,
    platformAgentShareKobo,
    platformInspectionFeeKobo,
    platformTotalKobo,
    processingFeeEstimateKobo,
  };
}

/**
 * Backward-compatible financial calculator supporting optional explicit commission override
 * while defaulting to 10% + inspection fee + ₦3,000 infrastructure fee.
 */
export function calculateFinancialBreakdown(
  yearlyRentKobo: number,
  agentCommissionKoboOverride?: number,
  settings: PlatformSettings = DEFAULT_PLATFORM_SETTINGS
): FinancialBreakdown {
  validatePlatformSettings(settings);

  if (!Number.isInteger(yearlyRentKobo) || yearlyRentKobo <= 0) {
    throw new Error('Yearly rent must be a positive integer in kobo.');
  }

  const agentCommissionKobo =
    agentCommissionKoboOverride !== undefined && Number.isInteger(agentCommissionKoboOverride) && agentCommissionKoboOverride >= 0
      ? agentCommissionKoboOverride
      : Math.round((yearlyRentKobo * settings.agentCommissionPct) / 100);

  const inspectionFeeKobo = settings.inspectionFeeKobo;
  const infrastructureFeeKobo = settings.infrastructureFeeKobo;
  const totalBookingFeeKobo = agentCommissionKobo + inspectionFeeKobo + infrastructureFeeKobo;
  const totalPayableKobo = totalBookingFeeKobo;

  const agentEarningsKobo = Math.round((agentCommissionKobo * settings.agentSharePct) / 100);
  const sugAllocationKobo = Math.round((agentCommissionKobo * settings.sugSharePct) / 100);
  const platformAgentShareKobo = agentCommissionKobo - agentEarningsKobo - sugAllocationKobo;
  const platformInspectionFeeKobo = infrastructureFeeKobo + inspectionFeeKobo;
  const platformTotalKobo = platformAgentShareKobo + platformInspectionFeeKobo;

  const rawFee = Math.round(totalPayableKobo * 0.015) + (totalPayableKobo >= 250000 ? 10000 : 0);
  const processingFeeEstimateKobo = Math.min(rawFee, 200000);

  return {
    yearlyRentKobo,
    agentCommissionKobo,
    inspectionFeeKobo,
    infrastructureFeeKobo,
    totalBookingFeeKobo,
    totalPayableKobo,
    agentSharePct: settings.agentSharePct,
    sugSharePct: settings.sugSharePct,
    platformSharePct: settings.platformSharePct,
    agentEarningsKobo,
    sugAllocationKobo,
    platformAgentShareKobo,
    platformInspectionFeeKobo,
    platformTotalKobo,
    processingFeeEstimateKobo,
  };
}

export function computeSplitAtIso(paidAtIso: string, holdHours = HOLD_DURATION_HOURS): string {
  const paidMs = new Date(paidAtIso).getTime();
  return new Date(paidMs + holdHours * 60 * 60 * 1000).toISOString();
}

export function computeReservationExpiryIso(
  createdAtIso: string,
  windowMinutes = DEFAULT_RESERVATION_WINDOW_MINUTES
): string {
  const createdMs = new Date(createdAtIso).getTime();
  return new Date(createdMs + windowMinutes * 60 * 1000).toISOString();
}

export function formatNairaFromKobo(kobo: number): string {
  const naira = Math.round(kobo) / 100;
  return `₦${naira.toLocaleString('en-NG', {
    minimumFractionDigits: naira % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function nairaToKobo(naira: number): number {
  if (!Number.isFinite(naira) || naira < 0) {
    throw new Error('Invalid Naira amount.');
  }
  return Math.round(naira * 100);
}

export interface FinancialSummary {
  totalGrossBookingVolumeKobo: number;
  totalAnnualRentDirectKobo: number;
  totalAgentCommissionKobo: number;
  totalAgentEarningsKobo: number;
  totalSugAllocationKobo: number;
  totalPlatformAgentShareKobo: number;
  totalInfrastructureFeeKobo: number;
  totalInspectionFeeKobo: number;
  totalPlatformTotalKobo: number;
  totalRefundedKobo: number;
  pendingHoldVolumeKobo: number;
  settledVolumeKobo: number;
  processingFeesEstimateKobo: number;
}

export function summarizeFinancialLedger(bookings: BookingRecord[]): FinancialSummary {
  return bookings.reduce<FinancialSummary>(
    (acc, booking) => {
      if (
        booking.status === 'Pending Payment' ||
        booking.status === 'Room Reserved' ||
        booking.status === 'Payment Failed' ||
        booking.status === 'Expired' ||
        booking.status === 'Cancelled'
      ) {
        return acc;
      }

      const b = booking.breakdown;
      if (booking.status === 'Refunded' || booking.paymentStatus === 'Refunded') {
        acc.totalRefundedKobo += b.totalPayableKobo;
        return acc;
      }

      acc.totalGrossBookingVolumeKobo += b.totalPayableKobo;
      acc.totalAnnualRentDirectKobo += b.yearlyRentKobo;
      acc.totalAgentCommissionKobo += b.agentCommissionKobo;
      acc.totalAgentEarningsKobo += b.agentEarningsKobo;
      acc.totalSugAllocationKobo += b.sugAllocationKobo;
      acc.totalPlatformAgentShareKobo += b.platformAgentShareKobo;
      acc.totalInfrastructureFeeKobo += b.infrastructureFeeKobo;
      acc.totalInspectionFeeKobo += b.inspectionFeeKobo;
      acc.totalPlatformTotalKobo += b.platformTotalKobo;
      acc.processingFeesEstimateKobo += b.processingFeeEstimateKobo;

      if (booking.status === 'Settled' || booking.status === 'Confirmed') {
        acc.settledVolumeKobo += b.totalPayableKobo;
      } else {
        acc.pendingHoldVolumeKobo += b.totalPayableKobo;
      }
      return acc;
    },
    {
      totalGrossBookingVolumeKobo: 0,
      totalAnnualRentDirectKobo: 0,
      totalAgentCommissionKobo: 0,
      totalAgentEarningsKobo: 0,
      totalSugAllocationKobo: 0,
      totalPlatformAgentShareKobo: 0,
      totalInfrastructureFeeKobo: 0,
      totalInspectionFeeKobo: 0,
      totalPlatformTotalKobo: 0,
      totalRefundedKobo: 0,
      pendingHoldVolumeKobo: 0,
      settledVolumeKobo: 0,
      processingFeesEstimateKobo: 0,
    }
  );
}

/**
 * Generates RFC-4180 CSV content for financial reconciliation reports.
 */
export function generateFinancialCsv(bookings: BookingRecord[]): string {
  const headers = [
    'Booking Reference',
    'Date',
    'Lodge',
    'Room',
    'Student',
    'Agent',
    'Status',
    'Annual Rent Direct to Landlord (NGN)',
    '10% Agent Fee Paid on Platform (NGN)',
    'Optional Inspection Add-on (NGN)',
    'Inspection Fee 100% Platform (NGN)',
    'Total Paid on Platform (NGN)',
    'Agent 40% Share (NGN)',
    'SUG 35% Share (NGN)',
    'Tech Team 25% Share (NGN)',
    'Platform Total incl. Inspection Fee (NGN)',
  ];

  const escape = (val: string | number) => {
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = bookings.map((bk) => {
    const b = bk.breakdown;
    const isRefunded = bk.status === 'Refunded';
    return [
      bk.bookingReference,
      bk.createdAt.slice(0, 10),
      bk.propertyTitle,
      bk.roomNumber || bk.propertyRoomType || 'Unit',
      bk.studentName,
      bk.agentName,
      bk.status,
      (b.yearlyRentKobo / 100).toFixed(2),
      (b.agentCommissionKobo / 100).toFixed(2),
      (b.inspectionFeeKobo / 100).toFixed(2),
      (b.infrastructureFeeKobo / 100).toFixed(2),
      (b.totalPayableKobo / 100).toFixed(2),
      ((isRefunded ? 0 : b.agentEarningsKobo) / 100).toFixed(2),
      ((isRefunded ? 0 : b.sugAllocationKobo) / 100).toFixed(2),
      ((isRefunded ? 0 : b.platformAgentShareKobo) / 100).toFixed(2),
      ((isRefunded ? 0 : b.platformTotalKobo) / 100).toFixed(2),
    ]
      .map(escape)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}
