import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLivePropertyInsertPayload,
  buildLivePropertyUpdatePayload,
  buildPropertyMediaRowPayload,
  extractMissingColumnFromPgError,
  isApprovedAgentRow,
  normalizeDbAgentStatus,
  normalizeDbPropertyStatuses,
  resolveDbAvailabilityStatusForWrite,
  resolveDbVerificationStatusForWrite,
  resolveValidAreaLabel,
} from './propertySchema';

test('live properties payloads use real schema columns and never include nonexistent property_id or agent_uid', () => {
  const propId = '11111111-2222-4333-8444-555555555555';
  const agentProfileId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

  const insertPayload = buildLivePropertyInsertPayload({
    id: propId,
    agentId: agentProfileId,
    landlordId: 'lld_non_uuid',
    name: 'Victory Villa Lodge',
    description: 'Clean self contain near School Gate.',
    accommodationType: 'Self Contain',
    area: 'School Gate',
    address: 'Behind ABSU School Gate, Uturu',
    yearlyRentKobo: 18000000,
    agentCommissionKobo: 1800000,
    availableRooms: 4,
    amenities: ['Borehole Water', 'Prepaid Meter'],
    availabilityStatus: 'Available',
    verificationStatus: 'draft',
    mapLat: 5.8285,
    mapLng: 7.3961,
    entranceVerified: true,
    coverImageUrl: 'storage://lodge-images/u/p/lodge_photo/front.jpg',
    videoTourUrl: 'storage://lodge-videos/u/p/room_video/tour.mp4',
  });

  assert.equal(insertPayload.id, propId);
  assert.equal(insertPayload.agent_id, agentProfileId);
  assert.equal(insertPayload.landlord_id, null);
  assert.equal(insertPayload.name, 'Victory Villa Lodge');
  assert.equal(insertPayload.accommodation_type, 'Self Contain');
  assert.equal(insertPayload.area, 'School Gate');
  assert.equal(insertPayload.address, 'Behind ABSU School Gate, Uturu');
  assert.equal(insertPayload.map_lat, 5.8285);
  assert.equal(insertPayload.map_lng, 7.3961);
  assert.equal(insertPayload.availability_status, 'available');
  assert.equal(insertPayload.verification_status, 'draft');

  // Verify ALL nonexistent prototype columns are absent
  for (const forbidden of [
    'property_id',
    'agent_uid',
    'agent_name',
    'title',
    'category',
    'location_area',
    'precise_address',
    'maps_verification_status',
    'last_confirmed_at',
  ]) {
    assert.equal(forbidden in insertPayload, false, `${forbidden} must NOT exist in insert payload`);
  }

  const updatePayload = buildLivePropertyUpdatePayload({
    name: 'Victory Villa Lodge Updated',
    description: 'Updated description',
    accommodationType: 'One Bedroom Mini Flat',
    area: 'Uturu Main Town',
    address: 'Uturu Main Town Road',
    yearlyRentKobo: 20000000,
    agentCommissionKobo: 2000000,
    availableRooms: 3,
    amenities: ['Borehole Water'],
    availabilityStatus: 'Available',
    verificationStatus: 'pending',
    mapLat: 5.829,
    mapLng: 7.397,
    entranceVerified: true,
  });

  assert.equal('id' in updatePayload, false);
  assert.equal('agent_id' in updatePayload, false);
  assert.equal('property_id' in updatePayload, false);
  assert.equal('agent_uid' in updatePayload, false);
  assert.equal(updatePayload.availability_status, 'available');
  assert.equal(updatePayload.verification_status, 'pending');
});

test('agent profile approval check supports live agents.application_status column', () => {
  assert.equal(isApprovedAgentRow({ id: 'a1', user_id: 'u1', application_status: 'approved' }), true);
  assert.equal(isApprovedAgentRow({ id: 'a1', user_id: 'u1', application_status: 'pending' }), false);
  assert.equal(isApprovedAgentRow({ id: 'a1', user_id: 'u1', status: 'approved' }), true);
  assert.equal(normalizeDbAgentStatus('approved'), 'Approved');
  assert.equal(normalizeDbAgentStatus('suspended'), 'Suspended');
});

