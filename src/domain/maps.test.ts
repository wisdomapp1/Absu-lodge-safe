import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areCoordinatesNearlyIdentical,
  buildGoogleMapsNavigationUrl,
  buildGoogleMapsViewLocationUrl,
  buildGoogleStreetViewPanoramaUrl,
  buildOfficialGoogleMapsDirectionsUrl,
  calculateHaversineDistanceKm,
  calculateHaversineDistanceMeters,
  inferUturuLocationArea,
  isDistinctLodgeEntranceCoordinate,
  isValidCoordinate,
  isWithinUturuArea,
  LEGACY_UNVERIFIED_GATE_COORDS,
  resolveActiveGateOrigin,
  STREET_VIEW_STRICT_RADIUS_METERS,
  validateAgentLodgeLocation,
  VERIFIED_ABSU_MAIN_GATE,
} from './maps.ts';
import { DEFAULT_PLATFORM_SETTINGS } from './finance.ts';
import { validateLodgeMediaRequirements } from './validation.ts';

test('verified ABSU Main Entrance origin is distinct from former interior stadium placeholder', () => {
  assert.equal(VERIFIED_ABSU_MAIN_GATE.lat, 5.827783);
  assert.equal(VERIFIED_ABSU_MAIN_GATE.lng, 7.395959);
  assert.equal(
    areCoordinatesNearlyIdentical(VERIFIED_ABSU_MAIN_GATE, LEGACY_UNVERIFIED_GATE_COORDS, 50),
    false
  );
  assert.equal(isWithinUturuArea(VERIFIED_ABSU_MAIN_GATE), true);
  assert.equal(DEFAULT_PLATFORM_SETTINGS.absuMainGateLat, VERIFIED_ABSU_MAIN_GATE.lat);
  assert.equal(DEFAULT_PLATFORM_SETTINGS.absuMainGateLng, VERIFIED_ABSU_MAIN_GATE.lng);
});

test('validates lodge coordinates, confirmation checkbox, and rejects unmoved gate coordinates', () => {
  // Missing coordinates -> rejected
  assert.equal(
    validateAgentLodgeLocation({
      preciseAddress: 'Plot 12, Miracle Avenue, Uturu',
      coordinates: { lat: 0, lng: 0 },
      pinConfirmed: true,
    }).valid,
    false
  );

  // Pin left right on ABSU Main Gate -> rejected
  assert.equal(
    validateAgentLodgeLocation({
      preciseAddress: 'Plot 12, Miracle Avenue, Uturu',
      coordinates: {
        lat: VERIFIED_ABSU_MAIN_GATE.lat,
        lng: VERIFIED_ABSU_MAIN_GATE.lng,
      },
      pinConfirmed: true,
    }).valid,
    false
  );

  // Outside Uturu corridor -> rejected
  assert.equal(
    validateAgentLodgeLocation({
      preciseAddress: '10 Victoria Island, Lagos',
      coordinates: { lat: 6.4281, lng: 3.4219 },
      pinConfirmed: true,
    }).valid,
    false
  );

  // Unconfirmed pin -> rejected
  assert.equal(
    validateAgentLodgeLocation({
      preciseAddress: 'Matrix Lodge Lane, Uturu',
      coordinates: { lat: 5.827644, lng: 7.398424 },
      pinConfirmed: false,
    }).valid,
    false
  );

  // Real distinct lodge pin + address + explicit confirmation -> accepted
  assert.equal(
    validateAgentLodgeLocation({
      preciseAddress: 'Matrix Lodge Axis, off ABSU Front Gate Road, Uturu',
      coordinates: { lat: 5.827644, lng: 7.398424 },
      pinConfirmed: true,
    }).valid,
    true
  );
});

test('infers Uturu neighborhood area automatically from address or map pin coordinates', () => {
  assert.equal(
    inferUturuLocationArea({ lat: 5.8304, lng: 7.3911 }, 'No. 12 Miracle Avenue, Uturu'),
    'ABSU Gate'
  );
  assert.equal(
    inferUturuLocationArea({ lat: 5.834, lng: 7.386 }, 'Okigwe Road Junction, Uturu'),
    'Okigwe Road'
  );
  assert.equal(
    inferUturuLocationArea({ lat: 5.8229, lng: 7.3992 }, 'New Hostel Lane, Uturu'),
    'Back Gate'
  );
  assert.equal(inferUturuLocationArea(null, 'Uturu Central Lodge'), 'Uturu');
});

