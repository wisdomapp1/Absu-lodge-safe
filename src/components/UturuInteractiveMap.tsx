import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker as MapLibreMarker,
  setWorkerUrl,
  type GeoJSONSource,
  type MapMouseEvent,
} from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  AlertTriangle,
  LocateFixed,
  Map as MapIcon,
  Maximize2,
  Minus,
  Navigation,
  Plus,
  RefreshCw,
  Satellite,
  X,
} from 'lucide-react';
import {
  buildSatelliteHybridStyle,
  getMaxCameraZoomForLayer,
  MAP_TILE_CONFIG,
  SATELLITE_TILE_CONFIG,
  type MapLayerMode,
} from '../config/mapsConfig';
import {
  isValidCoordinate,
  UTURU_AREA_BOUNDS,
  VERIFIED_ABSU_MAIN_GATE,
} from '../domain/maps';

let workerConfigured = false;
function ensureMapLibreWorkerConfigured(): void {
  if (workerConfigured || typeof window === 'undefined') return;
  try {
    const resolved = new URL(maplibreWorkerUrl, window.location.href).href;
    setWorkerUrl(resolved);
    workerConfigured = true;
  } catch {
    if (maplibreWorkerUrl) {
      setWorkerUrl(maplibreWorkerUrl);
      workerConfigured = true;
    }
  }
}

export interface UturuInteractiveMapProps {
  mode: 'picker' | 'preview';
  gateOrigin?: { lat: number; lng: number; label?: string };
  pinCoords?: { lat: number; lng: number } | null;
  hasSelectedPin?: boolean;
  focusViewport?: { lat: number; lng: number; zoom?: number; tick: number } | null;
  onSelectCoordinate?: (coords: { lat: number; lng: number }) => void;
  lodgeTitle?: string;
  onRequestCurrentLocation?: () => void;
  locatingCurrent?: boolean;
  onConfirmLocation?: () => void;
  statusNotice?: string | null;
  fullscreenFooterActions?: React.ReactNode;
}

function checkWebGL2Support(): { supported: boolean; reason?: string } {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { supported: false, reason: 'Browser graphics environment is not available.' };
  }
  try {
    const canvas = document.createElement('canvas');
    const gl2 = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    if (!gl2) {
      return {
        supported: false,
        reason:
          'WebGL2 hardware/browser graphics context is disabled or unsupported in this browser. Enable WebGL / hardware acceleration in Chrome settings and retry.',
      };
    }
    gl2.getExtension('WEBGL_lose_context')?.loseContext();
    return { supported: true };
  } catch {
    return {
      supported: false,
      reason: 'Could not initialize WebGL2 graphics context for the interactive map.',
    };
  }
}

function createGatePinElement(label: string): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'flex flex-col items-center pointer-events-auto select-none';
  wrap.title = label;

  const badge = document.createElement('div');
  badge.className =
    'px-2 py-0.5 rounded-md bg-[#111827] text-white text-[10px] font-bold shadow-md whitespace-nowrap mb-1 border border-white/90';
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
  // Touch-friendly drag target on Android Chrome
  wrap.style.padding = '8px';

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

function getStyleForLayer(layer: MapLayerMode) {
  return layer === 'satellite' ? buildSatelliteHybridStyle() : MAP_TILE_CONFIG.styleUrl;
}

