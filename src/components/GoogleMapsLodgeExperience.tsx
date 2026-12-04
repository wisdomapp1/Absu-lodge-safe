// Source: Google Maps Platform Code Assist
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Camera,
  Car,
  Compass,
  ExternalLink,
  Footprints,
  MapPin,
  Navigation,
  Play,
  Route as RouteIcon,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { PropertyListing, PropertyMediaItem } from '../domain/types';
import { buildGoogleMapsDirectionsUrl } from '../domain/validation';

const ATTRIBUTION_IDS = ['gmp_git_agentskills_v1'];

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

interface RouteOverlayProps {
  origin: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  travelMode: 'DRIVING' | 'WALKING';
  onRouteComputed: (info: {
    distanceText: string;
    durationText: string;
    steps: string[];
    error?: string;
  }) => void;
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

  useEffect(() => {
    const RouteClass = routesLib?.Route;
    if (!map || !RouteClass) return;
    let cancelled = false;
    let activePolylines: RoutePolylineLike[] = [];

    (async () => {
      try {
        const response = await RouteClass.computeRoutes({
          origin,
          destination,
          travelMode,
          fields: ['path', 'legs', 'distanceMeters', 'durationMillis', 'localizedValues', 'viewport'],
        });

        if (cancelled) return;
        const route = response?.routes?.[0];
        if (!route) {
          onRouteComputed({
            distanceText: '',
            durationText: '',
            steps: [],
            error: 'No direct Google Maps route returned for this coordinate pair.',
          });
          return;
        }

        if (route.createPolylines) {
          activePolylines = route.createPolylines({
            polylineOptions: {
              strokeColor: travelMode === 'WALKING' ? '#15803D' : '#111827',
              strokeWeight: 5,
              strokeOpacity: 0.85,
            },
          });
          activePolylines.forEach((p) => p.setMap(map));
        }

        if (route.viewport) {
          map.fitBounds(route.viewport, 48);
        }

        const km =
          route.localizedValues?.distance ||
          (route.distanceMeters ? `${(route.distanceMeters / 1000).toFixed(2)} km` : 'Uturu Axis');
        const mins =
          route.localizedValues?.duration ||
          (route.durationMillis ? `${Math.max(1, Math.round(route.durationMillis / 60000))} mins` : '');

        const steps: string[] = [];
        route.legs?.[0]?.steps?.forEach((st) => {
          const text = st.navigationInstruction?.instructions;
          if (text) steps.push(text);
        });

        onRouteComputed({
          distanceText: km,
          durationText: mins,
          steps: steps.slice(0, 6),
        });
      } catch (err: unknown) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429') || msg.includes('QUOTA')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onRouteComputed({
          distanceText: '',
          durationText: '',
          steps: [],
          error: 'Live Google route unavailable; showing coordinate pin and straight-line campus estimate.',
        });
      }
    })();

    return () => {
      cancelled = true;
      activePolylines.forEach((p) => p.setMap(null));
    };
  }, [map, routesLib, origin.lat, origin.lng, destination.lat, destination.lng, travelMode]);

  return null;
}

