import type {
  AgentStatus,
  LocationArea,
  LodgeStatus,
  MediaCategory,
  PropertyListing,
  StorageBucketName,
} from './types';
import { isValidUuid } from './storage';

/**
 * Confirmed live columns on `public.properties` (Project: jjidjcnyknoavmefrrpi).
 * Never write nonexistent prototype columns (`property_id`, `agent_uid`, `title`,
 * `category`, `location_area`, `precise_address`, `agent_name`, `last_confirmed_at`).
 */
export type DbAvailabilityStatus = 'available' | 'unavailable';
export type DbVerificationStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'suspended';

export function resolveDbAvailabilityStatusForWrite(raw?: unknown): DbAvailabilityStatus {
  const normalized = String(raw || '').trim().toLowerCase();
  if (normalized === 'unavailable' || normalized === 'taken' || normalized === 'booked') {
    return 'unavailable';
  }
  return 'available';
}

export interface LivePropertyRowInput {
  id: string;
  agentId: string;
  landlordId?: string | null;
  name: string;
  description: string;
  accommodationType: string;
  area: string;
  address: string;
  yearlyRentKobo: number;
  agentCommissionKobo: number;
  availableRooms: number;
  amenities: string[];
  availabilityStatus?: 'Available' | 'Unavailable' | DbAvailabilityStatus | string | null;
  verificationStatus: DbVerificationStatus | 'SUG Verified';
  mapLat?: number | null;
  mapLng?: number | null;
  entranceVerified: boolean;
  coverImageUrl?: string | null;
  videoTourUrl?: string | null;
  electricityInfo?: string | null;
  waterInfo?: string | null;
  securityInfo?: string | null;
  landlordName?: string | null;
  landlordPhone?: string | null;
  caretakerName?: string | null;
  caretakerPhone?: string | null;
  landlordAuthorizationDoc?: string | null;
  roadMedia?: unknown[];
}

export function buildLivePropertyInsertPayload(
  input: LivePropertyRowInput
): Record<string, unknown> {
  const dbVerification: DbVerificationStatus =
    input.verificationStatus === 'SUG Verified' ? 'approved' : input.verificationStatus;
  return {
    id: input.id,
    agent_id: input.agentId,
    landlord_id: isValidUuid(input.landlordId) ? input.landlordId : null,
    name: input.name,
    description: input.description,
    accommodation_type: input.accommodationType,
    area: input.area,
    address: input.address,
    yearly_rent_kobo: Math.round(input.yearlyRentKobo),
    agent_commission_kobo: Math.round(input.agentCommissionKobo),
    available_rooms: Math.max(0, Math.round(input.availableRooms)),
    amenities: input.amenities,
    availability_status: resolveDbAvailabilityStatusForWrite(input.availabilityStatus),
    verification_status: dbVerification,
    map_lat: input.mapLat ?? null,
    map_lng: input.mapLng ?? null,
    entrance_verified: Boolean(input.entranceVerified),
    cover_image_url: input.coverImageUrl || null,
    video_tour_url: input.videoTourUrl || null,
    electricity_info: input.electricityInfo || null,
    water_info: input.waterInfo || null,
    security_info: input.securityInfo || null,
    landlord_name: input.landlordName || null,
    landlord_phone: input.landlordPhone || null,
    caretaker_name: input.caretakerName || null,
    caretaker_phone: input.caretakerPhone || null,
    landlord_authorization_doc: input.landlordAuthorizationDoc || null,
    road_media: Array.isArray(input.roadMedia) ? input.roadMedia : [],
  };
}

