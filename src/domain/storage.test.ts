import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStorageObjectPath,
  EXISTING_STORAGE_BUCKET_NAMES,
  isPrivateStorageBucket,
  resolveBucketForUploadKind,
  resolveUploadKindFromMedia,
  sanitizeStorageSegment,
  STORAGE_BUCKETS,
  validateStorageFile,
} from './storage.ts';

test('maps exactly to the 5 existing Supabase Storage buckets with zero duplicates', () => {
  assert.deepEqual(EXISTING_STORAGE_BUCKET_NAMES, [
    'lodge-images',
    'room-images',
    'lodge-videos',
    'road-media',
    'property-documents',
  ]);
  assert.equal(resolveBucketForUploadKind('lodge_photo'), 'lodge-images');
  assert.equal(resolveBucketForUploadKind('room_photo'), 'room-images');
  assert.equal(resolveBucketForUploadKind('walkthrough_video'), 'lodge-videos');
  assert.equal(resolveBucketForUploadKind('road_photo'), 'road-media');
  assert.equal(resolveBucketForUploadKind('road_video'), 'road-media');
  assert.equal(resolveBucketForUploadKind('property_document'), 'property-documents');
});

test('keeps property-documents strictly private and public buckets public', () => {
  assert.equal(isPrivateStorageBucket(STORAGE_BUCKETS.PROPERTY_DOCUMENTS), true);
  assert.equal(isPrivateStorageBucket(STORAGE_BUCKETS.LODGE_IMAGES), false);
  assert.equal(isPrivateStorageBucket(STORAGE_BUCKETS.ROOM_IMAGES), false);
  assert.equal(isPrivateStorageBucket(STORAGE_BUCKETS.LODGE_VIDEOS), false);
  assert.equal(isPrivateStorageBucket(STORAGE_BUCKETS.ROAD_MEDIA), false);
});

test('validates file MIME types and sizes per bucket', () => {
  assert.equal(
    validateStorageFile(
      { name: 'exterior.jpg', type: 'image/jpeg', size: 2_000_000 },
      'lodge_photo'
    ).valid,
    true
  );

  // Image exceeding 5MB fails
  const hugeImg = validateStorageFile(
    { name: 'huge.png', type: 'image/png', size: 6 * 1024 * 1024 },
    'room_photo'
  );
  assert.equal(hugeImg.valid, false);
  assert.match(hugeImg.error || '', /5 MB/i);

  // Executable rejected in documents
  const badDoc = validateStorageFile(
    { name: 'script.exe', type: 'application/x-msdownload', size: 1000 },
    'property_document'
  );
  assert.equal(badDoc.valid, false);

  // PDF accepted in property-documents
  const okPdf = validateStorageFile(
    { name: 'landlord_consent.pdf', type: 'application/pdf', size: 800_000 },
    'property_document'
  );
  assert.equal(okPdf.valid, true);
  assert.equal(okPdf.bucket, 'property-documents');
  assert.equal(okPdf.isPrivate, true);

  // Road video accepted in road-media up to 50MB
  const okRoadVid = validateStorageFile(
    { name: 'approach_lane.mp4', type: 'video/mp4', size: 12 * 1024 * 1024 },
    'road_video'
  );
  assert.equal(okRoadVid.valid, true);
  assert.equal(okRoadVid.bucket, 'road-media');
});

test('sanitizes storage path segments against traversal and formats scoped agent/property paths', () => {
  assert.equal(sanitizeStorageSegment('../../etc/passwd'), 'etc_passwd');
  const path = buildStorageObjectPath({
    ownerUid: 'user-123',
    propertyId: 'prop_001',
    kind: 'room_photo',
    roomId: 'room_101',
    fileName: '../my room photo (1).jpg',
    uniqueSuffix: 'fixed',
  });
  assert.equal(path, 'user-123/prop_001/rooms/room_101/fixed_my_room_photo_1_.jpg');
  assert.equal(resolveUploadKindFromMedia('image', 'exterior'), 'lodge_photo');
  assert.equal(resolveUploadKindFromMedia('image', 'room'), 'room_photo');
  assert.equal(resolveUploadKindFromMedia('video', 'room'), 'walkthrough_video');
  assert.equal(resolveUploadKindFromMedia('video', 'road'), 'road_video');
});