function StreetViewPanel({ location }: { location: { lat: number; lng: number } }) {
  const streetViewLib = useMapsLibrary('streetView') as unknown as {
    StreetViewService?: new () => {
      getPanorama: (
        req: { location: { lat: number; lng: number }; radius: number },
        cb: (data: { location?: { latLng?: unknown } } | null, status: string) => void
      ) => void;
    };
    StreetViewPanorama?: new (
      el: HTMLElement,
      opts: Record<string, unknown>
    ) => unknown;
  } | null;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'available' | 'unavailable'>('loading');

  useEffect(() => {
    if (!streetViewLib?.StreetViewService || !streetViewLib?.StreetViewPanorama) return;
    let cancelled = false;
    setStatus('loading');

    const svc = new streetViewLib.StreetViewService();
    svc.getPanorama({ location, radius: 250 }, (data, svStatus) => {
      if (cancelled) return;
      if (svStatus === 'OK' && data?.location?.latLng && containerRef.current && streetViewLib.StreetViewPanorama) {
        setStatus('available');
        new streetViewLib.StreetViewPanorama(containerRef.current, {
          position: data.location.latLng,
          pov: { heading: 120, pitch: 5 },
          zoom: 1,
          addressControl: false,
        });
      } else {
        setStatus('unavailable');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [streetViewLib, location.lat, location.lng]);

  return (
    <div className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-white">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-[#16A34A]" />
          <span className="text-xs font-bold text-[#111827]">
            Google Street View Panorama (Public Street Coverage)
          </span>
        </div>
        <span className="text-[11px] font-mono text-slate-500">
          {status === 'available'
            ? 'Coverage Available'
            : status === 'loading'
            ? 'Checking Uturu coverage...'
            : 'No Google Street View'}
        </span>
      </div>
      <div
        ref={containerRef}
        className={`w-full ${status === 'available' ? 'h-64' : 'hidden'}`}
      />
      {status !== 'available' && (
        <div className="p-4 text-xs text-slate-600 space-y-1.5">
          <p className="font-semibold text-[#111827]">
            {status === 'loading'
              ? 'Checking Google Street View availability along this Uturu street...'
              : 'Google Street View imagery is not yet captured on this off-campus Uturu lane.'}
          </p>
          <p>
            Inspect the <strong>Verified Agent Road Photos &amp; Access Media</strong> below to check road grading, drainage, and gate access before booking.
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
}

export function LodgeDirectionsAndStreetView({
  property,
  originLat,
  originLng,
  originLabel,
}: LodgeDirectionsProps) {
  const apiKey = useMemo(() => getBrowserMapsApiKey(), []);
  const [travelMode, setTravelMode] = useState<'WALKING' | 'DRIVING'>('WALKING');
  const [routeMeta, setRouteMeta] = useState<{
    distanceText: string;
    durationText: string;
    steps: string[];
    error?: string;
  }>({
    distanceText: property.distanceFromGateKm ? `${property.distanceFromGateKm} km` : '0.6 km',
    durationText:
      travelMode === 'WALKING'
        ? `${property.estimatedWalkMins || 7} mins walk`
        : `${property.estimatedDriveMins || 2} mins drive`,
    steps: [],
  });
  const [activeRoadIdx, setActiveRoadIdx] = useState(0);

  const roadItems: PropertyMediaItem[] = useMemo(() => {
    const tagged = [
      ...(property.roadMedia || []),
      ...property.media.filter((m) => m.category === 'road'),
    ];
    return tagged.length > 0
      ? tagged
      : [
          {
            id: 'fallback_road',
            type: 'image',
            category: 'road',
            url: property.coverImageUrl,
            caption: `Approach road toward ${property.title} (${property.locationArea}, Uturu)`,
            fileName: 'road_approach.jpg',
            sizeBytes: 320000,
          },
        ];
  }, [property]);

  const safeRoadIdx = Math.min(activeRoadIdx, roadItems.length - 1);
  const activeRoadItem = roadItems[safeRoadIdx];

  const externalDirectionsHref = buildGoogleMapsDirectionsUrl({
    originLat,
    originLng,
    destLat: property.coordinates.lat,
    destLng: property.coordinates.lng,
    travelMode: travelMode === 'WALKING' ? 'walking' : 'driving',
  });

  const fallbackDistance = property.distanceFromGateKm ? `${property.distanceFromGateKm} km` : '0.6 km';
  const fallbackDuration =
    travelMode === 'WALKING'
      ? `${property.estimatedWalkMins || 7} mins`
      : `${property.estimatedDriveMins || 2} mins`;

  return (
    <section className="border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5 bg-white">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <p className="text-xs font-semibold text-[#16A34A] inline-flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5" />
            <span>Google Maps Directions &amp; Campus Proximity</span>
          </p>
          <h2 className="text-lg font-display font-bold text-[#111827] mt-0.5">
            Find Your Way to This Lodge
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Starting from <strong>{property.startingLandmark || originLabel}</strong> to{' '}
            <strong>{property.title}</strong> ({property.locationArea})
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => setTravelMode('WALKING')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors ${
                travelMode === 'WALKING' ? 'bg-white text-[#111827] shadow-sm' : 'text-slate-600'
              }`}
            >
              <Footprints className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>Walk</span>
            </button>
            <button
              type="button"
              onClick={() => setTravelMode('DRIVING')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors ${
                travelMode === 'DRIVING' ? 'bg-white text-[#111827] shadow-sm' : 'text-slate-600'
              }`}
            >
              <Car className="w-3.5 h-3.5 text-[#111827]" />
              <span>Drive</span>
            </button>
          </div>
          <a
            href={externalDirectionsHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl whitespace-nowrap"
          >
            <span>Open in Google Maps</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* Live Distance & Travel Time Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-3.5">
        <div>
          <p className="text-slate-500">Origin Landmark</p>
          <p className="font-semibold text-[#111827] mt-0.5">{originLabel}</p>
        </div>
        <div>
          <p className="text-slate-500">Distance</p>
          <p className="font-mono font-bold text-[#111827] tabular-nums mt-0.5">
            {routeMeta.distanceText || fallbackDistance}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Est. {travelMode === 'WALKING' ? 'Walking' : 'Driving'} Time</p>
          <p className="font-mono font-bold text-[#15803D] tabular-nums mt-0.5">
            {routeMeta.durationText || fallbackDuration}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Pin Verification</p>
          <p className="font-semibold text-[#15803D] inline-flex items-center gap-1 mt-0.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{property.mapsVerificationStatus || 'Verified Pin'}</span>
          </p>
        </div>
      </div>

      {/* Interactive Google Map + Route OR Coordinate Preview Fallback */}
      {apiKey ? (
        <APIProvider apiKey={apiKey} libraries={['routes', 'streetView', 'marker']}>
          <div className="space-y-4">
            <div className="h-72 sm:h-80 w-full rounded-2xl overflow-hidden border border-slate-200">
              <GoogleMap
                defaultCenter={property.coordinates}
                defaultZoom={16}
                mapId="DEMO_MAP_ID"
                internalUsageAttributionIds={ATTRIBUTION_IDS}
                gestureHandling="greedy"
                className="w-full h-full"
              >
                <AdvancedMarker position={{ lat: originLat, lng: originLng }} title={originLabel}>
                  <Pin background="#111827" glyphColor="#ffffff" borderColor="#111827" />
                </AdvancedMarker>
                <AdvancedMarker position={property.coordinates} title={property.title}>
                  <Pin background="#16A34A" glyphColor="#ffffff" borderColor="#15803D" />
                </AdvancedMarker>
                <DirectionsRouteOverlay
                  origin={{ lat: originLat, lng: originLng }}
                  destination={property.coordinates}
                  travelMode={travelMode}
                  onRouteComputed={setRouteMeta}
                />
              </GoogleMap>
            </div>

            {routeMeta.steps.length > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                <p className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
                  <RouteIcon className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span>Turn-by-Turn Route Summary</span>
                </p>
                <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-700">
                  {routeMeta.steps.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              </div>
            )}

            <StreetViewPanel location={property.coordinates} />
          </div>
        </APIProvider>
      ) : (
        <div className="border border-slate-200 rounded-2xl p-5 bg-slate-50 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#111827] flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-[#16A34A]" />
              <span>
                Uturu Coordinate Pin: {property.coordinates.lat.toFixed(5)}°N,{' '}
                {property.coordinates.lng.toFixed(5)}°E
              </span>
            </p>
            <span className="text-[11px] font-mono text-slate-500">
              Add VITE_GOOGLE_MAPS_API_KEY for interactive embedded map &amp; Street View
            </span>
          </div>
          <div className="grid sm:grid-cols-2 gap-3 text-xs bg-white border border-slate-200 rounded-xl p-3.5">
            <p className="text-slate-700">
              <strong>Start:</strong> {originLabel} ({originLat.toFixed(4)}, {originLng.toFixed(4)})
            </p>
            <p className="text-slate-700">
              <strong>Destination:</strong> {property.title} ({property.locationArea})
            </p>
          </div>
        </div>
      )}

      {/* Section: See the Road to This Lodge (Distinct Agent-Uploaded Road Media) */}
      <div className="border-t border-slate-200 pt-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-[#15803D] inline-flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5" />
              <span>Verified Agent Road Media · Distinct from Google Street View</span>
            </p>
            <h3 className="text-base font-display font-bold text-[#111827] mt-0.5">
              See the Road to This Lodge
            </h3>
          </div>
          <span className="text-xs font-mono text-slate-500">
            {safeRoadIdx + 1} / {roadItems.length} Road Capture(s)
          </span>
        </div>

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
                className="w-full h-full object-cover"
              />
            )}
          </div>
          <div className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <p className="text-slate-700 font-medium">{activeRoadItem.caption}</p>
            {roadItems.length > 1 && (
              <div className="flex gap-1.5 shrink-0">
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
      </div>
    </section>
  );
}

interface AgentLocationMapPickerProps {
  lat: number;
  lng: number;
  onChange: (coords: { lat: number; lng: number; addressSuggestion?: string }) => void;
}

const UTURU_AXIS_PRESETS: { label: string; lat: number; lng: number }[] = [
  { label: 'ABSU Main Gate', lat: 5.8266, lng: 7.3958 },
  { label: 'School Gate Axis', lat: 5.8256, lng: 7.3948 },
  { label: 'ABSU Gate / Miracle Ave', lat: 5.8304, lng: 7.3911 },
  { label: 'Okigwe Road Link', lat: 5.834, lng: 7.386 },
];

function PickerMapSync({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  const prevCoords = useRef({ lat, lng });

  useEffect(() => {
    if (!map) return;
    if (
      Math.abs(prevCoords.current.lat - lat) > 0.00001 ||
      Math.abs(prevCoords.current.lng - lng) > 0.00001
    ) {
      prevCoords.current = { lat, lng };
      map.panTo({ lat, lng });
    }
  }, [map, lat, lng]);

  return null;
}

export function AgentLocationMapPicker({ lat, lng, onChange }: AgentLocationMapPickerProps) {
  const apiKey = useMemo(() => getBrowserMapsApiKey(), []);
  const [searchTerm, setSearchTerm] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const handleSearchAddress = async () => {
    if (!searchTerm.trim()) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(`/api/maps/geocode?address=${encodeURIComponent(searchTerm.trim())}`);
      const data = await res.json();
      if (res.status === 429 || data?.quotaExceeded) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        setSearchError('Google Maps geocoding quota exceeded; click the map or choose an Uturu axis preset.');
      } else if (data?.results?.[0]?.geometry?.location) {
        const loc = data.results[0].geometry.location;
        onChange({
          lat: Number(loc.lat),
          lng: Number(loc.lng),
          addressSuggestion: data.results[0].formatted_address,
        });
      } else {
        setSearchError('No matching street found in Uturu; drag the marker directly onto the lodge entrance.');
      }
    } catch {
      setSearchError('Could not reach geocoding endpoint; position the entrance marker manually.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 bg-slate-50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-[#16A34A]" />
            <span>Pin Exact Lodge Entrance (Google Maps)</span>
          </p>
          <p className="text-[11px] text-slate-600 mt-0.5">
            Click anywhere on the map or drag the green pin to mark the exact lodge gate entrance.
          </p>
        </div>
        <span className="text-xs font-mono font-semibold text-[#15803D]">
          {lat.toFixed(5)}, {lng.toFixed(5)}
        </span>
      </div>

      {/* Uturu quick-axis buttons + server geocoding search */}
      <div className="flex flex-wrap gap-1.5">
        {UTURU_AXIS_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => onChange({ lat: preset.lat, lng: preset.lng })}
            className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-slate-200 rounded-lg hover:border-[#16A34A] text-slate-700"
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search street or landmark in Uturu (e.g. Miracle Avenue)..."
          className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
        />
        <button
          type="button"
          disabled={searching}
          onClick={handleSearchAddress}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#111827] rounded-xl hover:bg-slate-800 disabled:opacity-50"
        >
          <Search className="w-3.5 h-3.5" />
          <span>{searching ? 'Locating...' : 'Find Street'}</span>
        </button>
      </div>

      {searchError && <p className="text-xs text-amber-800">{searchError}</p>}

      {apiKey ? (
        <APIProvider apiKey={apiKey} libraries={['routes', 'streetView', 'marker']}>
          <div className="h-64 w-full rounded-xl overflow-hidden border border-slate-200">
            <GoogleMap
              defaultCenter={{ lat, lng }}
              defaultZoom={16}
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={ATTRIBUTION_IDS}
              gestureHandling="greedy"
              onClick={(ev) => {
                if (ev.detail?.latLng) {
                  onChange({ lat: ev.detail.latLng.lat, lng: ev.detail.latLng.lng });
                }
              }}
              className="w-full h-full"
            >
              <PickerMapSync lat={lat} lng={lng} />
              <AdvancedMarker
                position={{ lat, lng }}
                draggable
                onDragEnd={(ev) => {
                  if (ev.latLng) {
                    onChange({ lat: ev.latLng.lat(), lng: ev.latLng.lng() });
                  }
                }}
              >
                <Pin background="#16A34A" glyphColor="#ffffff" borderColor="#15803D" />
              </AdvancedMarker>
            </GoogleMap>
          </div>
        </APIProvider>
      ) : (
        <div className="grid grid-cols-2 gap-3 bg-white border border-slate-200 rounded-xl p-3">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Latitude</label>
            <input
              type="number"
              step="0.0001"
              value={lat}
              onChange={(e) => onChange({ lat: Number(e.target.value), lng })}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Longitude</label>
            <input
              type="number"
              step="0.0001"
              value={lng}
              onChange={(e) => onChange({ lat, lng: Number(e.target.value) })}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg"
            />
          </div>
        </div>
      )}
    </div>
  );
}