export function buildLivePropertyUpdatePayload(
  input: Omit<LivePropertyRowInput, 'id' | 'agentId'>
): Record<string, unknown> {
  const dbVerification: DbVerificationStatus =
    input.verificationStatus === 'SUG Verified' ? 'approved' : input.verificationStatus;
  return {
    landlord_id: isValidUuid(input.landlordId) ? input.landlordId : null,
    name: input.name,
    description: input.description,
    accommodation_type: input.accommodationType,
    area: input.area,
    address: input.address,
    yearly_rent_kobo: Math.round(input.yearlyRentKobo),
    agent_commission_kobo: Math.round(input.agentCommissionKobo),
    available_rooms: Math.max(0, Math.round(input.availableRooms)),
    amenities: input.amenities,
    availability_status: resolveDbAvailabilityStatusForWrite(input.availabilityStatus),
    verification_status: dbVerification,
    map_lat: input.mapLat ?? null,
    map_lng: input.mapLng ?? null,
    entrance_verified: Boolean(input.entranceVerified),
    cover_image_url: input.coverImageUrl || null,
    video_tour_url: input.videoTourUrl || null,
    electricity_info: input.electricityInfo || null,
    water_info: input.waterInfo || null,
    security_info: input.securityInfo || null,
    landlord_name: input.landlordName || null,
    landlord_phone: input.landlordPhone || null,
    caretaker_name: input.caretakerName || null,
    caretaker_phone: input.caretakerPhone || null,
    landlord_authorization_doc: input.landlordAuthorizationDoc || null,
    road_media: Array.isArray(input.roadMedia) ? input.roadMedia : [],
  };
}

export function normalizeDbAgentStatus(rawStatus?: string | null): AgentStatus {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'approved') return 'Approved';
  if (s === 'rejected') return 'Rejected';
  if (s === 'suspended') return 'Suspended';
  if (s === 'banned') return 'Banned';
  return 'Pending Approval';
}

export function isApprovedAgentRow(row: Record<string, unknown> | null | undefined): boolean {
  if (!row) return false;
  const raw = String(row.application_status ?? row.status ?? '').trim().toLowerCase();
  return raw === 'approved';
}

export function normalizeDbPropertyStatuses(params: {
  verificationStatus?: unknown;
  lodgeStatus?: unknown;
  availabilityStatus?: unknown;
}): {
  lodgeStatus: LodgeStatus;
  verificationStatus: PropertyListing['verificationStatus'];
  availabilityStatus: 'Available' | 'Unavailable';
} {
  const rawVerif = String(params.verificationStatus || '').trim().toLowerCase();
  const rawLodge = String(params.lodgeStatus || '').trim().toLowerCase();
  const rawAvail = String(params.availabilityStatus || 'Available').trim().toLowerCase();

  const availabilityStatus: 'Available' | 'Unavailable' =
    rawAvail === 'unavailable' || rawAvail === 'taken' || rawAvail === 'booked'
      ? 'Unavailable'
      : 'Available';

  if (rawVerif === 'draft' || rawLodge === 'draft') {
    return {
      lodgeStatus: 'Draft',
      verificationStatus: 'Pending Verification',
      availabilityStatus,
    };
  }
  if (
    rawVerif === 'pending' ||
    rawVerif === 'pending verification' ||
    rawVerif === 'pending_verification' ||
    rawLodge === 'pending'
  ) {
    return {
      lodgeStatus: 'Pending',
      verificationStatus: 'Pending Verification',
      availabilityStatus,
    };
  }
  if (rawVerif === 'rejected' || rawLodge === 'rejected') {
    return {
      lodgeStatus: 'Rejected',
      verificationStatus: 'Rejected',
      availabilityStatus,
    };
  }
  if (rawVerif === 'suspended' || rawLodge === 'suspended') {
    return {
      lodgeStatus: 'Pending',
      verificationStatus: 'Suspended',
      availabilityStatus,
    };
  }
  if (
    rawVerif === 'approved' ||
    rawVerif === 'sug verified' ||
    rawVerif === 'sug_verified' ||
    rawVerif === 'verified' ||
    rawLodge === 'approved'
  ) {
    const lodgeStatus: LodgeStatus =
      rawLodge === 'taken' || rawLodge === 'booked' || availabilityStatus === 'Unavailable'
        ? rawLodge === 'booked'
          ? 'Booked'
          : 'Taken'
        : 'Approved';
    return {
      lodgeStatus,
      verificationStatus: 'SUG Verified',
      availabilityStatus,
    };
  }

  return {
    lodgeStatus: 'Pending',
    verificationStatus: 'Pending Verification',
    availabilityStatus,
  };
}

