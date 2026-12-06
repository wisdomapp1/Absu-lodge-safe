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
import type { PropertyListing, PropertyMediaItem } from '../domain/types';
import {
  areCoordinatesNearlyIdentical,
  buildGoogleStreetViewPanoramaUrl,
  buildOfficialGoogleMapsDirectionsUrl,
  calculateHaversineDistanceKm,
  calculateHaversineDistanceMeters,
  isValidCoordinate,
  isWithinUturuArea,
  type MapsTravelMode,
  STREET_VIEW_STRICT_RADIUS_METERS,
  VERIFIED_ABSU_MAIN_GATE,
} from '../domain/maps';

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
  } | null>(null);

  const [geoState, setGeoState] = useState<{
    status: 'idle' | 'requesting' | 'ready' | 'error';
    url?: string;
    message?: string;
  }>({ status: 'idle' });

  const hasValidDestCoords = isValidCoordinate(property.coordinates);
  const effectiveOrigin = useMemo(
    () =>
      isValidCoordinate({ lat: originLat, lng: originLng })
        ? { lat: originLat, lng: originLng }
        : { lat: VERIFIED_ABSU_MAIN_GATE.lat, lng: VERIFIED_ABSU_MAIN_GATE.lng },
    [originLat, originLng]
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

  const externalDirectionsHref = hasValidDestCoords
    ? buildOfficialGoogleMapsDirectionsUrl({
        originLat: effectiveOrigin.lat,
        originLng: effectiveOrigin.lng,
        originPlaceId,
        destLat: property.coordinates.lat,
        destLng: property.coordinates.lng,
        travelMode,
      })
    : '#';

  const currentLocationDirectionsHref =
    geoState.status === 'ready' && hasValidDestCoords && geoState.url ? geoState.url : null;

  const straightLineKm = useMemo(() => {
    if (!hasValidDestCoords) return null;
    return calculateHaversineDistanceKm(effectiveOrigin, property.coordinates);
  }, [hasValidDestCoords, effectiveOrigin, property.coordinates]);

  const handleRequestCurrentLocationDirections = () => {
    if (!hasValidDestCoords) {
      setGeoState({
        status: 'error',
        message: 'Lodge coordinates are not yet confirmed on the map.',
      });
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoState({
        status: 'error',
        message: 'Location access is not supported on this browser. Use Get Directions in Google Maps from ABSU Main Gate instead.',
      });
      return;
    }

    setGeoState({
      status: 'requesting',
      message: 'Requesting your current GPS location from your browser (used once, never stored)...',
    });

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const userLat = position.coords.latitude;
        const userLng = position.coords.longitude;
        const url = buildOfficialGoogleMapsDirectionsUrl({
          originLat: userLat,
          originLng: userLng,
          destLat: property.coordinates.lat,
          destLng: property.coordinates.lng,
          travelMode,
        });
        setGeoState({
          status: 'ready',
          url,
          message: `GPS location ready (${userLat.toFixed(4)}, ${userLng.toFixed(4)}). Tap below to open turn-by-turn directions in Google Maps.`,
        });
      },
      (err) => {
        const reason =
          err.code === 1
            ? 'Location permission was denied. You can still use Get Directions in Google Maps starting from ABSU Main Gate.'
            : err.code === 3
            ? 'GPS lookup timed out. Check device location settings or use the ABSU Main Gate directions link.'
            : 'Unable to determine your current GPS position. Use the ABSU Main Gate directions link above.';
        setGeoState({
          status: 'error',
          message: reason,
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  useEffect(() => {
    setActiveRoadIdx(0);
    setGeoState({ status: 'idle' });
  }, [property.propertyId]);

  // Keep current-location link updated when travel mode switches after GPS permission granted
  useEffect(() => {
    setGeoState((prev) => {
      if (prev.status !== 'ready' || !prev.url || !hasValidDestCoords) return prev;
      try {
        const parsed = new URL(prev.url);
        const rawOrigin = parsed.searchParams.get('origin') || '';
        const [latStr, lngStr] = rawOrigin.split(',');
        const userLat = Number(latStr);
        const userLng = Number(lngStr);
        if (!isValidCoordinate({ lat: userLat, lng: userLng })) return prev;
        return {
          ...prev,
          url: buildOfficialGoogleMapsDirectionsUrl({
            originLat: userLat,
            originLng: userLng,
            destLat: property.coordinates.lat,
            destLng: property.coordinates.lng,
            travelMode,
          }),
        };
      } catch {
        return prev;
      }
    });
  }, [travelMode, hasValidDestCoords, property.coordinates.lat, property.coordinates.lng]);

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

        {/* Two Official Directions Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5">
          {hasValidDestCoords ? (
            <>
              <a
                href={externalDirectionsHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl transition-colors"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>GET DIRECTIONS IN GOOGLE MAPS</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                disabled={geoState.status === 'requesting'}
                onClick={handleRequestCurrentLocationDirections}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-bold text-[#111827] bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl transition-colors disabled:opacity-60"
              >
                <LocateFixed className="w-3.5 h-3.5 text-[#16A34A]" />
                <span>
                  {geoState.status === 'requesting'
                    ? 'Locating GPS...'
                    : 'DIRECTIONS FROM MY CURRENT LOCATION'}
                </span>
              </button>
            </>
          ) : (
            <div className="w-full bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-950">
              Lodge entrance GPS coordinates have not been verified yet. Ask the agent or SUG team to confirm the entrance pin.
            </div>
          )}
        </div>

        {geoState.status !== 'idle' && geoState.message && (
          <div
            className={`rounded-xl p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 border ${
              geoState.status === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-950'
            }`}
          >
            <span>{geoState.message}</span>
            {currentLocationDirectionsHref && (
              <a
                href={currentLocationDirectionsHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#16A34A] text-white font-bold rounded-lg shrink-0 hover:bg-[#15803D]"
              >
                <span>Open GPS Route in Google Maps</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}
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
                  defaultZoom={16}
                  mapId="DEMO_MAP_ID"
                  internalUsageAttributionIds={ATTRIBUTION_IDS}
                  gestureHandling="greedy"
                  zoomControl={true}
                  fullscreenControl={true}
                  mapTypeControl={false}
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
                        <video
                          controls
                          playsInline
                          src={activeRoadItem.url}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <>
                          <img
                            src={activeRoadItem.url}
                            alt={activeRoadItem.caption || `Approach road to ${property.title}`}
                            referrerPolicy="no-referrer"
                            onClick={() =>
                              setLightboxItem({
                                url: activeRoadItem.url,
                                caption: activeRoadItem.caption,
                                label: 'Verified Agent Approach-Road Photo',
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
            <div className="border border-slate-200 rounded-2xl p-5 bg-slate-50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#111827] flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[#16A34A]" />
                  <span>
                    Saved Lodge Coordinates: {property.coordinates.lat.toFixed(5)}°N,{' '}
                    {property.coordinates.lng.toFixed(5)}°E
                  </span>
                </p>
                <span className="text-[11px] font-mono text-slate-500">
                  Interactive map requires browser Google Maps API key
                </span>
              </div>
              <div className="grid sm:grid-cols-2 gap-3 text-xs bg-white border border-slate-200 rounded-xl p-3.5">
                <p className="text-slate-700">
                  <strong>Origin:</strong> {originLabel} ({effectiveOrigin.lat.toFixed(5)},{' '}
                  {effectiveOrigin.lng.toFixed(5)})
                </p>
                <p className="text-slate-700">
                  <strong>Destination:</strong> {property.title} ({property.locationArea})
                </p>
              </div>
            </div>

            {/* Still show genuine agent-uploaded road media even without JS Maps key */}
            <div className="space-y-3">
              <h3 className="text-base font-display font-bold text-[#111827]">
                Approach Road to This Lodge (Agent Uploads)
              </h3>
              {roadItems.length === 0 ? (
                <div className="border border-dashed border-slate-300 rounded-2xl p-4 bg-slate-50 text-xs text-slate-600">
                  No approach-road photos uploaded for this listing yet.
                </div>
              ) : (
                <div className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
                  <div className="aspect-[16/9] bg-slate-900 relative">
                    {activeRoadItem.type === 'video' ? (
                      <video
                        controls
                        playsInline
                        src={activeRoadItem.url}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <img
                        src={activeRoadItem.url}
                        alt={activeRoadItem.caption}
                        referrerPolicy="no-referrer"
                        onClick={() =>
                          setLightboxItem({
                            url: activeRoadItem.url,
                            caption: activeRoadItem.caption,
                            label: 'Verified Agent Approach-Road Photo',
                          })
                        }
                        className="w-full h-full object-cover cursor-zoom-in"
                      />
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
                    caption: photo.caption || `${property.title} Exterior`,
                    label: 'Lodge Exterior Photograph',
                  })
                }
                className="relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 hover:border-[#16A34A] group"
              >
                <img
                  src={photo.url}
                  alt={photo.caption}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/70 text-white text-[9px] rounded">
                  Exterior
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
              <img
                src={lightboxItem.url}
                alt={lightboxItem.caption}
                referrerPolicy="no-referrer"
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

function PickerMapController({
  pinCoords,
  hasSelectedPin,
  viewportShortcut,
}: {
  pinCoords: { lat: number; lng: number };
  hasSelectedPin: boolean;
  viewportShortcut: { lat: number; lng: number; tick: number } | null;
}) {
  const map = useMap();
  const prevPinRef = useRef<{ lat: number; lng: number; active: boolean }>({
    lat: pinCoords.lat,
    lng: pinCoords.lng,
    active: hasSelectedPin,
  });
  const prevShortcutTickRef = useRef(0);

  useEffect(() => {
    if (!map || !hasSelectedPin || !isValidCoordinate(pinCoords)) return;
    const changed =
      !prevPinRef.current.active ||
      Math.abs(prevPinRef.current.lat - pinCoords.lat) > 0.00001 ||
      Math.abs(prevPinRef.current.lng - pinCoords.lng) > 0.00001;
    if (changed) {
      prevPinRef.current = { lat: pinCoords.lat, lng: pinCoords.lng, active: true };
      map.panTo({ lat: pinCoords.lat, lng: pinCoords.lng });
      const currentZoom = map.getZoom?.() ?? 16;
      if (currentZoom < 17) {
        map.setZoom?.(17);
      }
    }
  }, [map, hasSelectedPin, pinCoords.lat, pinCoords.lng]);

  useEffect(() => {
    if (!map || !viewportShortcut || viewportShortcut.tick === prevShortcutTickRef.current) return;
    prevShortcutTickRef.current = viewportShortcut.tick;
    map.panTo({ lat: viewportShortcut.lat, lng: viewportShortcut.lng });
    map.setZoom?.(16);
  }, [map, viewportShortcut]);

  return null;
}

interface PlacesAutocompleteSuggestionLike {
  placePrediction?: {
    placeId?: string;
    text: { text: string };
    toPlace: () => {
      fetchFields: (req: { fields: string[] }) => Promise<void>;
      location?: { lat: () => number; lng: () => number } | null;
      formattedAddress?: string;
      displayName?: string;
    };
  };
}

interface PlaceSearchResultLike {
  location?: { lat: () => number; lng: () => number } | null;
  formattedAddress?: string;
  displayName?: string;
}

interface PlacesLibraryLike {
  AutocompleteSessionToken: new () => unknown;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (req: Record<string, unknown>) => Promise<{
      suggestions?: PlacesAutocompleteSuggestionLike[];
    }>;
  };
  Place?: {
    searchByText?: (req: Record<string, unknown>) => Promise<{
      places?: PlaceSearchResultLike[];
    }>;
  };
}

function SimpleLocationSearchBar({
  gateOrigin,
  onSelectLocation,
  usePlacesSdk,
  onUseCurrentLocation,
  locatingCurrent,
}: {
  gateOrigin: { lat: number; lng: number };
  onSelectLocation: (coords: { lat: number; lng: number; addressSuggestion?: string }) => void;
  usePlacesSdk: boolean;
  onUseCurrentLocation: () => void;
  locatingCurrent: boolean;
}) {
  return usePlacesSdk ? (
    <PlacesLocationSearchInner
      gateOrigin={gateOrigin}
      onSelectLocation={onSelectLocation}
      onUseCurrentLocation={onUseCurrentLocation}
      locatingCurrent={locatingCurrent}
    />
  ) : (
    <FallbackLocationSearchInner
      onSelectLocation={onSelectLocation}
      onUseCurrentLocation={onUseCurrentLocation}
      locatingCurrent={locatingCurrent}
    />
  );
}

function PlacesLocationSearchInner({
  gateOrigin,
  onSelectLocation,
  onUseCurrentLocation,
  locatingCurrent,
}: {
  gateOrigin: { lat: number; lng: number };
  onSelectLocation: (coords: { lat: number; lng: number; addressSuggestion?: string }) => void;
  onUseCurrentLocation: () => void;
  locatingCurrent: boolean;
}) {
  const placesLib = useMapsLibrary('places') as unknown as PlacesLibraryLike | null;
  const [inputValue, setInputValue] = useState('');
  const [suggestions, setSuggestions] = useState<PlacesAutocompleteSuggestionLike[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);

  const sessionTokenRef = useRef<unknown>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!placesLib) return;
    const trimmed = inputValue.trim();
    if (trimmed.length < 3) {
      lastFetchedKeyRef.current = null;
      setSuggestions([]);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${gateOrigin.lat.toFixed(4)},${gateOrigin.lng.toFixed(4)}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsLoading(true);
      setSearchMessage(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        locationBias: {
          center: { lat: gateOrigin.lat, lng: gateOrigin.lng },
          radius: 8000,
        },
        includedRegionCodes: ['ng'],
        region: 'NG',
        language: 'en',
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions || []);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429') || msg.includes('QUOTA')) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          setSuggestions([]);
          setIsLoading(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (!completed && lastFetchedKeyRef.current === requestKey) {
        lastFetchedKeyRef.current = null;
        setIsLoading(false);
      }
    };
  }, [placesLib, inputValue, gateOrigin.lat, gateOrigin.lng]);

  const applyResolvedLocation = (
    lat: number,
    lng: number,
    displayLabel?: string
  ): boolean => {
    if (!isValidCoordinate({ lat, lng })) return false;
    if (!isWithinUturuArea({ lat, lng })) {
      setSearchMessage('That place appears outside Uturu. Search an Uturu street or tap the map.');
      return false;
    }
    onSelectLocation({ lat, lng, addressSuggestion: displayLabel });
    if (displayLabel) {
      setInputValue(displayLabel);
    }
    setSuggestions([]);
    setSearchMessage(null);
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    return true;
  };

  const handleSelectPrediction = async (suggestion: PlacesAutocompleteSuggestionLike) => {
    const pred = suggestion.placePrediction;
    if (!pred) return;
    setIsLoading(true);
    setSearchMessage(null);
    try {
      const place = pred.toPlace();
      await place.fetchFields({
        fields: ['location', 'formattedAddress', 'displayName'],
      });
      if (place.location) {
        applyResolvedLocation(
          place.location.lat(),
          place.location.lng(),
          place.formattedAddress || pred.text.text
        );
      } else {
        setSearchMessage('Could not pinpoint that address. Tap the lodge spot on the map.');
      }
    } catch {
      setSearchMessage('Could not look up that street right now. Tap the map to drop your pin.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFindLocationClick = async () => {
    const trimmed = inputValue.trim();
    if (!trimmed) {
      setSearchMessage('Type a street, landmark, or lodge area in Uturu first.');
      return;
    }

    if (suggestions[0]?.placePrediction) {
      await handleSelectPrediction(suggestions[0]);
      return;
    }

    setIsLoading(true);
    setSearchMessage(null);
    try {
      if (placesLib?.Place?.searchByText) {
        const res = await placesLib.Place.searchByText({
          textQuery: `${trimmed}, Uturu, Abia State, Nigeria`,
          fields: ['location', 'formattedAddress', 'displayName'],
          locationBias: {
            center: { lat: gateOrigin.lat, lng: gateOrigin.lng },
            radius: 10000,
          },
          region: 'NG',
          language: 'en',
          maxResultCount: 3,
        });
        const match = res?.places?.find(
          (p) =>
            p.location &&
            isWithinUturuArea({ lat: p.location.lat(), lng: p.location.lng() })
        );
        if (match?.location) {
          applyResolvedLocation(
            match.location.lat(),
            match.location.lng(),
            match.formattedAddress || match.displayName || trimmed
          );
          setIsLoading(false);
          return;
        }
      }

      if (placesLib?.AutocompleteSuggestion) {
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }
        const autoRes = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          locationBias: {
            center: { lat: gateOrigin.lat, lng: gateOrigin.lng },
            radius: 8000,
          },
          includedRegionCodes: ['ng'],
          region: 'NG',
          language: 'en',
          sessionToken: sessionTokenRef.current,
        });
        if (autoRes.suggestions && autoRes.suggestions.length > 0) {
          await handleSelectPrediction(autoRes.suggestions[0]);
          return;
        }
      }

      setSearchMessage('No exact street match found. Tap the lodge building on the map below.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429') || msg.includes('QUOTA')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      setSearchMessage('Could not search right now. Tap the map directly to place the pin.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-2.5 relative">
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleFindLocationClick();
              }
            }}
            placeholder="Search street, landmark or lodge area..."
            aria-label="Search street, landmark or lodge area"
            className="w-full min-h-[44px] pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#16A34A]"
          />
        </div>
        <div className="flex flex-col sm:flex-row gap-2 shrink-0">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => void handleFindLocationClick()}
            className="min-h-[44px] px-4 py-2.5 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-white bg-[#111827] hover:bg-slate-800 rounded-xl disabled:opacity-60 whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{isLoading ? 'Finding...' : 'Find Location'}</span>
          </button>
          <button
            type="button"
            disabled={locatingCurrent}
            onClick={onUseCurrentLocation}
            className="min-h-[44px] px-4 py-2.5 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#15803D] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl disabled:opacity-60 whitespace-nowrap"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            <span>{locatingCurrent ? 'Locating...' : 'Use My Current Location'}</span>
          </button>
        </div>
      </div>

      {searchMessage && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          {searchMessage}
        </p>
      )}

      {suggestions.length > 0 && (
        <ul className="bg-white border border-slate-200 rounded-xl shadow-md divide-y divide-slate-100 max-h-52 overflow-y-auto z-20 relative">
          {suggestions.map((s) => {
            const pred = s.placePrediction;
            if (!pred) return null;
            return (
              <li key={pred.placeId || pred.text.text}>
                <button
                  type="button"
                  onClick={() => void handleSelectPrediction(s)}
                  className="w-full min-h-[44px] text-left px-3.5 py-2.5 text-xs sm:text-sm hover:bg-emerald-50 text-[#111827] flex items-center gap-2.5"
                >
                  <MapPin className="w-4 h-4 text-[#16A34A] shrink-0" />
                  <span className="truncate">{pred.text.text}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function FallbackLocationSearchInner({
  onSelectLocation,
  onUseCurrentLocation,
  locatingCurrent,
}: {
  onSelectLocation: (coords: { lat: number; lng: number; addressSuggestion?: string }) => void;
  onUseCurrentLocation: () => void;
  locatingCurrent: boolean;
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const handleFallbackGeocodeSearch = async () => {
    const trimmed = searchTerm.trim();
    if (!trimmed) {
      setSearchError('Type a street, landmark, or lodge area in Uturu first.');
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(`/api/maps/geocode?address=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      if (res.status === 429 || data?.quotaExceeded) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        setSearchError('Location search is busy right now. Try "Use My Current Location" instead.');
      } else if (data?.results?.[0]?.geometry?.location) {
        const loc = data.results[0].geometry.location;
        const lat = Number(loc.lat);
        const lng = Number(loc.lng);
        if (isValidCoordinate({ lat, lng }) && isWithinUturuArea({ lat, lng })) {
          onSelectLocation({
            lat,
            lng,
            addressSuggestion: data.results[0].formatted_address || trimmed,
          });
        } else {
          setSearchError('That location appears outside Uturu. Try searching a nearby street name.');
        }
      } else {
        setSearchError(data?.message || 'No exact street match found.');
      }
    } catch {
      setSearchError('Could not search right now. Try "Use My Current Location" instead.');
    } finally {
      setSearching(false);
    }
  };

  return (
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
                void handleFallbackGeocodeSearch();
              }
            }}
            placeholder="Search street, landmark or lodge area..."
            aria-label="Search street, landmark or lodge area"
            className="w-full min-h-[44px] pl-9 pr-3 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#16A34A]"
          />
        </div>
        <div className="flex flex-col sm:flex-row gap-2 shrink-0">
          <button
            type="button"
            disabled={searching}
            onClick={() => void handleFallbackGeocodeSearch()}
            className="min-h-[44px] px-4 py-2.5 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-white bg-[#111827] hover:bg-slate-800 rounded-xl disabled:opacity-60 whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{searching ? 'Finding...' : 'Find Location'}</span>
          </button>
          <button
            type="button"
            disabled={locatingCurrent}
            onClick={onUseCurrentLocation}
            className="min-h-[44px] px-4 py-2.5 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#15803D] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl disabled:opacity-60 whitespace-nowrap"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            <span>{locatingCurrent ? 'Locating...' : 'Use My Current Location'}</span>
          </button>
        </div>
      </div>
      {searchError && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          {searchError}
        </p>
      )}
    </div>
  );
}

export function AgentLocationMapPicker({
  lat,
  lng,
  hasSelectedPin = true,
  pinConfirmed = false,
  onConfirmChange,
  gateOrigin = VERIFIED_ABSU_MAIN_GATE,
  onChange,
}: AgentLocationMapPickerProps) {
  const apiKey = useMemo(() => getBrowserMapsApiKey(), []);
  const [locatingCurrent, setLocatingCurrent] = useState(false);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [showAreaShortcuts, setShowAreaShortcuts] = useState(false);
  const [viewportShortcut, setViewportShortcut] = useState<{
    lat: number;
    lng: number;
    tick: number;
  } | null>(null);

  const safeLat = isValidCoordinate({ lat, lng }) ? lat : gateOrigin.lat;
  const safeLng = isValidCoordinate({ lat, lng }) ? lng : gateOrigin.lng;

  const handlePlaceSelectedFromUser = (coords: {
    lat: number;
    lng: number;
    addressSuggestion?: string;
  }) => {
    setGeoMessage(null);
    if (!isValidCoordinate(coords) || !isWithinUturuArea(coords)) {
      setGeoMessage('Please choose a lodge entrance inside Uturu / around ABSU.');
      return;
    }
    if (areCoordinatesNearlyIdentical(coords, gateOrigin, 15)) {
      setGeoMessage('That spot is right on ABSU School Gate. Tap or drag the pin to the actual lodge entrance.');
      return;
    }
    onChange(coords);
    onConfirmChange?.(false);
  };

  const handleUseCurrentLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoMessage('Location service is not available on this browser. Search your street or tap the map.');
      return;
    }
    setLocatingCurrent(true);
    setGeoMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingCurrent(false);
        const curLat = pos.coords.latitude;
        const curLng = pos.coords.longitude;
        if (!isValidCoordinate({ lat: curLat, lng: curLng })) {
          setGeoMessage('Could not determine your phone location. Tap the lodge spot on the map.');
          return;
        }
        if (!isWithinUturuArea({ lat: curLat, lng: curLng })) {
          setGeoMessage(
            'Your phone location appears outside Uturu. Search the lodge street or tap the Uturu map instead.'
          );
          return;
        }
        if (areCoordinatesNearlyIdentical({ lat: curLat, lng: curLng }, gateOrigin, 15)) {
          setGeoMessage(
            'You appear to be standing at ABSU School Gate. Move to the lodge entrance or drag the pin to the lodge.'
          );
          return;
        }
        onChange({ lat: curLat, lng: curLng });
        onConfirmChange?.(false);
      },
      (err) => {
        setLocatingCurrent(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoMessage(
            'Location permission was denied. Allow location access or tap the lodge entrance on the map.'
          );
        } else {
          setGeoMessage(
            'Could not read your current location right now. Search your street or tap the map instead.'
          );
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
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
          Search your street, tap the lodge entrance on the map, or use your phone location. Directions from ABSU School Gate are added automatically for students.
        </p>
      </div>

      {apiKey ? (
        <APIProvider
          apiKey={apiKey}
          libraries={['places', 'marker']}
          region="NG"
          language="en"
        >
          <SimpleLocationSearchBar
            gateOrigin={gateOrigin}
            usePlacesSdk={true}
            onSelectLocation={handlePlaceSelectedFromUser}
            onUseCurrentLocation={handleUseCurrentLocation}
            locatingCurrent={locatingCurrent}
          />

          {geoMessage && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              {geoMessage}
            </p>
          )}

          {/* Optional area pan shortcuts (never auto-select or lock pin) */}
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
                    onClick={() =>
                      setViewportShortcut((prev) => ({
                        lat: preset.lat,
                        lng: preset.lng,
                        tick: (prev?.tick ?? 0) + 1,
                      }))
                    }
                    className="min-h-[40px] px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-xl hover:border-[#16A34A] text-slate-700"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div
            className="h-72 sm:h-80 w-full rounded-xl overflow-hidden border border-slate-200 relative touch-none"
            style={{ minHeight: '288px' }}
          >
            <GoogleMap
              defaultCenter={{ lat: hasSelectedPin ? safeLat : gateOrigin.lat, lng: hasSelectedPin ? safeLng : gateOrigin.lng }}
              defaultZoom={hasSelectedPin ? 17 : 16}
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={ATTRIBUTION_IDS}
              gestureHandling="greedy"
              zoomControl={true}
              mapTypeControl={false}
              streetViewControl={false}
              fullscreenControl={false}
              onClick={(ev) => {
                if (ev.detail?.latLng) {
                  handlePlaceSelectedFromUser({
                    lat: ev.detail.latLng.lat,
                    lng: ev.detail.latLng.lng,
                  });
                }
              }}
              className="w-full h-full"
            >
              <PickerMapController
                pinCoords={{ lat: safeLat, lng: safeLng }}
                hasSelectedPin={hasSelectedPin}
                viewportShortcut={viewportShortcut}
              />

              {/* Central Reference: ABSU Main Entrance / School Gate */}
              <AdvancedMarker position={gateOrigin} title="ABSU Uturu School Gate">
                <Pin background="#111827" glyphColor="#ffffff" borderColor="#111827" />
              </AdvancedMarker>

              {/* Draggable Green Lodge Entrance Pin */}
              {hasSelectedPin && (
                <AdvancedMarker
                  position={{ lat: safeLat, lng: safeLng }}
                  draggable
                  title="Drag to Exact Lodge Entrance"
                  onDragEnd={(ev) => {
                    if (ev.latLng) {
                      handlePlaceSelectedFromUser({
                        lat: ev.latLng.lat(),
                        lng: ev.latLng.lng(),
                      });
                    }
                  }}
                >
                  <Pin
                    background="#16A34A"
                    glyphColor="#ffffff"
                    borderColor="#14532D"
                    scale={1.2}
                  />
                </AdvancedMarker>
              )}
            </GoogleMap>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>Black pin: ABSU School Gate</span>
            <span>Green pin: Your lodge entrance (tap map or drag pin to move)</span>
          </div>
        </APIProvider>
      ) : (
        <div className="space-y-2.5">
          <SimpleLocationSearchBar
            gateOrigin={gateOrigin}
            usePlacesSdk={false}
            onSelectLocation={handlePlaceSelectedFromUser}
            onUseCurrentLocation={handleUseCurrentLocation}
            locatingCurrent={locatingCurrent}
          />
          {geoMessage && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              {geoMessage}
            </p>
          )}
          <div className="bg-white border border-slate-200 rounded-xl p-4 text-xs text-slate-600">
            Interactive map preview is loading or unavailable without a Maps browser key. Use <strong>Find Location</strong> or <strong>Use My Current Location</strong> above to select the lodge spot.
          </div>
        </div>
      )}

      {/* Selected Location Status & Simple 1-Tap Confirmation */}
      {hasSelectedPin ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#15803D]">
            <Check className="w-4 h-4 shrink-0" />
            <span>✓ Lodge entrance location selected</span>
          </div>

          {onConfirmChange && (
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
          )}
        </div>
      ) : (
        <div className="bg-white border border-amber-200 rounded-xl px-3.5 py-3 text-xs text-amber-900">
          Tap the lodge spot on the map, search a street, or tap <strong>Use My Current Location</strong> above before submitting.
        </div>
      )}
    </div>
  );
}
