import { GEOCODING_CONFIG } from '../config/mapsConfig.ts';
import {
  areCoordinatesNearlyIdentical,
  calculateHaversineDistanceMeters,
  isValidCoordinate,
  isWithinUturuArea,
  UTURU_AREA_BOUNDS,
  VERIFIED_ABSU_MAIN_GATE,
} from './maps.ts';

export interface UturuSearchPlace {
  id: string;
  label: string;
  subtitle: string;
  lat: number;
  lng: number;
  source: 'uturu_gazetteer' | 'photon' | 'nominatim';
  isSchoolGate?: boolean;
}

export interface UturuSearchOutcome {
  results: UturuSearchPlace[];
  usedLocalFallback: boolean;
  externalProviderFailed: boolean;
  errorMessage?: string;
}

export const OUTSIDE_UTURU_LOCATION_ERROR =
  'Your current location is outside the ABSU/Uturu area. If you are not physically at the lodge, search for its street or landmark and select the entrance on the map.';

interface GazetteerEntry extends UturuSearchPlace {
  keywords: string[];
}

/**
 * Verified ABSU & Uturu landmarks and lodge corridors.
 * Coordinates align with VERIFIED_ABSU_MAIN_GATE and OpenStreetMap Uturu nodes/ways.
 */
export const UTURU_GAZETTEER: GazetteerEntry[] = [
  {
    id: 'gaz_miracle_avenue',
    label: 'Miracle Avenue / ABSU Gate Axis',
    subtitle: 'Off-campus student lodge street near ABSU Gate, Uturu',
    lat: 5.8304,
    lng: 7.3911,
    source: 'uturu_gazetteer',
    isSchoolGate: false,
    keywords: ['miracle', 'miracle avenue', 'miracle ave', 'miracle road', 'absu gate'],
  },
  {
    id: 'gaz_okigwe_road',
    label: 'Okigwe Road Axis, Uturu',
    subtitle: 'Okigwe–Uturu Road lodge corridor, Uturu',
    lat: 5.834,
    lng: 7.386,
    source: 'uturu_gazetteer',
    isSchoolGate: false,
    keywords: ['okigwe', 'okigwe road', 'okigwe rd', 'okigwe junction'],
  },
  {
    id: 'gaz_back_gate',
    label: 'ABSU Back Gate / New Hostel Lane',
    subtitle: 'Back Gate student lodge axis, Uturu',
    lat: 5.8229,
    lng: 7.3992,
    source: 'uturu_gazetteer',
    isSchoolGate: false,
    keywords: ['back gate', 'backgate', 'new hostel', 'hostel lane', 'absu back gate'],
  },
  {
    id: 'gaz_matrix_front_gate',
    label: 'Front Gate Road / Matrix Lodge Axis',
    subtitle: 'Off ABSU Front Gate Road, Uturu',
    lat: 5.827644,
    lng: 7.398424,
    source: 'uturu_gazetteer',
    isSchoolGate: false,
    keywords: ['matrix', 'matrix lodge', 'front gate', 'front gate road'],
  },
  {
    id: 'gaz_absu_pavilion',
    label: 'ABSU Pavilion / Inside School Axis',
    subtitle: 'Abia State University campus road, Uturu',
    lat: 5.826681,
    lng: 7.39502,
    source: 'uturu_gazetteer',
    isSchoolGate: false,
    keywords: ['pavilion', 'pavillion', 'stadium', 'inside school', 'campus hostel'],
  },
  {
    id: 'gaz_absu_campus',
    label: 'Abia State University (ABSU) Campus',
    subtitle: 'Campus center & academic core, Uturu',
    lat: 5.823865,
    lng: 7.394007,
    source: 'uturu_gazetteer',
    isSchoolGate: false,
    keywords: ['abia state university', 'absu campus', 'absu'],
  },
  {
    id: 'gaz_uturu_town',
    label: 'Uturu Town / Central Junction',
    subtitle: 'Uturu, Isuikwuato LGA, Abia State',
    lat: 5.826547,
    lng: 7.42399,
    source: 'uturu_gazetteer',
    isSchoolGate: false,
    keywords: ['uturu town', 'uturu market', 'uturu junction', 'uturu', 'isuikwuato'],
  },
  {
    id: 'gaz_school_gate',
    label: 'ABSU Main Entrance / School Gate',
    subtitle: 'Official campus starting landmark (select lodge nearby)',
    lat: VERIFIED_ABSU_MAIN_GATE.lat,
    lng: VERIFIED_ABSU_MAIN_GATE.lng,
    source: 'uturu_gazetteer',
    isSchoolGate: true,
    keywords: ['school gate', 'main gate', 'main entrance', 'absu school gate', 'absu main gate'],
  },
];