export function resolveDbVerificationStatusForWrite(params: {
  saveAsDraft?: boolean;
  existingLodgeStatus?: LodgeStatus;
  existingVerificationStatus?: PropertyListing['verificationStatus'];
  existingRawVerificationStatus?: string;
}): DbVerificationStatus {
  if (params.saveAsDraft) return 'draft';
  if (
    !params.existingLodgeStatus ||
    params.existingLodgeStatus === 'Draft' ||
    params.existingLodgeStatus === 'Pending' ||
    params.existingLodgeStatus === 'Rejected' ||
    params.existingVerificationStatus === 'Pending Verification'
  ) {
    return 'pending';
  }
  if (params.existingRawVerificationStatus) {
    const raw = params.existingRawVerificationStatus.trim().toLowerCase();
    if (raw === 'sug verified' || raw === 'sug_verified' || raw === 'verified') {
      return 'approved';
    }
    if (
      raw === 'approved' ||
      raw === 'pending' ||
      raw === 'draft' ||
      raw === 'rejected' ||
      raw === 'suspended'
    ) {
      return raw;
    }
  }
  if (
    params.existingLodgeStatus === 'Approved' ||
    params.existingVerificationStatus === 'SUG Verified'
  ) {
    return 'approved';
  }
  return 'pending';
}

export function extractMissingColumnFromPgError(message?: string | null): string | null {
  if (!message) return null;
  const pgMatch = message.match(/column\s+(?:[a-z0-9_]+\.)?"?([a-z0-9_]+)"?\s+(?:of relation|does not exist)/i);
  if (pgMatch?.[1]) return pgMatch[1];
  const pgrstMatch = message.match(/Could not find the '([a-z0-9_]+)' column/i);
  if (pgrstMatch?.[1]) return pgrstMatch[1];
  return null;
}

export function buildPropertyMediaRowPayload(input: {
  propertyId: string;
  roomId?: string | null;
  roomNumber?: string | null;
  uploadedBy: string;
  mediaType: 'image' | 'video';
  mediaCategory: MediaCategory;
  storageBucket: StorageBucketName;
  storagePath: string;
  fileName: string;
  mimeType?: string | null;
  sizeBytes: number;
  caption?: string;
  displayOrder: number;
  isCover?: boolean;
  isPrivate?: boolean;
}): Record<string, unknown> {
  const canonicalUrl = `storage://${input.storageBucket}/${input.storagePath}`;
  const ext = (input.fileName.split('.').pop() || '').trim().toLowerCase() || null;
  return {
    property_id: input.propertyId,
    room_id: input.roomId || null,
    room_number: input.roomNumber || null,
    uploaded_by: input.uploadedBy,
    media_type: input.mediaType,
    media_category: input.mediaCategory,
    storage_bucket: input.storageBucket,
    storage_path: input.storagePath,
    public_url: canonicalUrl,
    file_name: input.fileName,
    mime_type: input.mimeType || null,
    file_size_bytes: Math.max(0, Math.round(input.sizeBytes)),
    caption: input.caption || input.fileName,
    display_order: input.displayOrder,
    sort_order: input.displayOrder,
    is_cover: Boolean(input.isCover ?? (input.mediaType === 'image' && input.mediaCategory === 'exterior')),
    is_private: Boolean(input.isPrivate ?? false),
    resource_type: input.mediaType,
    format: ext,
  };
}

export function resolveValidAreaLabel(rawArea: unknown): LocationArea {
  const value = String(rawArea || '').trim();
  const validAreas: LocationArea[] = [
    'Uturu',
    'School Gate',
    'Back Gate',
    'Inside School',
    'Uturu Main Town',
    'Eke-Okigwe Axis',
  ];
  return (validAreas.find((a) => a.toLowerCase() === value.toLowerCase()) || 'Uturu') as LocationArea;
}
