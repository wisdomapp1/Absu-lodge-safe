import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker as MapLibreMarker,
  type GeoJSONSource,
  type MapMouseEvent,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { LocateFixed, Minus, Plus } from 'lucide-react';
import { MAP_TILE_CONFIG } from '../config/mapsConfig';
import {
  isValidCoordinate,
  isWithinUturuArea,
  UTURU_AREA_BOUNDS,
  VERIFIED_ABSU_MAIN_GATE,
} from '../domain/maps';
import { UTURU_GAZETTEER } from '../domain/uturuSearch';

export interface UturuInteractiveMapProps {
  mode: 'picker' | 'preview';
  gateOrigin?: { lat: number; lng: number; label?: string };
  pinCoords?: { lat: number; lng: number } | null;
  hasSelectedPin?: boolean;
  focusViewport?: { lat: number; lng: number; zoom?: number; tick: number } | null;
  onSelectCoordinate?: (coords: { lat: number; lng: number }) => void;
  lodgeTitle?: string;
}

function canCreateWebGLContext(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

function createGatePinElement(label: string): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'flex flex-col items-center pointer-events-auto select-none';
  wrap.title = label;

  const badge = document.createElement('div');
  badge.className =
    'px-2 py-0.5 rounded-md bg-[#111827] text-white text-[10px] font-bold shadow-md whitespace-nowrap mb-1 border border-white/80';
  badge.textContent = 'ABSU School Gate';

  const dot = document.createElement('div');
  dot.className =
    'w-5 h-5 rounded-full bg-[#111827] border-[3px] border-white shadow-lg flex items-center justify-center';
  const inner = document.createElement('div');
  inner.className = 'w-1.5 h-1.5 rounded-full bg-white';
  dot.appendChild(inner);

  wrap.appendChild(badge);
  wrap.appendChild(dot);
  return wrap;
}

function createLodgePinElement(title: string, draggable: boolean): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = `flex flex-col items-center select-none ${
    draggable ? 'cursor-grab active:cursor-grabbing' : ''
  }`;
  wrap.title = title;
  // Touch-friendly drag target on mobile Chrome
  wrap.style.padding = '6px';

  const badge = document.createElement('div');
  badge.className =
    'px-2.5 py-0.5 rounded-md bg-[#15803D] text-white text-[10px] font-bold shadow-md whitespace-nowrap mb-1 border border-white';
  badge.textContent = draggable ? 'Lodge Entrance (Drag)' : title;

  const pin = document.createElement('div');
  pin.className =
    'w-7 h-7 rounded-full bg-[#16A34A] border-[3px] border-white shadow-xl flex items-center justify-center ring-2 ring-[#16A34A]/40';
  const core = document.createElement('div');
  core.className = 'w-2 h-2 rounded-full bg-white';
  pin.appendChild(core);

  wrap.appendChild(badge);
  wrap.appendChild(pin);
  return wrap;
}

/**
 * Interactive SVG campus/axis coordinate map used ONLY if WebGL/vector tiles
 * cannot initialize on a device. Still allows zoom, pan, tap-to-place, and marker drag.
 */