test('requires 1 entrance photo, 2–4 room photos, and 1 room video for agent submission', () => {
  const missingVideo = validateLodgeMediaRequirements([
    { type: 'image', category: 'exterior' },
    { type: 'image', category: 'room' },
    { type: 'image', category: 'room' },
  ]);
  assert.equal(missingVideo.valid, false);
  assert.equal(missingVideo.entrancePhotoCount, 1);
  assert.equal(missingVideo.roomPhotoCount, 2);
  assert.equal(missingVideo.videoCount, 0);

  const tooFewRoomPhotos = validateLodgeMediaRequirements([
    { type: 'image', category: 'exterior' },
    { type: 'image', category: 'room' },
    { type: 'video', category: 'room' },
  ]);
  assert.equal(tooFewRoomPhotos.valid, false);

  const completeMedia = validateLodgeMediaRequirements([
    { type: 'image', category: 'exterior' },
    { type: 'image', category: 'room' },
    { type: 'image', category: 'room' },
    { type: 'video', category: 'room' },
  ]);
  assert.equal(completeMedia.valid, true);
  assert.equal(completeMedia.imageCount, 3);
  assert.equal(completeMedia.entrancePhotoCount, 1);
  assert.equal(completeMedia.roomPhotoCount, 2);
  assert.equal(completeMedia.videoCount, 1);
});

test('computes real Haversine straight-line distance & official Google Maps URLs across distinct lodges', () => {
  const lodgeA = { lat: 5.827644, lng: 7.398424 }; // Matrix Lodge area east of gate
  const lodgeB = { lat: 5.8304, lng: 7.3911 }; // Miracle Ave northwest of gate

  const distA = calculateHaversineDistanceKm(VERIFIED_ABSU_MAIN_GATE, lodgeA);
  const distB = calculateHaversineDistanceKm(VERIFIED_ABSU_MAIN_GATE, lodgeB);

  assert.equal(distA > 0.2 && distA < 0.5, true);
  assert.equal(distB > 0.5 && distB < 0.8, true);
  assert.notEqual(distA.toFixed(3), distB.toFixed(3));

  // Verify Street View strict radius threshold prevents unrelated distant coverage (> 90m)
  assert.equal(
    calculateHaversineDistanceMeters(lodgeA, VERIFIED_ABSU_MAIN_GATE) > STREET_VIEW_STRICT_RADIUS_METERS,
    true
  );

  const walkUrl = buildOfficialGoogleMapsDirectionsUrl({
    originLat: VERIFIED_ABSU_MAIN_GATE.lat,
    originLng: VERIFIED_ABSU_MAIN_GATE.lng,
    originPlaceId: 'ChIJ_TEST_PLACE',
    destLat: lodgeA.lat,
    destLng: lodgeA.lng,
    travelMode: 'WALKING',
  });
  assert.equal(walkUrl.includes('travelmode=walking'), true);
  assert.equal(walkUrl.includes('origin_place_id=ChIJ_TEST_PLACE'), true);
  assert.equal(walkUrl.includes(`destination=${encodeURIComponent(`${lodgeA.lat},${lodgeA.lng}`)}`), true);

  const currentGpsUrl = buildOfficialGoogleMapsDirectionsUrl({
    originLat: 5.8295,
    originLng: 7.394,
    destLat: lodgeB.lat,
    destLng: lodgeB.lng,
    travelMode: 'TWO_WHEELER',
  });
  assert.equal(currentGpsUrl.includes('travelmode=driving'), true);
  assert.equal(currentGpsUrl.includes('origin=5.8295%2C7.394'), true);

  const svUrl = buildGoogleStreetViewPanoramaUrl(lodgeA.lat, lodgeA.lng);
  assert.equal(svUrl.includes('map_action=pano'), true);

  assert.equal(isValidCoordinate({ lat: 0, lng: 0 }), false);
  const resolved = resolveActiveGateOrigin(null);
  assert.equal(resolved.lat, VERIFIED_ABSU_MAIN_GATE.lat);
});

test('universal Google Maps view & directions URLs strictly use exact lodge coordinates and block missing/gate pins', () => {
  const lodgePin = { lat: 5.827644, lng: 7.398424 };

  const viewUrl = buildGoogleMapsViewLocationUrl(lodgePin);
  assert.equal(
    viewUrl,
    'https://www.google.com/maps/search/?api=1&query=5.827644%2C7.398424'
  );

  const dirUrl = buildGoogleMapsNavigationUrl(lodgePin);
  assert.equal(
    dirUrl,
    'https://www.google.com/maps/dir/?api=1&destination=5.827644%2C7.398424&travelmode=driving'
  );

  // Invalid, missing, outside-Uturu, or ABSU School Gate coordinates must never generate a misleading link
  assert.equal(isDistinctLodgeEntranceCoordinate(null), false);
  assert.equal(buildGoogleMapsViewLocationUrl({ lat: 0, lng: 0 }), null);
  assert.equal(buildGoogleMapsNavigationUrl({ lat: 0, lng: 0 }), null);
  assert.equal(buildGoogleMapsViewLocationUrl(VERIFIED_ABSU_MAIN_GATE), null);
  assert.equal(buildGoogleMapsNavigationUrl(VERIFIED_ABSU_MAIN_GATE), null);
  assert.equal(buildGoogleMapsViewLocationUrl(LEGACY_UNVERIFIED_GATE_COORDS), null);
  assert.equal(buildGoogleMapsViewLocationUrl({ lat: 6.5244, lng: 3.3792 }), null); // Lagos
});