test('property status mapping handles live draft/pending/approved/rejected values accurately', () => {
  assert.deepEqual(normalizeDbPropertyStatuses({ verificationStatus: 'draft' }), {
    lodgeStatus: 'Draft',
    verificationStatus: 'Pending Verification',
    availabilityStatus: 'Available',
  });
  assert.deepEqual(normalizeDbPropertyStatuses({ verificationStatus: 'pending' }), {
    lodgeStatus: 'Pending',
    verificationStatus: 'Pending Verification',
    availabilityStatus: 'Available',
  });
  assert.deepEqual(normalizeDbPropertyStatuses({ verificationStatus: 'approved' }), {
    lodgeStatus: 'Approved',
    verificationStatus: 'SUG Verified',
    availabilityStatus: 'Available',
  });

  assert.equal(resolveDbVerificationStatusForWrite({ saveAsDraft: true }), 'draft');
  assert.equal(
    resolveDbVerificationStatusForWrite({ saveAsDraft: false, existingLodgeStatus: 'Draft' }),
    'pending'
  );
  assert.equal(
    resolveDbVerificationStatusForWrite({
      saveAsDraft: false,
      existingLodgeStatus: 'Approved',
      existingVerificationStatus: 'SUG Verified',
    }),
    'approved'
  );
  assert.equal(
    resolveDbVerificationStatusForWrite({
      saveAsDraft: false,
      existingLodgeStatus: 'Approved',
      existingVerificationStatus: 'SUG Verified',
      existingRawVerificationStatus: 'SUG Verified',
    }),
    'approved'
  );
});

test('availability_status write helper strictly enforces lowercase available/unavailable check values', () => {
  assert.equal(resolveDbAvailabilityStatusForWrite(undefined), 'available');
  assert.equal(resolveDbAvailabilityStatusForWrite('Available'), 'available');
  assert.equal(resolveDbAvailabilityStatusForWrite('available'), 'available');
  assert.equal(resolveDbAvailabilityStatusForWrite('Unavailable'), 'unavailable');
  assert.equal(resolveDbAvailabilityStatusForWrite('unavailable'), 'unavailable');
  assert.equal(resolveDbAvailabilityStatusForWrite('Taken'), 'unavailable');
  assert.equal(resolveDbAvailabilityStatusForWrite('Booked'), 'unavailable');
});

test('property_media row payload uses live property_media columns cleanly', () => {
  const payload = buildPropertyMediaRowPayload({
    propertyId: '11111111-2222-4333-8444-555555555555',
    uploadedBy: '22222222-3333-4444-8555-666666666666',
    mediaType: 'image',
    mediaCategory: 'exterior',
    storageBucket: 'lodge-images',
    storagePath: '22222222-3333-4444-8555-666666666666/11111111-2222-4333-8444-555555555555/lodge_photo/front.webp',
    fileName: 'front.webp',
    mimeType: 'image/webp',
    sizeBytes: 120400,
    displayOrder: 0,
    isCover: true,
  });

  assert.equal(payload.property_id, '11111111-2222-4333-8444-555555555555');
  assert.equal(payload.media_type, 'image');
  assert.equal(payload.media_category, 'exterior');
  assert.equal(payload.storage_bucket, 'lodge-images');
  assert.equal(payload.is_cover, true);
  assert.equal(payload.sort_order, 0);
  assert.equal(payload.display_order, 0);
  assert.equal(payload.resource_type, 'image');
  assert.equal(payload.format, 'webp');
  assert.equal(
    payload.public_url,
    'storage://lodge-images/22222222-3333-4444-8555-666666666666/11111111-2222-4333-8444-555555555555/lodge_photo/front.webp'
  );
});

test('extractMissingColumnFromPgError and resolveValidAreaLabel handle edge cases', () => {
  assert.equal(
    extractMissingColumnFromPgError('column properties.property_id does not exist'),
    'property_id'
  );
  assert.equal(
    extractMissingColumnFromPgError('column "last_confirmed_at" of relation "properties" does not exist'),
    'last_confirmed_at'
  );
  assert.equal(
    extractMissingColumnFromPgError("Could not find the 'lodge_status' column of 'properties' in the schema cache"),
    'lodge_status'
  );
  assert.equal(resolveValidAreaLabel('school gate'), 'School Gate');
  assert.equal(resolveValidAreaLabel('unknown-area'), 'Uturu');
});
