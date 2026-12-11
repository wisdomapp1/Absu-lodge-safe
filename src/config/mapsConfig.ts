import type { StyleSpecification } from 'maplibre-gl';

export type MapLayerMode = 'satellite' | 'street';

export interface MapTileProviderConfig {
  id: 'openfreemap';
  name: string;
  styleUrl: string;
  maxCameraZoom: number;
  attributionText: string;
  requiresApiKey: boolean;
  costSummary: string;
}

export interface SatelliteTileProviderConfig {
  id: 'esri-world-imagery';
  name: string;
  sourceId: 'esri-world-imagery';
  tileUrl: string;
  tileSize: 256;
  maxNativeZoom: number;
  maxCameraZoom: number;
  verifiedSensorSummary: string;
  verifiedSampleDate: string;
  attributionText: string;
  arcgisApiKeyConfigured: boolean;
  requiresCommercialApiKeyForProductionScale: boolean;
}

export interface GeocodingProviderConfig {
  primaryName: string;
  primaryBaseUrl: string;
  fallbackName: string;
  fallbackBaseUrl: string;
  requiresApiKey: boolean;
}

function readOptionalViteEnv(name: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    return env?.[name]?.trim() || '';
  } catch {
    return '';
  }
}

function isPlaceholderKey(value: string): boolean {
  if (!value) return true;
  return (
    value.includes('YOUR_') ||
    value.includes('MY_') ||
    value.includes('PLACEHOLDER')
  );
}

/**
 * Default free, keyless production vector street map style served by OpenFreeMap (Cloudflare CDN).
 * Override via VITE_MAP_STYLE_URL to swap tile/style providers without modifying components.
 */
export const DEFAULT_OPENFREEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
export const OPENFREEMAP_PLANET_SOURCE_URL = 'https://tiles.openfreemap.org/planet';
export const OPENFREEMAP_GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

export const ESRI_PUBLIC_WORLD_IMAGERY_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

export const ARCGIS_PLATFORM_WORLD_IMAGERY_TILE_BASE =
  'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

export function resolveArcGisSatelliteTileUrl(explicitKey?: string): {
  tileUrl: string;
  arcgisApiKeyConfigured: boolean;
} {
  const overrideUrl = readOptionalViteEnv('VITE_SATELLITE_TILE_URL');
  if (overrideUrl && !isPlaceholderKey(overrideUrl)) {
    return { tileUrl: overrideUrl, arcgisApiKeyConfigured: true };
  }

  const rawKey = explicitKey !== undefined ? explicitKey.trim() : readOptionalViteEnv('VITE_ARCGIS_API_KEY');
  if (rawKey && !isPlaceholderKey(rawKey)) {
    return {
      tileUrl: `${ARCGIS_PLATFORM_WORLD_IMAGERY_TILE_BASE}?token=${encodeURIComponent(rawKey)}`,
      arcgisApiKeyConfigured: true,
    };
  }

  return {
    tileUrl: ESRI_PUBLIC_WORLD_IMAGERY_TILE_URL,
    arcgisApiKeyConfigured: false,
  };
}

const resolvedSatellite = resolveArcGisSatelliteTileUrl();

/**
 * Verified directly against Esri World Imagery MapServer metadata & tilemap at ABSU Uturu
 * (School Gate 5.827783, 7.395959 and ABSU Stadium 5.826681, 7.3958):
 * - Server returns 256x256 JPEG tiles (not 512px)
 * - Underlying sensor imagery is Vantor WorldView-2 0.5m (captured 2022-01-25)
 * - MaxMapLevel = 18 (z=18 returns real tiles; z=19 returns tilemap [0] blank placeholder)
 * - With 256px tiles, MapLibre computes tileZoom = round(cameraZoom + log2(512/256)) = round(cameraZoom + 1),
 *   so cameraZoom 17.0 displays z=18 at exact 1:1 native clarity, while maxCameraZoom 21 lets users
 *   freely digital-zoom closer by reusing cached z=18 tiles without fetching blank z=19+ tiles.
 */
export const SATELLITE_TILE_CONFIG: SatelliteTileProviderConfig = {
  id: 'esri-world-imagery',
  name: resolvedSatellite.arcgisApiKeyConfigured
    ? 'Esri World Imagery (ArcGIS Location Platform)'
    : 'Esri World Imagery',
  sourceId: 'esri-world-imagery',
  tileUrl: resolvedSatellite.tileUrl,
  tileSize: 256,
  maxNativeZoom: 18,
  maxCameraZoom: 21,
  verifiedSensorSummary: 'WorldView-2 0.5m imagery (max genuine Esri tile zoom 18 at Uturu)',
  verifiedSampleDate: '2022-01-25',
  attributionText:
    'Powered by Esri · Source: Esri, Vantor, Earthstar Geographics, GIS User Community · © OpenStreetMap contributors',
  arcgisApiKeyConfigured: resolvedSatellite.arcgisApiKeyConfigured,
  requiresCommercialApiKeyForProductionScale: true,
};

