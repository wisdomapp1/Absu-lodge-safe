// Source: Google Maps Platform Code Assist
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Bike,
  Camera,
  Car,
  Check,
  ChevronDown,
  Compass,
  Expand,
  ExternalLink,
  Footprints,
  LocateFixed,
  MapPin,
  Navigation,
  Play,
  Route as RouteIcon,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { PropertyListing, PropertyMediaItem, StorageBucketName } from '../domain/types';
import {
  areCoordinatesNearlyIdentical,
  buildGoogleMapsNavigationUrl,
  buildGoogleMapsViewLocationUrl,
  buildGoogleStreetViewPanoramaUrl,
  buildOfficialGoogleMapsDirectionsUrl,
  calculateHaversineDistanceKm,
  calculateHaversineDistanceMeters,
  isDistinctLodgeEntranceCoordinate,
  isValidCoordinate,
  isWithinUturuArea,
  type MapsTravelMode,
  STREET_VIEW_STRICT_RADIUS_METERS,
  VERIFIED_ABSU_MAIN_GATE,
} from '../domain/maps';
import {
  evaluateCurrentLocationPosition,
  formatGeolocationFailureMessage,
  searchUturuPlaces,
  type UturuSearchPlace,
} from '../domain/uturuSearch';
import { UturuInteractiveMap } from './UturuInteractiveMap';
import { SignedStorageImage, SignedStorageVideo } from './SignedStorageMedia';

const ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

function getBrowserMapsApiKey(): string {
  const key =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)
      : undefined;
  if (!key || key.includes('YOUR_') || key.includes('MY_') || key.includes('PLACEHOLDER')) {
    return '';
  }
  return key.trim();
}

interface RouteOverlayState {
  status: 'idle' | 'loading' | 'ready' | 'unavailable' | 'error';
  distanceText: string;
  durationText: string;
  steps: string[];
  message?: string;
}

interface RouteOverlayProps {
  origin: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  travelMode: MapsTravelMode;
  onRouteComputed: (info: RouteOverlayState) => void;
}

interface RoutePolylineLike {
  setMap: (map: unknown) => void;
}

interface LatLngBoundsLiteralLike {
  east: number;
  north: number;
  south: number;
  west: number;
}

function DirectionsRouteOverlay({
  origin,
  destination,
  travelMode,
  onRouteComputed,
}: RouteOverlayProps) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes') as unknown as {
    Route?: {
      computeRoutes: (req: Record<string, unknown>) => Promise<{
        routes?: Array<{
          distanceMeters?: number;
          durationMillis?: number;
          localizedValues?: { distance?: string; duration?: string };
          viewport?: LatLngBoundsLiteralLike;
          legs?: Array<{
            steps?: Array<{ navigationInstruction?: { instructions?: string } }>;
          }>;
          createPolylines?: (opts?: Record<string, unknown>) => RoutePolylineLike[];
        }>;
      }>;
    };
  } | null;

  const onRouteComputedRef = useRef(onRouteComputed);
  useEffect(() => {
    onRouteComputedRef.current = onRouteComputed;
  });

  const lastFetchedKeyRef = useRef<string | null>(null);
  const requestIdRef = useRef(0);
  const polylinesRef = useRef<RoutePolylineLike[]>([]);

  const clearPolylines = useCallback(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
  }, []);

  useEffect(() => {
    if (!map) return;
    if (!isValidCoordinate(origin) || !isValidCoordinate(destination)) return;

    const bounds = {
      south: Math.min(origin.lat, destination.lat) - 0.0012,
      north: Math.max(origin.lat, destination.lat) + 0.0012,
      west: Math.min(origin.lng, destination.lng) - 0.0012,
      east: Math.max(origin.lng, destination.lng) + 0.0012,
    };
    map.fitBounds(bounds, 48);
  }, [map, origin.lat, origin.lng, destination.lat, destination.lng]);

  useEffect(() => {
    const RouteClass = routesLib?.Route;
    if (!map || !RouteClass) return;
    if (!isValidCoordinate(origin) || !isValidCoordinate(destination)) return;

    const requestKey = `${origin.lat.toFixed(6)},${origin.lng.toFixed(6)}->${destination.lat.toFixed(6)},${destination.lng.toFixed(6)}:${travelMode}`;
    if (lastFetchedKeyRef.current === requestKey) return;
    lastFetchedKeyRef.current = requestKey;
    const requestId = ++requestIdRef.current;

    clearPolylines();
    onRouteComputedRef.current({
      status: 'loading',
      distanceText: '',
      durationText: '',
      steps: [],
    });

    (async () => {
      try {
        const response = await RouteClass.computeRoutes({
          origin: { lat: origin.lat, lng: origin.lng },
          destination: { lat: destination.lat, lng: destination.lng },
          travelMode,
          fields: ['path', 'legs', 'distanceMeters', 'durationMillis', 'localizedValues', 'viewport'],
        });

        if (requestId !== requestIdRef.current) return;
        const route = response?.routes?.[0];
        if (!route) {
          onRouteComputedRef.current({
            status: 'unavailable',
            distanceText: '',
            durationText: '',
            steps: [],
            message:
              travelMode === 'TWO_WHEELER'
                ? 'Two-wheeler routing is not currently available on this Uturu road segment. Switch to Walk or Drive, or open Google Maps.'
                : 'No drivable or walkable road route was returned for this coordinate pair. Open Google Maps for live navigation.',
          });
          return;
        }

        if (route.createPolylines) {
          const strokeColor =
            travelMode === 'WALKING'
              ? '#15803D'
              : travelMode === 'TWO_WHEELER'
              ? '#D97706'
              : '#111827';
          const created = route.createPolylines({
            polylineOptions: {
              strokeColor,
              strokeWeight: 5,
              strokeOpacity: 0.88,
            },
          });
          polylinesRef.current = created;
          created.forEach((p) => p.setMap(map));
        }

        if (route.viewport) {
          map.fitBounds(route.viewport, 48);
        }

        const km =
          route.localizedValues?.distance ||
          (typeof route.distanceMeters === 'number' && route.distanceMeters > 0
            ? `${(route.distanceMeters / 1000).toFixed(2)} km`
            : '');
        const mins =
          route.localizedValues?.duration ||
          (typeof route.durationMillis === 'number' && route.durationMillis > 0
            ? `${Math.max(1, Math.round(route.durationMillis / 60000))} mins`
            : '');

        const steps: string[] = [];
        route.legs?.[0]?.steps?.forEach((st) => {
          const text = st.navigationInstruction?.instructions;
          if (text) steps.push(text);
        });

        onRouteComputedRef.current({
          status: km || mins ? 'ready' : 'unavailable',
          distanceText: km,
          durationText: mins,
          steps: steps.slice(0, 6),
        });
      } catch (err: unknown) {
        if (requestId !== requestIdRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429') || msg.includes('QUOTA')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onRouteComputedRef.current({
          status: 'error',
          distanceText: '',
          durationText: '',
          steps: [],
          message:
            travelMode === 'TWO_WHEELER'
              ? 'Two-wheeler route estimation is unavailable for this location. Try Walk or Drive, or open Google Maps directly.'
              : 'Live Google route estimate could not be calculated right now. Use Get Directions in Google Maps below.',
        });
      }
    })();

    return () => {
      clearPolylines();
      if (lastFetchedKeyRef.current === requestKey) {
        lastFetchedKeyRef.current = null;
      }
    };
  }, [map, routesLib, origin.lat, origin.lng, destination.lat, destination.lng, travelMode, clearPolylines]);

  return null;
}

