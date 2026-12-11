import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARCGIS_PLATFORM_WORLD_IMAGERY_TILE_BASE,
  buildSatelliteHybridStyle,
  ESRI_PUBLIC_WORLD_IMAGERY_TILE_URL,
  getMaxCameraZoomForLayer,
  MAP_TILE_CONFIG,
  resolveArcGisSatelliteTileUrl,
  SATELLITE_TILE_CONFIG,
} from './mapsConfig.ts';

test('satellite configuration defaults to Esri World Imagery with 256px z=18 native cap and zoom 21 camera freedom', () => {
  assert.equal(SATELLITE_TILE_CONFIG.id, 'esri-world-imagery');
  assert.equal(SATELLITE_TILE_CONFIG.tileSize, 256);
  assert.equal(SATELLITE_TILE_CONFIG.maxNativeZoom, 18);
  assert.equal(SATELLITE_TILE_CONFIG.maxCameraZoom, 21);
  assert.equal(getMaxCameraZoomForLayer('satellite'), 21);
  assert.equal(getMaxCameraZoomForLayer('street'), 19);
  assert.equal(SATELLITE_TILE_CONFIG.attributionText.includes('Esri'), true);
  assert.equal(SATELLITE_TILE_CONFIG.attributionText.includes('OpenStreetMap'), true);
  assert.equal(MAP_TILE_CONFIG.id, 'openfreemap');
  assert.equal(MAP_TILE_CONFIG.maxCameraZoom, 19);
});

test('resolveArcGisSatelliteTileUrl upgrades cleanly when VITE_ARCGIS_API_KEY is configured', () => {
  const withoutKey = resolveArcGisSatelliteTileUrl('');
  assert.equal(withoutKey.arcgisApiKeyConfigured, false);
  assert.equal(withoutKey.tileUrl, ESRI_PUBLIC_WORLD_IMAGERY_TILE_URL);

  const placeholderKey = resolveArcGisSatelliteTileUrl('YOUR_ARCGIS_API_KEY');
  assert.equal(placeholderKey.arcgisApiKeyConfigured, false);
  assert.equal(placeholderKey.tileUrl, ESRI_PUBLIC_WORLD_IMAGERY_TILE_URL);

  const realKey = resolveArcGisSatelliteTileUrl('AAPTxy8_TEST_TOKEN_123');
  assert.equal(realKey.arcgisApiKeyConfigured, true);
  assert.equal(
    realKey.tileUrl,
    `${ARCGIS_PLATFORM_WORLD_IMAGERY_TILE_BASE}?token=AAPTxy8_TEST_TOKEN_123`
  );
});

test('buildSatelliteHybridStyle combines 256px Esri aerial raster base with OpenFreeMap road/place label overlays', () => {
  const style = buildSatelliteHybridStyle('https://example.com/tile/{z}/{y}/{x}');
  assert.equal(style.version, 8);
  assert.ok(style.sources['esri-world-imagery']);
  assert.ok(style.sources.openmaptiles);

  const imagerySource = style.sources['esri-world-imagery'] as {
    type: string;
    tiles: string[];
    tileSize: number;
    maxzoom: number;
  };
  assert.equal(imagerySource.type, 'raster');
  assert.deepEqual(imagerySource.tiles, ['https://example.com/tile/{z}/{y}/{x}']);
  assert.equal(imagerySource.tileSize, 256);
  assert.equal(imagerySource.maxzoom, 18);

  const layerIds = style.layers.map((layer) => layer.id);
  assert.equal(layerIds.includes('satellite-imagery-layer'), true);
  assert.equal(layerIds.includes('hybrid-road-major'), true);
  assert.equal(layerIds.includes('hybrid-highway-name-major'), true);
  assert.equal(layerIds.includes('hybrid-place-labels'), true);
});