export const MAP_TILE_CONFIG: MapTileProviderConfig = {
  id: 'openfreemap',
  name: 'OpenFreeMap (MapLibre Vector Tiles)',
  styleUrl: readOptionalViteEnv('VITE_MAP_STYLE_URL') || DEFAULT_OPENFREEMAP_STYLE_URL,
  maxCameraZoom: 19,
  attributionText: '© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap',
  requiresApiKey: false,
  costSummary: 'Free public vector tiles ($0, no API key or billing card required)',
};

export function getMaxCameraZoomForLayer(layer: MapLayerMode): number {
  return layer === 'satellite' ? SATELLITE_TILE_CONFIG.maxCameraZoom : MAP_TILE_CONFIG.maxCameraZoom;
}

export const GEOCODING_CONFIG: GeocodingProviderConfig = {
  primaryName: 'Uturu Local Gazetteer + Photon (Komoot)',
  primaryBaseUrl: readOptionalViteEnv('VITE_GEOCODER_URL') || 'https://photon.komoot.io/api/',
  fallbackName: 'OpenStreetMap Nominatim (Bounded Explicit Search)',
  fallbackBaseUrl: 'https://nominatim.openstreetmap.org/search',
  requiresApiKey: false,
};

/**
 * Builds a genuine MapLibre Hybrid Satellite style:
 * - Base layer: real aerial/satellite photographs from Esri World Imagery (256px, z0-z18)
 * - Overlay: subtle semi-transparent road alignments + high-contrast road, campus, and place labels
 *   from OpenFreeMap OpenMapTiles vector tiles so agents and students see both compounds and street names.
 */
export function buildSatelliteHybridStyle(
  tileUrl: string = SATELLITE_TILE_CONFIG.tileUrl
): StyleSpecification {
  return {
    version: 8,
    name: 'ABSU LodgeSafe Satellite Hybrid',
    glyphs: OPENFREEMAP_GLYPHS_URL,
    sources: {
      'esri-world-imagery': {
        type: 'raster',
        tiles: [tileUrl],
        tileSize: SATELLITE_TILE_CONFIG.tileSize,
        minzoom: 0,
        maxzoom: SATELLITE_TILE_CONFIG.maxNativeZoom,
        attribution: SATELLITE_TILE_CONFIG.attributionText,
      },
      openmaptiles: {
        type: 'vector',
        url: OPENFREEMAP_PLANET_SOURCE_URL,
      },
    },
    layers: [
      {
        id: 'satellite-background',
        type: 'background',
        paint: {
          'background-color': '#0f172a',
        },
      },
      {
        id: 'satellite-imagery-layer',
        type: 'raster',
        source: 'esri-world-imagery',
        paint: {
          'raster-opacity': 1,
          'raster-fade-duration': 150,
          'raster-resampling': 'linear',
        },
      },
      {
        id: 'hybrid-road-minor',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 14,
        filter: [
          'all',
          ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
          ['match', ['get', 'class'], ['minor', 'service', 'track'], true, false],
        ],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': 'rgba(255, 255, 255, 0.42)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1, 18, 3.2],
        },
      },
      {
        id: 'hybrid-road-major',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        minzoom: 10,
        filter: [
          'all',
          ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
          ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'], true, false],
        ],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': 'rgba(253, 224, 71, 0.55)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.2, 16, 3.2, 19, 5],
        },
      },
      {
        id: 'hybrid-highway-name-minor',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        minzoom: 15,
        filter: [
          'all',
          ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
          ['match', ['get', 'class'], ['minor', 'service', 'track'], true, false],
        ],
        layout: {
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-rotation-alignment': 'map',
          'text-size': ['interpolate', ['linear'], ['zoom'], 15, 11, 18, 13],
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(15, 23, 42, 0.92)',
          'text-halo-width': 1.8,
          'text-halo-blur': 0.5,
        },
      },
      {
        id: 'hybrid-highway-name-major',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'transportation_name',
        minzoom: 12,
        filter: [
          'all',
          ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
          ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'], true, false],
        ],
        layout: {
          'symbol-placement': 'line',
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']],
          'text-font': ['Noto Sans Bold'],
          'text-rotation-alignment': 'map',
          'text-size': ['interpolate', ['linear'], ['zoom'], 12, 11.5, 16, 13.5],
        },
        paint: {
          'text-color': '#fef08a',
          'text-halo-color': 'rgba(15, 23, 42, 0.95)',
          'text-halo-width': 2,
          'text-halo-blur': 0.5,
        },
      },
      {
        id: 'hybrid-poi-labels',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'poi',
        minzoom: 14.5,
        filter: ['match', ['geometry-type'], ['MultiPoint', 'Point'], true, false],
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-max-width': 10,
          'text-size': ['interpolate', ['linear'], ['zoom'], 14.5, 11, 18, 12.5],
        },
        paint: {
          'text-color': '#f8fafc',
          'text-halo-color': 'rgba(15, 23, 42, 0.92)',
          'text-halo-width': 1.8,
          'text-halo-blur': 0.5,
        },
      },
      {
        id: 'hybrid-place-labels',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        minzoom: 10,
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']],
          'text-font': ['Noto Sans Bold'],
          'text-max-width': 9,
          'text-size': ['interpolate', ['linear'], ['zoom'], 11, 12, 16, 15],
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(15, 23, 42, 0.95)',
          'text-halo-width': 2.2,
          'text-halo-blur': 0.5,
        },
      },
    ],
  };
}
