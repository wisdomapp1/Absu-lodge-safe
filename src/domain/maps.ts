import type { PlatformSettings } from './types.ts';

export type MapsTravelMode = 'WALKING' | 'DRIVING' | 'TWO_WHEELER';

/**
 * Verified single shared starting origin for all ABSU LodgeSafe lodges:
 * Abia State University (ABSU), Uturu — Main Entrance / School Gate.
 *
 * Verified against OpenStreetMap campus polygon (way 670770747), perimeter wall
 * (ways 670770751 & 670770753), dual entrance carriageway (ways 670770743 & 670770745),
 * Uturu campus-front secondary highway (way 278916291), and gate barrier nodes
 * 6281520812 (5.8278272, 7.3959344) and 6281520814 (5.8277393, 7.3959828).
 */
export const VERIFIED_ABSU_MAIN_GATE = {
  lat: 5.827783,
  lng: 7.395959,
  label: 'Abia State University (ABSU), Uturu — Main Entrance / School Gate',
  shortLabel: 'ABSU Uturu Main Gate',
  placeId: '',
  verificationSource:
    'OpenStreetMap campus gate barriers (nodes 6281520812 / 6281520814) at ABSU Uturu Main Entrance carriageway',
} as const;

/**
 * Former interior-campus placeholder coordinates that appeared near ABSU Stadium.
 * Retained strictly to detect unedited legacy rows during migration/validation.
 */
export const LEGACY_UNVERIFIED_GATE_COORDS = {
  lat: 5.8266,
  lng: 7.3958,
} as const;

export const UTURU_AREA_BOUNDS = {
  minLat: 5.75,
  maxLat: 5.92,
  minLng: 7.30,
  maxLng: 7.50,
} as const;

export const STREET_VIEW_STRICT_RADIUS_METERS = 90;

export function isValidCoordinate(
  coords?: { lat?: number | null; lng?: number | null } | null
): coords is { lat: number; lng: number } {
  if (!coords) return false;
  const lat = Number(coords.lat);
  const lng = Number(coords.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat === 0 && lng === 0) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function isWithinUturuArea(coords: { lat: number; lng: number }): boolean {
  return (
    coords.lat >= UTURU_AREA_BOUNDS.minLat &&
    coords.lat <= UTURU_AREA_BOUNDS.maxLat &&
    coords.lng >= UTURU_AREA_BOUNDS.minLng &&
    coords.lng <= UTURU_AREA_BOUNDS.maxLng
  );
}

export function calculateHaversineDistanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export function calculateHaversineDistanceKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  return calculateHaversineDistanceMeters(a, b) / 1000;
}

export function areCoordinatesNearlyIdentical(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
  thresholdMeters = 15
): boolean {
  if (!isValidCoordinate(a) || !isValidCoordinate(b)) return false;
  return calculateHaversineDistanceMeters(a, b) <= thresholdMeters;
}

export function resolveActiveGateOrigin(settings?: Partial<PlatformSettings> | null): {
  lat: number;
  lng: number;
  label: string;
  placeId?: string;
} {
  const lat = Number(settings?.absuMainGateLat);
  const lng = Number(settings?.absuMainGateLng);
  if (isValidCoordinate({ lat, lng })) {
    return {
      lat,
      lng,
      label: settings?.absuMainGateLabel?.trim() || VERIFIED_ABSU_MAIN_GATE.label,
      placeId: settings?.absuMainGatePlaceId?.trim() || undefined,
    };
  }
  return {
    lat: VERIFIED_ABSU_MAIN_GATE.lat,
    lng: VERIFIED_ABSU_MAIN_GATE.lng,
    label: VERIFIED_ABSU_MAIN_GATE.label,
    placeId: VERIFIED_ABSU_MAIN_GATE.placeId || undefined,
  };
}

export function validateAgentLodgeLocation(params: {
  preciseAddress: string;
  coordinates?: { lat?: number | null; lng?: number | null } | null;
  pinConfirmed: boolean;
  gateOrigin?: { lat: number; lng: number };
}): { valid: boolean; error?: string } {
  if (!params.preciseAddress || params.preciseAddress.trim().length < 5) {
    return {
      valid: false,
      error: 'Please enter the precise lodge street address or landmark in Uturu (at least 5 characters).',
    };
  }

  if (!isValidCoordinate(params.coordinates)) {
    return {
      valid: false,
      error: 'Please drop or position the lodge entrance pin on the map before submitting.',
    };
  }

  if (!isWithinUturuArea(params.coordinates)) {
    return {
      valid: false,
      error: 'The selected pin lies outside the Uturu / ABSU campus corridor. Position the pin at the actual lodge entrance in Uturu.',
    };
  }

  const gate = params.gateOrigin || VERIFIED_ABSU_MAIN_GATE;
  if (areCoordinatesNearlyIdentical(params.coordinates, gate, 15)) {
    return {
      valid: false,
      error: 'Lodge coordinates cannot stay on the ABSU Main Gate checkpoint. Move the pin to the exact lodge entrance.',
    };
  }

  if (!params.pinConfirmed) {
    return {
      valid: false,
      error: 'Please check the confirmation box confirming that the map pin marks the exact lodge entrance.',
    };
  }

  return { valid: true };
}

export function buildOfficialGoogleMapsDirectionsUrl(params: {
  originLat: number;
  originLng: number;
  originPlaceId?: string;
  destLat: number;
  destLng: number;
  travelMode?: MapsTravelMode | 'walking' | 'driving' | 'two-wheeler';
}): string {
  const rawMode = String(params.travelMode || 'DRIVING').toUpperCase();
  const googleTravelMode =
    rawMode === 'WALKING'
      ? 'walking'
      : // Google Maps Universal URLs API supports driving | walking | bicycling | transit
        'driving';

  const search = new URLSearchParams({
    api: '1',
    origin: `${params.originLat},${params.originLng}`,
    destination: `${params.destLat},${params.destLng}`,
    travelmode: googleTravelMode,
  });

  if (params.originPlaceId && params.originPlaceId.trim()) {
    search.set('origin_place_id', params.originPlaceId.trim());
  }

  return `https://www.google.com/maps/dir/?${search.toString()}`;
}

export function buildGoogleStreetViewPanoramaUrl(lat: number, lng: number): string {
  const search = new URLSearchParams({
    api: '1',
    map_action: 'pano',
    viewpoint: `${lat},${lng}`,
  });
  return `https://www.google.com/maps/@?${search.toString()}`;
}