function UturuFallbackInteractiveSvgMap({
  mode,
  gateOrigin,
  pinCoords,
  hasSelectedPin,
  focusViewport,
  onSelectCoordinate,
  lodgeTitle,
}: {
  mode: 'picker' | 'preview';
  gateOrigin: { lat: number; lng: number; label?: string };
  pinCoords?: { lat: number; lng: number } | null;
  hasSelectedPin: boolean;
  focusViewport?: { lat: number; lng: number; zoom?: number; tick: number } | null;
  onSelectCoordinate?: (coords: { lat: number; lng: number }) => void;
  lodgeTitle?: string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoomScale, setZoomScale] = useState(1);
  const [panOffset, setPanOffset] = useState({ dLat: 0, dLng: 0 });

  useEffect(() => {
    if (!focusViewport) return;
    setPanOffset({
      dLat: focusViewport.lat - gateOrigin.lat,
      dLng: focusViewport.lng - gateOrigin.lng,
    });
    setZoomScale(focusViewport.zoom && focusViewport.zoom >= 16.5 ? 1.5 : 1.15);
  }, [focusViewport, gateOrigin.lat, gateOrigin.lng]);
  const dragStateRef = useRef<{
    type: 'pin' | 'pan' | null;
    startX: number;
    startY: number;
    origDLat: number;
    origDLng: number;
    moved: boolean;
  }>({ type: null, startX: 0, startY: 0, origDLat: 0, origDLng: 0, moved: false });

  const baseLatSpan = 0.022;
  const baseLngSpan = 0.036;
  const latSpan = baseLatSpan / zoomScale;
  const lngSpan = baseLngSpan / zoomScale;
  const centerLat = gateOrigin.lat + panOffset.dLat;
  const centerLng = gateOrigin.lng + panOffset.dLng;

  const minLat = centerLat - latSpan / 2;
  const maxLat = centerLat + latSpan / 2;
  const minLng = centerLng - lngSpan / 2;
  const maxLng = centerLng + lngSpan / 2;

  const project = useCallback(
    (lat: number, lng: number) => {
      const x = ((lng - minLng) / (maxLng - minLng)) * 600;
      const y = ((maxLat - lat) / (maxLat - minLat)) * 320;
      return { x, y };
    },
    [minLat, maxLat, minLng, maxLng]
  );

  const unproject = useCallback(
    (clientX: number, clientY: number) => {
      const el = svgRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const nx = (clientX - rect.left) / rect.width;
      const ny = (clientY - rect.top) / rect.height;
      const lng = minLng + nx * (maxLng - minLng);
      const lat = maxLat - ny * (maxLat - minLat);
      return {
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
      };
    },
    [minLng, maxLng, maxLat, minLat]
  );

  const gatePt = project(gateOrigin.lat, gateOrigin.lng);
  const validPin = pinCoords && isValidCoordinate(pinCoords) ? pinCoords : null;
  const pinPt = hasSelectedPin && validPin ? project(validPin.lat, validPin.lng) : null;

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    dragStateRef.current = {
      type: 'pan',
      startX: e.clientX,
      startY: e.clientY,
      origDLat: panOffset.dLat,
      origDLng: panOffset.dLng,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = dragStateRef.current;
    if (!st.type) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (Math.hypot(dx, dy) > 4) {
      st.moved = true;
    }
    if (st.type === 'pin' && mode === 'picker' && onSelectCoordinate) {
      const coords = unproject(e.clientX, e.clientY);
      if (coords && isWithinUturuArea(coords)) {
        onSelectCoordinate(coords);
      }
      return;
    }
    if (st.type === 'pan' && st.moved && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const dLng = -(dx / rect.width) * lngSpan;
        const dLat = (dy / rect.height) * latSpan;
        const nextLat = Math.max(
          UTURU_AREA_BOUNDS.minLat,
          Math.min(UTURU_AREA_BOUNDS.maxLat, gateOrigin.lat + st.origDLat + dLat)
        );
        const nextLng = Math.max(
          UTURU_AREA_BOUNDS.minLng,
          Math.min(UTURU_AREA_BOUNDS.maxLng, gateOrigin.lng + st.origDLng + dLng)
        );
        setPanOffset({
          dLat: nextLat - gateOrigin.lat,
          dLng: nextLng - gateOrigin.lng,
        });
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = dragStateRef.current;
    const wasTap = st.type === 'pan' && !st.moved;
    dragStateRef.current.type = null;
    if (wasTap && mode === 'picker' && onSelectCoordinate) {
      const coords = unproject(e.clientX, e.clientY);
      if (coords && isWithinUturuArea(coords)) {
        onSelectCoordinate(coords);
      }
    }
  };

  return (
    <div className="relative h-72 sm:h-80 w-full rounded-xl overflow-hidden border border-slate-200 bg-[#EEF4EE] select-none">
      <svg
        ref={svgRef}
        viewBox="0 0 600 320"
        preserveAspectRatio="none"
        className="w-full h-full touch-none cursor-crosshair"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          dragStateRef.current.type = null;
        }}
      >
        <rect x="0" y="0" width="600" height="320" fill="#EDF3EC" />
        {/* Primary Uturu campus & Okigwe-Uturu corridors */}
        <path
          d={`M ${project(5.839, 7.375).x} ${project(5.839, 7.375).y} L ${project(5.834, 7.386).x} ${project(5.834, 7.386).y} L ${gatePt.x} ${gatePt.y} L ${project(5.827, 7.408).x} ${project(5.827, 7.408).y} L ${project(5.8265, 7.424).x} ${project(5.8265, 7.424).y}`}
          stroke="#FFFFFF"
          strokeWidth="10"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d={`M ${project(5.839, 7.375).x} ${project(5.839, 7.375).y} L ${project(5.834, 7.386).x} ${project(5.834, 7.386).y} L ${gatePt.x} ${gatePt.y} L ${project(5.827, 7.408).x} ${project(5.827, 7.408).y} L ${project(5.8265, 7.424).x} ${project(5.8265, 7.424).y}`}
          stroke="#CBD5E1"
          strokeWidth="2"
          fill="none"
          strokeDasharray="6 4"
        />
        <path
          d={`M ${gatePt.x} ${gatePt.y} L ${project(5.8304, 7.3911).x} ${project(5.8304, 7.3911).y} M ${gatePt.x} ${gatePt.y} L ${project(5.8229, 7.3992).x} ${project(5.8229, 7.3992).y}`}
          stroke="#FFFFFF"
          strokeWidth="6"
          fill="none"
          strokeLinecap="round"
        />

        {/* Landmarks */}
        {UTURU_GAZETTEER.filter((g) => !g.isSchoolGate).map((place) => {
          const p = project(place.lat, place.lng);
          return (
            <g key={place.id}>
              <circle cx={p.x} cy={p.y} r="3.5" fill="#64748B" />
              <text
                x={p.x + 6}
                y={p.y + 3}
                fontSize="9"
                fontWeight="600"
                fill="#334155"
              >
                {place.label.split('/')[0].trim()}
              </text>
            </g>
          );
        })}

        {/* Route connector line */}
        {pinPt && (
          <line
            x1={gatePt.x}
            y1={gatePt.y}
            x2={pinPt.x}
            y2={pinPt.y}
            stroke="#16A34A"
            strokeWidth="2.5"
            strokeDasharray="5 4"
          />
        )}

        {/* Black ABSU School Gate Pin */}
        <g>
          <circle cx={gatePt.x} cy={gatePt.y} r="7" fill="#111827" stroke="#FFFFFF" strokeWidth="2.5" />
          <text
            x={gatePt.x}
            y={gatePt.y - 11}
            textAnchor="middle"
            fontSize="10"
            fontWeight="700"
            fill="#111827"
          >
            ABSU School Gate
          </text>
        </g>

        {/* Green Lodge Entrance Pin */}
        {pinPt && (
          <g
            className={mode === 'picker' ? 'cursor-grab' : ''}
            onPointerDown={(e) => {
              if (mode !== 'picker') return;
              e.stopPropagation();
              dragStateRef.current.type = 'pin';
              dragStateRef.current.moved = false;
            }}
          >
            <circle cx={pinPt.x} cy={pinPt.y} r="14" fill="#16A34A" fillOpacity="0.2" />
            <circle cx={pinPt.x} cy={pinPt.y} r="8.5" fill="#16A34A" stroke="#FFFFFF" strokeWidth="3" />
            <text
              x={pinPt.x}
              y={pinPt.y - 13}
              textAnchor="middle"
              fontSize="10"
              fontWeight="700"
              fill="#15803D"
            >
              {lodgeTitle || 'Lodge Entrance'}
            </text>
          </g>
        )}
      </svg>

      {/* Zoom & Center Controls */}
      <div className="absolute top-3 right-3 flex flex-col gap-1.5 z-10">
        <button
          type="button"
          aria-label="Zoom in map"
          onClick={() => setZoomScale((z) => Math.min(4, Number((z * 1.4).toFixed(2))))}
          className="w-10 h-10 bg-white/95 hover:bg-white border border-slate-300 rounded-lg shadow flex items-center justify-center text-[#111827]"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Zoom out map"
          onClick={() => setZoomScale((z) => Math.max(0.7, Number((z / 1.4).toFixed(2))))}
          className="w-10 h-10 bg-white/95 hover:bg-white border border-slate-300 rounded-lg shadow flex items-center justify-center text-[#111827]"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Center map on ABSU School Gate"
          onClick={() => {
            setZoomScale(1);
            setPanOffset({ dLat: 0, dLng: 0 });
          }}
          className="w-10 h-10 bg-white/95 hover:bg-white border border-slate-300 rounded-lg shadow flex items-center justify-center text-[#16A34A]"
        >
          <LocateFixed className="w-4 h-4" />
        </button>
      </div>

      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
        <span className="px-2 py-0.5 rounded bg-white/90 border border-slate-200 text-[10px] font-medium text-slate-700">
          ABSU / Uturu Interactive Grid (Tap to pin, drag to pan)
        </span>
      </div>
    </div>
  );
}

