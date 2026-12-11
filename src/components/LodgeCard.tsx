import React from 'react';
import { Building2, MapPin, ShieldCheck, Star } from 'lucide-react';
import {
  calculateDirectBookingBreakdown,
  DEFAULT_PLATFORM_SETTINGS,
  formatNairaFromKobo,
} from '../domain/finance';
import { PlatformSettings, PropertyListing } from '../domain/types';
import { SignedStorageImage } from './SignedStorageMedia';

interface LodgeCardProps {
  property: PropertyListing;
  settings?: PlatformSettings;
  agentRating?: number;
  agentVerified?: boolean;
  onViewDetails: (propertyId: string) => void;
}

export function LodgeCard({
  property,
  settings = DEFAULT_PLATFORM_SETTINGS,
  agentRating,
  agentVerified,
  onViewDetails,
}: LodgeCardProps) {
  const coverMedia =
    property.media?.find((m) => m.type === 'image' && m.category === 'exterior') ||
    property.media?.find((m) => m.type === 'image');

  const availableRoomsList = (property.rooms || []).filter((r) => r.status === 'Available');
  const availableCount =
    property.rooms && property.rooms.length > 0
      ? availableRoomsList.length
      : property.availableRooms;

  const displayRentKobo =
    availableRoomsList.length > 0
      ? Math.min(...availableRoomsList.map((r) => r.yearlyRentKobo))
      : property.rooms && property.rooms.length > 0
      ? Math.min(...property.rooms.map((r) => r.yearlyRentKobo))
      : property.yearlyRentKobo;

  const breakdown = calculateDirectBookingBreakdown(displayRentKobo, settings);
  const isApproved =
    property.lodgeStatus === 'Approved' || property.verificationStatus === 'SUG Verified';
  const isAvailable = availableCount > 0 && property.availabilityStatus === 'Available';

  return (
    <article className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:border-[#16A34A]/50">
      <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
        <SignedStorageImage
          src={property.coverImageUrl || coverMedia?.url}
          storageBucket={coverMedia?.storageBucket}
          storagePath={coverMedia?.storagePath}
          alt={property.title}
          className="w-full h-full object-cover"
          fallback={
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-emerald-50 to-slate-100 text-emerald-900 p-4 text-center">
              <Building2 className="w-8 h-8 mb-2 opacity-70" />
              <span className="text-xs font-medium">{property.title}</span>
            </div>
          }
        />
      </div>

      <div className="p-5 flex flex-col flex-1 justify-between gap-4">
        <div className="space-y-2">
          {/* Clean unboxed typographic metadata row */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span className="font-medium text-slate-800">{property.locationArea}</span>
            <span aria-hidden="true">·</span>
            <span>{property.accommodationType || property.category}</span>
            <span aria-hidden="true">·</span>
            <span className={isAvailable ? 'text-[#15803D] font-medium' : 'text-rose-700 font-medium'}>
              {isAvailable ? `${availableCount} Room${availableCount === 1 ? '' : 's'} Free` : 'Fully Taken'}
            </span>
          </div>

          <h3 className="text-base font-display font-semibold text-[#111827] leading-snug">
            {property.title}
          </h3>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            <span>Agent: {property.agentName}</span>
            {agentRating && agentRating > 0 ? (
              <span className="inline-flex items-center gap-1 font-mono text-[#111827] tabular-nums">
                <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                {agentRating.toFixed(1)}
              </span>
            ) : null}
            {(isApproved || agentVerified) && (
              <span className="inline-flex items-center gap-1 font-semibold text-[#15803D]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>SUG Approved</span>
              </span>
            )}
            {property.estimatedWalkMins ? (
              <span className="inline-flex items-center gap-1 text-slate-500 font-mono">
                <MapPin className="w-3.5 h-3.5 text-[#16A34A]" />
                {property.estimatedWalkMins}m walk
              </span>
            ) : null}
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 space-y-3">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <p className="text-slate-500">Annual Rent (Direct to Landlord)</p>
              <p className="text-base font-mono font-bold text-[#111827] tabular-nums mt-0.5">
                {formatNairaFromKobo(breakdown.yearlyRentKobo)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-slate-500">Platform Charges Now</p>
              <p className="text-base font-mono font-bold text-[#15803D] tabular-nums mt-0.5">
                {formatNairaFromKobo(breakdown.totalPayableKobo)}
              </p>
              <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                {settings.agentCommissionPct}% Agent Fee ({formatNairaFromKobo(breakdown.agentCommissionKobo)}) +{' '}
                {formatNairaFromKobo(breakdown.infrastructureFeeKobo + breakdown.inspectionFeeKobo)} Inspection Fee
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onViewDetails(property.propertyId)}
            className="w-full min-h-[48px] px-4 py-2.5 text-sm font-semibold text-white bg-[#16A34A] rounded-xl hover:bg-[#15803D] transition-colors whitespace-nowrap"
          >
            Select Room &amp; Book
          </button>
        </div>
      </div>
    </article>
  );
}
