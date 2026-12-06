import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearUturuSearchCacheForTesting,
  evaluateCurrentLocationPosition,
  formatGeolocationFailureMessage,
  OUTSIDE_UTURU_LOCATION_ERROR,
  searchUturuPlaces,
} from './uturuSearch.ts';
import {
  buildOfficialGoogleMapsDirectionsUrl,
  isWithinUturuArea,
  validateAgentLodgeLocation,
  VERIFIED_ABSU_MAIN_GATE,
} from './maps.ts';

test('searchUturuPlaces resolves verified Uturu streets and landmarks reliably without backend proxy', async () => {
  clearUturuSearchCacheForTesting();

  // Mock Photon returning empty or non-Uturu distractors — local gazetteer + Uturu filter keeps it accurate
  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        features: [
          {
            geometry: { coordinates: [3.4219, 6.4281] }, // Lagos distractor MUST be filtered out
            properties: { name: 'Miracle Avenue', city: 'Lagos', state: 'Lagos' },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const miracleRes = await searchUturuPlaces('Miracle Avenue', { fetchImpl: mockFetch });
  assert.equal(miracleRes.results.length >= 1, true);
  assert.equal(miracleRes.results[0].label.includes('Miracle Avenue'), true);
  assert.equal(isWithinUturuArea(miracleRes.results[0]), true);

  const okigweRes = await searchUturuPlaces('Okigwe Road', { fetchImpl: mockFetch });
  assert.equal(okigweRes.results.length >= 1, true);
  assert.equal(okigweRes.results[0].label.includes('Okigwe'), true);

  const backGateRes = await searchUturuPlaces('Back Gate', { fetchImpl: mockFetch });
  assert.equal(backGateRes.results.length >= 1, true);
  assert.equal(backGateRes.results[0].label.includes('Back Gate'), true);

  const schoolGateRes = await searchUturuPlaces('School Gate', { fetchImpl: mockFetch });
  assert.equal(schoolGateRes.results.length >= 1, true);
  assert.equal(schoolGateRes.results[0].isSchoolGate, true);
});

test('searchUturuPlaces uses bounded external Photon results inside Uturu and stays resilient when offline', async () => {
  clearUturuSearchCacheForTesting();

  const failingFetch: typeof fetch = async () => {
    throw new Error('Network unreachable');
  };

  // Known Uturu street still works even if external geocoder is offline
  const localWhenOffline = await searchUturuPlaces('Miracle Avenue', { fetchImpl: failingFetch });
  assert.equal(localWhenOffline.results.length >= 1, true);
  assert.equal(localWhenOffline.usedLocalFallback, true);

  // Unknown query when external geocoder fails returns actionable message without crashing
  const unknownOffline = await searchUturuPlaces('Some New Lane Uturu', { fetchImpl: failingFetch });
  assert.equal(unknownOffline.results.length, 0);
  assert.equal(unknownOffline.externalProviderFailed, true);
  assert.equal(Boolean(unknownOffline.errorMessage), true);

  // External Photon match inside Uturu (distinct street not in local gazetteer) succeeds
  clearUturuSearchCacheForTesting();
  const photonUturuFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        features: [
          {
            geometry: { coordinates: [7.4045, 5.8295] },
            properties: {
              osm_id: 9991,
              name: 'Eke Uturu Market Road',
              street: 'Eke Uturu Market Road',
              city: 'Uturu',
              state: 'Abia',
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  const photonRes = await searchUturuPlaces('Eke Uturu Market Road', { fetchImpl: photonUturuFetch });
  assert.equal(photonRes.results.some((r) => r.source === 'photon' && isWithinUturuArea(r)), true);
});

test('evaluateCurrentLocationPosition enforces Uturu bounds, gate check, and exact outside-Uturu copy', () => {
  // Lagos coordinate -> exact outside-Uturu message
  const lagos = evaluateCurrentLocationPosition({
    latitude: 6.5244,
    longitude: 3.3792,
    accuracy: 25,
  });
  assert.equal(lagos.status, 'outside_uturu');
  assert.equal(lagos.message, OUTSIDE_UTURU_LOCATION_ERROR);
  assert.equal(
    lagos.message,
    'Your current location is outside the ABSU/Uturu area. If you are not physically at the lodge, search for its street or landmark and select the entrance on the map.'
  );

  // Standing directly on ABSU Main Gate -> prompts to move pin to lodge
  const atGate = evaluateCurrentLocationPosition({
    latitude: VERIFIED_ABSU_MAIN_GATE.lat,
    longitude: VERIFIED_ABSU_MAIN_GATE.lng,
    accuracy: 10,
  });
  assert.equal(atGate.status, 'at_school_gate');

  // Valid Uturu lodge location -> accepted
  const insideUturu = evaluateCurrentLocationPosition({
    latitude: 5.8304,
    longitude: 7.3911,
    accuracy: 22,
  });
  assert.equal(insideUturu.status, 'accepted');
  assert.equal(insideUturu.lowAccuracyWarning, undefined);

  // Valid Uturu lodge location with low GPS accuracy -> accepted with fine-tune guidance
  const lowAccuracy = evaluateCurrentLocationPosition({
    latitude: 5.8304,
    longitude: 7.3911,
    accuracy: 600,
  });
  assert.equal(lowAccuracy.status, 'accepted');
  assert.equal(Boolean(lowAccuracy.lowAccuracyWarning), true);
});

test('formatGeolocationFailureMessage differentiates denied, GPS off, timeout, and insecure HTTP', () => {
  assert.equal(
    formatGeolocationFailureMessage({ hasGeolocationApi: false }).toLowerCase().includes('not supported'),
    true
  );
  assert.equal(
    formatGeolocationFailureMessage({ hasGeolocationApi: true, isSecureContext: false })
      .toLowerCase()
      .includes('https'),
    true
  );
  assert.equal(
    formatGeolocationFailureMessage({ code: 1, hasGeolocationApi: true, isSecureContext: true })
      .toLowerCase()
      .includes('denied'),
    true
  );
  assert.equal(
    formatGeolocationFailureMessage({ code: 2, hasGeolocationApi: true, isSecureContext: true })
      .toLowerCase()
      .includes('unavailable'),
    true
  );
  assert.equal(
    formatGeolocationFailureMessage({ code: 3, hasGeolocationApi: true, isSecureContext: true })
      .toLowerCase()
      .includes('timed out'),
    true
  );
});

test('lodge validation and fixed ABSU School Gate Google Maps directions link stay intact', () => {
  const validLodge = validateAgentLodgeLocation({
    preciseAddress: 'No. 12 Miracle Avenue, Uturu',
    coordinates: { lat: 5.8304, lng: 7.3911 },
    pinConfirmed: true,
    gateOrigin: VERIFIED_ABSU_MAIN_GATE,
  });
  assert.equal(validLodge.valid, true);

  const directionsUrl = buildOfficialGoogleMapsDirectionsUrl({
    originLat: VERIFIED_ABSU_MAIN_GATE.lat,
    originLng: VERIFIED_ABSU_MAIN_GATE.lng,
    destLat: 5.8304,
    destLng: 7.3911,
    travelMode: 'WALKING',
  });
  assert.equal(directionsUrl.startsWith('https://www.google.com/maps/dir/?api=1'), true);
  assert.equal(
    directionsUrl.includes(`origin=${encodeURIComponent(`${VERIFIED_ABSU_MAIN_GATE.lat},${VERIFIED_ABSU_MAIN_GATE.lng}`)}`),
    true
  );
});