function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchUturuGazetteer(query: string): UturuSearchPlace[] {
  const norm = normalizeSearchText(query);
  if (!norm) return [];

  const stopWords = new Set([
    'uturu',
    'abia',
    'nigeria',
    'road',
    'rd',
    'avenue',
    'ave',
    'street',
    'st',
    'lane',
    'lodge',
    'axis',
    'new',
    'off',
    'near',
    'no',
  ]);
  const tokens = norm.split(' ').filter((t) => t.length >= 2 && !stopWords.has(t));
  const scored: { entry: GazetteerEntry; score: number }[] = [];

  for (const entry of UTURU_GAZETTEER) {
    let score = 0;
    const normLabel = normalizeSearchText(entry.label);

    if (entry.keywords.some((kw) => kw === norm)) {
      score += 100;
    } else if (
      entry.keywords.some((kw) => kw !== 'uturu' && (norm.includes(kw) || kw.includes(norm)))
    ) {
      score += 75;
    } else if (normLabel.includes(norm)) {
      score += 60;
    } else if (tokens.length > 0) {
      const matchedTokens = tokens.filter(
        (tok) =>
          normLabel.includes(tok) ||
          entry.keywords.some((kw) => kw !== 'uturu' && kw.includes(tok))
      );
      if (matchedTokens.length > 0) {
        score += matchedTokens.length * 25;
      }
    }

    if (score > 0) {
      scored.push({ entry, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map(({ entry }) => ({
    id: entry.id,
    label: entry.label,
    subtitle: entry.subtitle,
    lat: entry.lat,
    lng: entry.lng,
    source: entry.source,
    isSchoolGate: entry.isSchoolGate,
  }));
}

function deduplicatePlaces(places: UturuSearchPlace[]): UturuSearchPlace[] {
  const out: UturuSearchPlace[] = [];
  for (const candidate of places) {
    if (!isValidCoordinate(candidate) || !isWithinUturuArea(candidate)) continue;
    const alreadyClose = out.some(
      (existing) => calculateHaversineDistanceMeters(existing, candidate) <= 35
    );
    if (!alreadyClose) {
      out.push(candidate);
    }
  }
  return out;
}

const searchCache = new Map<string, UturuSearchOutcome>();
let lastNominatimCallMs = 0;

export function clearUturuSearchCacheForTesting(): void {
  searchCache.clear();
  lastNominatimCallMs = 0;
}

export async function searchUturuPlaces(
  rawQuery: string,
  options?: {
    fetchImpl?: typeof fetch;
    gateOrigin?: { lat: number; lng: number };
    bypassCache?: boolean;
  }
): Promise<UturuSearchOutcome> {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return {
      results: [],
      usedLocalFallback: false,
      externalProviderFailed: false,
      errorMessage: 'Type a street, landmark, or lodge area in Uturu first.',
    };
  }

  const cacheKey = normalizeSearchText(trimmed);
  if (!options?.bypassCache && searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey)!;
  }

  const gateOrigin = options?.gateOrigin || VERIFIED_ABSU_MAIN_GATE;
  const fetchFn = options?.fetchImpl || fetch;
  const localMatches = matchUturuGazetteer(trimmed);
  const externalMatches: UturuSearchPlace[] = [];
  let externalProviderFailed = false;

  // Query Photon only on explicit search submission (never on every keystroke)
  try {
    const bboxParam = `${UTURU_AREA_BOUNDS.minLng},${UTURU_AREA_BOUNDS.minLat},${UTURU_AREA_BOUNDS.maxLng},${UTURU_AREA_BOUNDS.maxLat}`;
    const photonUrl = `${GEOCODING_CONFIG.primaryBaseUrl}?q=${encodeURIComponent(
      trimmed
    )}&lat=${gateOrigin.lat}&lon=${gateOrigin.lng}&bbox=${bboxParam}&limit=6&lang=en`;
    const res = await fetchFn(photonUrl, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Photon HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      features?: Array<{
        geometry?: { coordinates?: [number, number] };
        properties?: {
          osm_id?: number;
          name?: string;
          street?: string;
          city?: string;
          state?: string;
          countrycode?: string;
        };
      }>;
    };

    for (const f of json?.features || []) {
      const coords = f.geometry?.coordinates;
      if (!coords || coords.length < 2) continue;
      const lng = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!isValidCoordinate({ lat, lng }) || !isWithinUturuArea({ lat, lng })) continue;

      const props = f.properties || {};
      const label = props.name || props.street || trimmed;
      const subtitleParts = [props.street, props.city || 'Uturu', props.state || 'Abia'].filter(
        Boolean
      );
      externalMatches.push({
        id: `photon_${props.osm_id || `${lat.toFixed(5)}_${lng.toFixed(5)}`}`,
        label,
        subtitle: subtitleParts.join(', '),
        lat,
        lng,
        source: 'photon',
        isSchoolGate: areCoordinatesNearlyIdentical({ lat, lng }, gateOrigin, 15),
      });
    }
  } catch {
    externalProviderFailed = true;
  }

  // Respect 1 req/s Nominatim policy and query only if Photon failed or returned zero Uturu hits
  if (externalProviderFailed || (localMatches.length === 0 && externalMatches.length === 0)) {
    const nowMs = Date.now();
    if (nowMs - lastNominatimCallMs >= 1100) {
      lastNominatimCallMs = nowMs;
      try {
        const nomQuery = trimmed.toLowerCase().includes('uturu')
          ? trimmed
          : `${trimmed}, Uturu, Abia, Nigeria`;
        const viewbox = `${UTURU_AREA_BOUNDS.minLng},${UTURU_AREA_BOUNDS.maxLat},${UTURU_AREA_BOUNDS.maxLng},${UTURU_AREA_BOUNDS.minLat}`;
        const nomUrl = `${GEOCODING_CONFIG.fallbackBaseUrl}?q=${encodeURIComponent(
          nomQuery
        )}&format=jsonv2&countrycodes=ng&viewbox=${viewbox}&bounded=1&limit=5`;
        const res = await fetchFn(nomUrl, {
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          externalProviderFailed = false;
          const items = (await res.json()) as Array<{
            place_id?: number;
            name?: string;
            display_name?: string;
            lat?: string;
            lon?: string;
          }>;
          for (const item of items || []) {
            const lat = Number(item.lat);
            const lng = Number(item.lon);
            if (!isValidCoordinate({ lat, lng }) || !isWithinUturuArea({ lat, lng })) continue;
            externalMatches.push({
              id: `nom_${item.place_id || `${lat.toFixed(5)}_${lng.toFixed(5)}`}`,
              label: item.name || item.display_name?.split(',')[0] || trimmed,
              subtitle: item.display_name || 'Uturu, Abia State',
              lat,
              lng,
              source: 'nominatim',
              isSchoolGate: areCoordinatesNearlyIdentical({ lat, lng }, gateOrigin, 15),
            });
          }
        }
      } catch {
        // Keep externalProviderFailed flag
      }
    }
  }

  const combined = deduplicatePlaces([...localMatches, ...externalMatches]).slice(0, 6);

  let outcome: UturuSearchOutcome;
  if (combined.length > 0) {
    outcome = {
      results: combined,
      usedLocalFallback: externalMatches.length === 0 && localMatches.length > 0,
      externalProviderFailed,
    };
  } else if (externalProviderFailed) {
    outcome = {
      results: [],
      usedLocalFallback: false,
      externalProviderFailed: true,
      errorMessage:
        'Live street search is temporarily unavailable. You can pan/zoom the interactive map below and tap your lodge entrance directly, or search a landmark like Miracle Avenue, Okigwe Road, or Back Gate.',
    };
  } else {
    outcome = {
      results: [],
      usedLocalFallback: false,
      externalProviderFailed: false,
      errorMessage:
        `No exact match found in Uturu for "${trimmed}". Search a nearby landmark (Miracle Avenue, Okigwe Road, Back Gate) or tap the lodge building on the map.`,
    };
  }

  searchCache.set(cacheKey, outcome);
  return outcome;
}

export type GeolocationResultStatus =
  | 'accepted'
  | 'outside_uturu'
  | 'at_school_gate'
  | 'invalid_coords';

export interface EvaluatedGeolocationPosition {
  status: GeolocationResultStatus;
  lat?: number;
  lng?: number;
  accuracyMeters?: number;
  lowAccuracyWarning?: string;
  message?: string;
}

export function evaluateCurrentLocationPosition(
  coords: { latitude: number; longitude: number; accuracy?: number | null },
  gateOrigin: { lat: number; lng: number } = VERIFIED_ABSU_MAIN_GATE
): EvaluatedGeolocationPosition {
  const lat = Number(coords.latitude);
  const lng = Number(coords.longitude);
  const accuracyMeters =
    typeof coords.accuracy === 'number' && Number.isFinite(coords.accuracy)
      ? Math.round(coords.accuracy)
      : undefined;

  if (!isValidCoordinate({ lat, lng })) {
    return {
      status: 'invalid_coords',
      message: 'Could not read valid GPS coordinates from your device. Tap the lodge spot on the map instead.',
    };
  }

  if (!isWithinUturuArea({ lat, lng })) {
    return {
      status: 'outside_uturu',
      lat,
      lng,
      accuracyMeters,
      message: OUTSIDE_UTURU_LOCATION_ERROR,
    };
  }

  if (areCoordinatesNearlyIdentical({ lat, lng }, gateOrigin, 15)) {
    return {
      status: 'at_school_gate',
      lat,
      lng,
      accuracyMeters,
      message:
        'You appear to be right at ABSU School Gate. Move the green pin onto your actual lodge entrance nearby.',
    };
  }

  const lowAccuracyWarning =
    accuracyMeters && accuracyMeters > 250
      ? `Current location set (GPS accuracy ~${accuracyMeters}m). Drag the green pin or tap the map to fine-tune the exact lodge entrance.`
      : undefined;

  return {
    status: 'accepted',
    lat,
    lng,
    accuracyMeters,
    lowAccuracyWarning,
    message:
      lowAccuracyWarning ||
      'Lodge pin moved to your current location in Uturu. Tap or drag the green pin if you need to adjust it.',
  };
}

export function formatGeolocationFailureMessage(error: {
  code?: number;
  message?: string;
  isSecureContext?: boolean;
  hasGeolocationApi?: boolean;
}): string {
  if (error.hasGeolocationApi === false) {
    return 'Location access is not supported on this browser. Search your street or tap the lodge entrance on the map.';
  }
  if (error.isSecureContext === false) {
    return 'Current location requires a secure HTTPS connection. Search your street or tap the lodge entrance on the map.';
  }
  if (error.code === 1) {
    return 'Location permission was denied. Allow location access in your browser settings, or search your street and tap the map.';
  }
  if (error.code === 2) {
    return 'Your GPS/location is currently unavailable or turned off. Enable device location services, or search your street and tap the map.';
  }
  if (error.code === 3) {
    return 'Location lookup timed out waiting for a GPS fix. Try again outdoors, or search your street and tap the map.';
  }
  return 'Could not read your current location right now. Search your street or tap the lodge entrance on the map.';
}
