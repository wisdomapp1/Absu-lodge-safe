export interface MapTileProviderConfig {
  id: 'openfreemap';
  name: string;
  styleUrl: string;
  attributionText: string;
  requiresApiKey: boolean;
  costSummary: string;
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

/**
 * Default free, keyless production vector map style served by OpenFreeMap (Cloudflare CDN).
 * Override via VITE_MAP_STYLE_URL to swap tile/style providers without modifying components.
 */
export const DEFAULT_OPENFREEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

export const MAP_TILE_CONFIG: MapTileProviderConfig = {
  id: 'openfreemap',
  name: 'OpenFreeMap (MapLibre Vector Tiles)',
  styleUrl: readOptionalViteEnv('VITE_MAP_STYLE_URL') || DEFAULT_OPENFREEMAP_STYLE_URL,
  attributionText: '© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap',
  requiresApiKey: false,
  costSummary: 'Free public vector tiles ($0, no API key or billing card required)',
};

export const GEOCODING_CONFIG: GeocodingProviderConfig = {
  primaryName: 'Uturu Local Gazetteer + Photon (Komoot)',
  primaryBaseUrl: readOptionalViteEnv('VITE_GEOCODER_URL') || 'https://photon.komoot.io/api/',
  fallbackName: 'OpenStreetMap Nominatim (Bounded Explicit Search)',
  fallbackBaseUrl: 'https://nominatim.openstreetmap.org/search',
  requiresApiKey: false,
};