export function UturuInteractiveMap({
  mode,
  gateOrigin = VERIFIED_ABSU_MAIN_GATE,
  pinCoords,
  hasSelectedPin = false,
  focusViewport = null,
  onSelectCoordinate,
  lodgeTitle = 'Lodge Entrance',
}: UturuInteractiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const gateMarkerRef = useRef<MapLibreMarker | null>(null);
  const lodgeMarkerRef = useRef<MapLibreMarker | null>(null);
  const onSelectRef = useRef(onSelectCoordinate);
  onSelectRef.current = onSelectCoordinate;

  const [useFallbackCanvas, setUseFallbackCanvas] = useState<boolean>(() => !canCreateWebGLContext());
  const [mapReady, setMapReady] = useState(false);

  const validPin = pinCoords && isValidCoordinate(pinCoords) ? pinCoords : null;
  const effectivePin = hasSelectedPin && validPin ? validPin : null;

  const syncPreviewRouteLine = useCallback(
    (map: MapLibreMap, dest: { lat: number; lng: number } | null) => {
      if (mode !== 'preview' || !dest) return;
      const sourceId = 'absu-route-line';
      const geojson = {
        type: 'Feature' as const,
        properties: {},
        geometry: {
          type: 'LineString' as const,
          coordinates: [
            [gateOrigin.lng, gateOrigin.lat],
            [dest.lng, dest.lat],
          ],
        },
      };

      const existingSource = map.getSource(sourceId) as GeoJSONSource | undefined;
      if (existingSource) {
        existingSource.setData(geojson);
      } else {
        map.addSource(sourceId, { type: 'geojson', data: geojson });
        map.addLayer({
          id: 'absu-route-line-layer',
          type: 'line',
          source: sourceId,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#16A34A',
            'line-width': 4,
            'line-dasharray': [2, 1.5],
          },
        });
      }
    },
    [mode, gateOrigin.lat, gateOrigin.lng]
  );

  // Initialize MapLibre GL JS + OpenFreeMap vector tiles
  useEffect(() => {
    if (useFallbackCanvas || !containerRef.current) return;

    let loaded = false;
    let map: MapLibreMap;
    try {
      const initialCenter: [number, number] = effectivePin
        ? [effectivePin.lng, effectivePin.lat]
        : [gateOrigin.lng, gateOrigin.lat];

      map = new MapLibreMap({
        container: containerRef.current,
        style: MAP_TILE_CONFIG.styleUrl,
        center: initialCenter,
        zoom: effectivePin ? 16 : 15.2,
        minZoom: 12,
        maxZoom: 19,
        maxBounds: [
          [UTURU_AREA_BOUNDS.minLng - 0.04, UTURU_AREA_BOUNDS.minLat - 0.04],
          [UTURU_AREA_BOUNDS.maxLng + 0.04, UTURU_AREA_BOUNDS.maxLat + 0.04],
        ],
        attributionControl: false,
        cooperativeGestures: false,
      });
    } catch {
      setUseFallbackCanvas(true);
      return;
    }

    mapRef.current = map;

    const gateMarker = new MapLibreMarker({
      element: createGatePinElement(gateOrigin.label || 'ABSU School Gate'),
      anchor: 'bottom',
    })
      .setLngLat([gateOrigin.lng, gateOrigin.lat])
      .addTo(map);
    gateMarkerRef.current = gateMarker;

    const handleMapClick = (ev: MapMouseEvent) => {
      if (mode !== 'picker' || !onSelectRef.current) return;
      onSelectRef.current({
        lat: Number(ev.lngLat.lat.toFixed(6)),
        lng: Number(ev.lngLat.lng.toFixed(6)),
      });
    };
    map.on('click', handleMapClick);

    const loadTimeout = window.setTimeout(() => {
      if (!loaded) {
        setUseFallbackCanvas(true);
      }
    }, 9000);

    map.on('load', () => {
      loaded = true;
      window.clearTimeout(loadTimeout);
      setMapReady(true);
      map.resize();
      if (mode === 'preview' && effectivePin) {
        syncPreviewRouteLine(map, effectivePin);
        const bounds = new LngLatBounds(
          [Math.min(gateOrigin.lng, effectivePin.lng), Math.min(gateOrigin.lat, effectivePin.lat)],
          [Math.max(gateOrigin.lng, effectivePin.lng), Math.max(gateOrigin.lat, effectivePin.lat)]
        );
        map.fitBounds(bounds, { padding: 56, maxZoom: 16.5, duration: 300 });
      }
    });

    map.on('error', () => {
      if (!loaded) {
        window.clearTimeout(loadTimeout);
        setUseFallbackCanvas(true);
      }
    });

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.resize();
          })
        : null;
    if (resizeObserver && containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      window.clearTimeout(loadTimeout);
      resizeObserver?.disconnect();
      gateMarker.remove();
      lodgeMarkerRef.current?.remove();
      lodgeMarkerRef.current = null;
      gateMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // Intentionally initialize once per mode/fallback state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useFallbackCanvas, mode]);

  // Keep ABSU School Gate marker synced
  useEffect(() => {
    gateMarkerRef.current?.setLngLat([gateOrigin.lng, gateOrigin.lat]);
  }, [gateOrigin.lat, gateOrigin.lng]);

  // Keep Draggable Lodge Entrance Pin synced
  useEffect(() => {
    const map = mapRef.current;
    if (!map || useFallbackCanvas) return;

    if (!effectivePin) {
      lodgeMarkerRef.current?.remove();
      lodgeMarkerRef.current = null;
      return;
    }

    if (!lodgeMarkerRef.current) {
      const marker = new MapLibreMarker({
        element: createLodgePinElement(lodgeTitle, mode === 'picker'),
        draggable: mode === 'picker',
        anchor: 'bottom',
      })
        .setLngLat([effectivePin.lng, effectivePin.lat])
        .addTo(map);

      if (mode === 'picker') {
        marker.on('dragend', () => {
          const ll = marker.getLngLat();
          onSelectRef.current?.({
            lat: Number(ll.lat.toFixed(6)),
            lng: Number(ll.lng.toFixed(6)),
          });
        });
      }
      lodgeMarkerRef.current = marker;
    } else {
      lodgeMarkerRef.current.setLngLat([effectivePin.lng, effectivePin.lat]);
    }

    if (mode === 'preview' && mapReady) {
      syncPreviewRouteLine(map, effectivePin);
    }
  }, [
    effectivePin?.lat,
    effectivePin?.lng,
    lodgeTitle,
    mode,
    useFallbackCanvas,
    mapReady,
    syncPreviewRouteLine,
  ]);

  // Pan/zoom map smoothly when user searches, picks an area shortcut, or uses GPS
  const lastPanKeyRef = useRef<string>('');
  useEffect(() => {
    const map = mapRef.current;
    if (!map || useFallbackCanvas || !effectivePin) return;
    const key = `${effectivePin.lat.toFixed(5)},${effectivePin.lng.toFixed(5)}`;
    if (lastPanKeyRef.current === key) return;
    lastPanKeyRef.current = key;

    if (mode === 'picker') {
      map.easeTo({
        center: [effectivePin.lng, effectivePin.lat],
        zoom: Math.max(map.getZoom(), 16.3),
        duration: 450,
      });
    }
  }, [effectivePin?.lat, effectivePin?.lng, mode, useFallbackCanvas]);

  const lastShortcutTickRef = useRef<number>(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || useFallbackCanvas || !focusViewport) return;
    if (focusViewport.tick === lastShortcutTickRef.current) return;
    lastShortcutTickRef.current = focusViewport.tick;
    map.easeTo({
      center: [focusViewport.lng, focusViewport.lat],
      zoom: focusViewport.zoom ?? 16,
      duration: 500,
    });
  }, [focusViewport, useFallbackCanvas]);

  if (useFallbackCanvas) {
    return (
      <UturuFallbackInteractiveSvgMap
        mode={mode}
        gateOrigin={gateOrigin}
        pinCoords={pinCoords}
        hasSelectedPin={hasSelectedPin}
        focusViewport={focusViewport}
        onSelectCoordinate={onSelectCoordinate}
        lodgeTitle={lodgeTitle}
      />
    );
  }

  return (
    <div
      className="relative h-72 sm:h-80 w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
      style={{ minHeight: '288px' }}
    >
      <div
        ref={containerRef}
        data-testid="uturu-maplibre-canvas"
        className="w-full h-full"
      />

      {/* Explicit touch-friendly Zoom & Re-center buttons for Android Chrome */}
      <div className="absolute top-3 right-3 flex flex-col gap-1.5 z-10">
        <button
          type="button"
          aria-label="Zoom in map"
          onClick={() => mapRef.current?.zoomIn({ duration: 200 })}
          className="w-10 h-10 bg-white/95 hover:bg-white border border-slate-300 rounded-lg shadow-md flex items-center justify-center text-[#111827]"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Zoom out map"
          onClick={() => mapRef.current?.zoomOut({ duration: 200 })}
          className="w-10 h-10 bg-white/95 hover:bg-white border border-slate-300 rounded-lg shadow-md flex items-center justify-center text-[#111827]"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          aria-label="Center map on ABSU School Gate"
          title="Center on ABSU School Gate"
          onClick={() =>
            mapRef.current?.easeTo({
              center: [gateOrigin.lng, gateOrigin.lat],
              zoom: 15.5,
              duration: 450,
            })
          }
          className="w-10 h-10 bg-white/95 hover:bg-white border border-slate-300 rounded-lg shadow-md flex items-center justify-center text-[#16A34A]"
        >
          <LocateFixed className="w-4 h-4" />
        </button>
      </div>

      {/* Required OpenStreetMap + OpenMapTiles attribution */}
      <div className="absolute bottom-1.5 right-1.5 z-10 pointer-events-none">
        <span className="px-2 py-0.5 rounded bg-white/90 text-[10px] text-slate-600 shadow-sm border border-slate-200/80">
          {MAP_TILE_CONFIG.attributionText}
        </span>
      </div>
    </div>
  );
}