function StreetViewPanel({ location }: { location: { lat: number; lng: number } }) {
  const streetViewLib = useMapsLibrary('streetView') as unknown as {
    StreetViewService?: new () => {
      getPanorama: (
        req: { location: { lat: number; lng: number }; radius: number; preference?: string },
        cb: (
          data: {
            location?: {
              pano?: string;
              description?: string;
              latLng?: { lat: () => number; lng: () => number } | { lat: number; lng: number };
            };
          } | null,
          status: string
        ) => void
      ) => void;
    };
    StreetViewPanorama?: new (
      el: HTMLElement,
      opts: Record<string, unknown>
    ) => unknown;
  } | null;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastKeyRef = useRef<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'available' | 'unavailable'>('loading');
  const [matchedDistanceM, setMatchedDistanceM] = useState<number | null>(null);
  const [panoDescription, setPanoDescription] = useState<string>('');

  useEffect(() => {
    if (!streetViewLib?.StreetViewService || !streetViewLib?.StreetViewPanorama) return;
    if (!isValidCoordinate(location)) {
      setStatus('unavailable');
      return;
    }

    const key = `${location.lat.toFixed(6)},${location.lng.toFixed(6)}`;
    if (lastKeyRef.current === key) return;
    lastKeyRef.current = key;

    let cancelled = false;
    setStatus('loading');
    setMatchedDistanceM(null);
    setPanoDescription('');
    if (containerRef.current) {
      containerRef.current.innerHTML = '';
    }

    const svc = new streetViewLib.StreetViewService();
    svc.getPanorama(
      {
        location,
        radius: STREET_VIEW_STRICT_RADIUS_METERS,
        preference: 'nearest',
      },
      (data, svStatus) => {
        if (cancelled) return;
        const rawLatLng = data?.location?.latLng;
        if (svStatus === 'OK' && rawLatLng && containerRef.current && streetViewLib.StreetViewPanorama) {
          const panoLat =
            typeof (rawLatLng as { lat: unknown }).lat === 'function'
              ? (rawLatLng as { lat: () => number }).lat()
              : Number((rawLatLng as { lat: number }).lat);
          const panoLng =
            typeof (rawLatLng as { lng: unknown }).lng === 'function'
              ? (rawLatLng as { lng: () => number }).lng()
              : Number((rawLatLng as { lng: number }).lng);

          const distanceM = calculateHaversineDistanceMeters(location, {
            lat: panoLat,
            lng: panoLng,
          });

          // Never display distant unrelated highway Street View panoramas
          if (!Number.isFinite(distanceM) || distanceM > STREET_VIEW_STRICT_RADIUS_METERS) {
            setStatus('unavailable');
            return;
          }

          setMatchedDistanceM(Math.round(distanceM));
          setPanoDescription(data?.location?.description || '');
          setStatus('available');
          containerRef.current.innerHTML = '';
          new streetViewLib.StreetViewPanorama(containerRef.current, {
            position: rawLatLng,
            pov: { heading: 120, pitch: 5 },
            zoom: 1,
            addressControl: false,
          });
        } else {
          setStatus('unavailable');
        }
      }
    );

    return () => {
      cancelled = true;
      lastKeyRef.current = null;
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
    };
  }, [streetViewLib, location.lat, location.lng]);

  const streetViewHref = buildGoogleStreetViewPanoramaUrl(location.lat, location.lng);

  return (
    <div className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-white">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-[#16A34A]" />
          <span className="text-xs font-bold text-[#111827]">
            Google Street View (Adjacent Street Coverage)
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono text-slate-500">
            {status === 'available'
              ? `Available (${matchedDistanceM ?? 0}m from pin)`
              : status === 'loading'
              ? 'Checking Uturu coverage...'
              : 'Unavailable on this street'}
          </span>
          {status === 'available' && (
            <a
              href={streetViewHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#15803D] bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
            >
              <span>Open Street View</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </div>

      <div
        ref={containerRef}
        className={`w-full ${status === 'available' ? 'h-56 sm:h-64' : 'hidden'}`}
      />

      {status === 'available' && panoDescription && (
        <div className="px-4 py-2 bg-white border-t border-slate-200 text-[11px] text-slate-600">
          Nearby Google Street View capture: <strong className="text-[#111827]">{panoDescription}</strong>. Compare with the agent-uploaded entrance &amp; road photos above.
        </div>
      )}

      {status !== 'available' && (
        <div className="p-4 text-xs text-slate-600 space-y-1.5">
          <p className="font-semibold text-[#111827]">
            {status === 'loading'
              ? `Checking Google Street View within ${STREET_VIEW_STRICT_RADIUS_METERS}m of this lodge pin...`
              : 'Google Street View imagery is not available right at this lodge’s street.'}
          </p>
          <p>
            Many off-campus Uturu residential lanes do not yet have Street View car coverage. Rely on the{' '}
            <strong>Verified Agent Approach-Road Photos</strong> and <strong>Lodge Exterior Photos</strong> above to inspect the road surface and building front.
          </p>
        </div>
      )}
    </div>
  );
}

interface LodgeDirectionsProps {
  property: PropertyListing;
  originLat: number;
  originLng: number;
  originLabel: string;
  originPlaceId?: string;
}

export function LodgeDirectionsAndStreetView({
  property,
  originLat,
  originLng,
  originLabel,
  originPlaceId,
}: LodgeDirectionsProps) {
  const apiKey = useMemo(() => getBrowserMapsApiKey(), []);
  const [travelMode, setTravelMode] = useState<MapsTravelMode>('WALKING');
  const [routeMeta, setRouteMeta] = useState<RouteOverlayState>({
    status: 'idle',
    distanceText: '',
    durationText: '',
    steps: [],
  });
  const [activeRoadIdx, setActiveRoadIdx] = useState(0);
  const [lightboxItem, setLightboxItem] = useState<{
    url: string;
    caption: string;
    label: string;
    storageBucket?: StorageBucketName;
    storagePath?: string;
  } | null>(null);

  const effectiveOrigin = useMemo(
    () =>
      isValidCoordinate({ lat: originLat, lng: originLng })
        ? { lat: originLat, lng: originLng }
        : { lat: VERIFIED_ABSU_MAIN_GATE.lat, lng: VERIFIED_ABSU_MAIN_GATE.lng },
    [originLat, originLng]
  );

  const hasValidDestCoords = isDistinctLodgeEntranceCoordinate(
    property.coordinates,
    effectiveOrigin
  );

  // Genuine agent-uploaded approach-road media only (zero cover-photo fabrication)
  const roadItems: PropertyMediaItem[] = useMemo(() => {
    const combined: PropertyMediaItem[] = [];
    const seenIds = new Set<string>();
    for (const item of [...(property.roadMedia || []), ...(property.media || [])]) {
      if (item.category === 'road' && item.url && !seenIds.has(item.id)) {
        seenIds.add(item.id);
        combined.push(item);
      }
    }
    return combined;
  }, [property.roadMedia, property.media]);

  // Genuine lodge exterior photographs for physical building comparison
  const exteriorPhotos: PropertyMediaItem[] = useMemo(
    () => (property.media || []).filter((m) => m.type === 'image' && m.category === 'exterior' && m.url),
    [property.media]
  );

  const safeRoadIdx = roadItems.length > 0 ? Math.min(activeRoadIdx, roadItems.length - 1) : 0;
  const activeRoadItem = roadItems[safeRoadIdx];

  const viewInGoogleMapsUrl = hasValidDestCoords
    ? buildGoogleMapsViewLocationUrl(property.coordinates, effectiveOrigin)
    : null;

  const getDirectionsUrl = hasValidDestCoords
    ? buildGoogleMapsNavigationUrl(property.coordinates, {
        travelMode: 'driving',
        gateOrigin: effectiveOrigin,
      })
    : null;

  const gateOriginDirectionsHref = hasValidDestCoords
    ? buildOfficialGoogleMapsDirectionsUrl({
        originLat: effectiveOrigin.lat,
        originLng: effectiveOrigin.lng,
        originPlaceId,
        destLat: property.coordinates.lat,
        destLng: property.coordinates.lng,
        travelMode,
      })
    : null;

  const straightLineKm = useMemo(() => {
    if (!hasValidDestCoords) return null;
    return calculateHaversineDistanceKm(effectiveOrigin, property.coordinates);
  }, [hasValidDestCoords, effectiveOrigin, property.coordinates]);

  useEffect(() => {
    setActiveRoadIdx(0);
  }, [property.propertyId]);

  const savedVerifiedDistance =
    property.distanceFromGateKm && property.distanceFromGateKm > 0
      ? `${property.distanceFromGateKm.toFixed(2)} km`
      : '';
  const savedVerifiedDuration =
    travelMode === 'WALKING' && property.estimatedWalkMins && property.estimatedWalkMins > 0
      ? `${property.estimatedWalkMins} mins walk`
      : travelMode === 'DRIVING' && property.estimatedDriveMins && property.estimatedDriveMins > 0
      ? `${property.estimatedDriveMins} mins drive`
      : '';

  const shownDistance = routeMeta.distanceText || savedVerifiedDistance;
  const shownDuration = routeMeta.durationText || savedVerifiedDuration;
  const travelModeLabel =
    travelMode === 'WALKING' ? 'Walking' : travelMode === 'TWO_WHEELER' ? 'Two-Wheeler' : 'Driving';

  return (
    <section
      aria-labelledby="location-street-view-directions-heading"
      className="border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-5 bg-white"
    >
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-wider uppercase text-[#16A34A] inline-flex items-center gap-1.5">
              <Navigation className="w-3.5 h-3.5" />
              <span id="location-street-view-directions-heading">
                LOCATION, STREET VIEW &amp; DIRECTIONS
              </span>
            </p>
            <h2 className="text-lg font-display font-bold text-[#111827] mt-1">
              From {originLabel} to {property.title}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Axis: <strong>{property.locationArea}, Uturu</strong> · Official Campus Origin:{' '}
              <span className="font-mono">
                {effectiveOrigin.lat.toFixed(5)}°N, {effectiveOrigin.lng.toFixed(5)}°E
              </span>
            </p>
          </div>

          <div className="inline-flex p-1 bg-slate-100 rounded-xl text-xs font-semibold self-start shrink-0">
            <button
              type="button"
              onClick={() => setTravelMode('WALKING')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg transition-colors ${
                travelMode === 'WALKING' ? 'bg-white text-[#111827] shadow-sm' : 'text-slate-600'
              }`}
            >
              <Footprints className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>Walk</span>
            </button>
            <button
              type="button"
              onClick={() => setTravelMode('DRIVING')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg transition-colors ${
                travelMode === 'DRIVING' ? 'bg-white text-[#111827] shadow-sm' : 'text-slate-600'
              }`}
            >
              <Car className="w-3.5 h-3.5 text-[#111827]" />
              <span>Drive</span>
            </button>
            <button
              type="button"
              onClick={() => setTravelMode('TWO_WHEELER')}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg transition-colors ${
                travelMode === 'TWO_WHEELER' ? 'bg-white text-[#111827] shadow-sm' : 'text-slate-600'
              }`}
            >
              <Bike className="w-3.5 h-3.5 text-amber-600" />
              <span>2-Wheeler</span>
            </button>
          </div>
        </div>

        {/* Student External Google Maps Actions (Strictly Exact Entrance Coordinates) */}
        <div className="space-y-2">
          {hasValidDestCoords && viewInGoogleMapsUrl && getDirectionsUrl ? (
            <>
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5">
                <a
                  href={viewInGoogleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-bold text-[#111827] bg-white hover:bg-slate-100 border border-slate-300 rounded-xl shadow-sm transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span>View in Google Maps</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                </a>
                <a
                  href={getDirectionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl shadow-sm transition-colors"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>Get Directions</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>Opens externally in the Google Maps app or your mobile browser.</span>
                {gateOriginDirectionsHref && (
                  <a
                    href={gateOriginDirectionsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#15803D] hover:underline inline-flex items-center gap-1"
                  >
                    <span>Directions from ABSU School Gate in Google Maps</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </>
          ) : (
            <div className="w-full bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-950">
              Lodge location is unavailable — the exact entrance coordinates have not been verified yet. Ask the agent or SUG team to confirm the entrance pin.
            </div>
          )}
        </div>
      </div>

      {/* Distance & Travel Time Readout (Strictly Real Calculated Values Only) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-3.5">
        <div>
          <p className="text-slate-500">Origin Point</p>
          <p className="font-semibold text-[#111827] mt-0.5 line-clamp-2">{originLabel}</p>
        </div>
        <div>
          <p className="text-slate-500">
            {shownDistance ? 'Route Distance' : 'Straight-Line Distance'}
          </p>
          <p className="font-mono font-bold text-[#111827] tabular-nums mt-0.5">
            {routeMeta.status === 'loading'
              ? 'Calculating...'
              : shownDistance
              ? shownDistance
              : straightLineKm !== null
              ? `${straightLineKm.toFixed(2)} km (crow-flies)`
              : 'Unavailable'}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Est. {travelModeLabel} Time</p>
          <p className="font-mono font-bold text-[#15803D] tabular-nums mt-0.5">
            {routeMeta.status === 'loading'
              ? 'Calculating...'
              : shownDuration
              ? shownDuration
              : 'Open Google Maps'}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Entrance Pin Status</p>
          <p
            className={`font-semibold inline-flex items-center gap-1 mt-0.5 ${
              property.entranceVerified ? 'text-[#15803D]' : 'text-amber-800'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>
              {property.entranceVerified
                ? 'Verified Entrance Pin'
                : property.mapsVerificationStatus || 'Pending Pin Audit'}
            </span>
          </p>
        </div>
      </div>

      {(routeMeta.status === 'unavailable' || routeMeta.status === 'error') && routeMeta.message && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 text-xs text-amber-950">
          {routeMeta.message}
        </div>
      )}

      {/* Interactive Google Map + Route Polylines */}
      {hasValidDestCoords && (
        apiKey ? (
          <APIProvider
            apiKey={apiKey}
            libraries={['routes', 'places', 'streetView', 'marker']}
            region="NG"
            language="en"
          >
            <div className="space-y-4">
              <div className="h-64 sm:h-80 w-full rounded-2xl overflow-hidden border border-slate-200">
                <GoogleMap
                  defaultCenter={property.coordinates}
                  defaultZoom={16.5}
                  defaultMapTypeId="hybrid"
                  mapId="DEMO_MAP_ID"
                  internalUsageAttributionIds={ATTRIBUTION_IDS}
                  gestureHandling="greedy"
                  zoomControl={true}
                  fullscreenControl={true}
                  mapTypeControl={true}
                  streetViewControl={false}
                  className="w-full h-full"
                >
                  <AdvancedMarker position={effectiveOrigin} title={originLabel}>
                    <Pin background="#111827" glyphColor="#ffffff" borderColor="#111827" />
                  </AdvancedMarker>
                  <AdvancedMarker position={property.coordinates} title={property.title}>
                    <Pin background="#16A34A" glyphColor="#ffffff" borderColor="#15803D" />
                  </AdvancedMarker>
                  <DirectionsRouteOverlay
                    origin={effectiveOrigin}
                    destination={property.coordinates}
                    travelMode={travelMode}
                    onRouteComputed={setRouteMeta}
                  />
                </GoogleMap>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 px-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#111827] inline-block" />
                  <span>Origin: {originLabel}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A] inline-block" />
                  <span>
                    Destination: {property.title} ({property.coordinates.lat.toFixed(5)},{' '}
                    {property.coordinates.lng.toFixed(5)})
                  </span>
                </span>
              </div>

              {routeMeta.steps.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                  <p className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
                    <RouteIcon className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span>Turn-by-Turn {travelModeLabel} Route Summary</span>
                  </p>
                  <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-700">
                    {routeMeta.steps.map((step, idx) => (
                      <li key={idx}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}

              {/* Priority 1: Genuine Agent-Uploaded Approach Road Photos & Video */}
              <div className="border-t border-slate-200 pt-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#15803D] inline-flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5" />
                      <span>Priority 1 · Verified Agent Approach-Road Media</span>
                    </p>
                    <h3 className="text-base font-display font-bold text-[#111827] mt-0.5">
                      Approach Road to This Lodge
                    </h3>
                  </div>
                  {roadItems.length > 0 && (
                    <span className="text-xs font-mono text-slate-500">
                      {safeRoadIdx + 1} / {roadItems.length} Road Capture(s)
                    </span>
                  )}
                </div>

                {roadItems.length === 0 ? (
                  <div className="border border-dashed border-slate-300 rounded-2xl p-4 bg-slate-50 text-xs text-slate-600">
                    No approach-road photos or videos have been uploaded for this listing yet. Compare the exterior lodge photos below and open Google Maps before inspecting.
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
                    <div className="aspect-[16/9] bg-slate-900 relative">
                      {activeRoadItem.type === 'video' ? (
                        <SignedStorageVideo
                          controls
                          playsInline
                          src={activeRoadItem.url}
                          storageBucket={activeRoadItem.storageBucket}
                          storagePath={activeRoadItem.storagePath}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <>
                          <SignedStorageImage
                            src={activeRoadItem.url}
                            storageBucket={activeRoadItem.storageBucket}
                            storagePath={activeRoadItem.storagePath}
                            alt={activeRoadItem.caption || `Approach road to ${property.title}`}
                            onClick={() =>
                              setLightboxItem({
                                url: activeRoadItem.url,
                                caption: activeRoadItem.caption,
                                label: 'Verified Agent Approach-Road Photo',
                                storageBucket: activeRoadItem.storageBucket,
                                storagePath: activeRoadItem.storagePath,
                              })
                            }
                            className="w-full h-full object-cover cursor-zoom-in"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxItem({
                                url: activeRoadItem.url,
                                caption: activeRoadItem.caption,
                                label: 'Verified Agent Approach-Road Photo',
                                storageBucket: activeRoadItem.storageBucket,
                                storagePath: activeRoadItem.storagePath,
                              })
                            }
                            className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-black/75 text-white text-[11px] font-semibold rounded-lg hover:bg-black"
                          >
                            <Expand className="w-3.5 h-3.5" />
                            <span>Enlarge</span>
                          </button>
                        </>
                      )}
                      <span className="absolute bottom-3 left-3 px-2.5 py-1 bg-black/75 text-white text-[11px] font-semibold rounded-lg">
                        {activeRoadItem.type === 'video'
                          ? 'Agent Approach-Road Video'
                          : 'Verified Agent Approach-Road Photo'}
                      </span>
                    </div>
                    <div className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <p className="text-slate-700 font-medium">{activeRoadItem.caption}</p>
                      {roadItems.length > 1 && (
                        <div className="flex flex-wrap gap-1.5 shrink-0">
                          {roadItems.map((item, idx) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => setActiveRoadIdx(idx)}
                              className={`px-2.5 py-1 rounded-lg font-mono text-[11px] border ${
                                safeRoadIdx === idx
                                  ? 'bg-[#16A34A] text-white border-[#16A34A]'
                                  : 'bg-slate-50 text-slate-700 border-slate-200'
                              }`}
                            >
                              {item.type === 'video' ? (
                                <span className="inline-flex items-center gap-1">
                                  <Play className="w-3 h-3" /> Video
                                </span>
                              ) : (
                                `Road ${idx + 1}`
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Priority 2: Google Street View Panorama (Only when verified within 90m) */}
              <StreetViewPanel location={property.coordinates} />
            </div>
          </APIProvider>
        ) : (
          <div className="space-y-4">
            <UturuInteractiveMap
              mode="preview"
              gateOrigin={{
                lat: effectiveOrigin.lat,
                lng: effectiveOrigin.lng,
                label: originLabel,
              }}
              pinCoords={property.coordinates}
              hasSelectedPin={true}
              lodgeTitle={property.title}
              fullscreenFooterActions={
                viewInGoogleMapsUrl && getDirectionsUrl ? (
                  <>
                    <a
                      href={viewInGoogleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs font-bold text-[#111827] bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xl"
                    >
                      <MapPin className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>View in Google Maps</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={getDirectionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      <span>Get Directions</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </>
                ) : undefined
              }
            />

            <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600 px-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#111827] inline-block" />
                <span>Origin: {originLabel}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A] inline-block" />
                <span>
                  Destination: {property.title} ({property.locationArea}, Uturu)
                </span>
              </span>
            </div>

            {/* Priority 1: Genuine Agent-Uploaded Approach Road Photos & Video */}
            <div className="border-t border-slate-200 pt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[#15803D] inline-flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5" />
                    <span>Priority 1 · Verified Agent Approach-Road Media</span>
                  </p>
                  <h3 className="text-base font-display font-bold text-[#111827] mt-0.5">
                    Approach Road to This Lodge
                  </h3>
                </div>
                {roadItems.length > 0 && (
                  <span className="text-xs font-mono text-slate-500">
                    {safeRoadIdx + 1} / {roadItems.length} Road Capture(s)
                  </span>
                )}
              </div>

              {roadItems.length === 0 ? (
                <div className="border border-dashed border-slate-300 rounded-2xl p-4 bg-slate-50 text-xs text-slate-600">
                  No approach-road photos or videos have been uploaded for this listing yet. Compare the exterior lodge photos below and open Google Maps before inspecting.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
                  <div className="aspect-[16/9] bg-slate-900 relative">
                    {activeRoadItem.type === 'video' ? (
                      <SignedStorageVideo
                        controls
                        playsInline
                        src={activeRoadItem.url}
                        storageBucket={activeRoadItem.storageBucket}
                        storagePath={activeRoadItem.storagePath}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <>
                        <SignedStorageImage
                          src={activeRoadItem.url}
                          storageBucket={activeRoadItem.storageBucket}
                          storagePath={activeRoadItem.storagePath}
                          alt={activeRoadItem.caption || `Approach road to ${property.title}`}
                          onClick={() =>
                            setLightboxItem({
                              url: activeRoadItem.url,
                              caption: activeRoadItem.caption,
                              label: 'Verified Agent Approach-Road Photo',
                              storageBucket: activeRoadItem.storageBucket,
                              storagePath: activeRoadItem.storagePath,
                            })
                          }
                          className="w-full h-full object-cover cursor-zoom-in"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxItem({
                              url: activeRoadItem.url,
                              caption: activeRoadItem.caption,
                              label: 'Verified Agent Approach-Road Photo',
                              storageBucket: activeRoadItem.storageBucket,
                              storagePath: activeRoadItem.storagePath,
                            })
                          }
                          className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-black/75 text-white text-[11px] font-semibold rounded-lg hover:bg-black"
                        >
                          <Expand className="w-3.5 h-3.5" />
                          <span>Enlarge</span>
                        </button>
                      </>
                    )}
                    <span className="absolute bottom-3 left-3 px-2.5 py-1 bg-black/75 text-white text-[11px] font-semibold rounded-lg">
                      {activeRoadItem.type === 'video'
                        ? 'Agent Approach-Road Video'
                        : 'Verified Agent Approach-Road Photo'}
                    </span>
                  </div>
                  <div className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <p className="text-slate-700 font-medium">{activeRoadItem.caption}</p>
                    {roadItems.length > 1 && (
                      <div className="flex flex-wrap gap-1.5 shrink-0">
                        {roadItems.map((item, idx) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setActiveRoadIdx(idx)}
                            className={`px-2.5 py-1 rounded-lg font-mono text-[11px] border ${
                              safeRoadIdx === idx
                                ? 'bg-[#16A34A] text-white border-[#16A34A]'
                                : 'bg-slate-50 text-slate-700 border-slate-200'
                            }`}
                          >
                            {item.type === 'video' ? (
                              <span className="inline-flex items-center gap-1">
                                <Play className="w-3 h-3" /> Video
                              </span>
                            ) : (
                              `Road ${idx + 1}`
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )
      )}

      {/* Lodge Exterior Building Comparison (paired with map location) */}
      {exteriorPhotos.length > 0 && (
        <div className="border-t border-slate-200 pt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#111827]">
              Compare Lodge Exterior Building With Destination Pin
            </p>
            <span className="text-[11px] text-slate-500">Tap any exterior photo to enlarge</span>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
            {exteriorPhotos.slice(0, 5).map((photo) => (
              <button
                key={photo.id}
                type="button"
                onClick={() =>
                  setLightboxItem({
                    url: photo.url,
                    caption: photo.caption || `${property.title} Entrance`,
                    label: 'Lodge Entrance Photograph',
                    storageBucket: photo.storageBucket,
                    storagePath: photo.storagePath,
                  })
                }
                className="relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 hover:border-[#16A34A] group"
              >
                <SignedStorageImage
                  src={photo.url}
                  storageBucket={photo.storageBucket}
                  storagePath={photo.storagePath}
                  alt={photo.caption}
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/70 text-white text-[9px] rounded">
                  Entrance
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Mobile-friendly Photo Lightbox */}
      {lightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="max-w-3xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#111827]">{lightboxItem.label}</span>
              <button
                type="button"
                aria-label="Close enlarged photo"
                onClick={() => setLightboxItem(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black max-h-[75vh] flex items-center justify-center overflow-hidden">
              <SignedStorageImage
                src={lightboxItem.url}
                storageBucket={lightboxItem.storageBucket}
                storagePath={lightboxItem.storagePath}
                alt={lightboxItem.caption}
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
            <div className="px-4 py-2.5 text-xs text-slate-700 bg-white">
              {lightboxItem.caption}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

interface AgentLocationMapPickerProps {
  lat: number;
  lng: number;
  hasSelectedPin?: boolean;
  pinConfirmed?: boolean;
  onConfirmChange?: (confirmed: boolean) => void;
  gateOrigin?: { lat: number; lng: number; label: string };
  onChange: (coords: { lat: number; lng: number; addressSuggestion?: string }) => void;
}

const UTURU_VIEWPORT_SHORTCUTS: { label: string; lat: number; lng: number }[] = [
  { label: 'School Gate', lat: 5.8278, lng: 7.396 },
  { label: 'Miracle Ave / ABSU Gate', lat: 5.8304, lng: 7.3911 },
  { label: 'Okigwe Road', lat: 5.834, lng: 7.386 },
  { label: 'Back Gate', lat: 5.8229, lng: 7.3992 },
];

export function AgentLocationMapPicker({
  lat,
  lng,
  hasSelectedPin = true,
  pinConfirmed = false,
  onConfirmChange,
  gateOrigin = VERIFIED_ABSU_MAIN_GATE,
  onChange,
}: AgentLocationMapPickerProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<UturuSearchPlace[]>([]);
  const [searchStatus, setSearchStatus] = useState<{
    tone: 'info' | 'warning';
    text: string;
  } | null>(null);

  const [locatingCurrent, setLocatingCurrent] = useState(false);
  const [geoStatus, setGeoStatus] = useState<{
    tone: 'info' | 'warning';
    text: string;
  } | null>(null);

  const [showAreaShortcuts, setShowAreaShortcuts] = useState(false);
  const [viewportShortcut, setViewportShortcut] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    tick: number;
  } | null>(null);

  const safeLat = isValidCoordinate({ lat, lng }) ? lat : gateOrigin.lat;
  const safeLng = isValidCoordinate({ lat, lng }) ? lng : gateOrigin.lng;

  const panMapTo = (targetLat: number, targetLng: number, zoom = 17) => {
    setViewportShortcut((prev) => ({
      lat: targetLat,
      lng: targetLng,
      zoom,
      tick: (prev?.tick ?? 0) + 1,
    }));
  };

  const applyLodgePinSelection = (coords: {
    lat: number;
    lng: number;
    addressSuggestion?: string;
    keepStatusMessage?: boolean;
  }) => {
    if (!coords.keepStatusMessage) {
      setGeoStatus(null);
    }
    if (!isValidCoordinate(coords) || !isWithinUturuArea(coords)) {
      setGeoStatus({
        tone: 'warning',
        text: 'Please choose a lodge entrance inside the ABSU / Uturu area.',
      });
      return;
    }
    if (areCoordinatesNearlyIdentical(coords, gateOrigin, 15)) {
      panMapTo(gateOrigin.lat, gateOrigin.lng, 17);
      setGeoStatus({
        tone: 'warning',
        text: 'Map centred on ABSU School Gate. Now tap or drag the green pin onto your actual lodge entrance.',
      });
      return;
    }
    onChange(coords);
    onConfirmChange?.(false);
  };

  const handleSelectSearchResult = (place: UturuSearchPlace) => {
    setSearchTerm(place.label);
    setSearchResults([]);
    panMapTo(place.lat, place.lng, 17);

    if (place.isSchoolGate || areCoordinatesNearlyIdentical(place, gateOrigin, 15)) {
      setSearchStatus({
        tone: 'info',
        text: 'Map centred on ABSU School Gate. Tap or drag the green pin to your actual lodge entrance nearby.',
      });
      return;
    }

    setSearchStatus({
      tone: 'info',
      text: `Pinned near ${place.label}. Tap the map or drag the green pin to fine-tune the exact lodge entrance.`,
    });
    applyLodgePinSelection({
      lat: place.lat,
      lng: place.lng,
      addressSuggestion: place.label,
      keepStatusMessage: true,
    });
  };

  const handleFindLocation = async () => {
    setGeoStatus(null);
    setSearchStatus(null);
    setSearching(true);
    try {
      const outcome = await searchUturuPlaces(searchTerm, { gateOrigin });
      setSearchResults(outcome.results);

      if (outcome.results.length === 0) {
        setSearchStatus({
          tone: 'warning',
          text:
            outcome.errorMessage ||
            'No exact street match found in Uturu. Tap the lodge building directly on the map below.',
        });
        return;
      }

      const top = outcome.results[0];
      panMapTo(top.lat, top.lng, 17);

      if (top.isSchoolGate || areCoordinatesNearlyIdentical(top, gateOrigin, 15)) {
        setSearchStatus({
          tone: 'info',
          text: 'Map centred on ABSU School Gate. Tap the map or drag the green pin onto your lodge entrance.',
        });
        return;
      }

      applyLodgePinSelection({
        lat: top.lat,
        lng: top.lng,
        addressSuggestion: top.label,
        keepStatusMessage: true,
      });

      setSearchStatus({
        tone: 'info',
        text:
          outcome.results.length > 1
            ? `Moved map to ${top.label}. Choose another match below if needed, or drag the green pin to your exact lodge gate.`
            : `Moved pin to ${top.label}. Drag the green pin or tap the map to fine-tune the exact lodge entrance.`,
      });
    } catch {
      setSearchStatus({
        tone: 'warning',
        text: 'Could not look up that street right now. You can still zoom/pan the map below and tap your lodge entrance directly.',
      });
    } finally {
      setSearching(false);
    }
  };

  const handleUseCurrentLocation = () => {
    setSearchStatus(null);

    const hasGeo = typeof navigator !== 'undefined' && Boolean(navigator.geolocation);
    const isSecure = typeof window === 'undefined' ? true : window.isSecureContext !== false;
    if (!hasGeo || !isSecure) {
      setGeoStatus({
        tone: 'warning',
        text: formatGeolocationFailureMessage({
          hasGeolocationApi: hasGeo,
          isSecureContext: isSecure,
        }),
      });
      return;
    }

    setLocatingCurrent(true);
    setGeoStatus(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingCurrent(false);
        const evaluated = evaluateCurrentLocationPosition(pos.coords, gateOrigin);

        if (evaluated.status === 'outside_uturu' || evaluated.status === 'invalid_coords') {
          setGeoStatus({
            tone: 'warning',
            text:
              evaluated.message ||
              'Your current location is outside the ABSU/Uturu area. If you are not physically at the lodge, search for its street or landmark and select the entrance on the map.',
          });
          return;
        }

        if (evaluated.status === 'at_school_gate') {
          panMapTo(gateOrigin.lat, gateOrigin.lng, 17);
          setGeoStatus({
            tone: 'warning',
            text:
              evaluated.message ||
              'You appear to be at ABSU School Gate. Move the green pin onto your actual lodge entrance nearby.',
          });
          return;
        }

        if (evaluated.lat !== undefined && evaluated.lng !== undefined) {
          panMapTo(evaluated.lat, evaluated.lng, 17);
          applyLodgePinSelection({
            lat: evaluated.lat,
            lng: evaluated.lng,
            keepStatusMessage: true,
          });
          setGeoStatus({
            tone: evaluated.lowAccuracyWarning ? 'warning' : 'info',
            text:
              evaluated.message ||
              'Lodge pin moved to your current location in Uturu.',
          });
        }
      },
      (err) => {
        setLocatingCurrent(false);
        setGeoStatus({
          tone: 'warning',
          text: formatGeolocationFailureMessage({
            code: err.code,
            message: err.message,
            hasGeolocationApi: true,
            isSecureContext: isSecure,
          }),
        });
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  return (
    <div className="border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5 bg-slate-50/80">
      <div className="space-y-1">
        <p className="text-xs sm:text-sm font-display font-bold text-[#111827] flex items-center gap-1.5">
          <MapPin className="w-4 h-4 text-[#16A34A] shrink-0" />
          <span>FIND THE LODGE ENTRANCE</span>
        </p>
        <p className="text-xs text-slate-600 leading-relaxed">
          Search a Uturu street or landmark, tap the lodge entrance on the map, or use your current location when standing at the lodge.
        </p>
      </div>

      {/* Independent Search + Current Location Controls */}
      <div className="space-y-2.5">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleFindLocation();
                }
              }}
              placeholder="Search street, landmark or lodge area (e.g. Miracle Avenue)..."
              aria-label="Search street, landmark or lodge area"
              className="w-full min-h-[44px] pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#16A34A]"
            />
          </div>
          <div className="flex flex-col sm:flex-row gap-2 shrink-0">
            <button
              type="button"
              disabled={searching}
              onClick={() => void handleFindLocation()}
              className="min-h-[44px] px-4 py-2.5 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-white bg-[#111827] hover:bg-slate-800 rounded-xl disabled:opacity-60 whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{searching ? 'Finding...' : 'Find Location'}</span>
            </button>
            <button
              type="button"
              disabled={locatingCurrent}
              onClick={handleUseCurrentLocation}
              className="min-h-[44px] px-4 py-2.5 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#15803D] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl disabled:opacity-60 whitespace-nowrap"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              <span>{locatingCurrent ? 'Locating...' : 'Use My Current Location'}</span>
            </button>
          </div>
        </div>

        {searchResults.length > 1 && (
          <ul className="bg-white border border-slate-200 rounded-xl shadow-sm divide-y divide-slate-100 max-h-52 overflow-y-auto">
            {searchResults.map((place) => (
              <li key={place.id}>
                <button
                  type="button"
                  onClick={() => handleSelectSearchResult(place)}
                  className="w-full min-h-[44px] text-left px-3.5 py-2.5 text-xs sm:text-sm hover:bg-emerald-50 text-[#111827] flex items-start gap-2.5"
                >
                  <MapPin className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{place.label}</p>
                    <p className="text-[11px] text-slate-500 truncate">{place.subtitle}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}

        {searchStatus && (
          <p
            className={`text-xs rounded-xl px-3 py-2 border ${
              searchStatus.tone === 'warning'
                ? 'text-amber-900 bg-amber-50 border-amber-200'
                : 'text-emerald-950 bg-emerald-50 border-emerald-200'
            }`}
          >
            {searchStatus.text}
          </p>
        )}

        {geoStatus && (
          <p
            className={`text-xs rounded-xl px-3 py-2 border ${
              geoStatus.tone === 'warning'
                ? 'text-amber-900 bg-amber-50 border-amber-200'
                : 'text-emerald-950 bg-emerald-50 border-emerald-200'
            }`}
          >
            {geoStatus.text}
          </p>
        )}
      </div>

      {/* Optional quick area pan buttons (never lock or fake lodge pin) */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setShowAreaShortcuts((prev) => !prev)}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-[#111827] min-h-[36px]"
        >
          <span>Browse a Uturu area on the map (optional)</span>
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${showAreaShortcuts ? 'rotate-180' : ''}`}
          />
        </button>
        {showAreaShortcuts && (
          <div className="flex flex-wrap gap-2">
            {UTURU_VIEWPORT_SHORTCUTS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => panMapTo(preset.lat, preset.lng, 17)}
                className="min-h-[40px] px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-xl hover:border-[#16A34A] text-slate-700"
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {(() => {
        const previewGoogleMapsUrl = hasSelectedPin
          ? buildGoogleMapsViewLocationUrl({ lat: safeLat, lng: safeLng }, gateOrigin)
          : null;

        return (
          <>
            {/* Always-Loaded Interactive Map (MapLibre GL JS + Esri Satellite Hybrid / OpenFreeMap Street) */}
            <UturuInteractiveMap
              mode="picker"
              gateOrigin={gateOrigin}
              pinCoords={{ lat: safeLat, lng: safeLng }}
              hasSelectedPin={hasSelectedPin}
              focusViewport={viewportShortcut}
              onSelectCoordinate={(coords) =>
                applyLodgePinSelection({ lat: coords.lat, lng: coords.lng })
              }
              onRequestCurrentLocation={handleUseCurrentLocation}
              locatingCurrent={locatingCurrent}
              onConfirmLocation={() => onConfirmChange?.(true)}
              statusNotice={geoStatus?.text || searchStatus?.text || null}
              fullscreenFooterActions={
                previewGoogleMapsUrl ? (
                  <a
                    href={previewGoogleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs font-bold text-[#111827] bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xl"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span>Preview in Google Maps</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="min-h-[44px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs font-bold text-slate-400 bg-slate-100 border border-slate-200 rounded-xl cursor-not-allowed"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Preview in Google Maps</span>
                  </button>
                )
              }
            />

            {/* Unmistakable Agent Google Maps Verification Bar Placed Directly Below Map */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 shadow-sm">
              <div className="text-xs text-slate-700">
                {previewGoogleMapsUrl ? (
                  <span className="font-semibold text-[#15803D] inline-flex items-center gap-1.5">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>Lodge entrance location selected — double-check your pin in Google Maps</span>
                  </span>
                ) : hasSelectedPin ? (
                  <span className="font-medium text-amber-900">
                    Move the green pin off ABSU School Gate to enable Google Maps preview.
                  </span>
                ) : (
                  <span>
                    Tap your lodge spot on the map above to enable{' '}
                    <strong className="text-[#111827]">Preview in Google Maps</strong>.
                  </span>
                )}
              </div>
              {previewGoogleMapsUrl ? (
                <a
                  href={previewGoogleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-4 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-white bg-[#111827] hover:bg-slate-800 rounded-xl shadow-sm transition-colors shrink-0"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#4ADE80]" />
                  <span>Preview in Google Maps</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className="min-h-[44px] px-4 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-slate-400 bg-slate-100 border border-slate-200 rounded-xl cursor-not-allowed shrink-0"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Preview in Google Maps</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>Black pin: ABSU School Gate</span>
              <span>Green pin: Your lodge entrance (tap map or drag pin to move)</span>
            </div>

            {/* 1-Tap Confirmation */}
            {hasSelectedPin ? (
              onConfirmChange ? (
                <label className="flex items-center gap-3 min-h-[48px] bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 cursor-pointer hover:border-[#16A34A] transition-colors">
                  <input
                    type="checkbox"
                    checked={pinConfirmed}
                    onChange={(e) => onConfirmChange(e.target.checked)}
                    className="w-5 h-5 rounded border-slate-300 text-[#16A34A] focus:ring-[#16A34A] shrink-0"
                  />
                  <span className="text-xs sm:text-sm font-medium text-[#111827]">
                    Yes, this pin marks the actual lodge entrance
                  </span>
                </label>
              ) : null
            ) : (
              <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 text-xs text-amber-900">
                Tap the lodge spot on the map, search a street, or tap <strong>Use My Current Location</strong> above before submitting.
              </div>
            )}
          </>
        );
      })()}
    </div>
  );
}