export function UturuInteractiveMap({
  mode,
  gateOrigin = VERIFIED_ABSU_MAIN_GATE,
  pinCoords,
  hasSelectedPin = false,
  focusViewport = null,
  onSelectCoordinate,
  lodgeTitle = 'Lodge Entrance',
  onRequestCurrentLocation,
  locatingCurrent = false,
  onConfirmLocation,
  statusNotice = null,
  fullscreenFooterActions,
}: UturuInteractiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const gateMarkerRef = useRef<MapLibreMarker | null>(null);
  const lodgeMarkerRef = useRef<MapLibreMarker | null>(null);
  const onSelectRef = useRef(onSelectCoordinate);
  onSelectRef.current = onSelectCoordinate;

  const [isExpanded, setIsExpanded] = useState(false);
  const [activeLayer, setActiveLayer] = useState<MapLayerMode>('satellite');
  const activeLayerRef = useRef<MapLayerMode>('satellite');
  const [retryTick, setRetryTick] = useState(0);
  const [mapState, setMapState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [currentZoom, setCurrentZoom] = useState<number>(17);

  const effectivePinRef = useRef<{ lat: number; lng: number } | null>(null);
  const satelliteTileLoadedRef = useRef(false);
  const satelliteErrorCountRef = useRef(0);
  const layerReadyRef = useRef(false);
  const hasFittedPreviewBoundsRef = useRef(false);
  const loadTimeoutRef = useRef<number | null>(null);
  const disposedRef = useRef(false);

  const validPin = pinCoords && isValidCoordinate(pinCoords) ? pinCoords : null;
  const effectivePin = hasSelectedPin && validPin ? validPin : null;
  effectivePinRef.current = effectivePin;

  const clearPendingTimeout = useCallback(() => {
    if (loadTimeoutRef.current !== null) {
      window.clearTimeout(loadTimeoutRef.current);
      loadTimeoutRef.current = null;
    }
  }, []);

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

      try {
        const existingSource = map.getSource(sourceId) as GeoJSONSource | undefined;
        if (existingSource) {
          existingSource.setData(geojson);
        } else {
          map.addSource(sourceId, { type: 'geojson', data: geojson });
        }
        if (!map.getLayer('absu-route-line-casing')) {
          map.addLayer({
            id: 'absu-route-line-casing',
            type: 'line',
            source: sourceId,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': '#ffffff',
              'line-width': 6.5,
              'line-opacity': 0.92,
            },
          });
        }
        if (!map.getLayer('absu-route-line-layer')) {
          map.addLayer({
            id: 'absu-route-line-layer',
            type: 'line',
            source: sourceId,
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: {
              'line-color': '#16A34A',
              'line-width': 3.5,
              'line-dasharray': [2, 1.5],
            },
          });
        }
      } catch (err) {
        console.warn('[UturuInteractiveMap] Route overlay skipped:', err);
      }
    },
    [mode, gateOrigin.lat, gateOrigin.lng]
  );

  const startLayerTimeout = useCallback(
    (layer: MapLayerMode, map: MapLibreMap) => {
      clearPendingTimeout();
      loadTimeoutRef.current = window.setTimeout(() => {
        if (disposedRef.current || activeLayerRef.current !== layer || layerReadyRef.current) {
          return;
        }
        if (layer === 'satellite' && !satelliteTileLoadedRef.current) {
          console.error(
            '[UturuInteractiveMap] Satellite imagery timed out:',
            SATELLITE_TILE_CONFIG.tileUrl
          );
          setMapState('error');
          setErrorDetail(
            'Satellite imagery took too long to load from Esri World Imagery. Check your internet connection, tap Retry Satellite, or switch to Street Map.'
          );
        } else if (layer === 'street' && !map.isStyleLoaded()) {
          console.error('[UturuInteractiveMap] Street map timed out:', MAP_TILE_CONFIG.styleUrl);
          setMapState('error');
          setErrorDetail(
            'Street map tiles took too long to load from OpenFreeMap. Check your internet connection and tap Retry.'
          );
        }
      }, 20000);
    },
    [clearPendingTimeout]
  );

  const markLayerReady = useCallback(
    (map: MapLibreMap) => {
      if (disposedRef.current || layerReadyRef.current) return;
      layerReadyRef.current = true;
      clearPendingTimeout();
      setMapState('ready');
      setErrorDetail(null);
      map.resize();

      const dest = effectivePinRef.current;
      if (mode === 'preview' && dest) {
        syncPreviewRouteLine(map, dest);
        if (!hasFittedPreviewBoundsRef.current) {
          hasFittedPreviewBoundsRef.current = true;
          const bounds = new LngLatBounds(
            [Math.min(gateOrigin.lng, dest.lng), Math.min(gateOrigin.lat, dest.lat)],
            [Math.max(gateOrigin.lng, dest.lng), Math.max(gateOrigin.lat, dest.lat)]
          );
          map.fitBounds(bounds, { padding: 56, maxZoom: 17, duration: 300 });
        }
      }
    },
    [clearPendingTimeout, gateOrigin.lat, gateOrigin.lng, mode, syncPreviewRouteLine]
  );

  // Initialize genuine MapLibre GL JS vector/raster map once per mode or manual full retry
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const webglCheck = checkWebGL2Support();
    if (!webglCheck.supported) {
      setMapState('error');
      setErrorDetail(
        webglCheck.reason || 'WebGL2 is required to display the interactive satellite map.'
      );
      return;
    }

    ensureMapLibreWorkerConfigured();
    disposedRef.current = false;
    satelliteTileLoadedRef.current = false;
    satelliteErrorCountRef.current = 0;
    layerReadyRef.current = false;
    hasFittedPreviewBoundsRef.current = false;
    setMapState('loading');
    setErrorDetail(null);

    const startingLayer = activeLayerRef.current;
    const startingMaxZoom = getMaxCameraZoomForLayer(startingLayer);
    // Camera zoom 17.0 pairs with 256px Esri tiles at z=18 (round(17 + log2(512/256)) = 18) for 1:1 sharpness
    const initialZoom = Math.min(17, startingMaxZoom);
    setCurrentZoom(initialZoom);

    let map: MapLibreMap;
    try {
      const initialCenter: [number, number] = effectivePinRef.current
        ? [effectivePinRef.current.lng, effectivePinRef.current.lat]
        : [gateOrigin.lng, gateOrigin.lat];

      map = new MapLibreMap({
        container,
        style: getStyleForLayer(startingLayer),
        center: initialCenter,
        zoom: initialZoom,
        minZoom: 11,
        maxZoom: startingMaxZoom,
        maxBounds: [
          [UTURU_AREA_BOUNDS.minLng - 0.08, UTURU_AREA_BOUNDS.minLat - 0.08],
          [UTURU_AREA_BOUNDS.maxLng + 0.08, UTURU_AREA_BOUNDS.maxLat + 0.08],
        ],
        attributionControl: false,
        cooperativeGestures: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[UturuInteractiveMap] Map initialization failed:', err);
      setMapState('error');
      setErrorDetail(`Unable to start interactive map engine: ${msg}`);
      return;
    }

    mapRef.current = map;
    startLayerTimeout(startingLayer, map);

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
    const syncZoomReadout = () => {
      setCurrentZoom(Number(map.getZoom().toFixed(1)));
    };
    map.on('zoom', syncZoomReadout);
    map.on('zoomend', syncZoomReadout);

    const handleStyleSync = () => {
      if (disposedRef.current) return;
      if (mode === 'preview' && effectivePinRef.current && map.isStyleLoaded()) {
        syncPreviewRouteLine(map, effectivePinRef.current);
      }
      if (activeLayerRef.current === 'street' && map.isStyleLoaded()) {
        markLayerReady(map);
      }
      if (activeLayerRef.current === 'satellite' && satelliteTileLoadedRef.current) {
        markLayerReady(map);
      }
    };

    map.on('load', handleStyleSync);
    map.on('styledata', handleStyleSync);
    map.on('idle', () => {
      if (disposedRef.current) return;
      if (
        activeLayerRef.current === 'satellite' &&
        !satelliteTileLoadedRef.current &&
        satelliteErrorCountRef.current === 0 &&
        Boolean(map.getSource(SATELLITE_TILE_CONFIG.sourceId)) &&
        map.isSourceLoaded(SATELLITE_TILE_CONFIG.sourceId)
      ) {
        satelliteTileLoadedRef.current = true;
      }
      handleStyleSync();
    });

    map.on('sourcedata', (ev) => {
      if (disposedRef.current) return;
      const srcEvent = ev as {
        sourceId?: string;
        isSourceLoaded?: boolean;
        tile?: { state?: string };
      };
      if (
        activeLayerRef.current === 'satellite' &&
        srcEvent.sourceId === SATELLITE_TILE_CONFIG.sourceId
      ) {
        if (
          srcEvent.tile?.state === 'loaded' ||
          (srcEvent.isSourceLoaded &&
            satelliteErrorCountRef.current === 0 &&
            map.isSourceLoaded(SATELLITE_TILE_CONFIG.sourceId))
        ) {
          satelliteTileLoadedRef.current = true;
          markLayerReady(map);
        }
      }
    });

    map.on('error', (ev) => {
      const errEvt = ev as { error?: { message?: string; status?: number }; sourceId?: string };
      const errObj = errEvt?.error;
      const msg = errObj?.message || '';
      console.warn('[UturuInteractiveMap] MapLibre error event:', ev);

      const isFatalWorkerError =
        msg.includes('Worker failed to load') ||
        msg.includes('Failed to fetch worker script') ||
        /worker.*(fail|error|load|fetch|404)/i.test(msg);
      const isFatalGpuError =
        msg.includes('GPUInitializationError') ||
        msg.includes('WebGL') ||
        msg.includes('webgl');

      if (!disposedRef.current && (isFatalWorkerError || isFatalGpuError)) {
        clearPendingTimeout();
        setMapState('error');
        setErrorDetail(
          isFatalWorkerError
            ? 'Map rendering worker failed to load. Tap Retry or refresh the page.'
            : 'Browser WebGL2 graphics initialization failed. Enable hardware acceleration and tap Retry.'
        );
        return;
      }

      if (activeLayerRef.current === 'satellite') {
        const isSatelliteSourceError =
          errEvt.sourceId === SATELLITE_TILE_CONFIG.sourceId ||
          msg.includes('arcgisonline') ||
          msg.includes('arcgis') ||
          msg.includes('World_Imagery');

        if (isSatelliteSourceError) {
          satelliteErrorCountRef.current += 1;
          const fatalStatus =
            errObj?.status === 401 ||
            errObj?.status === 403 ||
            errObj?.status === 404 ||
            errObj?.status === 500;
          if (
            !disposedRef.current &&
            !satelliteTileLoadedRef.current &&
            (fatalStatus || satelliteErrorCountRef.current >= 2 || msg.includes('Failed to fetch'))
          ) {
            clearPendingTimeout();
            setMapState('error');
            setErrorDetail(
              'Satellite aerial imagery could not load right now. You can retry Satellite or switch to Street Map.'
            );
          }
        }
        return;
      }

      const isFatalStreetStyleError =
        !layerReadyRef.current &&
        !map.isStyleLoaded() &&
        (msg.includes('Failed to fetch') ||
          msg.includes('NetworkError') ||
          msg.includes('style') ||
          errObj?.status === 404 ||
          errObj?.status === 403 ||
          errObj?.status === 500);

      if (!disposedRef.current && isFatalStreetStyleError) {
        clearPendingTimeout();
        setMapState('error');
        setErrorDetail(
          'Unable to download OpenFreeMap street map tiles right now. Check your connection and tap Retry.'
        );
      }
    });

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.resize();
          })
        : null;
    resizeObserver?.observe(container);
    const rafId = window.requestAnimationFrame(() => map.resize());

    return () => {
      disposedRef.current = true;
      window.cancelAnimationFrame(rafId);
      clearPendingTimeout();
      resizeObserver?.disconnect();
      gateMarker.remove();
      lodgeMarkerRef.current?.remove();
      lodgeMarkerRef.current = null;
      gateMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // Initialize once per mode or explicit user retry
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, retryTick]);

  // Instant layer switch between Satellite Hybrid (DEFAULT) and Street Map without page reload
  const handleLayerSwitch = useCallback(
    (nextLayer: MapLayerMode) => {
      if (nextLayer === activeLayerRef.current && mapState !== 'error') {
        return;
      }

      activeLayerRef.current = nextLayer;
      setActiveLayer(nextLayer);
      setErrorDetail(null);

      const map = mapRef.current;
      if (!map) {
        setRetryTick((t) => t + 1);
        return;
      }

      satelliteTileLoadedRef.current = false;
      satelliteErrorCountRef.current = 0;
      layerReadyRef.current = false;
      setMapState('loading');
      startLayerTimeout(nextLayer, map);

      const nextMaxZoom = getMaxCameraZoomForLayer(nextLayer);
      try {
        map.setMaxZoom(nextMaxZoom);
        if (map.getZoom() > nextMaxZoom) {
          map.setZoom(nextMaxZoom);
        }
        setCurrentZoom(Number(Math.min(map.getZoom(), nextMaxZoom).toFixed(1)));
        map.setStyle(getStyleForLayer(nextLayer));
      } catch (err) {
        console.error('[UturuInteractiveMap] Failed to switch map layer:', err);
        setRetryTick((t) => t + 1);
      }
    },
    [mapState, startLayerTimeout]
  );

  // Keep ABSU School Gate marker synced
  useEffect(() => {
    gateMarkerRef.current?.setLngLat([gateOrigin.lng, gateOrigin.lat]);
  }, [gateOrigin.lat, gateOrigin.lng]);

  // Keep Draggable Lodge Entrance Pin synced
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapState === 'error') return;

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

    if (mode === 'preview' && mapState === 'ready') {
      syncPreviewRouteLine(map, effectivePin);
    }
  }, [
    effectivePin?.lat,
    effectivePin?.lng,
    lodgeTitle,
    mode,
    mapState,
    syncPreviewRouteLine,
  ]);

  // Pan/zoom map smoothly when user searches, picks an area shortcut, or uses GPS
  const lastPanKeyRef = useRef<string>('');
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapState === 'error' || !effectivePin) return;
    const key = `${effectivePin.lat.toFixed(5)},${effectivePin.lng.toFixed(5)}`;
    if (lastPanKeyRef.current === key) return;
    lastPanKeyRef.current = key;

    if (mode === 'picker') {
      const layerMaxZoom = getMaxCameraZoomForLayer(activeLayerRef.current);
      map.easeTo({
        center: [effectivePin.lng, effectivePin.lat],
        zoom: Math.min(Math.max(map.getZoom(), 17), layerMaxZoom),
        duration: 450,
      });
    }
  }, [effectivePin?.lat, effectivePin?.lng, mode, mapState]);

  const lastShortcutTickRef = useRef<number>(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapState === 'error' || !focusViewport) return;
    if (focusViewport.tick === lastShortcutTickRef.current) return;
    lastShortcutTickRef.current = focusViewport.tick;
    const layerMaxZoom = getMaxCameraZoomForLayer(activeLayerRef.current);
    map.easeTo({
      center: [focusViewport.lng, focusViewport.lat],
      zoom: Math.min(focusViewport.zoom ?? 17, layerMaxZoom),
      duration: 500,
    });
  }, [focusViewport, mapState]);

  const attributionText =
    activeLayer === 'satellite'
      ? SATELLITE_TILE_CONFIG.attributionText
      : MAP_TILE_CONFIG.attributionText;

  // Keep MapLibre canvas synced with container transitions between embedded & full-screen without reinitializing
  useEffect(() => {
    const map = mapRef.current;
    if (map) {
      const raf = window.requestAnimationFrame(() => map.resize());
      const timer = window.setTimeout(() => map.resize(), 140);
      if (!isExpanded) {
        return () => {
          window.cancelAnimationFrame(raf);
          window.clearTimeout(timer);
        };
      }
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setIsExpanded(false);
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        window.cancelAnimationFrame(raf);
        window.clearTimeout(timer);
        document.body.style.overflow = prevOverflow;
        window.removeEventListener('keydown', handleKeyDown);
      };
    }

    if (!isExpanded) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsExpanded(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isExpanded]);

  const handleConfirmAndClose = () => {
    if (mode === 'picker' && hasSelectedPin && effectivePin) {
      onConfirmLocation?.();
    }
    setIsExpanded(false);
  };

  return (
    <div
      data-active-layer={activeLayer}
      data-map-state={mapState}
      data-expanded={isExpanded ? 'true' : 'false'}
      role={isExpanded ? 'dialog' : undefined}
      aria-modal={isExpanded ? true : undefined}
      aria-label={isExpanded ? (mode === 'picker' ? 'Expanded lodge entrance map' : `${lodgeTitle} map`) : undefined}
      className={
        isExpanded
          ? 'fixed inset-0 z-[70] w-screen h-[100dvh] bg-[#0f172a] flex flex-col overflow-hidden'
          : 'relative h-[360px] sm:h-[440px] w-full rounded-xl overflow-hidden border border-slate-300 bg-[#0f172a]'
      }
      style={isExpanded ? undefined : { minHeight: '360px' }}
    >
      {/* Full-Screen Top Header */}
      {isExpanded && (
        <div className="shrink-0 bg-[#111827] text-white px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 border-b border-slate-800">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-display font-bold truncate">
              {mode === 'picker' ? 'Pin Lodge Entrance (Full Screen)' : lodgeTitle}
            </p>
            <p className="text-[11px] text-slate-300 truncate">
              {mode === 'picker'
                ? 'Tap anywhere or drag the green pin onto the actual lodge entrance'
                : 'Black pin: ABSU School Gate · Green pin: Lodge Entrance'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Collapse map"
            onClick={() => setIsExpanded(false)}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
          >
            <X className="w-4 h-4" />
            <span>Close</span>
          </button>
        </div>
      )}

      {/* MapLibre Canvas & Floating Map Controls */}
      <div className={isExpanded ? 'relative flex-1 min-h-0 w-full' : 'relative w-full h-full'}>
        <div
          ref={containerRef}
          data-testid="uturu-maplibre-canvas"
          className="w-full h-full"
          style={{ width: '100%', height: '100%' }}
        />

        {/* Layer Switcher: Satellite (Default) vs Street Map */}
        <div
          role="group"
          aria-label="Map layer switcher"
          className="absolute top-3 left-3 z-20 inline-flex items-center gap-1 p-1 rounded-xl bg-white/95 backdrop-blur-sm border border-slate-300 shadow-md"
        >
          <button
            type="button"
            aria-pressed={activeLayer === 'satellite'}
            onClick={() => handleLayerSwitch('satellite')}
            className={`min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
              activeLayer === 'satellite'
                ? 'bg-[#111827] text-white shadow-sm'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Satellite className="w-3.5 h-3.5 shrink-0" />
            <span>Satellite</span>
          </button>
          <button
            type="button"
            aria-pressed={activeLayer === 'street'}
            onClick={() => handleLayerSwitch('street')}
            className={`min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
              activeLayer === 'street'
                ? 'bg-[#16A34A] text-white shadow-sm'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5 shrink-0" />
            <span>Street</span>
          </button>
        </div>

        {mapState === 'loading' && (
          <div className="absolute top-16 left-3 z-10 px-3 py-1.5 rounded-lg bg-white/95 border border-slate-200 shadow-sm text-[11px] font-semibold text-slate-700 flex items-center gap-2 pointer-events-none">
            <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A] animate-pulse inline-block" />
            <span>
              {activeLayer === 'satellite'
                ? 'Loading Uturu satellite imagery...'
                : 'Loading Uturu street map...'}
            </span>
          </div>
        )}

        {mapState === 'error' && (
          <div
            role="alert"
            className="absolute inset-0 z-10 bg-slate-900/90 backdrop-blur-[2px] p-5 pt-16 flex flex-col items-center justify-center text-center gap-3"
          >
            <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="max-w-md space-y-1">
              <p className="text-sm font-bold text-white">
                {activeLayer === 'satellite'
                  ? 'Satellite Imagery Could Not Load'
                  : 'Street Map Could Not Load'}
              </p>
              <p className="text-xs text-slate-200 leading-relaxed">
                {errorDetail ||
                  (activeLayer === 'satellite'
                    ? 'Aerial imagery failed to load right now. Retry Satellite or switch to Street Map.'
                    : 'OpenFreeMap street tiles failed to render right now. Check your connection and try again.')}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => handleLayerSwitch(activeLayer)}
                className="min-h-[44px] px-4 py-2 inline-flex items-center gap-2 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl shadow-sm"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{activeLayer === 'satellite' ? 'Retry Satellite' : 'Retry Street Map'}</span>
              </button>
              {activeLayer === 'satellite' && (
                <button
                  type="button"
                  onClick={() => handleLayerSwitch('street')}
                  className="min-h-[44px] px-4 py-2 inline-flex items-center gap-2 text-xs font-bold text-[#111827] bg-white hover:bg-slate-100 rounded-xl shadow-sm"
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  <span>Switch to Street Map</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Explicit touch-friendly Zoom, ABSU Gate Center & Current GPS buttons for Android Chrome */}
        {mapState !== 'error' && (
          <div className="absolute top-3 right-3 flex flex-col items-end gap-1.5 z-10">
            <button
              type="button"
              aria-label="Zoom in map"
              disabled={currentZoom >= getMaxCameraZoomForLayer(activeLayer)}
              title="Zoom in"
              onClick={() => mapRef.current?.zoomIn({ duration: 200 })}
              className="w-10 h-10 bg-white/95 hover:bg-white border border-slate-300 rounded-lg shadow-md flex items-center justify-center text-[#111827] disabled:opacity-45 disabled:cursor-not-allowed"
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
                  zoom: Math.min(17, getMaxCameraZoomForLayer(activeLayerRef.current)),
                  duration: 450,
                })
              }
              className="w-10 h-10 bg-white/95 hover:bg-white border border-slate-300 rounded-lg shadow-md flex items-center justify-center text-[#111827]"
            >
              <Navigation className="w-4 h-4" />
            </button>
            {onRequestCurrentLocation && (
              <button
                type="button"
                disabled={locatingCurrent}
                aria-label="Use current GPS location"
                title="Use my current location"
                onClick={onRequestCurrentLocation}
                className="min-h-[40px] px-2.5 bg-white/95 hover:bg-white border border-emerald-300 rounded-lg shadow-md flex items-center justify-center gap-1.5 text-[#15803D] text-[11px] font-bold disabled:opacity-60"
              >
                <LocateFixed className="w-4 h-4 shrink-0" />
                {isExpanded && <span>{locatingCurrent ? 'Locating...' : 'My GPS'}</span>}
              </button>
            )}
          </div>
        )}

        {/* Prominent Expand Map Button in Embedded View */}
        {!isExpanded && (
          <button
            type="button"
            aria-label="Expand Map"
            onClick={() => setIsExpanded(true)}
            className="absolute bottom-9 right-3 z-20 min-h-[42px] px-3.5 py-2 rounded-xl bg-white/95 hover:bg-white text-[#111827] border border-slate-300 shadow-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
            <span>Expand Map</span>
          </button>
        )}

        {/* Live GPS / Search status feedback inside Full-Screen Map */}
        {isExpanded && statusNotice && (
          <div className="absolute bottom-10 left-3 right-3 z-20 pointer-events-none flex justify-center">
            <div className="max-w-lg px-3 py-2 rounded-xl bg-white/95 border border-slate-200 shadow-lg text-xs font-medium text-[#111827]">
              {statusNotice}
            </div>
          </div>
        )}

        {/* Zoom readout + Required Map Provider Attribution */}
        {mapState !== 'error' && (
          <div className="absolute bottom-1.5 left-1.5 right-1.5 z-10 flex items-center justify-between gap-2 pointer-events-none">
            <span className="px-2 py-0.5 rounded bg-white/90 text-[10px] font-mono text-slate-700 shadow-sm border border-slate-200/80 shrink-0">
              {activeLayer === 'satellite' && currentZoom > 17.5
                ? `Zoom ${currentZoom}x · Max native imagery reached (z18)`
                : `Zoom ${currentZoom}x`}
            </span>
            <span className="px-2 py-0.5 rounded bg-white/90 text-[10px] text-slate-700 shadow-sm border border-slate-200/80 truncate">
              {attributionText}
            </span>
          </div>
        )}
      </div>

      {/* Full-Screen Bottom Action Bar */}
      {isExpanded && (
        <div className="shrink-0 bg-white border-t border-slate-200 px-3 sm:px-5 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-xs text-slate-700 font-medium">
            {mode === 'picker' ? (
              hasSelectedPin && effectivePin ? (
                <span className="text-[#15803D] font-semibold">
                  Lodge entrance pinned — drag green pin or tap map to adjust
                </span>
              ) : (
                <span>Tap anywhere on the map to place the green lodge entrance pin</span>
              )
            ) : (
              <span>Showing ABSU School Gate and exact lodge entrance pin</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {fullscreenFooterActions}
            <button
              type="button"
              onClick={handleConfirmAndClose}
              className={`min-h-[44px] px-4 py-2 text-xs sm:text-sm font-bold rounded-xl shadow-sm transition-colors ${
                mode === 'picker'
                  ? 'bg-[#16A34A] hover:bg-[#15803D] text-white'
                  : 'bg-[#111827] hover:bg-slate-800 text-white'
              }`}
            >
              {mode === 'picker' ? 'Done / Confirm Location' : 'Done'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
